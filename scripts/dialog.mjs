// After building: node scripts/dialog.mjs output/dialog [path/to/offline.html]
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
import { sites, viewport } from '../src/world.ts'
import { price } from '../test/greenvale-plans.ts'

const folder = process.argv[2] ?? 'output/dialog'
const file = process.argv[3]
const views = [
  [320, 568, { top: 20, bottom: 16 }],
  [568, 320, { left: 24, right: 24, bottom: 12 }],
  [390, 844, { top: 47, bottom: 34 }],
  [844, 390, { left: 47, right: 47, bottom: 21 }],
  [1280, 720, {}],
]

// Drive only the frame clock and standard pad API, not game or dialog state.
function controls() {
  const callbacks = new Map()
  let serial = 0
  let now = 0
  window.requestAnimationFrame = (cb) => {
    callbacks.set(++serial, cb)
    return serial
  }
  window.cancelAnimationFrame = (id) => callbacks.delete(id)
  window.tick = (count) => {
    for (let i = 0; i < count; i++) {
      now += 100
      const batch = [...callbacks.values()]
      callbacks.clear()
      for (const cb of batch) cb(now)
    }
  }
  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }))
  const pad = { buttons, axes: [0, 0, 0, 0], connected: true, index: 0, mapping: 'standard' }
  Object.defineProperty(navigator, 'getGamepads', { value: () => [pad] })
  window.press = (index) => {
    buttons[index] = { pressed: true, value: 1 }
    window.tick(2)
    buttons[index] = { pressed: false, value: 0 }
    window.tick(1)
  }
}

function measure() {
  const box = (el) => {
    const { x, y, width, height } = el.getBoundingClientRect()
    return { x, y, width, height }
  }
  const dialog = document.querySelector('#battle-dialog')
  const grid = dialog.querySelector('.dialog-actions')
  const buttons = [...dialog.querySelectorAll('button')].filter((el) => el.getClientRects().length)
  return {
    mode: document.querySelector('main').dataset.input,
    focus: document.activeElement.id,
    dialog: box(dialog),
    grid: box(grid),
    summary: box(dialog.querySelector('.dialog-summary')),
    outline: getComputedStyle(document.activeElement).outlineWidth,
    scroll: [dialog.scrollWidth - dialog.clientWidth, dialog.scrollHeight - dialog.clientHeight],
    hints: box(document.querySelector('#input-hints')),
    buttons: buttons.map((el) => {
      const b = box(el)
      const style = getComputedStyle(el)
      const range = document.createRange()
      range.selectNodeContents(el)
      const text = range.getBoundingClientRect()
      const points = [-21.8, 0, 21.8]
      const clear = points.every((dx) => points.every((dy) => {
        const hit = document.elementFromPoint(b.x + b.width / 2 + dx, b.y + b.height / 2 + dy)
        return hit?.closest('button') === el
      }))
      return {
        id: el.id, ...b, clear, margin: style.margin, background: style.backgroundImage,
        fits: text.width <= el.clientWidth && text.height < parseFloat(style.lineHeight) * 1.5,
      }
    }),
  }
}

function verify(snapshot, state, width, height, insets) {
  const { buttons, grid, summary, dialog, hints, scroll, mode } = snapshot
  const label = `${width}x${height} ${state} ${mode}`
  const ids = state === 'pause' ? ['resume', 'retry', 'pause-speed'] : ['retry']
  ids.push('brief-open', 'return-title', 'map-open')
  if (width <= 360) ids.push('dialog-fullscreen-btn')
  assert.deepEqual(buttons.map((b) => b.id), ids, label)
  assert.deepEqual(scroll, [0, 0], label)
  assert.equal(hints.height > 0, mode !== 'touch', label)
  for (const b of [dialog, hints].filter((b) => b.height)) {
    assert(b.x >= (insets.left ?? 0) && b.x + b.width <= width - (insets.right ?? 0), label)
    assert(b.y >= (insets.top ?? 0) && b.y + b.height <= height - (insets.bottom ?? 0), label)
  }
  if (hints.height) {
    assert(hints.y >= dialog.y + dialog.height, `${label} hints overlap`)
    assert.equal(snapshot.outline, '3px', label)
  }
  assert(summary.x + summary.width <= grid.x || summary.y + summary.height <= grid.y, `${label} summary overlap`)
  assert.match(buttons[0].background, /rgb\(82, 135, 67\)/, label)
  const column = (grid.width - 10) / 2
  for (const [i, b] of buttons.entries()) {
    const full = i === 0 || (i === ids.length - 1 && i % 2 === 1)
    const x = grid.x + (i > 0 && i % 2 === 0 ? column + 10 : 0)
    const y = grid.y + Math.ceil(i / 2) * (buttons[0].height + 10)
    assert(Math.abs(b.x - x) < 0.1 && Math.abs(b.y - y) < 0.1, `${label} ${b.id} position`)
    assert(Math.abs(b.width - (full ? grid.width : column)) < 0.1, `${label} ${b.id} width`)
    assert(b.width >= 44 && b.height >= 46 && b.margin === '0px' && b.clear && b.fits, `${label} ${b.id}`)
  }
  return ids
}

async function run(browser, url, width, height, insets) {
  const label = `${width}x${height}`
  const dpr = width === 1280 ? 1 : 2
  const page = await browser.newPage({
    viewport: { width, height }, deviceScaleFactor: dpr,
    isMobile: width !== 1280, hasTouch: true, offline: !!file,
  })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('requestfailed', (r) => errors.push(r.url()))
  page.on('request', (r) => {
    if (file && r.url() !== url) errors.push(r.url())
  })
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets })
  await page.addInitScript(controls)
  await page.goto(url)
  const tick = (n) => page.evaluate((n) => window.tick(n), n)
  const press = (key) => page.evaluate((key) => window.press(key), key)
  const text = (selector) => page.locator(selector).textContent()
  const visible = (selector) => page.locator(selector).isVisible()
  const focus = () => page.evaluate(() => document.activeElement.id)
  const save = () => page.evaluate(() => localStorage.getItem('ember-bastion:campaign:v2'))
  const tap = async (selector) => {
    const b = await page.locator(selector).boundingBox()
    assert(b && b.width >= 44 && b.height >= 44, `${label} ${selector}`)
    await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2)
  }
  const records = {}
  const rotate = async (state, [w, h, safe]) => {
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: safe })
    await page.setViewportSize({ width: w, height: h })
    const snapshot = await page.evaluate(measure)
    verify(snapshot, state, w, h, safe)
    records[`${state}-rotate-${w}`] = snapshot
  }
  const check = async (state, title) => {
    assert.equal(await text('dialog h1'), title, label)
    const before = await save()
    for (const mode of ['touch', 'keys', 'gamepad']) {
      if (mode === 'keys') await page.keyboard.press('Shift+Tab')
      if (mode === 'gamepad') await press(14)
      const key = `${state}-${mode}`
      const snapshot = await page.evaluate(measure)
      records[key] = snapshot
      assert.equal(snapshot.mode, mode, key)
      const ids = verify(snapshot, state, width, height, insets)
      assert.equal(snapshot.focus, mode === 'touch' ? ids[0] : ids.at(-1), key)
      await page.screenshot({ path: join(folder, `${label}-${key}.png`), animations: 'disabled' })
      if (mode !== 'touch') {
        for (const id of [...ids, ids[0]]) {
          if (mode === 'keys') await page.keyboard.press('Tab')
          else await press(15)
          assert.equal(await focus(), id, `${label} ${key}`)
        }
      }
    }
    if (width === 320 || width === 390) {
      await rotate(state, views.find(([w]) => w === height))
      await rotate(state, [width, height, insets])
      assert.equal(await focus(), state === 'pause' ? 'resume' : 'retry')
    }
    for (const [open, panel, back] of [
      ['brief-open', 'briefing', 'brief-back'],
      ['map-open', 'atlas', 'map-back'],
    ]) {
      await tap(`#${open}`)
      assert(await visible(`#${panel}`))
      assert(!(await visible('.dialog-actions')))
      await tap(`#${back}`)
      assert.equal(await focus(), open)
    }
    if (width === 320) {
      records.nativeFullscreen = await page.evaluate(() => document.fullscreenEnabled)
      if (records.nativeFullscreen) {
        for (const active of [true, false]) {
          await tap('#dialog-fullscreen-btn')
          await page.waitForFunction(
            (expected) => !!document.fullscreenElement === expected,
            active, { polling: 40, timeout: 2000 },
          )
          assert.equal(await text('#dialog-fullscreen-btn'), active ? '退出全屏' : '进入全屏')
        }
      }
      await page.evaluate(() => {
        for (const key of ['fullscreenEnabled', 'webkitFullscreenEnabled'])
          Object.defineProperty(document, key, { value: false, configurable: true })
      })
      await tap('#dialog-fullscreen-btn')
      await page.locator('#fullscreen-tip-close').waitFor({ timeout: 2000 })
      await tap('#fullscreen-tip-close')
      assert.equal(await focus(), 'dialog-fullscreen-btn')
      await page.evaluate(() => {
        delete document.fullscreenEnabled
        delete document.webkitFullscreenEnabled
        document.dispatchEvent(new Event('fullscreenchange'))
      })
    }
    assert.equal(await text('dialog h1'), title)
    assert.equal(await save(), before)
    await writeFile(join(folder, `${label}.json`), JSON.stringify(records, null, 2))
  }
  await tick(2)
  await page.touchscreen.tap(width / 2, height * 0.72)
  await page.locator('#intro-splash').waitFor({ state: 'hidden', timeout: 3000 })
  await tick(2)
  for (const selector of ['#intro-skip', '#title-start', '[data-stage="stage-01"]', '#deploy'])
    await tap(selector)
  await tick(2)
  assert.equal(await visible('#fullscreen-btn'), width > 360)
  await tap('#summon')
  await tick(8)
  await tap('#pause')
  await check('pause', '暂歇片刻')
  await tap('#pause-speed')
  await tap('#pause-speed')
  assert.equal(await text('#speed'), '3×')
  const hud = await text('header')
  await tick(320)
  assert.equal(await text('header'), hud)
  await tap('#resume')
  assert(!(await visible('dialog')))
  await page.keyboard.press('Escape')
  assert.equal(await focus(), 'resume')
  await page.keyboard.press('Enter')
  assert(!(await visible('dialog')))
  await press(9)
  assert.equal(await focus(), 'resume')
  await press(0)
  assert(!(await visible('dialog')))
  await tap('#pause')
  await tap('#resume')
  await tick(320)
  await check('lost', '城门失守')
  await tap('#retry')
  await tick(2)
  assert.equal(await text('#wave'), '0 / 6')

  const field = await page.locator('main > canvas').boundingBox()
  const view = viewport(field.width, field.height, dpr)
  const plan = price([
    [1, 'bow'], [4, 'magic'], [0, 'camp'], [5, 'mortar'],
    [2, 'magic'], [3, 'bow'], [7, 'bow'], [6, 'magic'],
  ])
  await tap('#summon')
  for (let t = 0; t < 240 && !(await visible('dialog')); t += 3) {
    while (plan.length && Number(await text('#gold')) >= plan[0].cost) {
      const { index, action } = plan.shift()
      const p = view.screen(sites[index])
      await page.touchscreen.tap(field.x + p.x, field.y + p.y)
      await tap(`[data-action="${action}"]`)
      await tap(`[data-action="${action}"]`)
    }
    await tick(10)
  }
  await check('won', '守卫成功')
  const won = await save()
  assert(JSON.parse(won).campaignStars['stage-01'] > 0)
  await tap('#retry')
  assert.equal(await text('#wave'), '0 / 6')
  await tap('#pause')
  await tap('#return-title')
  assert(await visible('#title-screen'))
  assert.equal(await save(), won)
  assert.deepEqual(errors, [])
  await page.close()
  console.log(label, 'pause, defeat, victory')
}

await mkdir(folder, { recursive: true })
const browser = await chromium.launch({ headless: true, args: ['--mute-audio'] })
const server = file ? null : await preview({ preview: { host: '127.0.0.1', port: 0, open: false } })
try {
  const url = file ? pathToFileURL(file).href : server.resolvedUrls.local[0]
  for (const args of views) await run(browser, url, ...args)
} finally {
  await browser.close()
  await server?.close()
}
