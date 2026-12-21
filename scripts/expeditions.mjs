import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
import { reconcile } from '../src/achievements/engine.ts'
import { landmarks } from '../src/campaign/discoveries.ts'
import { localFinds } from '../src/campaign/gates.ts'
import { chapterOf, playableStages, secrets, storyIds } from '../src/campaign/rules.ts'
import { saveKey } from '../src/save/campaign.ts'
import { fresh, mainEggIds, secretUnlocks } from '../src/save/schema.ts'
import { viewport } from '../src/world.ts'
import { purchases } from '../test/expedition-plans.ts'
import { launchWave } from './wave-helpers.mjs'

const file = process.argv[2]
const fixtures = process.argv[3]
assert(file, 'Usage: node scripts/expeditions.mjs <offline.html> [isolated-fixtures]')
const sha = execFileSync('git', ['rev-parse', '--short=7', 'HEAD'], { encoding: 'utf8' }).trim()
const notch = { left: 47, right: 47, bottom: 21 }
const views = [
  [390, 844, 2, { top: 47, bottom: 34 }],
  [844, 390, 2, notch],
  [768, 1024, 2, { top: 24, bottom: 34 }],
  [1280, 720, 1, {}],
  [1280, 720, 2, {}],
]
const small = [
  [390, 460, 2, { top: 47, bottom: 34 }],
  [390, 540, 2, { top: 59, bottom: 34 }],
  [844, 320, 2, { left: 59, right: 59, bottom: 21 }],
  [320, 568, 2, { top: 44, bottom: 34 }],
  [568, 320, 2, notch],
  [641, 280, 2, notch],
  [568, 280, 2, notch],
  [390, 664, 2, { top: 59, bottom: 34 }],
]
const stars = Object.fromEntries(storyIds.map((id) => [id, 3]))
const all = [...mainEggIds]
const prepared = () => {
  const save = { ...fresh(), campaignStars: stars, easterEggsFound: all }
  reconcile(save)
  return save
}

function install({ raw, backup, key }) {
  if (!sessionStorage.getItem('seeded')) {
    sessionStorage.setItem('seeded', '1')
    localStorage.setItem('ember-bastion:intro-seen:v1', '1')
    localStorage.setItem(key, raw)
    if (backup) localStorage.setItem(key + ':backup', backup)
  }
  window.writes = 0
  const write = Storage.prototype.setItem
  Storage.prototype.setItem = function (k, v) {
    if (k.startsWith(key)) window.writes++
    write.call(this, k, v)
  }
  const queue = new Map()
  let id = 0, clock = 0
  window.requestAnimationFrame = (cb) => {
    queue.set(++id, cb)
    return id
  }
  window.cancelAnimationFrame = (i) => queue.delete(i)
  window.advance = (n) => {
    for (let i = 0; i < n; i++) {
      clock += 100
      const callbacks = [...queue.values()]
      queue.clear()
      for (const callback of callbacks) callback(clock)
    }
  }
  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }))
  const pad = { buttons, axes: [0, 0, 0, 0], index: 0, mapping: 'standard', connected: true }
  Object.defineProperty(navigator, 'getGamepads', { value: () => [pad] })
  window.press = (i) => {
    for (const pressed of [true, false]) {
      buttons[i] = { pressed, value: Number(pressed) }
      window.advance(2)
    }
  }
}

// Return only anonymous dimensions. A failed check must not print a save or a clue.
function geometry({ insets, selector, row }) {
  const rects = [...document.querySelectorAll(selector)].map((el) => {
    const b = el.getBoundingClientRect()
    if (!b.width || !b.height) return null
    const bounds = [b]
    if (el.dataset.stage) for (const child of el.children) {
      const r = child.getBoundingClientRect()
      if (r.width && r.height) bounds.push(r)
    }
    return {
      left: Math.min(...bounds.map((r) => r.left)),
      right: Math.max(...bounds.map((r) => r.right)),
      top: Math.min(...bounds.map((r) => r.top)),
      bottom: Math.max(...bounds.map((r) => r.bottom)),
      width: b.width, height: b.height, center: (b.top + b.bottom) / 2,
      button: el.tagName === 'BUTTON',
    }
  }).filter(Boolean)
  const issues = []
  for (const [i, r] of rects.entries()) {
    if (r.button && Math.min(r.width, r.height) < 44) issues.push(`target ${i}`)
    if (r.top < (insets.top ?? 0) - 0.5 || r.bottom > innerHeight - (insets.bottom ?? 0) + 0.5 ||
        r.left < (insets.left ?? 0) - 0.5 || r.right > innerWidth - (insets.right ?? 0) + 0.5)
      issues.push(`safe ${i}`)
    for (const [j, other] of rects.slice(0, i).entries()) {
      if (r.left < other.right && r.right > other.left && r.top < other.bottom && r.bottom > other.top)
        issues.push(`collision ${j}/${i}`)
      const aligned = row === true || (row === 'grid' && r.top < other.bottom && other.top < r.bottom)
      if (aligned && ['height', 'top', 'bottom', 'center'].some((key) => Math.abs(r[key] - other[key]) > 1))
        issues.push(`row ${j}/${i}`)
    }
  }
  return { count: rects.length, issues }
}

const server = await preview({ preview: { host: '127.0.0.1', port: 0, open: false } })
const browser = await chromium.launch({ headless: true, args: ['--mute-audio'] })
const totals = { victories: 0, purchases: 0, gates: 0, layouts: 0, sites: 0, reloads: 0, fixtures: 0 }

async function run(offline, size, seed, task, backup) {
  const [width, height, deviceScaleFactor, insets] = size
  const label = `${offline ? 'offline' : 'http'} ${width}x${height}@${deviceScaleFactor}`
  const context = await browser.newContext({
    viewport: { width, height }, deviceScaleFactor, hasTouch: true, isMobile: width < 1200,
    offline, reducedMotion: deviceScaleFactor === 1 ? 'no-preference' : 'reduce', serviceWorkers: 'block',
  })
  try {
    const page = await context.newPage()
    page.setDefaultTimeout(3500)
    let errors = 0
    page.on('pageerror', () => errors++)
    page.on('console', (m) => { if (m.type() === 'error') errors++ })
    const cdp = await context.newCDPSession(page)
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets })
    if (offline) {
      await cdp.send('Network.enable')
      await cdp.send('Network.emulateNetworkConditions', {
        offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0,
      })
      page.on('request', (r) => { if (/^https?:/.test(r.url())) errors++ })
    }
    const raw = typeof seed === 'string' ? seed : JSON.stringify(seed)
    await page.addInitScript(install, { raw, backup, key: saveKey })
    const frames = (n = 2) => page.evaluate((count) => window.advance(count), n)
    const read = () => page.evaluate((key) => JSON.parse(localStorage.getItem(key)), saveKey)
    const writes = () => page.evaluate(() => window.writes)
    const text = (sel) => page.locator(sel).textContent()
    const visible = (sel) => page.locator(sel).isVisible()
    const pad = (i) => page.evaluate((index) => window.press(index), i)
    const touch = (p) => page.touchscreen.tap(p.x, p.y)
    const tap = async (sel) => {
      const b = await page.locator(sel).boundingBox()
      assert(b && Math.min(b.width, b.height) >= 44, `${label} inactive control`)
      await touch({ x: b.x + b.width / 2, y: b.y + b.height / 2 })
    }
    const check = async (selector, row = false, n = 1) => {
      const result = await page.evaluate(geometry, { insets, selector, row })
      assert(result.count >= n, `${label} missing group`)
      assert.deepEqual(result.issues, [], `${label} ${selector}`)
      totals.layouts++
    }
    const reload = async () => {
      const before = await read()
      await page.reload()
      await frames(4)
      assert.equal(await page.evaluate(() => navigator.onLine), !offline)
      assert.equal(await writes(), 0)
      assert(JSON.stringify(before) === JSON.stringify(await read()))
      assert(!await visible('#achievement-toast'))
      totals.reloads++
    }
    await page.goto(offline ? pathToFileURL(file).href : server.resolvedUrls.local[0])
    await frames(4)
    assert.equal(await page.evaluate(() => navigator.onLine), !offline)
    assert((await text('#title-footer')).includes(`v0.5.0 · ${sha}`))
    const view = viewport(width, height, deviceScaleFactor, insets)
    await task({ page, cdp, label, view, read, writes, reload, pad, tap, touch, text, visible, check, frames })
    assert.equal(errors, 0, label)
  } finally {
    await context.close()
  }
}

const flag = (id) => `#chart [data-stage="${id}"]`
const atlas = '#atlas-header button, #chapter-title, #tally, #chart button, .atlas-footer-btn, #input-hints'
async function controls({ page, cdp, pad, tap, touch, check, frames, visible, text, view }) {
  const focus = () => page.evaluate(() => document.activeElement.dataset.stage)
  const mode = () => page.locator('main').getAttribute('data-input')
  const map = async () => {
    await frames()
    await check('#chapter-title, .chapter-turn', true, 2)
    await check('.atlas-footer-btn', true, 4)
    await check(atlas, false, 11)
    assert.equal(await text('#tally'), '★ 9 / 9')
    assert.equal(await page.locator('#chart button').count(), 4)
  }
  await tap('#title-start')
  assert.equal(await mode(), 'touch')
  await map()
  await pad(5)
  assert.equal(await focus(), 'stage-04')
  assert.equal(await mode(), 'gamepad')
  await map()
  await pad(4)
  assert.equal(await focus(), 'stage-01')
  await map()
  for (const stage of [...secrets].reverse()) {
    if (chapterOf(stage)) await page.keyboard.press('e')
    await page.keyboard.press('ArrowLeft')
    assert.equal(await mode(), 'keys')
    assert.equal(await focus(), stage)
    assert(await visible('#input-hints'))
    await map()
    await page.keyboard.press('Enter')
    await frames()
    assert(await visible('#briefing'))
    await check('#briefing button, #input-hints', false, 6)
    await check('#difficulty button', true, 3)
    await check('#briefing .actions button', true, 2)
    await page.keyboard.press('Escape')
    assert.equal(await focus(), stage)
    await pad(0)
    await check('#briefing button, #input-hints', false, 6)
    await pad(1)
    assert.equal(await focus(), stage)
    await page.mouse.click(2, 2)
    assert.equal(await mode(), 'mouse')
    await map()
    const x = Math.round(view.width * 0.5), y = Math.round(view.height * 0.46)
    const initial = await page.locator('#chart').boundingBox()
    for (const [type, d] of [['touchStart', 24], ['touchMove', 48], ['touchMove', 64], ['touchEnd', 0]])
      await cdp.send('Input.dispatchTouchEvent', {
        type, touchPoints: d ? [{ x: x - d, y, id: 1 }, { x: x + d, y, id: 2 }] : [],
      })
    await map()
    const scaled = await page.locator('#chart').boundingBox()
    assert(scaled.width >= initial.width && scaled.width <= initial.width * 2)
    if (view.width >= 1200) assert(scaled.width > initial.width)
    for (const sign of [1, -1]) {
      for (const [type, d] of [['touchStart', 0], ['touchMove', 55], ['touchMove', 90], ['touchEnd', 0]])
        await cdp.send('Input.dispatchTouchEvent', {
          type, touchPoints: type === 'touchEnd' ? [] : [{ x: x + d * sign, y: y + sign * d }],
        })
      await map()
    }
    await tap(flag(stage))
    await check('#briefing button', false, 6)
    await tap('#deploy')
    await frames()
    for (const site of playableStages[stage].field.sites) {
      await touch(view.screen(site))
      assert(await page.locator('#ring').getAttribute('aria-label') === site.name + '塔位')
      assert(await visible('#ring'))
      await tap('#ring .close')
      totals.sites++
    }
    await tap('#audio-toggle')
    assert(await visible('#audio-panel'))
    await check('#audio-toggle, #audio-panel', false, 2)
    await page.keyboard.press('Escape')
    assert(!await visible('#audio-panel'))
    await tap('#pause')
    await check('.dialog-actions button', 'grid', 5)
    await tap('#brief-open')
    await tap('#brief-back')
    assert(await visible('#resume'))
    await tap('#retry')
    await frames()
    await tap('#pause')
    await tap('#map-open')
    assert.equal(await focus(), stage)
    await map()
  }
}

async function campaign({ page, label, tap, touch, read, writes, visible, frames, reload, text, view, check }) {
  assert.equal(await writes(), 0)
  await tap('#title-start')
  const funds = async () => Number(await text('#gold'))
  for (const stage of [...secrets].reverse()) {
    const { field } = playableStages[stage]
    if (chapterOf(stage)) await tap('#chapter-next')
    const buy = async (index, action) => {
      const before = await funds()
      await touch(view.screen(field.sites[index]))
      const control = `#ring [data-action="${action}"]`
      await tap(control)
      assert.equal(await funds(), before)
      await tap(control)
      assert(!await visible('#ring'))
      totals.purchases++
    }
    const completed = []
    for (const difficulty of ['normal', 'casual', 'veteran']) {
      const before = await read()
      assert.equal(await page.locator(flag(stage) + ' :is(span,.heroic,.iron)').count(), 0)
      await tap(flag(stage))
      assert(!await visible('#stars'))
      assert.equal(await page.locator('#briefing [data-mode]:visible').count(), 1)
      assert.equal(await page.locator('#briefing [data-difficulty].cleared').count(), completed.length)
      assert(!/星|徽章|挑战/.test(await text('#objective') + await text('#mode-hint')))
      await tap(`[data-difficulty="${difficulty}"]`)
      await tap('#deploy')
      await frames()
      assert.equal(await text('#lives'), '20')
      if (!completed.length) {
        const [{ screen }] = landmarks(view, field.theme)
        const count = stage === secrets[0] ? 6 : 5
        for (let n = 1; n < count; n++) await touch(screen)
        assert(!(await read()).easterEggsFound.includes(localFinds[stage]))
        await touch(screen)
        assert((await read()).easterEggsFound.includes(localFinds[stage]))
        assert(await visible('#whisper'))
        await tap('#pause')
        await tap('#retry')
        await frames()
        assert((await read()).easterEggsFound.includes(localFinds[stage]))
        await buy(0, 'bow')
        await buy(0, 'upgrade')
        await buy(0, 'sell')
        for (const power of ['move', 'rain', 'aid']) {
          await tap(`[data-power="${power}"]`)
          await tap('#cancel')
          assert(!await visible('#cancel'))
        }
        await tap('#pause')
        if (await text('#speed') === '1×') {
          await tap('#pause-speed')
          await tap('#pause-speed')
        }
        await tap('#retry')
        await frames()
      }
      assert.equal(await text('#speed'), '3×')
      const plan = purchases(stage)
      for (let n = 0; n < 120 && !await visible('dialog'); n++) {
        while (plan.length && await funds() >= plan[0].cost) {
          const { index, action, cost } = plan.shift()
          const gold = await funds()
          await buy(index, action)
          assert.equal(await funds(), gold - cost)
        }
        if (await visible('#incoming')) await launchWave(page, tap, { label })
        await frames(10)
      }
      assert.equal(await text('dialog h1'), '守卫成功', label)
      assert.equal(await text('#reward'), '战役通关')
      await check('.dialog-actions button', 'grid', 4)
      completed.push(difficulty)
      const after = await read()
      assert.deepEqual(after.clears[stage], { campaign: completed })
      assert.equal(after.secretStages.cleared.filter((id) => id === stage).length, 1)
      for (const key of ['campaignStars', 'challengeBadges', 'talents', 'talentRevision'])
        assert.deepEqual(after[key], before[key])
      for (const [key, time] of Object.entries(before.unlocked)) assert.equal(after.unlocked[key], time)
      assert(!after.unlocked['ach.challenge.perfect_stage'])
      assert.equal(after.sets.veteranStagesCleared.length, 0)
      await tap('#map-open')
      assert(await page.evaluate((id) => document.activeElement.dataset.stage === id, stage))
      assert(await visible(flag(stage) + '.cleared'))
      totals.victories++
    }
  }
  const after = await read()
  assert.equal(after.easterEggsFound.length, 28)
  for (const id of ['ach.egg.all', 'ach.egg.secret_stages', 'ach.challenge.veteran_one']) assert(after.unlocked[id])
  await reload()
  console.log(label, 'touch 6/6')
}

async function live(offline) {
  const finds = all.filter((id) => id !== 'egg.s01.waterfall_vault').slice(0, 9)
  assert(finds.includes('egg.s05.moon_door'))
  const sample = { ...fresh(), easterEggsFound: finds }
  reconcile(sample)
  await run(offline, views[1], sample, async ({ page, view, read, frames, reload, visible, tap, touch, text }) => {
    await tap('#title-start')
    assert(!await visible('#chapter-next'))
    assert.equal(await page.locator('#chart button').count(), 3)
    await tap(flag(storyIds[0]))
    await tap('#deploy')
    await frames()
    const target = landmarks(view, playableStages[storyIds[0]].field.theme).find((s) => s.key === 'waterfall')
    for (let i = 0; i < 5; i++) await touch(target.screen)
    assert.equal((await read()).secretStages.unlocked.length, 0)
    await touch(target.screen)
    assert.equal((await read()).secretStages.unlocked.length, 2)
    await tap('#pause')
    await tap('#map-open')
    assert.equal(await page.locator('#chart .revealed').count(), 1)
    await tap('#chapter-next')
    assert.equal(await page.locator('#chart .revealed').count(), 1)
    assert(await visible(flag(secrets[0])))
    await tap(flag(secrets[0]))
    await tap('#deploy')
    await frames()
    assert(!await visible('dialog'))
    await reload()
    await tap('#title-start')
    assert.equal(await page.locator('#chart .revealed').count(), 0)
    await tap(flag(secrets[1]))
    await page.evaluate(({ k, raw }) => localStorage.setItem(k, raw), { k: saveKey, raw: JSON.stringify(sample) })
    await tap('#deploy')
    assert(!await visible('#briefing'))
    assert(await visible('#atlas'))
    assert.equal(await page.locator('#chart button').count(), 3)
    assert.equal(await text('#stage-name'), '')
    totals.gates += 2
  })
}

async function migrate(offline) {
  const base = prepared()
  const sparse = { ...base, secretStages: undefined }
  const partial = all.filter((id) => id !== 'egg.s01.waterfall_vault').slice(0, 9)
  const fake = { ...fresh(), campaignStars: stars,
    easterEggsFound: [...partial, ...partial, 'egg.s00.invalid', ...Object.values(localFinds)],
    secretStages: { unlocked: secrets, cleared: secrets } }
  for (const sample of [sparse, fake]) {
    await run(offline, views[0], sample, async ({ page, tap, read, writes, reload }) => {
      assert.equal(await writes(), 2)
      assert(await page.evaluate(({ key, raw }) => localStorage.getItem(key + ':backup') === raw,
        { key: saveKey, raw: JSON.stringify(sample) }))
      const legal = secretUnlocks(sample.easterEggsFound)
      assert.deepEqual((await read()).secretStages, { unlocked: legal, cleared: [] })
      await reload()
      await tap('#title-start')
      if (!legal.length) {
        for (let chapter = 0; chapter < 2; chapter++) {
          if (chapter) await tap('#chapter-next')
          assert.equal(await page.locator('#chart button').count(), 3)
          assert.equal(await page.locator('[data-stage^="secret-"]').count(), 0)
          const dom = await page.locator('main').evaluate((el) => el.outerHTML)
          for (const id of secrets) assert(!dom.includes(playableStages[id].name))
        }
      }
    })
  }
  if (!fixtures) return
  for (const id of ['27-3', '36-24', '36-34']) {
    const raw = await readFile(join(fixtures, `v050-${id}.json`), 'utf8')
    const backup = id === '36-34' ? null : await readFile(join(fixtures, `v050-${id}-backup.json`), 'utf8')
    await run(offline, views[3], raw, async ({ page, writes, reload, tap, touch, view, frames, read }) => {
      assert.equal(await writes(), 0)
      await reload()
      assert(await page.evaluate(({ key, raw, backup }) =>
        localStorage.getItem(key) === raw && localStorage.getItem(key + ':backup') === backup,
      { key: saveKey, raw, backup }))
      const before = await read()
      await tap('#title-start')
      await tap(flag(secrets[1]))
      await tap('#deploy')
      await frames()
      assert(JSON.stringify(before) === JSON.stringify(await read()))
      const [{ screen }] = landmarks(view, playableStages[secrets[1]].field.theme)
      for (let n = 0; n < 5; n++) await touch(screen)
      const after = await read()
      assert(after.easterEggsFound.includes(localFinds[secrets[1]]))
      assert(before.easterEggsFound.every((key) => after.easterEggsFound.includes(key)))
      for (const key of ['campaignStars', 'challengeBadges', 'talents', 'talentRevision', 'heroXp', 'sets', 'clears'])
        assert(isDeepStrictEqual(before[key], after[key]), `changed ${key}`)
      for (const [key, stamp] of Object.entries(before.unlocked)) assert(stamp === after.unlocked[key])
      assert.equal(await writes(), 2)
      await reload()
      totals.fixtures++
    }, backup)
  }
}

try {
  console.log(sha, browser.version())
  for (const offline of [false, true]) {
    await migrate(offline)
    await live(offline)
    const decorated = prepared()
    decorated.challengeBadges = { heroic: storyIds.slice(), iron: storyIds.slice() }
    reconcile(decorated)
    for (const size of [...views, ...small]) await run(offline, size, decorated, controls)
    console.log(offline ? 'offline' : 'http', 'layouts passed', views.length + small.length)
    if (!process.env.LAYOUT_ONLY)
      for (const size of views) await run(offline, size, prepared(), campaign)
  }
  console.log(totals)
} finally {
  await browser.close()
  await server.close()
}
