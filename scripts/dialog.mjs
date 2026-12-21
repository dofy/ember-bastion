// After building: node scripts/dialog.mjs output/dialog [path/to/offline.html]
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
import { viewport } from '../src/world.ts'
import { stages } from '../src/campaign/rules.ts'
import { price, purchases } from '../test/greenvale-plans.ts'
import { purchases as frostPurchases } from '../test/frost-plans.ts'
import { launchWave } from './wave-helpers.mjs'

const folder = process.argv[2] ?? 'output/dialog'
const file = process.argv[3]
const views = [
  [320, 568, { top: 20, bottom: 16 }],
  [568, 320, { left: 24, right: 24, bottom: 12 }],
  [641, 280, { left: 47, right: 47, bottom: 21 }],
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

function actions(state, width) {
  const ids = state === 'pause' ? ['resume', 'retry', 'pause-speed'] : ['retry']
  ids.push('brief-open', 'return-title')
  if (state === 'won') ids.unshift('map-open')
  else ids.push('map-open')
  if (width <= 360) ids.push('dialog-fullscreen-btn')
  return ids
}

function verify(snapshot, state, width, height, insets) {
  const { buttons, grid, summary, dialog, hints, scroll, mode } = snapshot
  const label = `${width}x${height} ${state} ${mode}`
  const ids = actions(state, width)
  assert.equal(snapshot.focus, ids[0], `${label} initial focus`)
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
  const ultraShort = height <= 305
  const gap = ultraShort ? 6 : 10
  const minBtnH = ultraShort ? 44 : 46
  const column = (grid.width - gap) / 2
  const rows = new Map()
  for (const [i, b] of buttons.entries()) {
    const full = i === 0 || (i === ids.length - 1 && i % 2 === 1)
    const row = Math.ceil(i / 2)
    const x = grid.x + (i > 0 && i % 2 === 0 ? column + gap : 0)
    const y = grid.y + row * (buttons[0].height + gap)
    assert(Math.abs(b.x - x) < 0.25 && Math.abs(b.y - y) < 0.25, `${label} ${b.id} position`)
    assert(Math.abs(b.width - (full ? grid.width : column)) < 0.1, `${label} ${b.id} width`)
    assert(b.width >= 44 && b.height >= minBtnH && b.margin === '0px' && b.clear && b.fits, `${label} ${b.id}`)
    const list = rows.get(row) ?? []
    list.push(b)
    rows.set(row, list)
  }
  for (const [row, list] of rows) {
    if (list.length < 2) continue
    const hs = list.map((b) => b.height)
    const tops = list.map((b) => b.y)
    const bots = list.map((b) => b.y + b.height)
    const mids = list.map((b) => b.y + b.height / 2)
    assert(Math.max(...hs) - Math.min(...hs) <= 1, `${label} row ${row} height diff`)
    assert(Math.max(...tops) - Math.min(...tops) <= 1, `${label} row ${row} top diff`)
    assert(Math.max(...bots) - Math.min(...bots) <= 1, `${label} row ${row} bottom diff`)
    assert(Math.max(...mids) - Math.min(...mids) <= 1, `${label} row ${row} centerY diff`)
  }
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
  const capture = (name) =>
    page.screenshot({ path: join(folder, `${label}-${name}.png`), animations: 'disabled' })
  const victoryMap = async (mode, chapter, stage) => {
    assert.equal(await focus(), 'map-open', `${label} victory ${mode}`)
    if (mode === 'touch') await tap('#map-open')
    else if (mode === 'keys') await page.keyboard.press('Enter')
    else await press(0)
    await tick(2)
    assert(await visible('#atlas'))
    assert(!(await visible('#briefing')))
    assert.equal(await text('#chapter-title'), chapter)
    assert(await visible(`#chart [data-stage="${stage}"]:enabled:focus`), `${label} ${mode} ${stage}`)
    await capture(`map-${stage}-${mode}`)
    if (mode === 'touch') await tap('#map-back')
    else if (mode === 'keys') await page.keyboard.press('Escape')
    else await press(1)
    assert.equal(await focus(), 'map-open')
    assert.equal(await text('dialog h1'), '守卫成功')
  }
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
      const key = `${state}-${mode}`
      if (mode !== 'touch') {
        const ids = actions(state, width)
        if (mode === 'keys') await page.keyboard.press('Shift+Tab')
        else await press(14)
        assert.equal(await focus(), ids.at(-1), key)
        for (const id of [...ids, ids[0]]) {
          if (mode === 'keys') await page.keyboard.press('Tab')
          else await press(15)
          assert.equal(await focus(), id, `${label} ${key}`)
        }
      }
      const snapshot = await page.evaluate(measure)
      records[key] = snapshot
      assert.equal(snapshot.mode, mode, key)
      verify(snapshot, state, width, height, insets)
      await capture(key)
      if (state === 'won') await victoryMap(mode, '翠谷古道', 'stage-02')
    }
    if (width === 320 || width === 390) {
      await rotate(state, views.find(([w]) => w === height))
      await rotate(state, [width, height, insets])
    }
    for (const [open, panel, back] of [
      ['brief-open', 'briefing', 'brief-back'],
      ['map-open', 'atlas', 'map-back'],
    ]) {
      if (state === 'won' && open === 'map-open') continue
      await tap(`#${open}`)
      assert(await visible(`#${panel}`))
      if (panel === 'atlas') assert(await visible('#chart [data-stage="stage-01"]:enabled:focus'))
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
  await launchWave(page, tap, { label })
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
  const view = viewport(field.width, field.height, dpr, insets)
  const defend = async (stage, plan) => {
    for (let t = 0; t < 240 && !(await visible('dialog')); t += 3) {
      while (plan.length && Number(await text('#gold')) >= plan[0].cost) {
        const { index, action } = plan.shift()
        const p = view.screen(stages[stage].field.sites[index])
        await page.touchscreen.tap(field.x + p.x, field.y + p.y)
        await tap(`[data-action="${action}"]`)
        await tap(`[data-action="${action}"]`)
      }
      if (await visible('#incoming') && (stage !== 'stage-01' || t === 0))
        await launchWave(page, tap, { label: `${label} ${stage}` })
      await tick(10)
    }
    assert.equal(await text('dialog h1'), '守卫成功', stage)
  }
  await defend('stage-01', price([
    [1, 'bow'], [4, 'magic'], [0, 'camp'], [5, 'mortar'],
    [2, 'magic'], [3, 'bow'], [7, 'bow'], [6, 'magic'],
  ]))
  await check('won', '守卫成功')
  if (width === 1280) {
    for (const stage of ['stage-02', 'stage-03', 'stage-04', 'stage-05', 'stage-06']) {
      await tap('#map-open')
      assert(await visible(`#chart [data-stage="${stage}"]:enabled:focus`))
      await tap(`[data-stage="${stage}"]`)
      await tap('#deploy')
      await tick(2)
      const plan = stage === 'stage-02' || stage === 'stage-03' ? purchases : frostPurchases
      await defend(stage, plan(stage, 'campaign'))
      assert.equal(await focus(), 'map-open')
      if (stage === 'stage-03' || stage === 'stage-06') {
        await capture(`${stage}-won`)
        const target = stage === 'stage-03' ? 'stage-04' : 'stage-07'
        const chapter = stage === 'stage-03' ? '霜脊隘口' : '幽影林海'
        for (const mode of ['touch', 'keys', 'gamepad']) await victoryMap(mode, chapter, target)
      }
    }
  }
  const won = await save()
  assert(JSON.parse(won).campaignStars['stage-01'] > 0)
  if (width === 1280) {
    await press(15)
    assert.equal(await focus(), 'retry')
    await press(0)
  } else if (width === 390) {
    await page.keyboard.press('ArrowLeft')
    assert.equal(await focus(), 'retry')
    await page.keyboard.press('Enter')
  } else {
    await tap('#retry')
  }
  assert.equal(await text('#wave'), width === 1280 ? '0 / 9' : '0 / 6')
  await tap('#pause')
  assert.equal(await focus(), 'resume')
  assert.deepEqual((await page.evaluate(measure)).buttons.map((b) => b.id), actions('pause', width))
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
