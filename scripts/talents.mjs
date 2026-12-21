// Additional dial scenarios. The full fresh-save campaign remains in touch.mjs.
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
import { sites, viewport } from '../src/world.ts'
import { Battle } from '../src/battle/game.ts'
import { forms } from '../src/battle/growth.ts'
import { first } from '../src/campaign/rules.ts'
import { audit, mapAudit, pad, portraitAtlasChecks, shortLandscape } from './talent-layout.mjs'
import { watchMapTaps } from './map-taps.mjs'
import { launchWave } from './wave-helpers.mjs'

const folder = process.argv[2] ?? 'output/talents'
const file = process.argv[3]
await mkdir(folder, { recursive: true })
const server = file ? null : await preview({ preview: { host: '127.0.0.1', port: 0, open: false } })
const url = file ? pathToFileURL(file).href : server.resolvedUrls.local[0]
const browser = await chromium.launch({ headless: true, args: ['--mute-audio'] })
const saveKey = 'ember-bastion:campaign:v2'
const six = {
  version: 2,
  campaignStars: Object.fromEntries([1, 2, 3, 4, 5, 6].map((i) => ['stage-0' + i, 3])),
  challengeBadges: { heroic: ['stage-01'], iron: ['stage-01'] },
  heroXp: 80,
}

function assertSaveMatches(stage, actual, expected, backup) {
  const diag = `${stage} main=${JSON.stringify(actual)} backup=${JSON.stringify(backup)} expected=${JSON.stringify(expected)}`
  assert.equal(actual?.parseStatus, 'ok', `save missing or corrupt: ${diag}`)
  assert.equal(actual.version, expected.version, `save version mismatch: ${diag}`)
  assert(
    typeof actual.talentRevision === 'number' && actual.talentRevision >= expected.talentRevision,
    `save revision regressed: ${diag}`,
  )
  assert.equal(actual.talentRevision, expected.talentRevision, `save revision mismatch: ${diag}`)
  assert.deepEqual(actual.talents, expected.talents, `save talents mismatch: ${diag}`)
  assert.equal(actual.stars, expected.stars, `save stars mismatch: ${diag}`)
}

async function concurrentTabs() {
  const context = await browser.newContext({ hasTouch: true, offline: !!file })
  const a = await context.newPage(), b = await context.newPage()
  const tabs = [a, b]
  const legacy = { version: 1, stars: { 'stage-1': 1 } }
  await a.addInitScript((save) => {
    localStorage.setItem('ember-bastion:intro-seen:v1', '1')
    localStorage.setItem('ember-bastion:campaign:v1', JSON.stringify(save))
  }, legacy)
  const read = (page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key)), saveKey)
  const waitBalance = async (spent) => {
    for (const page of tabs) await page.waitForFunction((n) =>
      document.querySelector('#talent-stars').textContent === '可用 ★ ' + (1 - n) + '　已投 ' + n + ' / 1', spent)
  }
  for (const [index, page] of tabs.entries()) {
    await page.goto(url)
    await page.locator('#title-start').tap()
    await page.locator('#talents-open').tap()
    await page.locator(index ? '[data-talent=camp]' : '[data-talent=magic]').tap()
  }
  await waitBalance(0)
  // Hold the lock until both confirmations are in flight with the same revision.
  await a.evaluate((key) => new Promise((ready) => {
    navigator.locks.request(key, () => new Promise((release) => {
      window.releaseLock = release
      ready()
    }))
  }), saveKey)
  await Promise.all(tabs.map((page) => page.locator('#talent-buy').tap()))
  await a.waitForFunction(async (key) =>
    (await navigator.locks.query()).pending.filter((l) => l.name === key).length === 2, saveKey)
  assert.equal(await a.locator('#talent-buy').getAttribute('aria-disabled'), 'true')
  const busyBox = await a.locator('#talent-buy').boundingBox()
  await a.touchscreen.tap(busyBox.x + busyBox.width / 2, busyBox.y + busyBox.height / 2)
  assert.equal(
    await a.evaluate(async (key) => (await navigator.locks.query()).pending.filter((l) => l.name === key).length, saveKey),
    2,
  )
  await a.evaluate(() => window.releaseLock())
  await waitBalance(1)
  const saved = await read(a)
  assert.equal(saved.talentRevision, 1)
  assert.deepEqual(saved.campaignStars, { 'stage-01': 1 })
  assert.deepEqual(Object.values(saved.talents), [1])
  assert.deepEqual(await read(b), saved)
  await a.locator('[data-talent=bow]').tap()
  assert.equal(await a.locator('#talent-buy').getAttribute('aria-disabled'), 'true')
  const box = await a.locator('#talent-buy').boundingBox()
  await a.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
  assert.deepEqual(await read(a), saved)
  for (const page of tabs) await page.locator('#talent-reset').tap()
  await b.locator('#talent-buy').tap()
  await waitBalance(0)
  assert.equal(await a.locator('#talent-buy').getAttribute('aria-disabled'), 'true')
  await a.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
  await b.reload()
  assert.equal((await read(b)).talentRevision, 2)
  assert.deepEqual((await read(b)).talents, {})
  assert.deepEqual(await b.evaluate(() => JSON.parse(localStorage.getItem('ember-bastion:campaign:v1'))), legacy)
  console.log('v1, two queued confirmations, insufficient stars, stale reset and reload passed')
  await context.close()
}

async function run(width, height, dpr, insets) {
  const label = width + 'x' + height + '@' + dpr
  const context = await browser.newContext({
    viewport: { width, height }, deviceScaleFactor: dpr, hasTouch: true,
    isMobile: width !== 1280, offline: !!file,
  })
  const errors = []
  context.on('weberror', (event) => errors.push(event.error().message))
  const page = await context.newPage()
  const cdp = await context.newCDPSession(page)
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets })
  const seed = await context.newPage()
  await seed.goto(url)
  await seed.evaluate(({ saveKey, six }) => {
    localStorage.clear()
    localStorage.setItem('ember-bastion:intro-seen:v1', '1')
    localStorage.setItem(saveKey, JSON.stringify(six))
  }, { saveKey, six })
  await seed.close()
  await page.addInitScript(({ saveKey }) => {
    const inspect = (raw) => {
      if (raw === null) return { parseStatus: 'missing', version: null, talentRevision: null, talents: null, stars: null }
      try {
        const data = JSON.parse(raw)
        if (!data || typeof data !== 'object' || Array.isArray(data)) {
          return { parseStatus: 'corrupt', version: null, talentRevision: null, talents: null, stars: null }
        }
        const stars = data.campaignStars && typeof data.campaignStars === 'object'
          ? Object.values(data.campaignStars).reduce((sum, n) => sum + (typeof n === 'number' ? n : 0), 0)
          : null
        return {
          parseStatus: 'ok',
          version: typeof data.version === 'number' ? data.version : null,
          talentRevision: typeof data.talentRevision === 'number' ? data.talentRevision : null,
          talents: data.talents && typeof data.talents === 'object' ? data.talents : {},
          stars,
        }
      } catch {
        return { parseStatus: 'corrupt', version: null, talentRevision: null, talents: null, stars: null }
      }
    }
    window.__initialSaveCapture = {
      main: inspect(localStorage.getItem(saveKey)),
      backup: inspect(localStorage.getItem(saveKey + ':backup')),
    }
  }, { saveKey })
  await page.goto(url)
  const initialCapture = await page.evaluate(() => window.__initialSaveCapture)
  assert.equal(initialCapture?.main?.parseStatus, 'ok', label + ' initial seed missing or corrupt')
  assert.equal(initialCapture.main.version, 2, label + ' initial seed version')
  assert.equal(initialCapture.main.stars, 18, label + ' initial seed stars')
  const read = () => page.evaluate((key) => JSON.parse(localStorage.getItem(key)), saveKey)
  const snapshotStorage = () => page.evaluate((key) => {
    const inspect = (raw) => {
      if (raw === null) return { parseStatus: 'missing', version: null, talentRevision: null, talents: null, stars: null }
      try {
        const data = JSON.parse(raw)
        if (!data || typeof data !== 'object' || Array.isArray(data)) {
          return { parseStatus: 'corrupt', version: null, talentRevision: null, talents: null, stars: null }
        }
        const stars = data.campaignStars && typeof data.campaignStars === 'object'
          ? Object.values(data.campaignStars).reduce((sum, n) => sum + (typeof n === 'number' ? n : 0), 0)
          : null
        return {
          parseStatus: 'ok',
          version: typeof data.version === 'number' ? data.version : null,
          talentRevision: typeof data.talentRevision === 'number' ? data.talentRevision : null,
          talents: data.talents && typeof data.talents === 'object' ? data.talents : {},
          stars,
        }
      } catch {
        return { parseStatus: 'corrupt', version: null, talentRevision: null, talents: null, stars: null }
      }
    }
    return {
      main: inspect(localStorage.getItem(key)),
      backup: inspect(localStorage.getItem(key + ':backup')),
    }
  }, saveKey)
  const reloadAndVerify = async (stage, expected) => {
    const pre = await snapshotStorage()
    assertSaveMatches(label + ' ' + stage + ' pre-reload', pre.main, expected, pre.backup)
    await page.reload()
    const init = await page.evaluate(() => window.__initialSaveCapture)
    assert(init && init.main, label + ' ' + stage + ' reload init capture missing')
    assertSaveMatches(label + ' ' + stage + ' reload-init', init.main, expected, init.backup)
    const post = await snapshotStorage()
    assertSaveMatches(label + ' ' + stage + ' post-boot', post.main, expected, post.backup)
  }
  const watchFirstVisibleStars = () => page.evaluate(() => {
    const panel = document.getElementById('talents')
    const starsEl = document.getElementById('talent-stars')
    window.__firstVisibleStars = null
    const capture = () => {
      if (window.__firstVisibleStars === null && !panel.hidden && getComputedStyle(panel).display !== 'none') {
        window.__firstVisibleStars = starsEl.textContent
      }
    }
    const mo = new MutationObserver(() => {
      capture()
      if (window.__firstVisibleStars !== null) mo.disconnect()
    })
    mo.observe(panel, { attributes: true, attributeFilter: ['hidden'] })
    mo.observe(starsEl, { childList: true, characterData: true, subtree: true })
    requestAnimationFrame(capture)
  })
  const assertFirstVisibleStars = async (expectedText) => {
    const firstVisible = await page.evaluate(() => window.__firstVisibleStars)
    assert.equal(firstVisible, expectedText, label + ' first visible #talent-stars')
    assert.equal(await text('#talent-stars'), expectedText)
  }
  const focus = () => page.evaluate(() => document.activeElement.dataset.talent ||
    document.activeElement.dataset.stage || document.activeElement.id)
  const key = (value) => page.keyboard.press(value)
  const text = (selector) => page.locator(selector).textContent()
  const shot = (name) => page.screenshot({ path: join(folder, label + '-' + name + '.png') })
  const tap = async (selector) => {
    const b = await page.locator(selector).boundingBox()
    assert(b && b.width >= 44 && b.height >= 44, label + ' hit box ' + selector)
    await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2)
  }
  const check = async () => {
    assert.deepEqual(await page.evaluate(audit), [], label)
    if (await page.locator('#talents').isHidden() && await page.locator('#atlas').isVisible()) {
      assert.deepEqual((await page.evaluate(mapAudit)).issues, [], label + ' mapAudit')
    }
  }
  const revision = (value) => page.waitForFunction(([key, value]) =>
    JSON.parse(localStorage.getItem(key)).talentRevision === value, [saveKey, value], { timeout: 5000 })

  await key('Enter')
  assert.equal(await focus(), 'stage-01')
  await check()
  await pad(page, 14)
  await check()
  await pad(page, 15)
  assert.equal(await focus(), 'stage-01')
  await key('Shift+Tab')
  assert.equal(await focus(), 'map-back')
  await check()
  await key('Shift+Tab')
  assert.equal(await focus(), 'bestiary-open')
  await check()
  await key('Shift+Tab')
  assert.equal(await focus(), 'talents-open')
  await check()
  await key('Enter')
  assert.equal(await focus(), 'bow')
  await check()
  await key('ArrowRight')
  await pad(page, 15)
  assert.equal(await focus(), 'magic')
  await pad(page, 0)
  assert.equal(await focus(), 'talent-buy')
  await pad(page, 0)
  await revision(1)
  assert.deepEqual((await read()).talents, { magic: 1 })
  assert((await text('#talent-notice')).includes('升级成功'))
  assert.equal(await text('#talent-buy'), '升级 ★ 2')
  assert.equal(await page.locator('#talent-buy').getAttribute('aria-disabled'), 'false')
  assert.equal(await focus(), 'talent-buy')
  await check()
  await shot('dial')
  // Continuous upgrade 1->2->3 without reselecting the star node
  await tap('#talent-buy')
  await revision(2)
  assert.deepEqual((await read()).talents, { magic: 2 })
  assert((await text('#talent-notice')).includes('升级成功'))
  assert.equal(await text('#talent-buy'), '升级 ★ 3')
  assert.equal(await page.locator('#talent-buy').getAttribute('aria-disabled'), 'false')
  await tap('#talent-buy')
  await revision(3)
  assert.deepEqual((await read()).talents, { magic: 3 })
  assert((await text('#talent-notice')).includes('升级成功'))
  assert.equal(await text('#talent-buy'), '已满级')
  assert.equal(await page.locator('#talent-buy').getAttribute('aria-disabled'), 'true')
  assert.equal(await focus(), 'magic')
  await tap('#talent-buy')
  assert.equal((await read()).talentRevision, 3)
  await tap('#talent-reset')
  assert.equal(await text('#talent-buy'), '确认洗点')
  await check()
  await pad(page, 1)
  assert.equal((await read()).talentRevision, 3)
  await key('Escape')
  assert.equal(await focus(), 'talents-open')
  await pad(page, 1)
  assert.equal(await focus(), 'title-start')
  await reloadAndVerify('after-buy', { version: 2, talentRevision: 3, talents: { magic: 3 }, stars: 18 })
  await tap('#title-start')
  await check()
  await key('ArrowRight')
  await check()
  await tap('#chapter-next')
  await check()
  await key('ArrowRight')
  await check()
  await watchFirstVisibleStars()
  await pad(page, 2)
  await assertFirstVisibleStars('可用 ★ 12　已投 6 / 18')
  await check()
  if (width === 390) {
    assert.equal(await focus(), 'bow')
    await pad(page, 15)
    await pad(page, 15)
    assert.equal(await focus(), 'magic')
    await page.setViewportSize({ width: height, height: width })
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { left: 47, right: 47, bottom: 21 } })
    await check()
    await page.setViewportSize({ width, height })
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets })
    await check()
    assert.equal(await focus(), 'magic')
  }
  await pad(page, 1)
  assert.equal(await focus(), 'talents-open')
  assert.equal(await text('#chapter-title'), '霜脊隘口')
  await check()
  await shot('map')
  await tap('#chapter-prev')
  assert.equal(await text('#chapter-title'), '翠谷古道')
  await check()
  await page.mouse.click(4, 4)
  await check()
  await pad(page, 14)
  await check()
  await tap('#achievements-open')
  assert(await page.locator('#achievements').isVisible())
  await pad(page, 1)
  assert.equal(await focus(), 'achievements-open')
  await check()
  const flag = '[data-stage="stage-01"]'
  const b = await page.locator(flag).boundingBox()
  const finger = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
  const x = b.x + b.width / 2, y = b.y + b.height / 2
  const observer = await page.evaluateHandle(watchMapTaps)
  await finger('touchStart', [{ x, y }])
  await finger('touchMove', [{ x: x + 60, y: y + 54 }])
  await finger('touchEnd', [])
  assert(await page.locator('#atlas').isVisible())
  await check()
  await tap(flag)
  const { trace } = await observer.evaluate((o) => o.result())
  assert.deepEqual(trace.filter((e) => e.type !== 'pointermove').map((e) => e.type),
    ['pointerdown', 'pointerup', 'touchend', 'click'])
  assert(trace.every((e) => e.sameFlag && e.trusted && e.connected && e.stage === 'stage-01'))
  const events = await observer.evaluate((o) => o.finish())
  assert.equal(events.filter((e) => e.type === 'click').length, 1)
  await observer.dispose()
  assert.equal(await text('#stage-name'), '风车哨所')
  await tap('#deploy')

  const field = await page.locator('main > canvas').boundingBox()
  assert.deepEqual([field.x, field.y, field.width, field.height], [0, 0, width, height])
  const p = viewport(field.width, field.height, dpr, insets).screen(sites[0])
  const site = () => page.touchscreen.tap(field.x + p.x, field.y + p.y)
  const buildMagic = async (expected) => {
    await site()
    await tap('[data-action=magic]')
    await tap('[data-action=magic]')
    await site()
    assert((await text('output')).includes('攻 ' + expected + ' /'), label + ' actual tower damage')
    await tap('#ring .close')
  }
  await buildMagic(53)
  await launchWave(page, tap, { label })
  await tap('#pause')
  const frozen = () => page.locator('main > canvas').evaluate((c) => c.toDataURL())
  const before = await frozen()
  await tap('#map-open')
  await tap('#talents-open')
  await tap('#talent-reset')
  await tap('#talent-buy')
  await revision(4)
  await page.waitForFunction(() => document.querySelector('#talent-stars').textContent.includes('已投 0'))
  await pad(page, 1)
  await pad(page, 1)
  assert.equal(await focus(), 'map-open')
  assert.equal(await text('#wave'), '1 / 6')
  assert.equal(await text('#speed'), '1×')
  assert(before === await frozen(), label + ' advanced under dial')
  await tap('#resume')
  await site()
  assert((await text('output')).includes('攻 53 /'))
  await tap('#ring .close')
  await tap('#pause')
  await tap('#retry')
  await buildMagic(47)
  const saved = await read()
  assert.deepEqual(saved.talents, {})
  assert.deepEqual(saved.campaignStars, six.campaignStars)
  assert.deepEqual(saved.challengeBadges, six.challengeBadges)
  assert.equal(saved.progress['ach.prog.upgrades_25'], 6)
  assert.equal(saved.unlocked['ach.prog.upgrades_25'], undefined)
  if (width === 320 || width === 568 || width === 844) {
    await tap('#pause')
    await tap('#map-open')
    await tap('#talents-open')
    let version = 4
    for (const [id, stat, percent, behavior] of [
      ['bow', 'range', 3, '优先守住原射程，外圈伺机补射'],
      ['camp', 'hp', 6, ''],
    ]) {
      await tap('[data-talent=' + id + ']')
      for (let rank = 0; rank <= 1; rank++) {
        if (rank) {
          await tap('#talent-buy')
          await revision(++version)
        }
        await check()
        assert.equal(await text('#talent-behavior'), behavior)
        assert.equal(await page.locator('#talent-behavior').isHidden(), !behavior)
        assert((await text('#talent-name')).endsWith(rank + ' 级'))
        assert((await text('#talent-bonus')).endsWith('+' + rank * percent + '% → +' + (rank + 1) * percent + '%'))
        const actual = await page.evaluate(() => {
          const hints = ['#talent-title', '#talent-stars', '#talent-name', '#talent-behavior', '#talent-bonus', '#talent-notice', '#talent-rule']
          const cols = [...document.querySelectorAll('#talent-values span')]
          const fits = hints.every((selector) => {
            const el = document.querySelector(selector)
            if (el.hidden) return el.textContent === '' && el.getBoundingClientRect().height === 0
            const range = document.createRange()
            range.selectNodeContents(el)
            return range.getClientRects().length === 1 && el.scrollWidth <= el.clientWidth
          }) && document.querySelector('#talent-values').scrollWidth <= document.querySelector('#talent-values').clientWidth
          return { fits, values: cols.slice(1).map((el) => el.querySelector('b').textContent + '→' + el.querySelector('em').textContent) }
        })
        assert(actual.fits, label + ' ' + id + ' single line')
        const current = new Battle(undefined, first, await read())
        const next = new Battle(undefined, first, { ...six, talents: { [id]: rank + 1 } })
        assert.deepEqual(actual.values, forms[id].map((f) =>
          current.towerForm(f)[stat] + '→' + next.towerForm(f)[stat]))
        console.log(label, id, rank, actual.values.join(' '))
        await shot(id + '-' + rank)
      }
    }
  }
  if (width === 390) {
    await tap('#pause')
    await tap('#map-open')
    await tap('#talents-open')
    let count = 4
    // Verify mid-track insufficient stars immediately after an upgrade (without reselecting).
    await tap('[data-talent=bow]')
    for (const [cost, spent] of [[1, 1], [2, 3], [3, 6]]) {
      assert.equal(await text('#talent-buy'), '升级 ★ ' + cost)
      assert.equal(await page.locator('#talent-buy').getAttribute('aria-disabled'), 'false')
      await tap('#talent-buy')
      await revision(++count)
      assert((await text('#talent-notice')).includes('升级成功'))
      assert.equal(await text('#talent-stars'), '可用 ★ ' + (18 - spent) + '　已投 ' + spent + ' / 18')
    }
    assert.equal(await text('#talent-buy'), '已满级')
    assert.equal(await page.locator('#talent-buy').getAttribute('aria-disabled'), 'true')
    await tap('#talent-buy')
    assert.equal((await read()).talentRevision, count)

    await tap('[data-talent=magic]')
    for (const cost of [1, 2, 3]) {
      assert.equal(await text('#talent-buy'), '升级 ★ ' + cost)
      await tap('#talent-buy')
      await revision(++count)
    }
    await tap('[data-talent=rain]')
    await tap('#talent-buy')
    await revision(++count) // spent 13, free 5
    await tap('[data-talent=aid]')
    await tap('#talent-buy')
    await revision(++count) // spent 14, free 4
    await tap('#talent-buy')
    await revision(++count) // spent 16, free 2
    await tap('[data-talent=camp]')
    await tap('#talent-buy')
    await revision(++count) // spent 17, free 1 < next cost 2
    assert((await text('#talent-notice')).includes('升级成功'))
    assert.equal(await text('#talent-buy'), '升级 ★ 2')
    assert.equal(await page.locator('#talent-buy').getAttribute('aria-disabled'), 'true')
    assert.equal(await text('#talent-stars'), '可用 ★ 1　已投 17 / 18')
    await tap('#talent-buy')
    assert.equal((await read()).talentRevision, count)

    await tap('#talent-reset')
    await tap('#talent-buy')
    await revision(++count)
    assert.equal(await text('#talent-stars'), '可用 ★ 18　已投 0 / 18')

    // Continuous 0->1->2->3 without reselecting each track up to 18-star cap
    let totalSpent = 0
    for (const [track, title, target, pct] of [
      ['bow', '鹰眼', '弓箭塔射程', 3],
      ['magic', '星芒', '法师塔直接伤害', 4],
      ['camp', '铁壁', '兵营士兵生命', 6],
    ]) {
      await tap('[data-talent=' + track + ']')
      for (let rank = 1; rank <= 3; rank++) {
        const cost = rank
        assert.equal(await text('#talent-buy'), '升级 ★ ' + cost)
        assert.equal(await page.locator('#talent-buy').getAttribute('aria-disabled'), 'false')
        await tap('#talent-buy')
        await revision(++count)
        totalSpent += cost
        const free = 18 - totalSpent
        assert((await text('#talent-notice')).includes('升级成功'))
        assert.equal(await text('#talent-stars'), '可用 ★ ' + free + '　已投 ' + totalSpent + ' / 18')
        assert.equal(await text('#talent-name'), title + ' · ' + rank + ' 级')
        const curPct = rank * pct
        const expectBonus = target + ' +' + curPct + '%' + (rank < 3 ? ' → +' + (curPct + pct) + '%' : '')
        assert.equal(await text('#talent-bonus'), expectBonus)
        const snap = await read()
        assert.equal(snap.talentRevision, count)
        assert.equal(snap.talents[track], rank)
      }
      assert.equal(await text('#talent-buy'), '已满级')
      assert.equal(await page.locator('#talent-buy').getAttribute('aria-disabled'), 'true')
      await tap('#talent-buy')
      assert.equal((await read()).talentRevision, count)
    }
    assert.equal(await text('#talent-stars'), '可用 ★ 0　已投 18 / 18')
    await tap('[data-talent=rain]')
    assert.equal(await text('#talent-notice'), '还差 1 星，提升战役星级可获得')
    assert.equal(await page.locator('#talent-buy').getAttribute('aria-disabled'), 'true')
    await tap('#talent-buy')
    const full = await read()
    assert.equal(full.talentRevision, count)
    assert.equal(full.progress['ach.prog.upgrades_25'], 18)
    assert.equal(full.unlocked['ach.prog.upgrades_25'], undefined)
    assert.deepEqual(full.talents, { bow: 3, magic: 3, camp: 3 })
    await reloadAndVerify('full-cap', {
      version: 2,
      talentRevision: count,
      talents: { bow: 3, magic: 3, camp: 3 },
      stars: 18,
    })
    await tap('#title-start')
    await watchFirstVisibleStars()
    await tap('#talents-open')
    await assertFirstVisibleStars('可用 ★ 0　已投 18 / 18')
    await check()
    if (!file) {
      await page.waitForFunction(() => navigator.serviceWorker?.controller !== null, undefined, {
        polling: 50,
        timeout: 6000,
      })
      await context.setOffline(true)
      const offlineReload = await page.reload()
      assert(offlineReload?.fromServiceWorker(), label + ' expected SW cached reload')
      await tap('#title-start')
      await watchFirstVisibleStars()
      await tap('#talents-open')
      await assertFirstVisibleStars('可用 ★ 0　已投 18 / 18')
      await check()
      await context.setOffline(false)
    }
    await shot('full')
    console.log(label, 'continuous 0->1->2->3 without reselect, mid-track poor, 18-star cap, online & offline reload passed')
  }
  assert.deepEqual(errors, [])
  console.log(label, '44px, input, first tap, focus, pause, refund, snapshot and retry passed')
  await context.close()
}

try {
  await portraitAtlasChecks(browser, url, folder, six, saveKey)
  for (const [width, height, insets] of [
    [568, 320, { left: 24, right: 24, bottom: 12 }],
    [568, 320, { left: 47, right: 47, bottom: 21 }],
    [640, 360, { left: 24, right: 24, bottom: 12 }],
  ]) await shortLandscape(browser, url, folder, six, saveKey, width, height, insets)
  await concurrentTabs()
  for (const args of [
    [320, 568, 2, { top: 20, bottom: 16 }],
    [568, 320, 2, { left: 24, right: 24, bottom: 12 }],
    [390, 844, 2, { top: 47, bottom: 34 }],
    [844, 390, 2, { left: 47, right: 47, bottom: 21 }],
    [768, 1024, 2, { top: 24, bottom: 34 }],
    [1280, 720, 1, {}], [1280, 720, 2, {}],
  ]) await run(...args)
} finally {
  await browser.close()
  await server?.close()
}
