// After building: node scripts/bestiary.mjs [new internal evidence folder] [offline.html]
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
import { forms } from '../src/battle/growth.ts'
import { heroes, heroIds } from '../src/battle/hero.ts'
import { foes } from '../src/battle/roster.ts'
import { saveKey } from '../src/save/campaign.ts'
import { sites, viewport } from '../src/world.ts'
import { chapterFourBook } from '../test/obsidian-save.ts'
import { pressPad, titleBounds } from './achievement-layout.mjs'
import { peekScout } from './wave-helpers.mjs'

const folder = process.argv[2] ?? 'output/bestiary'
const file = process.argv[3]
const views = [
  [320, 568, 2, { top: 20, bottom: 16 }],
  [568, 320, 2, { left: 47, right: 47, bottom: 34 }],
  [641, 280, 2, { left: 47, right: 47, bottom: 21 }],
  [390, 844, 2, { top: 47, bottom: 34 }],
  [844, 390, 2, { left: 47, right: 47, bottom: 21 }],
  [768, 1024, 2, { top: 24, bottom: 34 }],
  [1280, 720, 1, { top: 16, left: 32, right: 32, bottom: 18 }],
  [1280, 720, 2, { top: 16, left: 32, right: 32, bottom: 18 }],
]
const award = 'ach.collection.bestiary'
const names = [
  ['imp', 'brute', 'knight', 'wolf', 'shaman', 'ogre', 'gargoyle', 'wraith', 'beetle', 'golem'].map((k) => foes[k].name),
  ['boss_grulk', 'boss_skarg', 'boss_velsara', 'boss_valkorn'].map((k) => foes[k].name),
  Object.values(forms).flat().map((form) => form.name),
]

function inspectArt() {
  window.portraits ??= new Set()
  const clipped = []
  for (const c of document.querySelectorAll('.book-card canvas')) {
    const { width: w, height: h } = c
    const pixels = c.getContext('2d').getImageData(0, 0, w, h).data
    let visible = 0, edge = false
    for (let i = 0; i < w * h; i++) {
      if (!pixels[4 * i + 3]) continue
      visible++
      if (i < w || i >= w * (h - 1) || i % w === 0 || i % w === w - 1) edge = true
    }
    if (edge || visible < w * h * 0.025) clipped.push(c.parentElement.textContent)
    window.portraits.add(c.toDataURL())
  }
  return clipped
}

async function swipe(page, cdp, selector) {
  const b = await page.locator(selector).boundingBox()
  const x = b.x + b.width / 3
  const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
  await send('touchStart', [{ x, y: b.y + b.height - 12 }])
  for (let i = 1; i <= 6; i++) await send('touchMove', [{ x, y: b.y + (b.height - 12) * (1 - i / 7) }])
  await send('touchEnd', [])
  await page.waitForFunction((s) => document.querySelector(s).scrollTop > 0, selector, { polling: 30 })
}

function install({ key, first, seed }) {
  if (first) {
    localStorage.setItem('ember-bastion:intro-seen:v1', '1')
    if (seed) localStorage.setItem(key, JSON.stringify(seed))
  }
  window.writes = []
  const set = Storage.prototype.setItem
  Storage.prototype.setItem = function (k, value) {
    if (k.startsWith(key)) window.writes.push(k)
    set.call(this, k, value)
  }
  for (const api of ['fullscreenEnabled', 'webkitFullscreenEnabled'])
    Object.defineProperty(document, api, { value: false })
  const queue = new Map()
  let id = 0, now = 0
  window.requestAnimationFrame = (fn) => {
    queue.set(++id, fn)
    return id
  }
  window.cancelAnimationFrame = (id) => queue.delete(id)
  window.advance = (count) => {
    while (count-- > 0) {
      now += 100
      const batch = [...queue.values()]
      queue.clear()
      for (const fn of batch) fn(now)
    }
  }
}

async function openBook(page, seed) {
  const first = await page.addInitScript(install, { key: saveKey, first: true, seed })
  await page.goto(url)
  await first.dispose()
  await page.addInitScript(install, { key: saveKey })
}

function geometry({ selector, insets }) {
  const hints = document.querySelector('#input-hints').getBoundingClientRect()
  const issues = []
  const boxes = [...document.querySelectorAll(selector)].map((el) => {
    const b = el.getBoundingClientRect()
    if (b.width < 44 || b.height < 44 || b.top < (insets.top ?? 0) || b.left < (insets.left ?? 0) ||
        b.bottom > innerHeight - (insets.bottom ?? 0) || b.right > innerWidth - (insets.right ?? 0))
      issues.push(el.id + ' unsafe')
    if (hints.width && hints.bottom > b.top && hints.top < b.bottom && hints.right > b.left && hints.left < b.right)
      issues.push(el.id + ' hints')
    for (const child of el.children) {
      const c = child.getBoundingClientRect()
      if (c.width && (c.left < b.left || c.right > b.right || c.top < b.top || c.bottom > b.bottom))
        issues.push(el.id + ' clipped child')
    }
    for (const x of [-21.8, 0, 21.8]) for (const y of [-21.8, 0, 21.8])
      if (document.elementFromPoint(b.x + b.width / 2 + x, b.y + b.height / 2 + y)?.closest('button') !== el)
        issues.push(el.id + ' missed hit')
    return { id: el.id, ...b.toJSON(), cy: b.top + b.height / 2 }
  })
  return { issues, boxes, mode: document.querySelector('main').dataset.input }
}

await mkdir(folder, { recursive: true })
const server = file ? null : await preview({ preview: { host: '127.0.0.1', port: 0, open: false } })
const url = file ? pathToFileURL(file).href : server.resolvedUrls.local[0]
const browser = await chromium.launch({ headless: true, args: ['--mute-audio'] })

async function compact([width, height, dpr, insets], visibleHeight) {
  const page = await browser.newPage({
    viewport: { width, height }, deviceScaleFactor: dpr, hasTouch: true, isMobile: true,
    offline: !!file, serviceWorkers: 'block',
  })
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets })
  await page.addInitScript((h) => Object.defineProperty(visualViewport, 'height', { value: h }), visibleHeight)
  await openBook(page, { version: 2, campaignStars: { 'stage-01': 3 }, sets: { bestiarySeen: ['boss_skarg'] } })
  const shot = async (tag) => writeFile(join(folder, `${width}-vv${visibleHeight}-${tag}.png`),
    await page.screenshot({ animations: 'disabled' }), { flag: 'wx' })
  for (let i = 0; i < 4; i++) await pressPad(page, 15)
  await shot('locked')
  const bounds = await page.evaluate(titleBounds)
  assert(bounds.locked && bounds.gap >= 8, JSON.stringify(bounds))
  assert.deepEqual(bounds.errors, [], `${width} compact`)
  await pressPad(page, 0)
  await pressPad(page, 15)
  await pressPad(page, 13)
  await pressPad(page, 0)
  await shot('unknown')
  await pressPad(page, 15)
  assert.equal(await page.locator('#book-page h3').textContent(), foes.boss_skarg.name)
  await shot('detail')
  const metrics = await page.evaluate(() => {
    const panel = document.querySelector('#battle-dialog').getBoundingClientRect()
    const hints = document.querySelector('#input-hints').getBoundingClientRect()
    const page = document.querySelector('#book-page')
    const art = page.querySelector('canvas').getBoundingClientRect()
    const title = page.querySelector('h3').getBoundingClientRect()
    return {
      gap: hints.top - panel.bottom, bottom: hints.bottom, overflow: page.scrollHeight - page.clientHeight,
      artInset: art.top - page.getBoundingClientRect().top,
      titleGap: Math.max(title.top - art.bottom, title.left - art.right),
    }
  })
  assert(metrics.gap > 6 && metrics.bottom <= visibleHeight - insets.bottom, JSON.stringify(metrics))
  assert(metrics.artInset > 0 && metrics.titleGap > 0, JSON.stringify(metrics))
  if (metrics.overflow > 0) {
    await pressPad(page, 13)
    assert(await page.locator('#book-page').evaluate((el) => el.scrollTop > 0))
    await page.keyboard.press('ArrowUp')
    assert.equal(await page.locator('#book-page').evaluate((el) => el.scrollTop), 0)
    await swipe(page, cdp, '#book-page')
  }
  await page.close()
  console.log(width, 'compact title, detail and scrolling', metrics)
}

async function race() {
  const context = await browser.newContext({ hasTouch: true, offline: !!file, serviceWorkers: 'block' })
  const a = await context.newPage(), b = await context.newPage()
  await openBook(a, { version: 2, campaignStars: { 'stage-01': 1 } })
  await b.goto(url)
  const read = (page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key)), saveKey)
  const tap = async (s) => {
    const b = await a.locator(s).boundingBox()
    await a.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2)
  }
  await a.evaluate(() => window.advance(3))
  await tap('#title-start')
  await tap('[data-stage="stage-01"]')
  await tap('#deploy')
  await a.evaluate(() => window.advance(3))
  for (const s of ['#title-start', '#talents-open', '[data-talent=camp]']) await b.locator(s).tap()
  const choose = async (action) => {
    const site = viewport(1280, 720, 1, {}).screen(sites[6])
    await a.touchscreen.tap(site.x, site.y)
    for (let i = 0; i < 2; i++) await tap(`#ring [data-action="${action}"]`)
  }
  for (const [index, action] of ['bow', 'upgrade'].entries()) {
    if (index) await b.locator('#talent-reset').tap()
    await a.evaluate((key) => new Promise((ready) => {
      navigator.locks.request(key, () => new Promise((release) => {
        window.releaseLock = release
        ready()
      }))
    }), saveKey)
    await b.locator('#talent-buy').tap()
    await b.waitForFunction(async (key) => (await navigator.locks.query()).pending.some((l) => l.name === key), saveKey)
    await choose(action)
    assert.equal((await read(a)).sets.bestiarySeen.length, index + 1)
    await a.evaluate(() => window.releaseLock())
    await b.waitForFunction(([k, n]) => JSON.parse(localStorage.getItem(k)).talentRevision === n, [saveKey, index + 1])
    assert.deepEqual((await read(b)).talents, index ? {} : { camp: 1 })
  }
  await b.keyboard.press('Escape')
  await b.locator('#bestiary-open').tap()
  assert.equal(await b.locator('#book-count').textContent(), '2 / 34')
  await peekScout(a, tap, 'race')
  await tap('#summon')
  await a.evaluate(() => window.advance(35))
  await b.waitForFunction(() => document.querySelector('#book-count').textContent === '3 / 34')
  const current = await read(b)
  assert.deepEqual(current.sets.bestiarySeen, ['archer_1', 'archer_2', 'imp'])
  assert.deepEqual(current.talents, {})
  assert.equal(current.talentRevision, 2)
  assert.equal(current.campaignStars['stage-01'], 1)
  await a.reload()
  assert.deepEqual(await read(a), current)
  assert.deepEqual(await a.evaluate(() => window.writes), [])
  await context.close()
  console.log('two tabs, queued talent purchase/reset, live book and reload passed')
}

async function run([width, height, dpr, insets], missing) {
  const label = `${width}x${height}@${dpr}-${missing ?? 'fresh'}`
  const context = await browser.newContext({
    viewport: { width, height }, deviceScaleFactor: dpr, isMobile: width !== 1280, hasTouch: true,
    offline: !!file, serviceWorkers: 'block', reducedMotion: 'reduce',
  })
  const page = await context.newPage()
  page.setDefaultTimeout(3000)
  const errors = [], rows = []
  page.on('pageerror', (e) => errors.push(e.message))
  if (file) page.on('request', (r) => { if (/^https?:/.test(r.url())) errors.push(r.url()) })
  const cdp = await context.newCDPSession(page)
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets })
  if (file) {
    await cdp.send('Network.enable')
    await cdp.send('Network.emulateNetworkConditions', {
      offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0,
    })
  }
  const seed = missing && {
    version: 2, sets: { bestiarySeen: chapterFourBook.filter((id) => id !== missing) }, progress: { [award]: 33 },
  }
  const tick = (n = 2) => page.evaluate((n) => window.advance(n), n)
  const pad = (i) => pressPad(page, i)
  const key = (k) => page.keyboard.press(k)
  const text = (s) => page.locator(s).textContent()
  const focus = () => page.evaluate(() => document.activeElement.id)
  const read = () => page.evaluate((key) => JSON.parse(localStorage.getItem(key)), saveKey)
  const shot = async (tag) => {
    await page.evaluate(async () => { await document.fonts.ready })
    await writeFile(join(folder, `${label}-${tag}.png`),
      await page.screenshot({ animations: 'disabled' }), { flag: 'wx' })
  }
  const tap = async (s, mouse = false) => {
    const b = await page.locator(s).boundingBox()
    assert(b && b.width >= 44 && b.height >= 44, `${label} target ${s}`)
    if (mouse) await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2)
    else await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2)
  }
  const row = async (selector, count, mode) => {
    await tick()
    const result = await page.evaluate(geometry, { selector, insets })
    const { boxes, issues } = result
    assert.equal(result.mode, mode, `${label} ${selector}`)
    assert.deepEqual(issues, [], `${label} ${mode} ${selector}`)
    assert.equal(boxes.length, count)
    const columns = selector === '.title-secondary-row button' && width <= 460 ? 2 : count
    for (let i = 0; i < count; i++) {
      const ref = boxes[i - i % columns]
      for (const prop of ['height', 'top', 'bottom', 'cy'])
        assert(Math.abs(boxes[i][prop] - ref[prop]) <= 1, `${label} ${selector} ${prop}`)
    }
    if (selector === '.atlas-footer-btn') {
      assert(boxes.every((b) => b.height === 46))
      if (width === 320) assert(Math.max(...boxes.map((b) => b.right)) - Math.min(...boxes.map((b) => b.left)) <= 304)
    }
    rows.push({ selector, ...result })
  }
  const back = async (id) => {
    await key('Escape')
    assert.equal(await focus(), id)
  }
  const reload = async () => {
    const before = await read()
    await page.reload()
    await tick()
    assert.equal(await page.evaluate(() => navigator.onLine), !file)
    assert.deepEqual(await read(), before)
    assert.deepEqual(await page.evaluate(() => window.writes), [])
  }
  const clean = async () => {
    const markup = await page.locator('#bestiary').evaluate((el) => el.outerHTML)
    for (const word of [...chapterFourBook, 'shard', ...names.flat(), '碎岩怪', '战术', '护甲', '魔抗', '伤害'])
      assert(!markup.includes(word), `sealed book leaked ${word}`)
    assert.equal(await page.locator('#book-list button:not(.unknown)').count(), 0)
    const portraits = await page.locator('#bestiary canvas').evaluateAll((els) => new Set(els.map((c) => c.toDataURL())).size)
    assert.equal(portraits, 1)
  }
  const suspended = async () => {
    await page.waitForFunction(() => {
      const s = window.__emberState
      return !s.musicPlaying && s.audioContextState !== 'running'
    }, null, { polling: 30 })
  }
  try {
    await openBook(page, seed)
    await tick()
    assert.equal(await page.evaluate(() => navigator.onLine), !file)
    if (!missing) {
      const buttons = '.title-secondary-row button'
      for (let i = 0; i < 4; i++) await pad(15)
      assert.equal(await focus(), 'title-bestiary')
      assert.deepEqual((await page.evaluate(titleBounds)).errors, [])
      await row(buttons, 4, 'gamepad')
      await pad(0)
      await row('#book-tabs button', 4, 'gamepad')
      await row('#book-close', 1, 'gamepad')
      assert.equal(await text('#book-count'), '0 / 34')
      assert.deepEqual(await page.locator('#book-tabs span').allTextContents(), ['0/10', '0/4', '0/20', '3/3'])
      assert.equal(await page.locator('#input-hints').getAttribute('data-context'), 'modal')
      await page.locator('#pwa-update-banner').evaluate((el) => { el.hidden = false })
      assert(await page.locator('#pwa-update-banner').isHidden())
      await page.locator('#pwa-update-banner').evaluate((el) => { el.hidden = true })
      for (const n of [10, 4, 20]) {
        assert.equal(await page.locator('.book-card').count(), n)
        await clean()
        await pad(13)
        await pad(0)
        assert.equal(await text('#book-page h3'), '???')
        await row('#book-pager button', 2, 'gamepad')
        await clean()
        await pad(1)
        assert.equal(await page.locator('.book-card:focus small').textContent(), '01')
        await pad(12)
        await pad(15)
      }
      assert.deepEqual(await page.evaluate(inspectArt), [])
      assert.equal(await page.evaluate(() => window.portraits.size), 3)
      await pad(13)
      await pad(0)
      for (const id of heroIds) {
        assert.equal(await text('#book-page h3'), `${heroes[id].title}·${heroes[id].name}`)
        assert.equal(await text('#book-count'), '0 / 34')
        await pad(15)
      }
      await pad(1)
      assert.equal(await read(), null)
      await pad(1)
      assert.equal(await focus(), 'title-bestiary')
      await key('Shift+Tab')
      assert.equal(await focus(), 'title-achievements')
      await key('Tab')
      await row(buttons, 4, 'keys')
      await key('Enter')
      await row('#book-tabs button', 4, 'keys')
      await key('ArrowLeft')
      await key('ArrowLeft')
      await key('ArrowDown')
      for (let i = 1; i < 20; i++) await key('ArrowRight')
      assert.equal(await text('.book-card:focus small'), '20')
      assert(await page.locator('#book-list').evaluate((el) => el.scrollTop > 0))
      await key('Enter')
      await row('#book-pager button', 2, 'keys')
      await key('Alt+f')
      await page.locator('#fullscreen-tip').waitFor()
      assert.equal(await focus(), 'fullscreen-tip-close')
      await back('book-next')
      await suspended()
      await key('Escape')
      assert.equal(await text('.book-card:focus small'), '20')
      await back('title-bestiary')
      await page.mouse.click(1, 1)
      await row(buttons, 4, 'mouse')
      await tap('#title-bestiary', true)
      await row('#book-tabs button', 4, 'mouse')
      await tap('#book-tabs button:nth-child(3)', true)
      const list = await page.locator('#book-list').boundingBox()
      await page.mouse.move(list.x + list.width / 2, list.y + list.height / 2)
      await page.mouse.wheel(0, 320)
      await page.waitForFunction(() => document.querySelector('#book-list').scrollTop > 0, null, { polling: 30 })
      await tap('#book-tabs button:first-child', true)
      await tap('.book-card:first-child', true)
      await row('#book-pager button', 2, 'mouse')
      await tap('#book-close', true)
      await tap('#book-close', true)
      await tap('#title-bestiary')
      await row('#book-tabs button', 4, 'touch')
      await row('#book-close', 1, 'touch')
      await tap('#book-tabs button:nth-child(3)')
      await swipe(page, cdp, '#book-list')
      await tap('#book-tabs button:first-child')
      await tap('.book-card:first-child')
      await row('#book-pager button', 2, 'touch')
      await tap('#book-close')
      await tap('#book-close')
      assert.equal(await page.locator('#bestiary canvas').count(), 0)
      await row(buttons, 4, 'touch')
      await tap('#title-start')
      await row('.atlas-footer-btn', 4, 'touch')
      for (const id of ['achievements-open', 'talents-open', 'bestiary-open', 'map-back']) {
        await key('Tab')
        assert.equal(await focus(), id)
      }
      await row('.atlas-footer-btn', 4, 'keys')
      await pad(15)
      await row('.atlas-footer-btn', 4, 'gamepad')
      await tap('#bestiary-open')
      await back('bestiary-open')
      await pad(3)
      assert(await page.locator('#bestiary').isVisible())
      await pad(1)
      assert.equal(await focus(), 'bestiary-open')
      await tap('#bestiary-open', true)
      await tap('#book-close', true)
      await row('.atlas-footer-btn', 4, 'mouse')
      assert.equal(await read(), null)
    } else await tap('#title-start')
    if (width >= 768 || width === 390) {
      await tap('[data-stage="stage-01"]')
      await tap('#deploy')
      await tick()
      const v = viewport(width, height, dpr, insets)
      const site = v.screen(sites[6])
      const choose = () => page.touchscreen.tap(site.x, site.y)
      const action = (name) => tap(`#ring [data-action="${name}"]`)
      await peekScout(page, tap, label)
      await choose()
      await action('bow')
      await tap('#ring .close')
      assert.deepEqual(await page.evaluate(() => window.writes), [])
      if (missing !== 'imp') {
        await choose()
        await action('bow')
        await action('bow')
        if (!missing) {
          assert.deepEqual((await read()).sets.bestiarySeen, ['archer_1'])
          for (const tier of [2, 3]) {
            await choose()
            await action('upgrade')
            assert.equal((await read()).sets.bestiarySeen.length, tier - 1)
            await action('upgrade')
          }
          await choose()
          await action('a')
          await action('b')
          await tap('#ring .close')
          assert.deepEqual((await read()).sets.bestiarySeen, ['archer_1', 'archer_2', 'archer_3'])
        }
      }
      if (missing !== 'archer_1') {
        await peekScout(page, tap, label)
        await tap('#summon')
        await tick(2)
        assert(!(await read())?.sets.bestiarySeen.includes('imp'))
        for (let n = 0; n < 60 && !(await read())?.sets.bestiarySeen.includes('imp'); n++) await tick(1)
      }
      const saved = await read()
      if (missing) {
        assert.equal(saved.progress[award], 34)
        assert(saved.unlocked[award])
        assert.match(await text('#achievement-toast'), /博物学者/)
        assert.deepEqual(await page.evaluate(() => window.writes), [saveKey + ':backup', saveKey])
        await shot('award')
      } else assert.deepEqual(saved.sets.bestiarySeen, ['archer_1', 'archer_2', 'archer_3', 'imp'])
      await tap('#pause')
      const time = await page.evaluate(() => window.__emberState.battleTime)
      await tap('#map-open')
      await tap('#bestiary-open')
      await pad(3)
      await key('v')
      await tick(80)
      await suspended()
      assert.equal(await page.evaluate(() => window.__emberState.battleTime), time)
      assert.equal(await text('#book-count'), missing ? '34 / 34' : '4 / 34')
      assert.deepEqual(await page.locator('#book-tabs span').allTextContents(),
        missing ? ['10/10', '4/4', '20/20', '3/3'] : ['1/10', '0/4', '3/20', '3/3'])
      await tap('.book-card:first-child')
      assert.equal(await text('#book-page h3'), foes.imp.name)
      await shot('enemy')
      await tap('#book-close')
      await tap('#book-tabs button:nth-child(3)')
      await tap('.book-card:nth-child(3)')
      assert.equal(await text('#book-page h3'), forms.bow[2].name)
      await shot('tower')
      await tap('#book-close')
      await back('bestiary-open')
      await pad(1)
      assert.equal(await focus(), 'map-open')
      assert.equal(await page.evaluate(() => window.__emberState.battleTime), time)
      await reload()
      assert.deepEqual(await read(), saved)
      assert(await page.locator('#achievement-toast').isHidden())
      await tap('#title-achievements')
      await tap('#hall-tabs button:nth-child(3)')
      const card = page.locator('#hall-list article').filter({ hasText: '博物学者' })
      if (missing) assert.equal(await card.locator('time').count(), 1)
      else assert.match(await card.textContent(), /4 \/ 34/)
      await back('title-achievements')
      if (missing === 'imp') {
        await tap('#title-bestiary')
        for (const [group, expected] of names.entries()) {
          await tap(`#book-tabs button:nth-child(${group + 1})`)
          assert.deepEqual(await page.evaluate(inspectArt), [])
          await shot(`group-${group}`)
          await tap('.book-card:first-child')
          for (const [i, name] of expected.entries()) {
            assert.equal(await text('#book-page h3'), name)
            assert.match(await text('#book-page'), /战术/)
            assert.equal((await text('#book-page')).includes(foes.shard.name), name === foes.golem.name)
            if (group === 1 || name === foes.golem.name || (group === 2 && i >= 18)) await shot(`page-${group}-${i}`)
            if (i % 4 === 0) await pad(15)
            else if (i % 4 === 1) await key('ArrowRight')
            else await tap('#book-next', i % 4 === 2)
          }
          assert.equal(await text('#book-page h3'), expected[0])
          await pad(1)
        }
        assert.equal(await page.evaluate(() => window.portraits.size), 34)
      }
    }
    assert.deepEqual(errors, [])
    await writeFile(join(folder, `${label}.json`), JSON.stringify({ insets, rows, errors }, null, 2), { flag: 'wx' })
    console.log(label, 'passed')
  } catch (error) {
    console.error(label, errors)
    await shot('failure')
    throw error
  } finally {
    await context.close()
  }
}
try {
  await compact([390, 844, 2, { top: 59, bottom: 34 }], 460)
  await compact(views[4], 280)
  await compact(views[2], 280)
  await compact(views[1], 320)
  await race()
  for (const view of views) await run(view)
  for (const id of ['imp', 'archer_1']) await run(views[6], id)
} finally {
  await browser.close()
  await server?.close()
}
