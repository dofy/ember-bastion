// After building: node scripts/small-overlays.mjs [output/small-overlays] [path/to/offline.html]
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
import { viewport } from '../src/world.ts'
import { stages } from '../src/campaign/rules.ts'
import { launchWave, peekScout } from './wave-helpers.mjs'

const folder = process.argv[2] ?? 'output/small-overlays'
const file = process.argv[3]

function controlsScript() {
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

function mockSwScript(delayed) {
  window.__swMock = { registerCalls: 0, skipWaitingCalls: 0 }
  const waitingWorker = Object.assign(new EventTarget(), {
    state: delayed ? 'installing' : 'installed',
    scriptURL: `${location.origin || 'http://127.0.0.1'}/sw.js`,
    postMessage(msg) {
      if (msg?.type === 'SKIP_WAITING') window.__swMock.skipWaitingCalls += 1
    },
  })
  const reg = {
    waiting: delayed ? null : waitingWorker,
    installing: delayed ? waitingWorker : null,
    active: { state: 'activated', postMessage() {} },
    scope: '/',
    update: async () => {},
    addEventListener() {},
    removeEventListener() {},
  }
  window.__swMock.finishInstall = () => {
    reg.installing = null
    reg.waiting = waitingWorker
    waitingWorker.state = 'installed'
    waitingWorker.dispatchEvent(new Event('statechange'))
  }
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: {
      controller: { state: 'activated', postMessage() {} },
      register: async () => {
        window.__swMock.registerCalls++
        return reg
      },
      getRegistration: async () => reg,
      addEventListener() {},
      removeEventListener() {},
    },
  })
}

async function openContext(browser, url, width, height, insets, options = {}) {
  const dpr = options.dpr ?? 2
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: dpr,
    isMobile: true,
    hasTouch: true,
    offline: !!file,
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('requestfailed', (r) => errors.push(r.url()))
  page.on('request', (r) => {
    if (file && r.url() !== url) errors.push(r.url())
  })
  const cdp = await context.newCDPSession(page)
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets })
  await page.addInitScript(controlsScript)
  if (options.mockSw) await page.addInitScript(mockSwScript, options.mockSw === 'late')
  if (options.unlockAll) {
    await page.addInitScript(() => {
      localStorage.setItem(
        'ember-bastion:campaign:v2',
        JSON.stringify({
          version: 2,
          highestUnlocked: 'stage-06',
          campaignStars: { 'stage-01': 3, 'stage-02': 3, 'stage-03': 3 },
          endlessBest: {},
        }),
      )
    })
  }
  await page.goto(url)
  return { context, page, cdp, errors }
}

async function enterStage(page, width, height, stageId) {
  const tick = (n) => page.evaluate((n) => window.tick(n), n)
  const tap = async (selector) => {
    const b = await page.locator(selector).boundingBox()
    assert(b && b.width >= 44 && b.height >= 44, `${width}x${height} ${selector} touch target < 44`)
    await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2)
  }
  await tick(2)
  await page.touchscreen.tap(width / 2, height * 0.72)
  await page.locator('#intro-splash').waitFor({ state: 'hidden', timeout: 3000 })
  await tick(2)
  for (const selector of ['#intro-skip', '#title-start', `[data-stage="${stageId}"]`, '#deploy']) {
    await tap(selector)
  }
  await tick(2)
  const field = await page.locator('main > canvas').boundingBox()
  assert(field, `${width}x${height} canvas missing`)
  return { tick, tap, field }
}

function waveControls() {
  const rect = (id) => document.getElementById(id).getBoundingClientRect()
  const clear = (id) => {
    const r = rect(id)
    const xs = [r.left + 2, r.left + r.width / 2, r.right - 2]
    const ys = [r.top + 2, r.top + r.height / 2, r.bottom - 2]
    return (
      r.width >= 44 && r.height >= 44 &&
      xs.every((x) => ys.every((y) => document.elementFromPoint(x, y)?.closest('button')?.id === id))
    )
  }
  const scout = rect('scout')
  const banner = rect('pwa-update-banner')
  return {
    scout, banner,
    wave: document.getElementById('wave').textContent,
    prompt: document.getElementById('summon').textContent,
    focus: document.activeElement.id,
    gold: Number(document.getElementById('gold').textContent),
    skipWaiting: window.__swMock.skipWaitingCalls,
    register: window.__swMock.registerCalls,
    summonClear: clear('summon'),
    bannerClear: clear('pwa-update-later') && clear('pwa-update-apply'),
    gap: scout.width && banner.width
      ? Math.max(scout.left - banner.right, banner.left - scout.right, scout.top - banner.bottom, banner.top - scout.bottom)
      : null,
  }
}

async function verifyScoutUpdates(browser, url, report) {
  const views = [
    [568, 320, { left: 24, right: 24, bottom: 12 }],
    [320, 568, { top: 20, bottom: 16 }],
    [641, 280, { left: 47, right: 47, bottom: 21 }],
    [568, 320, { left: 47, right: 47, bottom: 34 }],
    [844, 390, { left: 47, right: 47, bottom: 21 }],
    [390, 844, { top: 47, bottom: 34 }],
    [1280, 720, {}],
    [768, 1024, {}],
  ]
  for (const [width, height, insets] of views) {
    for (const order of file ? ['offline'] : ['waiting', 'late']) {
      const label = `scout-${width}x${height}-b${insets.bottom ?? 0}-${order}`
      const { context, page, cdp, errors } = await openContext(browser, url, width, height, insets, { mockSw: order })
      const { tick, tap } = await enterStage(page, width, height, 'stage-01')
      const records = {}
      const check = async (name, wave, open, expectBanner = !file && (!open || width !== 568)) => {
        const m = await page.evaluate(waveControls)
        records[name] = m
        const tag = `${label} ${name}`
        assert.equal(m.wave, `${wave} / 6`, tag)
        assert.equal(m.register, file ? 0 : 1, tag)
        assert.equal(m.skipWaiting, 0, `${tag}: wave control applied an update`)
        assert.equal(!!m.scout.width, open, tag)
        if (open) assert(m.summonClear, `${tag}: summon hit area blocked`)
        assert.equal(!!m.banner.width, expectBanner, `${tag}: update visibility`)
        if (m.banner.width) {
          assert(m.bannerClear, `${tag}: update controls unreachable`)
          if (open) assert(m.gap >= 6, `${tag}: scout/banner gap ${m.gap}`)
        }
        return m
      }
      const rotate = async (w, h, safe) => {
        await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: safe })
        await page.setViewportSize({ width: w, height: h })
        await tick(3)
      }
      const initial = await page.evaluate(waveControls)
      assert.equal(!!initial.banner.width, order === 'waiting', label)
      await peekScout(page, tap, label)
      if (order === 'late') await page.evaluate(() => window.__swMock.finishInstall())
      const ready = await check('ready', 0, true)
      assert.equal(ready.prompt, '迎战首波')
      if (!file && width === 568 && insets.bottom === 12) {
        await page.keyboard.press('Escape')
        await check('dismissed', 0, false)
        const b = await page.locator('#incoming').boundingBox()
        const hover = () => page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
        await hover()
        await check('hover', 0, true)
        await page.mouse.move(2, 2)
        await page.waitForFunction(() => document.getElementById('scout').hidden, null, { polling: 20, timeout: 1500 })
        await check('leave', 0, false)
        await hover()
        assert.equal(await page.locator('#incoming').getAttribute('data-armed'), null)
        if (order === 'waiting') {
          await tap('#incoming')
          assert.equal(await page.locator('#incoming').getAttribute('data-armed'), 'true')
        }
        await check('hoverToTouch', 0, true)
      }
      if (order === 'late' && width === 768) {
        for (let i = 0; i < 20 && !(await page.locator('#pwa-update-apply:focus').count()); i++) {
          await page.keyboard.press('Tab')
        }
        assert.equal((await check('tabToUpdate', 0, true)).focus, 'pwa-update-apply')
        await rotate(568, 320, { left: 47, right: 47, bottom: 34 })
        const small = await check('rotated', 0, true, false)
        assert.equal(small.focus, 'incoming', `${label}: hidden update retained focus`)
        await page.keyboard.press('Tab')
        assert.equal((await check('tab', 0, true, false)).focus, 'summon')
        await rotate(width, height, insets)
        assert.equal((await check('restored', 0, true)).focus, 'summon')
        await page.keyboard.press('Escape')
        assert.equal((await check('escape', 0, false)).focus, 'incoming')
        await peekScout(page, tap, label)
      }
      await tap('#summon')
      await check('launched', 1, false)
      await page.evaluate(() => {
        for (let i = 0; i < 240 && document.getElementById('incoming').hidden; i++) window.tick(1)
      })
      await peekScout(page, tap, label)
      const early = await check('early', 1, true)
      assert.match(early.prompt, /召唤 \+\d+$/)
      await tick(10)
      const changed = await check('countdown', 1, true)
      assert.notEqual(changed.prompt, early.prompt, `${label}: countdown did not change`)
      const reward = Number(changed.prompt.split('+')[1])
      assert(reward > 0, label)
      const dismissWhileOpen = order === 'late' && width === 844
      if (dismissWhileOpen) await tap('#pwa-update-later')
      if (order === 'late' && width === 1280) {
        const b = await page.locator('#summon').boundingBox()
        await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2)
      } else await tap('#summon')
      const second = await check('advanced', 2, false, !file && !dismissWhileOpen)
      assert.equal(second.gold, changed.gold + reward, `${label}: early reward`)
      if (!file && !dismissWhileOpen) {
        const apply = width === 568 && insets.bottom === 34
        if (apply) await tap('#pwa-update-apply')
        await tap('#pwa-update-later')
        assert(await page.locator('#pwa-update-banner').isHidden(), label)
        assert.equal(await page.evaluate(() => window.__swMock.skipWaitingCalls), apply ? 1 : 0, label)
      }
      report[label] = records
      assert.deepEqual(errors, [])
      await context.close()
    }
  }
}

async function verifyItem1(browser, url, report) {
  // 1a: 320x568@2 top:20 bottom:16 — stage-02 willow (near 137,467) & stage-03 elm (near 150,464)
  for (const [stageId, focusSiteId, clue] of [
    ['stage-02', 'willow', { x: 137, y: 467 }],
    ['stage-03', 'elm', { x: 150, y: 464 }],
  ]) {
    const insets = { top: 20, bottom: 16 }
    const { context, page, errors } = await openContext(browser, url, 320, 568, insets, { unlockAll: true })
    const { tick, tap, field } = await enterStage(page, 320, 568, stageId)
    const view = viewport(field.width, field.height, 2, insets)
    const focusSite = stages[stageId].field.sites.find((s) => s.id === focusSiteId)
    const p = view.screen(focusSite)
    const inc = await page.locator('#incoming').boundingBox()
    assert(inc, `320x568 ${stageId} #incoming missing`)
    const padBox = { left: p.x - 22, top: p.y - 22, right: p.x + 22, bottom: p.y + 22 }
    const overlap =
      padBox.left < inc.x + inc.width &&
      padBox.right > inc.x &&
      padBox.top < inc.y + inc.height &&
      padBox.bottom > inc.y
    assert.equal(overlap, false, `320x568 ${stageId} ${focusSiteId} 44x44 hitbox overlaps #incoming`)

    // Tap center and bottom-right 44x44 corner (closest to historical clue) -> opens ring, never launches wave
    for (const [tag, tx, ty] of [
      ['center', field.x + p.x, field.y + p.y],
      ['corner-22', field.x + p.x + 20, field.y + p.y + 20],
    ]) {
      await page.touchscreen.tap(tx, ty)
      await tick(1)
      assert.equal(await page.locator('#ring').isVisible(), true, `320x568 ${stageId} ${focusSiteId} ${tag} did not open #ring`)
      assert.equal(await page.locator('#scout').isVisible(), false, `320x568 ${stageId} ${focusSiteId} ${tag} opened #scout`)
      assert.match(await page.locator('#wave').textContent(), /^0 \/ /, `320x568 ${stageId} ${focusSiteId} ${tag} launched wave`)
      await page.touchscreen.tap(field.x + 16, field.y + 80)
      await tick(1)
    }

    // Check #scout open/close, copy, and launch
    await tap('#incoming')
    await tick(1)
    assert.equal(await page.locator('#scout').isVisible(), true, `320x568 ${stageId} #scout did not open`)
    const readyCopy = await page.locator('#summon').textContent()
    assert.equal(readyCopy.trim(), '迎战首波')
    const scoutMetrics = await page.evaluate(() => {
      const s = document.querySelector('#scout')
      const r = s.getBoundingClientRect()
      return {
        x: r.x,
        y: r.y,
        right: r.right,
        bottom: r.bottom,
        scrollX: s.scrollWidth - s.clientWidth,
        scrollY: s.scrollHeight - s.clientHeight,
      }
    })
    assert.equal(scoutMetrics.scrollX, 0)
    assert.equal(scoutMetrics.scrollY, 0)
    assert(scoutMetrics.x >= 0 && scoutMetrics.right <= 320 && scoutMetrics.y >= 20 && scoutMetrics.bottom <= 552)

    await page.touchscreen.tap(field.x + 16, field.y + 80)
    await tick(1)
    assert.equal(await page.locator('#scout').isVisible(), false)

    // Hero selectable on canvas at deployment
    const f = stages[stageId].field
    const heroPt = view.screen(f.onRoad(f.routeLength * f.startFraction))
    await page.touchscreen.tap(field.x + heroPt.x, field.y + heroPt.y - 14 * view.scale)
    await tick(1)
    assert.equal(await page.locator('#cancel').isVisible(), true, `320x568 ${stageId} hero tap did not enter move mode`)
    await tap('#cancel')
    await tick(1)

    await launchWave(page, tap, { label: `320x568 ${stageId}` })
    await tick(2)
    assert.match(await page.locator('#wave').textContent(), /^1 \/ /)

    // Check early-wave copy inside #scout if next wave marker appears
    await tick(20)
    if (await page.locator('#incoming').isVisible()) {
      await tap('#incoming')
      await tick(1)
      const earlyCopy = (await page.locator('#summon').textContent()).trim()
      assert(/召唤 \+\d+/.test(earlyCopy), `320x568 ${stageId} unexpected early copy: ${earlyCopy}`)
      await page.touchscreen.tap(field.x + 16, field.y + 80)
      await tick(1)
    }

    report[`item1_${stageId}_320x568`] = {
      site: p,
      clue,
      incoming: inc,
      scout: scoutMetrics,
      readyCopy,
    }
    assert.deepEqual(errors, [])
    await context.close()
  }

  // 1b: 568x320@2 left:24 right:24 bottom:12 — stage-02 quay (near 324,276)
  {
    const insets = { left: 24, right: 24, bottom: 12 }
    const { context, page, errors } = await openContext(browser, url, 568, 320, insets, { unlockAll: true })
    const { tick, tap, field } = await enterStage(page, 568, 320, 'stage-02')
    const view = viewport(field.width, field.height, 2, insets)
    const quay = stages['stage-02'].field.sites.find((s) => s.id === 'quay')
    const p = view.screen(quay)
    for (const [tag, tx, ty] of [
      ['center', field.x + p.x, field.y + p.y],
      ['corner-22', field.x + p.x - 20, field.y + p.y + 20],
    ]) {
      await page.touchscreen.tap(tx, ty)
      await tick(1)
      assert.equal(await page.locator('#ring').isVisible(), true, `568x320 quay ${tag} did not open #ring`)
      assert.match(await page.locator('#wave').textContent(), /^0 \/ /, `568x320 quay ${tag} launched wave`)
      await page.touchscreen.tap(field.x + 40, field.y + 80)
      await tick(1)
    }
    await launchWave(page, tap, { label: '568x320 stage-02' })
    await tick(2)
    assert.match(await page.locator('#wave').textContent(), /^1 \/ /)
    await tick(20)
    if (await page.locator('#incoming').isVisible()) {
      await tap('#incoming')
      await tick(1)
      const earlyCopy = (await page.locator('#summon').textContent()).trim()
      assert(/召唤 \+\d+/.test(earlyCopy))
      await page.touchscreen.tap(field.x + 40, field.y + 80)
      await tick(1)
    }
    report.item1_stage02_568x320 = { quay: p }
    assert.deepEqual(errors, [])
    await context.close()
  }
}

function ringGeometry() {
  const incoming = document.getElementById('incoming')
  const pill = document.getElementById('incoming-pill')
  const marker = incoming.getBoundingClientRect()
  const banner = document.getElementById('pwa-update-banner').getBoundingClientRect()
  const overlap = (box, other) =>
    box.left < other.right && box.right > other.left && box.top < other.bottom && box.bottom > other.top
  const blocked = []
  let nearest
  for (const button of document.querySelectorAll('#ring button')) {
    const action = button.dataset.action || button.className
    const r = button.getBoundingClientRect()
    const cx = r.left + r.width / 2
    const cy = r.top + r.height / 2
    const distance = Math.hypot(cx - marker.left - marker.width / 2, cy - marker.top - marker.height / 2)
    if (button.dataset.action && (!nearest || distance < nearest.distance)) {
      nearest = { action, distance, overlapsHiddenBox: overlap(r, marker) }
    }
    for (const el of [button, ...button.querySelectorAll('small')]) {
      if (banner.width && overlap(el.getBoundingClientRect(), banner)) blocked.push({ action, by: 'banner' })
    }
    for (const x of [r.left + 2, cx, r.right - 2]) {
      for (const y of [r.top + 2, cy, r.bottom - 2]) {
        const hit = document.elementFromPoint(x, y)
        if (hit?.closest('button') !== button) blocked.push({ action, x, y, hit: hit?.id || hit?.tagName })
      }
    }
  }
  return {
    nearest,
    blocked,
    camp: document.querySelector('#ring [data-action="camp"]')?.getBoundingClientRect(),
    fs: document.querySelector('#fullscreen-btn')?.getBoundingClientRect(),
    hit381_48: document.elementFromPoint(381, 48)?.closest('button')?.id ?? null,
    hidden: incoming.hidden,
    visibility: getComputedStyle(incoming).visibility,
    pill: getComputedStyle(pill).visibility,
    banner: !!banner.width,
  }
}

async function verifyEntranceRings(browser, url, report) {
  for (const [width, height, insets, stageId] of [
    [320, 568, { top: 20, bottom: 16 }, 'stage-02'],
    [568, 320, { left: 47, right: 47, bottom: 34 }, 'stage-01'],
    [641, 280, { left: 47, right: 47, bottom: 21 }, 'stage-01'],
    [844, 390, { left: 47, right: 47, bottom: 21 }, 'stage-01'],
  ]) {
    for (const waiting of file ? [false] : [false, true]) {
      const label = `ring-${width}x${height}-${waiting ? 'waiting' : 'plain'}`
      const { context, page, errors } = await openContext(browser, url, width, height, insets, {
        unlockAll: true,
        mockSw: waiting ? 'waiting' : 'late',
      })
      const { tick, tap, field } = await enterStage(page, width, height, stageId)
      const view = viewport(field.width, field.height, 2, insets)
      const marker = await page.locator('#incoming').boundingBox()
      const sites = stages[stageId].field.sites
        .map((site) => {
          const p = view.screen(site)
          const x = field.x + p.x
          const y = field.y + p.y
          const distance = Math.hypot(x - marker.x - marker.width / 2, y - marker.y - marker.height / 2)
          return { x, y, site, distance }
        })
        .sort((a, b) => a.distance - b.distance)
      const records = {}
      for (const { x, y, site } of sites.slice(0, 2)) {
        const tag = `${label} ${site.id}`
        await page.touchscreen.tap(x, y)
        await tick(2)
        assert.equal(await page.locator('#ring').getAttribute('aria-label'), `${site.name}塔位`, tag)
        const { nearest, blocked, hidden, visibility, pill, banner } = await page.evaluate(ringGeometry)
        assert.equal(visibility, 'hidden', tag)
        assert.equal(pill, 'hidden', tag)
        assert.equal(banner, waiting, tag)
        assert.deepEqual(blocked, [], tag)
        const selector = `#ring [data-action="${nearest.action}"]`
        const cost = Number(await page.locator(`${selector} small`).textContent())
        const before = await page.evaluate(waveControls)
        assert.equal(before.bannerClear, waiting, tag)
        await tap(selector)
        await tick(1)
        assert(await page.locator(`${selector}.confirm`).isVisible(), tag)
        assert.equal(await page.locator('#incoming').getAttribute('aria-expanded'), 'false', tag)
        assert.deepEqual((await page.evaluate(ringGeometry)).blocked, [], tag)
        if (waiting && site.id === 'ford') {
          await page.screenshot({ path: join(folder, `${label}-confirm.png`), animations: 'disabled' })
        }
        await tap(selector)
        await tick(1)
        const after = await page.evaluate(waveControls)
        assert.equal(after.gold, before.gold - cost, tag)
        assert.match(after.wave, /^0 \/ /, tag)
        assert.equal(after.scout.width, 0, tag)
        assert.equal(after.skipWaiting, 0, tag)
        assert.equal(!!after.banner.width, waiting, tag)
        assert.equal(after.bannerClear, waiting, tag)
        assert(await page.locator('#ring').isHidden(), tag)
        assert(await page.locator('#incoming').isVisible(), tag)
        assert(await page.locator('#incoming-pill').isVisible(), tag)
        records[site.id] = {
          nearest, blocked, hidden, visibility, pill, banner, cost,
          gold: after.gold, wave: after.wave, skipWaiting: after.skipWaiting,
        }
      }
      await peekScout(page, tap, label)
      report[label] = records
      assert.deepEqual(errors, [])
      await context.close()
    }
  }
}

async function verifyItem2(browser, url, report) {
  for (const [tag, insets] of [
    ['L47_B34', { left: 47, right: 47, bottom: 34 }],
    ['L47_B21', { left: 47, right: 47, bottom: 21 }],
  ]) {
    const { context, page, errors } = await openContext(browser, url, 568, 320, insets)
    const { tick, field } = await enterStage(page, 568, 320, 'stage-01')
    const view = viewport(field.width, field.height, 2, insets)
    const pine = stages['stage-01'].field.sites.find((s) => s.id === 'pine')
    const p = view.screen(pine)
    await page.touchscreen.tap(field.x + p.x, field.y + p.y)
    await tick(1)
    assert.equal(await page.locator('#ring').isVisible(), true, `${tag} pine did not open ring`)

    const geom = await page.evaluate(ringGeometry)
    assert.deepEqual(geom.blocked, [], `${tag} ring button blocked: ${JSON.stringify(geom.blocked)}`)
    assert.equal(geom.hit381_48, 'fullscreen-btn', `${tag} negative control (381,48) should hit #fullscreen-btn`)

    // Tap camp button -> arms confirm, never triggers fullscreen
    const campBox = await page.locator('#ring [data-action="camp"]').boundingBox()
    await page.touchscreen.tap(campBox.x + campBox.width / 2, campBox.y + campBox.height / 2)
    await tick(1)
    assert.equal(await page.evaluate(() => !!document.fullscreenElement), false, `${tag} camp tap opened fullscreen`)
    assert.equal(await page.locator('#ring [data-action="camp"]').evaluate((el) => el.classList.contains('confirm')), true)

    // Confirm build -> built camp ring also clear
    await page.touchscreen.tap(campBox.x + campBox.width / 2, campBox.y + campBox.height / 2)
    await tick(1)
    await page.touchscreen.tap(field.x + p.x, field.y + p.y)
    await tick(1)
    const { blocked: builtBlocked } = await page.evaluate(ringGeometry)
    assert.deepEqual(builtBlocked, [], `${tag} built camp ring blocked`)

    // Negative control: real tap at (381, 48) hits #fullscreen-btn
    if (await page.evaluate(() => document.fullscreenEnabled)) {
      await page.touchscreen.tap(381, 48)
      await page.waitForFunction(() => !!document.fullscreenElement, null, { polling: 40, timeout: 2000 })
      await page.touchscreen.tap(381, 48)
      await page.waitForFunction(() => !document.fullscreenElement, null, { polling: 40, timeout: 2000 })
    }

    report[`item2_${tag}`] = geom
    assert.deepEqual(errors, [])
    await context.close()
  }
}

async function verifyItem3(browser, url, report) {
  // 3a & 3b & 3c across 568x320 L24 B12, 320x568 T20 B16, 641x280 L47 B21
  for (const [label, width, height, insets] of [
    ['568x320_L24_B12', 568, 320, { left: 24, right: 24, bottom: 12 }],
    ['320x568_T20_B16', 320, 568, { top: 20, bottom: 16 }],
    ['641x280_L47_B21', 641, 280, { left: 47, right: 47, bottom: 21 }],
  ]) {
    const { context, page, errors } = await openContext(browser, url, width, height, insets, { mockSw: true })
    const { tick, tap, field } = await enterStage(page, width, height, 'stage-01')
    const view = viewport(field.width, field.height, 2, insets)

    // Root/stage boundaries & contextmenu
    const rootChecks = await page.evaluate(() => {
      const html = getComputedStyle(document.documentElement)
      const body = getComputedStyle(document.body)
      const main = getComputedStyle(document.querySelector('main'))
      const prevented = [document.documentElement, document.body, document.querySelector('main')].map((el) => {
        const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
        el.dispatchEvent(ev)
        return ev.defaultPrevented
      })
      return {
        htmlOverflow: html.overflow,
        bodyOverflow: body.overflow,
        mainOverflow: main.overflow,
        htmlTouchAction: html.touchAction,
        bodyTouchAction: body.touchAction,
        htmlUserSelect: html.userSelect || html.webkitUserSelect,
        prevented,
      }
    })
    assert.equal(rootChecks.htmlOverflow, 'hidden')
    assert.equal(rootChecks.bodyOverflow, 'hidden')
    assert.equal(rootChecks.mainOverflow, 'hidden')
    assert.equal(rootChecks.htmlTouchAction, 'none')
    assert.equal(rootChecks.bodyTouchAction, 'none')
    assert.deepEqual(rootChecks.prevented, [true, true, true])

    // Wheel scroll must not scroll document root
    await page.mouse.move(width / 2, height / 2)
    await page.mouse.wheel(0, 200)
    assert.deepEqual(await page.evaluate(() => [window.scrollX, window.scrollY]), [0, 0])

    // Isolated mock SW waiting update banner must NOT cover ford / pine in battle (skipped on file:// offline build)
    let bannerBox = null
    if (!file) {
      await page.locator('#pwa-update-banner').waitFor({ state: 'visible', timeout: 3000 })
      bannerBox = await page.locator('#pwa-update-banner').boundingBox()
      const laterBox = await page.locator('#pwa-update-later').boundingBox()
      const applyBox = await page.locator('#pwa-update-apply').boundingBox()
      assert(laterBox.width >= 44 && laterBox.height >= 44, `${label} #pwa-update-later < 44`)
      assert(applyBox.width >= 44 && applyBox.height >= 44, `${label} #pwa-update-apply < 44`)
      assert(Math.abs(laterBox.height - applyBox.height) <= 1, `${label} banner buttons height mismatch`)

      for (const siteId of ['ford', 'pine']) {
        const site = stages['stage-01'].field.sites.find((s) => s.id === siteId)
        const p = view.screen(site)
        const hit = await page.evaluate(
          ({ x, y }) => document.elementFromPoint(x, y)?.tagName,
          { x: field.x + p.x, y: field.y + p.y },
        )
        assert.equal(hit, 'CANVAS', `${label} ${siteId} center occluded by ${hit}`)
        await page.touchscreen.tap(field.x + p.x, field.y + p.y)
        await tick(1)
        assert.equal(await page.locator('#ring').isVisible(), true, `${label} ${siteId} failed to open ring with banner visible`)
        await page.touchscreen.tap(field.x + 12, field.y + 80)
        await tick(1)
      }
    }

    // Audio panel: 3 sliders >= 44 CSS px, +/-20px hit & real tap without affecting adjacent sliders
    // Tested while #pwa-update-banner is still visible to ensure #audio-panel z-index sits cleanly above it.
    await tap('#audio-toggle')
    await tick(1)
    assert.equal(await page.locator('#audio-panel').isVisible(), true)
    const sliderResults = []
    for (const ch of ['master', 'music', 'sfx']) {
      const locator = page.locator(`.audio-range[data-volume="${ch}"]`)
      await locator.scrollIntoViewIfNeeded()
      const info = await page.evaluate((channel) => {
        const el = document.querySelector(`.audio-range[data-volume="${channel}"]`)
        const r = el.getBoundingClientRect()
        const cx = r.left + r.width * 0.35
        const cy = r.top + r.height / 2
        const hits = [-20, 0, 20].map((dy) => document.elementFromPoint(cx, cy + dy) === el)
        const allVals = Object.fromEntries(
          [...document.querySelectorAll('.audio-range')].map((x) => [x.dataset.volume, x.value]),
        )
        return { height: r.height, x: cx, y: cy, hits, allVals }
      }, ch)
      assert(info.height >= 44, `${label} ${ch} slider height ${info.height} < 44`)
      assert.deepEqual(info.hits, [true, true, true], `${label} ${ch} +/-20px miss: ${info.hits}`)

      const beforeAdj = { ...info.allVals }
      await page.touchscreen.tap(info.x, info.y + 20)
      await tick(1)
      const afterPlus20 = await page.evaluate(() =>
        Object.fromEntries([...document.querySelectorAll('.audio-range')].map((x) => [x.dataset.volume, x.value])),
      )
      assert.notEqual(afterPlus20[ch], beforeAdj[ch], `${label} ${ch} +20px tap did not change value`)
      for (const other of ['master', 'music', 'sfx'].filter((o) => o !== ch)) {
        assert.equal(afterPlus20[other], beforeAdj[other], `${label} ${ch} +20px tap affected ${other}`)
      }
      await page.touchscreen.tap(info.x + 28, info.y - 20)
      await tick(1)
      const afterMinus20 = await page.evaluate(() =>
        Object.fromEntries([...document.querySelectorAll('.audio-range')].map((x) => [x.dataset.volume, x.value])),
      )
      assert.notEqual(afterMinus20[ch], afterPlus20[ch], `${label} ${ch} -20px tap did not change value`)
      sliderResults.push({ ch, height: info.height, hits: info.hits })
    }

    // Inner scrollable containers still scroll on ultra-short 641x280
    if (width === 641) {
      const panelScroll = await page.evaluate(() => {
        const panel = document.querySelector('#audio-panel')
        panel.scrollTop = 40
        return { scrollHeight: panel.scrollHeight, clientHeight: panel.clientHeight, scrollTop: panel.scrollTop }
      })
      assert(panelScroll.scrollHeight > panelScroll.clientHeight && panelScroll.scrollTop > 0, 'audio panel scroll broken')
    }

    await tap('#audio-toggle')

    // Apply button works via mock SW without triggering real reload, then Later hides banner
    if (!file) {
      await tap('#pwa-update-apply')
      await tick(1)
      assert.equal(await page.evaluate(() => window.__swMock.skipWaitingCalls), 1)
      await tap('#pwa-update-later')
      await tick(1)
      assert.equal(await page.locator('#pwa-update-banner').isVisible(), false)
    }
    report[`item3_${label}`] = { rootChecks, bannerBox, sliderResults }
    assert.deepEqual(errors, [])
    await context.close()
  }

  // Verify scrollable #hall-list and #fullscreen-tip .pwa-tip-card on 641x280
  {
    const insets = { left: 47, right: 47, bottom: 21 }
    const { context, page, errors } = await openContext(browser, url, 641, 280, insets)
    const tick = (n) => page.evaluate((n) => window.tick(n), n)
    const tap = async (selector) => {
      const b = await page.locator(selector).boundingBox()
      await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2)
    }
    await tick(2)
    await page.touchscreen.tap(320, 200)
    await page.locator('#intro-splash').waitFor({ state: 'hidden', timeout: 3000 })
    await tick(2)
    await tap('#intro-skip')
    await tap('#title-start')
    await tap('#achievements-open')
    await tick(1)
    const hallScroll = await page.evaluate(() => {
      const list = document.querySelector('#hall-list')
      list.scrollTop = 40
      return { sh: list.scrollHeight, ch: list.clientHeight, st: list.scrollTop }
    })
    assert(hallScroll.sh > hallScroll.ch && hallScroll.st > 0, '#hall-list failed to scroll')
    await tap('#hall-close')

    // Enter battle, force fallback fullscreen tip, verify tip card scroll
    await tap('[data-stage="stage-01"]')
    await tap('#deploy')
    await tick(2)
    await page.evaluate(() => {
      for (const k of ['fullscreenEnabled', 'webkitFullscreenEnabled'])
        Object.defineProperty(document, k, { value: false, configurable: true })
    })
    await tap('#fullscreen-btn')
    await page.locator('#fullscreen-tip-close').waitFor({ state: 'visible', timeout: 2000 })
    const tipScroll = await page.evaluate(() => {
      const card = document.querySelector('#fullscreen-tip .pwa-tip-card')
      card.scrollTop = 30
      return { sh: card.scrollHeight, ch: card.clientHeight, st: card.scrollTop }
    })
    assert(tipScroll.sh > tipScroll.ch && tipScroll.st > 0, 'fullscreen tip card failed to scroll')
    report.item3_scrollables_641x280 = { hallScroll, tipScroll }
    assert.deepEqual(errors, [])
    await context.close()
  }
}

async function verifyItem4(browser, url, report) {
  const ultraViews = [
    [641, 280, { left: 47, right: 47, bottom: 21 }],
    [640, 280, { left: 47, right: 47, bottom: 21 }],
    [568, 280, { left: 24, right: 24, bottom: 12 }],
    [641, 320, { left: 47, right: 47, bottom: 21 }],
    [568, 320, { left: 24, right: 24, bottom: 12 }],
  ]
  for (const [width, height, insets] of ultraViews) {
    const label = `${width}x${height}`
    const { context, page, errors } = await openContext(browser, url, width, height, insets)
    const { tick, tap } = await enterStage(page, width, height, 'stage-01')
    await launchWave(page, tap, { label })
    await tick(8)
    await tap('#pause')

    const modes = {}
    for (const mode of ['touch', 'keys', 'gamepad']) {
      if (mode === 'keys') {
        await page.keyboard.press('Shift+Tab')
        await page.keyboard.press('Tab')
      } else if (mode === 'gamepad') {
        await page.evaluate(() => window.press(14))
        await page.evaluate(() => window.press(15))
      }
      const m = await page.evaluate(() => {
        const dialog = document.querySelector('#battle-dialog')
        const dr = dialog.getBoundingClientRect()
        const hints = document.querySelector('#input-hints').getBoundingClientRect()
        const btns = [...dialog.querySelectorAll('.dialog-actions button')]
          .filter((el) => el.getClientRects().length)
          .map((b) => {
            const r = b.getBoundingClientRect()
            return { id: b.id, x: r.x, y: r.y, w: r.width, h: r.height, bottom: r.bottom, midY: r.y + r.height / 2 }
          })
        const rows = new Map()
        for (const b of btns) {
          const k = Math.round(b.y)
          rows.set(k, [...(rows.get(k) ?? []), b])
        }
        let maxRowDiff = 0
        for (const list of rows.values()) {
          if (list.length < 2) continue
          for (const key of ['h', 'y', 'bottom', 'midY']) {
            const vals = list.map((x) => x[key])
            maxRowDiff = Math.max(maxRowDiff, Math.max(...vals) - Math.min(...vals))
          }
        }
        return {
          mode: document.querySelector('main').dataset.input,
          focus: document.activeElement.id,
          dialog: { y: dr.y, bottom: dr.bottom, h: dr.height },
          hints: { y: hints.y, bottom: hints.bottom, h: hints.height },
          scroll: [dialog.scrollWidth - dialog.clientWidth, dialog.scrollHeight - dialog.clientHeight],
          minBtnH: Math.min(...btns.map((b) => b.h)),
          maxRowDiff,
        }
      })
      assert.equal(m.mode, mode)
      assert.deepEqual(m.scroll, [0, 0], `${label} ${mode} dialog overflow`)
      assert(m.dialog.y >= (insets.top ?? 0), `${label} ${mode} top clipped: ${m.dialog.y}`)
      if (m.hints.h > 0) {
        assert(m.hints.y >= m.dialog.bottom, `${label} ${mode} hints overlap`)
        assert(m.hints.bottom <= height - (insets.bottom ?? 0), `${label} ${mode} hints bottom clipped`)
      } else {
        assert(m.dialog.bottom <= height - (insets.bottom ?? 0), `${label} ${mode} dialog bottom clipped`)
      }
      assert(m.minBtnH >= 44, `${label} ${mode} min button height ${m.minBtnH} < 44`)
      assert(m.maxRowDiff <= 1, `${label} ${mode} row alignment diff ${m.maxRowDiff} > 1`)
      modes[mode] = m
    }
    report[`item4_${label}`] = modes
    assert.deepEqual(errors, [])
    await context.close()
  }
}

await mkdir(folder, { recursive: true })
const browser = await chromium.launch({ headless: true, args: ['--mute-audio'] })
const server = file ? null : await preview({ preview: { host: '127.0.0.1', port: 0, open: false } })
const report = {}
try {
  const url = file ? pathToFileURL(file).href : server.resolvedUrls.local[0]
  await verifyEntranceRings(browser, url, report)
  await verifyScoutUpdates(browser, url, report)
  await verifyItem1(browser, url, report)
  await verifyItem2(browser, url, report)
  await verifyItem3(browser, url, report)
  await verifyItem4(browser, url, report)
  await writeFile(join(folder, 'report.json'), JSON.stringify(report, null, 2))
  console.log('small-overlays verified:', Object.keys(report).length, 'suites')
} finally {
  await browser.close()
  await server?.close()
}
