// Run against a production build or an offline HTML. All captures use a fresh first-stage save.
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
import { heroIds, heroes, powers } from '../src/battle/hero.ts'
import { onRoad } from '../src/battle/path.ts'
import { towers } from '../src/battle/roster.ts'
import { saveKey } from '../src/save/campaign.ts'
import { sites, viewport } from '../src/world.ts'
import { marchTicks } from '../test/entry-steps.ts'
import { pressPad } from './achievement-layout.mjs'
import { launchWave } from './wave-helpers.mjs'

const [folder, file] = process.argv.slice(2)
const before = Boolean(process.env.EMBER_BASE_DIST)
const server = file ? null : await preview({
  preview: { host: '127.0.0.1', port: 0, open: false },
  ...(before ? { build: { outDir: process.env.EMBER_BASE_DIST } } : {}),
})
const url = file ? pathToFileURL(file).href : server.resolvedUrls.local[0]
const browser = await chromium.launch({ headless: true, args: ['--mute-audio'] })
const views = [
  [390, 844, 2, { top: 47, bottom: 34 }],
  [844, 390, 2, { left: 47, right: 47, bottom: 21 }],
  [768, 1024, 2, { top: 24, bottom: 34 }],
  [1280, 720, 1, {}], [1280, 720, 2, {}],
  [320, 568, 2, { top: 44, bottom: 34 }],
  [568, 320, 2, { left: 47, right: 47, bottom: 34 }],
  [641, 280, 2, { left: 47, right: 47, bottom: 21 }],
  [390, 844, 2, { top: 47, bottom: 34 }, { width: 376, height: 460, offsetLeft: 7, offsetTop: 29 }],
  [844, 390, 2, { left: 47, right: 47, bottom: 21 }, { width: 820, height: 280, offsetLeft: 12, offsetTop: 25 }],
]

function clock(vv) {
  for (const [key, value] of Object.entries(vv ?? {}))
    Object.defineProperty(visualViewport, key, { value })
  let id = 0, time = 0
  const queue = new Map()
  window.requestAnimationFrame = (cb) => { queue.set(++id, cb); return id }
  window.cancelAnimationFrame = (key) => queue.delete(key)
  window.advance = (n) => {
    for (let i = 0; i < n; i++) {
      time += 100
      const batch = [...queue.values()]
      queue.clear()
      for (const cb of batch) cb(time)
    }
  }
}

function geometry({ selectors, safe }) {
  const vv = visualViewport
  const left = vv.offsetLeft + (safe.left ?? 0), right = vv.offsetLeft + vv.width - (safe.right ?? 0)
  const top = vv.offsetTop + (safe.top ?? 0), bottom = vv.offsetTop + vv.height - (safe.bottom ?? 0)
  const issues = []
  const hints = document.querySelector('#input-hints')
  const hint = hints.getBoundingClientRect()
  const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
  const outside = (r) => r.left < left - 0.5 || r.right > right + 0.5 || r.top < top - 0.5 || r.bottom > bottom + 0.5
  const rows = selectors.map((selector) => {
    const boxes = []
    for (const el of document.querySelectorAll(selector)) {
      if (!el.checkVisibility({ visibilityProperty: true })) continue
      const r = el.getBoundingClientRect()
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2
      const label = el.id || el.dataset.power || el.dataset.hero || selector
      if (outside(r) || r.width < 44 || r.height < 44) issues.push(label + ' area')
      if (hint.width && overlaps(r, hint)) issues.push(label + ' hints')
      for (const dx of [-21.7, 0, 21.7]) for (const dy of [-21.7, 0, 21.7])
        if (document.elementFromPoint(cx + dx, cy + dy)?.closest('button') !== el) issues.push(label + ' hit')
      const box = { width: r.width, height: r.height, top: r.top, bottom: r.bottom, cy }
      if (el.dataset.power) for (const tag of ['svg', 'kbd']) {
        const icon = el.querySelector(tag).getBoundingClientRect()
        if (!icon.width) continue
        const dx = icon.left + icon.width / 2 - cx, dy = icon.top + icon.height / 2 - cy
        box[tag] = [dx, dy]
        if (Math.abs(dx) > 1 || (tag === 'svg' && Math.abs(dy) > 1)) issues.push(label + ' ' + tag)
      }
      boxes.push(box)
    }
    if (!boxes.length) issues.push(selector + ' missing')
    for (const key of ['height', 'top', 'bottom', 'cy']) {
      const values = boxes.map((b) => b[key])
      if (Math.max(...values) - Math.min(...values) > 1) issues.push(selector + ' ' + key)
    }
    return { selector, boxes }
  })
  if (hint.width) {
    if (outside(hint) || hints.scrollWidth > hints.clientWidth + 1) issues.push('hints overflow')
    for (const el of document.querySelectorAll('dialog[open],header,#pause,#audio-toggle,#fullscreen-btn,#level,#cancel,output')) {
      if (document.querySelector('dialog[open]') && !el.open) continue
      if (el.checkVisibility({ visibilityProperty: true }) && overlaps(el.getBoundingClientRect(), hint))
        issues.push('hints overlap ' + (el.id || el.tagName))
    }
  }
  return { rows, hint: hint.toJSON(), issues: [...new Set(issues)] }
}

async function run([width, height, dpr, safe, vv], task) {
  const context = await browser.newContext({
    viewport: { width, height }, deviceScaleFactor: dpr, isMobile: width < 1200,
    hasTouch: true, offline: !!file, reducedMotion: 'reduce',
  })
  const label = `${width}x${height}@${dpr}${vv ? '-offset' : ''}`
  const page = await context.newPage()
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  if (file) page.on('request', (r) => { if (/^https?:/.test(r.url())) errors.push('external request') })
  const cdp = await context.newCDPSession(page)
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: safe })
  const disconnect = async () => {
    await context.setOffline(true)
    await cdp.send('Network.enable')
    await cdp.send('Network.emulateNetworkConditions', {
      offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0,
    })
  }
  if (file) await disconnect()
  await page.addInitScript(clock, vv)
  const first = await page.addInitScript(() => localStorage.setItem('ember-bastion:intro-seen:v1', '1'))
  const frames = (n = 2) => page.evaluate((n) => window.advance(n), n)
  const key = (k) => page.keyboard.press(k)
  const pad = (i) => pressPad(page, i)
  const text = (s) => page.locator(s).textContent()
  const read = () => page.evaluate((key) => JSON.parse(localStorage.getItem(key)), saveKey)
  const tap = async (s, mouse = false) => {
    const rect = await page.locator(s).boundingBox()
    assert(rect && Math.min(rect.width, rect.height) >= 44, `${label} ${s}`)
    const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2
    if (mouse) await page.mouse.click(x, y)
    else await page.touchscreen.tap(x, y)
  }
  const shot = (tag) => page.screenshot({ path: join(folder, `${label}-${tag}.png`), animations: 'disabled' })
  const view = viewport(width, height, dpr, safe)
  const field = (pos) => {
    const p = view.screen(pos)
    return page.touchscreen.tap(p.x, p.y)
  }
  try {
    await page.goto(url)
    await first.dispose()
    await frames()
    assert.equal(await page.evaluate(() => navigator.onLine), !file)
    await task({ page, label, safe, tap, key, pad, text, read, frames, field, shot, view, disconnect })
    assert.deepEqual(errors, [])
  } catch (error) {
    await shot('failure')
    throw error
  } finally {
    await context.close()
  }
}

const power = (key) => `[data-power="${key}"]`
const choice = (id) => `[data-hero="${id}"]`
const issues = []
async function layout({ page, label, safe, tap, key, pad, text, read, shot, frames }) {
  const rows = ['[data-mode]', '[data-difficulty]', '#briefing .actions button']
  if (!before) rows.push('#hero-choices button')
  const report = {}
  const measure = async (tag, selectors) => {
    report[tag] = await page.evaluate(geometry, { selectors, safe })
    await shot(tag)
    if (report[tag].issues.length) issues.push([label, tag, ...report[tag].issues])
  }
  await pad(15)
  await pad(0)
  await measure('brief-pad', rows)
  await pad(1)
  assert.equal(await page.evaluate(() => document.activeElement.id), 'title-briefing')
  await tap('#title-bestiary')
  await measure('book', ['#book-tabs button'])
  if (!before) {
    await tap('#book-tabs button:last-child', true)
    assert.equal(await page.locator('.book-card').count(), 3)
    await shot('heroes')
    await tap('.book-card:nth-child(2)')
    await measure('profile', ['#book-pager button'])
    await key('Escape')
    assert.equal(await text('.book-card:focus small'), '02')
    assert.equal(await text('#book-count'), '0 / 34')
  }
  await tap('#book-close')
  assert.equal(await read(), null)
  await tap('#title-start')
  await tap('[data-stage="stage-01"]')
  await measure('brief', rows)
  await key('Escape')
  assert.equal(await page.evaluate(() => document.activeElement.dataset.stage), 'stage-01')
  await key('Enter')
  await measure('brief-keys', rows)
  await tap('#deploy')
  await frames()
  await measure('hud', ['#powers button'])
  await key('1')
  await measure('move', ['#powers button'])
  await key('Escape')
  await key('Escape')
  await tap('#brief-open')
  if (!before) {
    for (let n = 0; n < 3; n++) await pad(14)
    assert.equal(await page.evaluate(() => document.activeElement.dataset.hero), 'hero_borrik')
    await pad(0)
    assert.equal((await read()).selectedHero, 'hero_borrik')
    await key('ArrowLeft')
    await key('Enter')
    assert.equal((await read()).selectedHero, 'hero_elara')
    for (const id of heroIds) {
      await tap(choice(id), id === 'hero_elara')
      assert.match(await text('#hero-profile'), new RegExp(heroes[id].name))
      assert.equal(await page.locator(choice(id)).getAttribute('aria-pressed'), 'true')
      await measure(id, rows)
    }
    await key('Escape')
    assert.equal(await page.evaluate(() => document.activeElement.id), 'brief-open')
    await tap('#retry')
    await frames()
    assert.match(await page.locator(power('move')).getAttribute('aria-label'), /凯兰/)
    await tap('#pause')
    await tap('#brief-open')
    await tap('#deploy')
    await frames()
    await tap(power('move'))
    await measure('borrik-hud', ['#powers button'])
    assert(await page.locator(power('quake')).isVisible())
    assert.equal((await read()).selectedHero, 'hero_borrik')
    assert.deepEqual((await read()).sets.heroesClearedWith, [])
  }
  await writeFile(join(folder, `${label}.json`), JSON.stringify(report, null, 2))
  console.log(label, 'measured')
}

async function victories({ page, tap, key, pad, text, read, frames, field, shot, view, disconnect }) {
  const [kaelen, elara, borrik] = heroIds
  const trio = 'ach.prog.all_heroes'
  const cleared = []
  const buy = async (site, action) => {
    await field(sites[site])
    for (let i = 0; i < 2; i++) await tap(`[data-action="${action}"]`)
    assert(await page.locator('#ring').isHidden())
  }
  const enter = async (id) => {
    await tap(await page.locator('#title-screen').isVisible() ? '#title-briefing' : '#brief-open')
    await tap(choice(id))
    await tap('[data-difficulty=casual]')
    await tap('#deploy')
    await frames()
    assert.match(await page.locator(power('move')).getAttribute('aria-label'), new RegExp(heroes[id].name))
  }
  const reload = async (cached = false) => {
    const snapshot = () => page.evaluate((k) => [
      localStorage.getItem(k), localStorage.getItem(k + ':backup'),
    ], saveKey)
    const saved = await snapshot()
    const response = await page.reload()
    if (cached) assert(response?.fromServiceWorker())
    await frames()
    assert.deepEqual(await snapshot(), saved)
  }
  const active = () => page.locator('#powers').getAttribute('data-active')
  const timer = (id) => text(power(id) + ' i')
  const xp = async () => Number((await page.locator(power('move')).getAttribute('aria-label')).match(/经验 (\d+)/)[1])
  const opening = Math.ceil(marchTicks('imp', view) / 6)
  for (const id of [elara, borrik, kaelen]) {
    const { name, skills: [q, e] } = heroes[id]
    await enter(id)
    assert.equal(await xp(), id === borrik ? 20 : 0)
    await key('q')
    assert.match(await text('output'), /迎战后/)
    await key('Escape')
    await key('1')
    await field(onRoad(175))
    await frames(65)
    for (const [i, kind] of [[1, 'bow'], [4, 'magic'], [0, 'camp']]) await buy(i, kind)
    await launchWave(page, tap)
    await key('q')
    await key('Enter')
    assert.equal(await timer(q), '')
    assert.equal(await active(), q)
    await key('Escape')
    await frames(opening + 2)
    if (id !== kaelen) {
      await key('q')
      await field(onRoad(900))
      assert.equal(await timer(q), '')
      assert.match(await text('output'), /没有有效目标/)
      await key('Escape')
    }
    await frames(11)
    await key('e')
    assert.equal(await active(), e)
    await field(onRoad(115))
    assert.equal(await timer(e), String(powers[e].cd))
    await frames(2)
    await shot(e)
    const start = await xp()
    const gold = Number(await text('#gold'))
    await tap(power(q))
    await field(onRoad(115))
    assert.equal(await timer(q), String(powers[q].cd))
    if (id !== kaelen) {
      assert(Number(await text('#gold')) > gold)
      assert((await xp()) >= Math.min(20, start + 2))
    }
    await frames(2)
    await shot(q)
    await key('q')
    assert.match(await text('output'), /冷却/)
    await key('Escape')
    await tap('#pause')
    const frozen = await timer(e)
    await key('e')
    await frames(40)
    assert.equal(await timer(e), frozen)
    await tap('#resume')
    await key('v')
    await key('v')
    const plan = [[5, 'mortar'], [2, 'magic'], [3, 'bow'], [1, 'upgrade', 55], [1, 'upgrade', 75],
      [1, 'a', 110], [7, 'bow'], [6, 'magic']]
    for (let n = 0; n < 90 && !(await page.locator('dialog').isVisible()); n++) {
      while (plan.length) {
        const [site, kind, cost] = plan[0]
        if (Number(await text('#gold')) < (cost ?? towers[kind].cost)) break
        await buy(site, kind)
        plan.shift()
      }
      await frames(10)
    }
    assert.equal(await text('dialog h1'), '守卫成功')
    assert.equal(await text('#reward'), '★★★')
    assert.match(await text('#battle-caption'), new RegExp(name))
    assert.equal(await timer(q), '')
    assert.equal(await timer(e), '')
    cleared.push(id)
    const saved = await read()
    assert.deepEqual(saved.sets.heroesClearedWith, cleared)
    assert.equal(saved.progress[trio], cleared.length)
    assert.equal(!!saved.unlocked[trio], cleared.length === 3)
    for (const hero of heroIds) assert.equal(saved.heroXpById[hero], cleared.includes(hero) ? 20 : 0)
    assert.equal(saved.heroXp, saved.heroXpById[kaelen])
    await shot(id + '-won')
    await reload()
    assert.deepEqual(await read(), saved)
    await tap('#title-achievements')
    await tap('#hall-tabs button:last-child')
    const card = page.locator('#hall-list article').filter({ hasText: '三英聚首' })
    if (cleared.length === 3) assert.equal(await card.locator('time').count(), 1)
    else assert.equal(await card.locator('.hall-meter').textContent(), `${cleared.length} / 3`)
    await tap('#hall-close')
    assert.equal(await page.evaluate(() => document.activeElement.id), 'title-achievements')
    assert.deepEqual(await read(), saved)
    console.log(id, 'won, reloaded and isolated')
    if (id === elara) {
      await tap('#title-briefing')
      await tap(choice(borrik))
      await tap('[data-mode=iron]')
      await tap('#deploy')
      await frames()
      assert.equal(await xp(), 0)
      await tap(power('move'))
      await field(onRoad(175))
      await frames(65)
      for (const action of ['bow', 'upgrade', 'upgrade', 'b']) await buy(1, action)
      await launchWave(page, tap)
      await key('2')
      assert.match(await text('output'), /禁用/)
      await key('Escape')
      await pad(5)
      assert.equal(await active(), 'quake')
      await pad(5)
      assert.equal(await active(), 'bulwark')
      await frames(30)
      await pad(0)
      assert(Number(await timer('bulwark')) > 0)
      await key('v')
      await key('v')
      await frames(400)
      assert.equal(await text('#reward'), '钢铁徽章')
      assert.deepEqual((await read()).sets.heroesClearedWith, [elara])
      assert.equal((await read()).heroXpById[borrik], 20)
      await reload()
    }
  }
  const stamp = (await read()).unlocked[trio]
  if (!file) {
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { polling: 50 })
    await disconnect()
    await reload(true)
    assert.equal(await page.evaluate(() => navigator.onLine), false)
  }
  await enter(kaelen)
  assert.equal(await xp(), 20)
  await tap('#pause')
  await tap('#retry')
  await frames()
  assert.equal((await read()).unlocked[trio], stamp)
  assert.equal(await xp(), 20)
}

async function revival({ page, tap, key, text, frames, field, read }, id) {
  await tap('#title-briefing')
  await tap(choice(id))
  await tap('[data-difficulty=veteran]')
  await tap('#deploy')
  await frames()
  await key('1')
  await field(onRoad(175))
  await frames(65)
  if (id === 'hero_borrik') {
    for (const action of ['bow', 'upgrade', 'upgrade']) {
      await field(sites[1])
      for (let i = 0; i < 2; i++) await tap(`[data-action="${action}"]`)
    }
  }
  await launchWave(page, tap)
  const dead = () => page.locator('#powers .dead').count()
  for (let n = 0; n < 60 && !(await dead()); n++) await frames(10)
  assert.equal(await dead(), 3)
  const remaining = await text(power('move') + ' i')
  assert(Number(remaining) >= 9 && Number(remaining) <= 10)
  for (const slot of ['move', ...heroes[id].skills]) {
    assert.match(await page.locator(power(slot)).getAttribute('aria-label'), /复苏/)
    assert.equal(await text(power(slot) + ' i'), remaining)
  }
  for (const k of ['1', 'q', 'e']) {
    await key(k)
    assert.match(await text('output'), new RegExp(heroes[id].name + '正在复苏'))
    await key('Escape')
  }
  await tap('#pause')
  await frames(120)
  assert.equal(await text(power('move') + ' i'), remaining)
  await tap('#resume')
  await frames(105)
  assert.equal(await dead(), 0)
  await key('1')
  assert.equal(await page.locator('#powers').getAttribute('data-active'), 'move')
  const save = await read()
  assert.equal(save.heroXpById[id], 0)
  assert.deepEqual(save.sets.heroesClearedWith, [])
  console.log(id, 'death, pause, revive and reselect passed')
}

try {
  await mkdir(folder, { recursive: true })
  if (!process.env.EMBER_BATTLE_ONLY) for (const view of views) await run(view, layout)
  if (!before) {
    await run(views[3], victories)
    for (const id of heroIds) await run(views[3], (driver) => revival(driver, id))
  }
  console.log(JSON.stringify(issues))
  if (!before) assert.equal(issues.length, 0)
} finally {
  await browser.close()
  await server?.close()
}
