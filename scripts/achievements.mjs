// Isolated UI checks without campaign state injection. Images contain only public achievements.
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
import { sites, viewport } from '../src/world.ts'
import { landmarks } from '../src/campaign/discoveries.ts'
import { entries } from '../src/achievements/catalog.ts'
import { pressPad, stableToast, titleLayout } from './achievement-layout.mjs'

const folder = process.argv[2] ?? 'output/achievements'
const file = process.argv[3]
await mkdir(folder, { recursive: true })
const server = file ? null : await preview({ preview: { host: '127.0.0.1', port: 0, open: false } })
const url = file ? pathToFileURL(file).href : server.resolvedUrls.local[0]
const browser = await chromium.launch({ headless: true, args: ['--mute-audio'] })
const key = 'ember-bastion:campaign:v2'
const legacy = 'ember-bastion:campaign:v1'

function frames() {
  const pending = new Map()
  let serial = 0, now = 0
  window.requestAnimationFrame = (fn) => {
    pending.set(++serial, fn)
    return serial
  }
  window.cancelAnimationFrame = (id) => pending.delete(id)
  window.advance = (n) => {
    while (n--) {
      now += 100
      const batch = [...pending.values()]
      pending.clear()
      for (const fn of batch) fn(now)
    }
  }
}

function audit() {
  const issues = []
  const mainRect = document.querySelector('main').getBoundingClientRect()
  const rootStyle = getComputedStyle(document.documentElement)
  const tl = getComputedStyle(document.getElementById('safe-probe-tl'))
  const br = getComputedStyle(document.getElementById('safe-probe-br'))
  const safe = {
    x: mainRect.left + (parseFloat(tl.width) || 0) + (parseFloat(rootStyle.getPropertyValue('--vv-left')) || 0),
    y: mainRect.top + (parseFloat(tl.height) || 0) + (parseFloat(rootStyle.getPropertyValue('--vv-top')) || 0),
    right: mainRect.right - (parseFloat(br.width) || 0) - (parseFloat(rootStyle.getPropertyValue('--vv-right-gap')) || 0),
    bottom: mainRect.bottom - (parseFloat(br.height) || 0) - (parseFloat(rootStyle.getPropertyValue('--vv-bottom-gap')) || 0),
  }
  const panel = document.querySelector('#achievements')
  const list = document.querySelector('#hall-list')
  const controls = panel.querySelectorAll('button')
  const tabs = document.querySelector('#hall-tabs')
  for (const el of controls) {
    const b = el.getBoundingClientRect()
    const label = document.createRange()
    label.selectNodeContents(el)
    if (b.width < 44 || b.height < 44 || label.getBoundingClientRect().width > el.clientWidth)
      issues.push(el.textContent)
    if (el.closest('nav') && el.getAttribute('aria-pressed') !== 'true') continue
    for (const x of [-21.8, 0, 21.8]) for (const y of [-21.8, 0, 21.8])
      if (document.elementFromPoint(b.x + b.width / 2 + x, b.y + b.height / 2 + y)?.closest('button') !== el)
        issues.push([el.textContent, x, y])
  }
  const selected = tabs.querySelector('[aria-pressed=true]').getBoundingClientRect()
  const rail = tabs.getBoundingClientRect()
  if (selected.left < rail.left || selected.right > rail.right) issues.push('selected tab clipped')
  if (list.scrollWidth > list.clientWidth || getComputedStyle(list).touchAction !== 'pan-y' ||
    getComputedStyle(tabs).touchAction !== 'pan-x') issues.push('overflow')
  for (const el of [panel, list, tabs, document.querySelector('#hall-title')]) {
    const b = el.getBoundingClientRect()
    if (b.x < safe.x - 0.5 || b.y < safe.y - 0.5 || b.right > safe.right + 0.5 || b.bottom > safe.bottom + 0.5) issues.push(el.id)
  }
  return { issues, columns: getComputedStyle(list).gridTemplateColumns.split(' ').length }
}

async function run(width, height, dpr, insets, reduced) {
  const label = width + 'x' + height + '@' + dpr + (reduced ? '-reduced' : '')
  const context = await browser.newContext({
    viewport: { width, height }, deviceScaleFactor: dpr, isMobile: width !== 1280,
    hasTouch: true, offline: !!file, reducedMotion: reduced ? 'reduce' : 'no-preference',
  })
  const errors = []
  context.on('weberror', (event) => errors.push(event.error().message))
  const page = await context.newPage()
  const cdp = await context.newCDPSession(page)
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets })
  await page.addInitScript(frames)
  await page.goto(url)
  const shot = (name) => page.screenshot({ path: join(folder, label + '-' + name + '.png') })
  const tick = (n = 2) => page.evaluate((count) => window.advance(count), n)
  const focus = () => page.evaluate(() => document.activeElement.id)
  const text = (selector) => page.locator(selector).textContent()
  const read = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), key)
  const press = (button) => page.keyboard.press(button)
  const tap = async (selector) => {
    const b = await page.locator(selector).boundingBox()
    assert(b && b.width >= 44 && b.height >= 44, label + ' ' + selector)
    await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2)
  }
  const pad = (index) => pressPad(page, index)
  const check = async (n, cols = width >= 881 ? 3 : width < 541 ? 1 : 2) => {
    assert.equal(await page.locator('#hall-list article').count(), n)
    assert.deepEqual(await page.evaluate(audit), { issues: [], columns: cols }, label)
  }
  await tick()
  if (await page.locator('#intro-splash').isVisible()) {
    const sb = await page.locator('#intro-splash').boundingBox()
    await page.touchscreen.tap(sb.x + sb.width / 2, sb.y + sb.height * 0.72)
    await page.locator('#intro-splash').waitFor({ state: 'hidden', timeout: 2500 })
    await tick()
  }
  await tap('#intro-skip')
  await tick()
  await tap('#title-achievements')
  await check(41)
  assert.equal(await text('#hall-count'), '0/41')
  await shot('hall')
  if (width < 541) {
    const swipe = async (id, dx, dy) => {
      const box = await page.locator('#' + id).boundingBox()
      const x = box.x + box.width * 0.72, y = box.y + box.height * 0.5
      const touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
      await touch('touchStart', [{ x, y }])
      for (let step = 1; step <= 5; step++)
        await touch('touchMove', [{ x: x + dx * step / 5, y: y + dy * step / 5 }])
      await touch('touchEnd', [])
      await page.waitForFunction(({ id, dx }) => {
        const el = document.getElementById(id)
        return dx ? el.scrollLeft > 0 : el.scrollTop > 0
      }, { id, dx }, { polling: 25, timeout: 2000 })
    }
    await swipe('hall-list', 0, -96)
    // Let the compositor finish the horizontal swipe before changing input.
    await page.locator('#hall-tabs').evaluate((el) => {
      window.tabsSettled = false
      el.addEventListener('scrollend', () => { window.tabsSettled = true }, { once: true })
    })
    await swipe('hall-tabs', -100, 0)
    await page.waitForFunction(() => window.tabsSettled, null, { polling: 25, timeout: 2000 })
    assert.equal(await page.locator('#hall-list article').count(), 41)
  }
  const html = await page.locator('#hall-list').innerHTML()
  for (const entry of entries.filter((e) => e.secret)) {
    assert(!html.includes(entry.name))
    assert(!html.includes(entry.id))
  }
  await press('ArrowRight')
  await check(10)
  await pad(15)
  await check(13)
  await shot('sealed')
  await press('ArrowDown')
  assert(await page.locator('#hall-list').evaluate((el) => el.scrollTop > 0))
  await press('ArrowRight')
  await check(12)
  await pad(15)
  await check(6)
  if (width === 390) {
    await page.setViewportSize({ width: height, height: width })
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { left: 47, right: 47, bottom: 21 } })
    await tick()
    await check(6, 2)
    await shot('rotated')
    await page.setViewportSize({ width, height })
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets })
    await tick()
    await check(6)
    await shot('returned')
  }
  await press('Escape')
  assert.equal(await focus(), 'title-achievements')
  await tick()
  await shot('title')
  await tap('#title-start')
  await tick()
  await tap('#achievements-open')
  await pad(1)
  assert.equal(await focus(), 'achievements-open')
  await tap('[data-stage="stage-01"]')
  await tap('#deploy')
  await tick()
  await tap('#incoming')
  await tap('#summon')
  await tap('#pause')
  const canvas = () => page.locator('main > canvas').evaluate((el) => el.toDataURL())
  const before = await canvas()
  await tap('#map-open')
  await tap('#achievements-open')
  await press('Space')
  await press('v')
  await pad(3)
  await pad(4)
  await tick(60)
  assert(before === await canvas(), label + ' clock advanced behind hall')
  await tap('#hall-close')
  assert.equal(await focus(), 'achievements-open')
  await pad(1)
  assert.equal(await focus(), 'map-open')
  assert.equal(await text('#wave'), '1 / 6')
  assert.equal(await text('#speed'), '1×')
  await tap('#resume')
  const toast = page.locator('#achievement-toast')
  for (let i = 0; i < 65 && await toast.isHidden(); i++) await tick(10)
  assert(await toast.isVisible(), label + ' first blood toast')
  assert((await toast.textContent()).includes('初试锋芒'))
  const field = await page.locator('main > canvas').boundingBox()
  const view = viewport(field.width, field.height, dpr)
  const targets = [...sites.map(view.screen), ...landmarks(view, 'windmill').map((l) => l.screen)]
  const geometry = await toast.evaluate((el, targets) => {
    const field = document.querySelector('main').getBoundingClientRect()
    const b = el.getBoundingClientRect()
    const overlaps = (r) => b.x < r.right && b.right > r.x && b.y < r.bottom && b.bottom > r.y
    const blocked = [...document.querySelectorAll('header,main > button,#speed,#powers button,#input-hints,#scout')].filter((control) =>
      control !== el && control.checkVisibility({ visibilityProperty: true }) && overlaps(control.getBoundingClientRect()))
    return { blocked: blocked.map((c) => c.id), width: b.width, height: b.height, y: b.y - field.y,
      animated: getComputedStyle(el).animationName !== 'none',
      sites: targets.filter(({ x, y }) => overlaps(new DOMRect(field.x + x - 22, field.y + y - 22, 44, 44))) }
  }, targets)
  assert.deepEqual(geometry.blocked, [])
  assert.deepEqual(geometry.sites, [])
  assert.equal(geometry.animated, !reduced)
  assert.equal(geometry.height, height < 421 ? 50 : 62)
  const expected = { 320: 122, 568: 156, 390: 208, 844: 122, 768: 208, 1280: 348 }
  const capture = (name, w) => stableToast(page, join(folder, label + '-' + name + '.png'), reduced, w)
  await capture('toast', expected[width])
  if (width === 390) {
    // Exercise the real responsive card with 12 px on each side, no style overrides.
    for (const w of [199, 200]) {
      await page.setViewportSize({ width: w + 24, height })
      await tick()
      await capture('boundary-' + w, w)
    }
    await page.setViewportSize({ width, height })
    await tick()
    assert.equal((await toast.boundingBox()).width, expected[width])
  }
  const at = await toast.boundingBox()
  const x = at.x + at.width / 2, y = at.y + at.height / 2
  if (width < 541) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - 30 }] })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  } else await page.mouse.click(x, y)
  assert(await toast.isHidden())
  assert(await page.locator('#ring').isHidden())
  for (let n = 0; n < 9 && await page.locator('dialog').isHidden(); n++) await tick(100)
  assert.equal(await text('dialog h1'), '城门失守')
  await tap('#map-open')
  await tap('#achievements-open')
  assert.equal(await text('#hall-count'), '1/41')
  await shot('earned')
  await press('Escape')
  await tap('#map-back')
  assert.equal(await focus(), 'map-open')
  assert.equal(await text('dialog h1'), '城门失守')
  // After the last screenshot, check a real two-entry queue without publishing the reveal.
  if (width === 390 || width === 844) {
    await tap('#retry')
    await tick()
    const spot = landmarks(viewport(field.width, field.height, dpr), 'windmill')[0].screen
    const discover = async () => {
      for (let n = 0; n < 5; n++) await page.touchscreen.tap(field.x + spot.x, field.y + spot.y)
      await tick()
      assert(await page.locator('#whisper').isVisible())
      assert(await toast.isHidden())
      await tick(40)
    }
    await discover()
    for (const id of ['ach.egg.first', 'ach.egg.morning_meal']) {
      const entry = entries.find((e) => e.id === id)
      for (let i = 0; i < 20 && await toast.isHidden(); i++) {
        await page.waitForTimeout(25)
        await tick()
      }
      assert(await toast.isVisible())
      assert.equal(await toast.getAttribute('data-secret'), String(entry.secret))
      assert.equal(await text('#achievement-toast strong'), entry.name)
      await tap('#achievement-toast')
      assert(await toast.isHidden())
    }
    const unlocked = (await read()).unlocked
    assert.equal(Object.keys(unlocked).length, 3)
    await tick(100)
    await discover()
    assert(await toast.isHidden())
    assert.deepEqual((await read()).unlocked, unlocked)
    console.log(label, 'discovery queue in order, no simultaneous hint, no repeat')
  }
  const saved = await read()
  if (!file) {
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
    await context.setOffline(true)
  }
  await page.reload()
  assert.deepEqual(await read(), saved)
  await page.evaluate(([key, legacy]) => {
    localStorage.removeItem(key)
    localStorage.setItem(legacy, JSON.stringify({ version: 1, stars: { 'stage-1': 3 },
      challengeBadges: { heroic: ['stage-1'], iron: ['stage-1'] } }))
  }, [key, legacy])
  await page.reload()
  await tap('#title-achievements')
  assert.equal(await text('#hall-count'), '2/41')
  assert.deepEqual((await read()).challengeBadges, { heroic: ['stage-01'], iron: ['stage-01'] })
  await page.reload()
  assert.equal(Object.keys((await read()).unlocked).length, 2)
  assert.deepEqual(errors, [])
  console.log(label, 'five categories, 44px, focus, clock, offline reload and toast', JSON.stringify(geometry))
  await context.close()
}

try {
  await titleLayout(browser, url, folder, 360, 640, 2, { top: 24, bottom: 16 })
  for (const args of [
    [320, 568, 2, { top: 20, bottom: 16 }], [568, 320, 2, { left: 24, right: 24, bottom: 12 }],
    [390, 844, 2, { top: 47, bottom: 34 }], [844, 390, 2, { left: 47, right: 47, bottom: 21 }],
    [768, 1024, 2, { top: 24, bottom: 34 }], [1280, 720, 1, {}], [1280, 720, 2, {}],
  ]) {
    await titleLayout(browser, url, folder, ...args)
    await run(...args, false)
    await run(...args, true)
  }
} finally {
  await browser.close()
  await server?.close()
}
