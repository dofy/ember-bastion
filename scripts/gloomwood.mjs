import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
import { gloomwoodStages } from '../src/campaign/gloomwood.ts'
import { storyIds } from '../src/campaign/rules.ts'
import { towerKinds } from '../src/battle/roster.ts'
import { purchases } from '../test/gloomwood-plans.ts'
import { viewport } from '../src/world.ts'
import { launchWave } from './wave-helpers.mjs'

const saveKey = 'ember-bastion:campaign:v2'
const fileArg = process.argv[2]
const shotsDir = process.env.SHOTS_DIR ?? ''
const captureMode = Boolean(shotsDir)
if (shotsDir) await mkdir(shotsDir, { recursive: true })

const server = fileArg ? null : await preview({ preview: { host: '127.0.0.1', port: 0, open: false } })
const baseUrl = fileArg ? pathToFileURL(fileArg).href : server.resolvedUrls.local[0]
const modeTag = fileArg ? 'offline' : 'http'
const browser = await chromium.launch({ headless: true, args: ['--mute-audio'] })

const wealdIds = ['stage-07', 'stage-08', 'stage-09']
const ch2Save = () => ({
  version: 2,
  talents: {},
  talentRevision: 0,
  heroXp: 80,
  campaignStars: Object.fromEntries(storyIds.slice(0, 6).map((id) => [id, 3])),
  clears: Object.fromEntries(
    storyIds.slice(0, 6).map((id) => [id, { campaign: ['normal'], heroic: ['normal'], iron: ['normal'] }]),
  ),
  challengeBadges: { heroic: storyIds.slice(0, 6), iron: storyIds.slice(0, 6) },
  secretStages: { unlocked: [], cleared: [] },
  easterEggsFound: [],
  unlocked: {},
  progress: {},
  sets: {
    bossesDefeated: ['boss_grulk', 'boss_skarg'],
    lv4BranchesBuilt: [],
    veteranStagesCleared: [],
    bestiarySeen: [],
    heroesClearedWith: ['hero_kaelen'],
  },
})

function installRafClock() {
  const pending = new Map()
  let serial = 0
  let now = 0
  window.requestAnimationFrame = (fn) => {
    pending.set(++serial, fn)
    return serial
  }
  window.cancelAnimationFrame = (id) => pending.delete(id)
  window.advanceFrames = (n) => {
    while (n-- > 0) {
      now += 100
      const batch = [...pending.values()]
      pending.clear()
      for (const fn of batch) fn(now)
    }
  }
}

async function checkRowAlignment(page, selector, label, maxErr = 1) {
  const report = await page.evaluate((sel) => {
    const els = [...document.querySelectorAll(sel)].filter((el) => {
      if (el.hidden) return false
      const r = el.getBoundingClientRect()
      return r.width > 0 && r.height > 0
    })
    return els.map((el) => {
      const r = el.getBoundingClientRect()
      return {
        id: el.id || el.tagName,
        x: r.left,
        y: r.top,
        w: r.width,
        h: r.height,
        bottom: r.bottom,
        cy: r.top + r.height / 2,
      }
    })
  }, selector)
  assert(report.length >= 2, `${label}: expected >= 2 visible elements for ${selector}`)
  const ref = report[0]
  for (const item of report) {
    assert(item.h >= 44 - 0.5, `${label} ${item.id} height ${item.h} < 44`)
    assert(Math.abs(item.h - ref.h) <= maxErr, `${label} ${item.id} height ${item.h} vs ${ref.h}`)
    assert(Math.abs(item.y - ref.y) <= maxErr, `${label} ${item.id} top ${item.y} vs ${ref.y}`)
    assert(Math.abs(item.bottom - ref.bottom) <= maxErr, `${label} ${item.id} bottom ${item.bottom} vs ${ref.bottom}`)
    assert(Math.abs(item.cy - ref.cy) <= maxErr, `${label} ${item.id} centerY ${item.cy} vs ${ref.cy}`)
  }
}

async function openContext(w, h, dpr, insets = {}, seedSave = null) {
  const context = await browser.newContext({
    viewport: { width: w, height: h },
    deviceScaleFactor: dpr,
    hasTouch: w < 1200,
    isMobile: w < 900,
    reducedMotion: 'reduce',
    offline: Boolean(fileArg),
    serviceWorkers: 'block',
  })
  await context.addInitScript(installRafClock)
  await context.addInitScript((s) => {
    try {
      if (!sessionStorage.getItem('seeded')) {
        localStorage.setItem('ember-bastion:intro-seen:v1', '1')
        if (s) localStorage.setItem('ember-bastion:campaign:v2', JSON.stringify(s))
        sessionStorage.setItem('seeded', '1')
      }
      window.writes = 0
      const set = Storage.prototype.setItem
      Storage.prototype.setItem = function (k, v) {
        if (k.startsWith('ember-bastion:campaign:')) window.writes++
        set.call(this, k, v)
      }
    } catch {}
  }, seedSave)
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' })
  assert.equal(await page.evaluate(() => navigator.onLine), !fileArg)
  if (insets.top || insets.right || insets.bottom || insets.left) {
    await page.evaluate((ins) => {
      const s = document.documentElement.style
      if (ins.top) s.setProperty('--safe-top', ins.top + 'px')
      if (ins.right) s.setProperty('--safe-right', ins.right + 'px')
      if (ins.bottom) s.setProperty('--safe-bottom', ins.bottom + 'px')
      if (ins.left) s.setProperty('--safe-left', ins.left + 'px')
      window.dispatchEvent(new Event('resize'))
    }, insets)
  }
  await page.evaluate(() => window.advanceFrames(4))
  return { context, page, errors }
}

async function tapEl(page, selector, isTouch, waitFrames = 0) {
  const loc = page.locator(selector)
  await loc.waitFor({ state: 'visible' })
  if (isTouch) await loc.tap()
  else await loc.click()
  if (waitFrames > 0) await page.evaluate((k) => window.advanceFrames(k), waitFrames)
}

async function readSave(page) {
  return page.evaluate((k) => JSON.parse(localStorage.getItem(k)), saveKey)
}

async function runFullCampaign(w, h, dpr) {
  const label = `${modeTag}:${w}x${h}@${dpr}`
  const isTouch = w < 1200
  const { context, page, errors } = await openContext(w, h, dpr, {}, ch2Save())
  const text = (s) => page.locator(s).textContent()
  const visible = (s) => page.locator(s).isVisible()
  const frames = (n) => page.evaluate((k) => window.advanceFrames(k), n)
  const gold = async () => Number(await text('#gold'))
  const view = viewport(w, h, dpr)

  assert.deepEqual((await readSave(page)).sets.bestiarySeen, ['boss_grulk', 'boss_skarg'])
  await tapEl(page, '#title-start', isTouch)
  await frames(2)
  assert(await visible('#atlas'), `${label} title CTA should open world map`)
  // Turn back to Chapter 1 if not already there
  while (await visible('#chapter-prev')) await tapEl(page, '#chapter-prev', isTouch)
  // From stage-01 (chapter 1): only right button
  assert.equal(await text('#chapter-title'), '翠谷古道')
  assert(!(await visible('#chapter-prev')))
  assert(await visible('#chapter-next'))
  await checkRowAlignment(page, '#chapter-title, #chapter-prev, #chapter-next', label + ' ch1-top')
  await checkRowAlignment(page, '#talents-open, #achievements-open, #map-back', label + ' ch1-footer')
  assert.equal(await page.locator('[data-stage^="secret-"]').count(), 0)

  // Turn to Chapter 2 via keyboard E
  await page.keyboard.press('e')
  await frames(2)
  assert.equal(await text('#chapter-title'), '霜脊隘口')
  assert(await visible('#chapter-prev'))
  assert(await visible('#chapter-next'))
  await checkRowAlignment(page, '#chapter-title, #chapter-prev, #chapter-next', label + ' ch2-top')
  await checkRowAlignment(page, '#talents-open, #achievements-open, #map-back', label + ' ch2-footer')

  // Turn to Chapter 3 via keyboard E
  await page.keyboard.press('e')
  await frames(2)
  assert.equal(await text('#chapter-title'), '幽影林海')
  assert(await visible('#chapter-prev'))
  assert(!(await visible('#chapter-next')))
  await checkRowAlignment(page, '#chapter-title, #chapter-prev, #chapter-next', label + ' ch3-top')
  await checkRowAlignment(page, '#talents-open, #achievements-open, #map-back', label + ' ch3-footer')
  assert.equal(await page.locator('[data-stage^="secret-"]').count(), 0)
  // Locked flags disabled
  assert(await page.locator('[data-stage="stage-07"]').isEnabled())
  assert(await page.locator('[data-stage="stage-08"]').isDisabled())
  assert(await page.locator('[data-stage="stage-09"]').isDisabled())

  // Play all 3 stages × (campaign, heroic, iron)
  const tapSite = async (pos) => {
    const pt = view.screen(pos)
    const rect = await page.locator('main > canvas').boundingBox()
    const x = pt.x + rect.x
    const y = pt.y + rect.y
    if (isTouch) await page.touchscreen.tap(x, y)
    else await page.mouse.click(x, y)
  }
  const doAction = async (order) => {
    const sel = '#ring [data-action="' + order + '"]'
    await tapEl(page, sel, isTouch)
  }

  let spedUp = false
  for (const stage of wealdIds) {
    const spec = gloomwoodStages[stage]
    for (const mode of ['campaign', 'heroic', 'iron']) {
      if (!(await visible('#atlas'))) {
        await tapEl(page, '#map-open', isTouch)
        if (stage === 'stage-09' && mode === 'heroic') {
          assert.equal(await text('#chapter-title'), '黑曜焦土')
          assert.equal(await page.evaluate(() => document.activeElement.dataset.stage), 'stage-10')
          assert(await page.locator('[data-stage="stage-10"]').isEnabled())
          await tapEl(page, '#chapter-prev', isTouch)
        }
        assert.equal(await text('#chapter-title'), '幽影林海')
      }
      await tapEl(page, `[data-stage="${stage}"]`, isTouch)
      assert.equal(await text('#stage-name'), spec.name)
      if (mode !== 'campaign') await tapEl(page, `[data-mode="${mode}"]`, isTouch)
      await tapEl(page, '#deploy', isTouch)
      await frames(2)
      assert.equal(await text('#lives'), mode === 'campaign' ? '20' : '1')
      if (!spedUp) {
        await tapEl(page, '#pause', isTouch)
        await tapEl(page, '#pause-speed', isTouch)
        await tapEl(page, '#pause-speed', isTouch)
        assert.equal(await text('#speed'), '3×')
        await tapEl(page, '#resume', isTouch)
        spedUp = true
      }

      if (mode !== 'campaign') {
        await tapSite(spec.field.sites[0])
        for (const kind of towerKinds) {
          assert.equal(
            await page.locator('[data-action="' + kind + '"]').count(),
            spec[mode].towers.includes(kind) ? 1 : 0,
            `${label} ${stage} ${mode} ${kind}`,
          )
        }
        await tapEl(page, '#ring .close', isTouch)
        if (mode === 'iron') {
          for (const p of ['rain', 'aid']) assert(!(await visible(`[data-power="${p}"]`)))
        }
      }

      const plan = purchases(stage, mode)
      const launch = (sel) => tapEl(page, sel, isTouch)
      let sawBossShot = false
      for (let t = 0; t < 340 && !(await visible('dialog')); t += 3) {
        while (plan.length && (await gold()) >= plan[0].cost) {
          const { index, action: order, cost } = plan.shift()
          const funds = await gold()
          await tapSite(spec.field.sites[index])
          await doAction(order)
          assert((await gold()) >= funds)
          const beforeConfirm = await gold()
          await doAction(order)
          assert((await gold()) >= beforeConfirm - cost)
        }
        if (await visible('#incoming')) {
          if (isTouch) await launchWave(page, launch, { label: `${label} ${stage} ${mode}` })
          else await tapEl(page, '#incoming', false)
        }
        await frames(10)
        if (
          captureMode &&
          !sawBossShot &&
          w === 1280 &&
          stage === 'stage-09' &&
          mode === 'campaign' &&
          (await text('#wave')) === '9 / 9' &&
          t >= 90
        ) {
          await frames(15)
          await page.screenshot({ path: join(shotsDir, 's09-boss-combat-1280x720.png') })
          sawBossShot = true
        }
      }
      assert.equal(await text('dialog h1'), '守卫成功', `${label} ${stage} ${mode}`)
      const snap = await readSave(page)
      assert.equal(snap.campaignStars[stage], 3, `${label} ${stage} 3 stars`)
      assert.equal(snap.heroXp, (spec.levelCap - 1) * 10, `${label} ${stage} heroXp`)
      if (mode !== 'campaign') assert(snap.challengeBadges[mode].includes(stage))
      if (stage === 'stage-09') {
        assert(snap.sets.bossesDefeated.includes('boss_velsara'))
        assert(snap.unlocked['ach.prog.hero_max'])
      }
      console.log(label, stage, mode, 'won, XP', snap.heroXp)
    }
  }

  // Open Astrolabe & invest >= 25 stars to unlock ach.prog.upgrades_25
  await tapEl(page, '#map-open', isTouch)
  await tapEl(page, '#talents-open', isTouch)
  assert.equal(await text('#talent-stars'), '可用 ★ 27　已投 0 / 27')
  let spentSoFar = 0
  const upgradeOnce = async (cost) => {
    await page.waitForFunction(
      () => {
        const btn = document.getElementById('talent-buy')
        return btn && !btn.disabled && btn.getAttribute('aria-disabled') !== 'true'
      },
      undefined,
      { polling: 50 },
    )
    await tapEl(page, '#talent-buy', isTouch)
    spentSoFar += cost
    const expected = `可用 ★ ${27 - spentSoFar}　已投 ${spentSoFar} / 27`
    await page.waitForFunction(
      (txt) => document.getElementById('talent-stars')?.textContent === txt,
      expected,
      { polling: 50 },
    )
  }
  for (const track of ['bow', 'camp', 'magic', 'mortar']) {
    await tapEl(page, `[data-talent="${track}"]`, isTouch)
    for (const cost of [1, 2, 3]) await upgradeOnce(cost)
  }
  await tapEl(page, '[data-talent="rain"]', isTouch)
  await upgradeOnce(1)
  assert.equal(await text('#talent-stars'), '可用 ★ 2　已投 25 / 27')
  const beforeReload = await readSave(page)
  const expectedBook = [
    'imp', 'brute', 'knight', 'wolf', 'shaman', 'ogre', 'gargoyle', 'wraith',
    'boss_grulk', 'boss_skarg', 'boss_velsara',
    ...['archer', 'barracks', 'mage', 'artillery'].flatMap((name) =>
      ['1', '2', '3', '4b'].map((tier) => name + '_' + tier)),
    'archer_4a', 'mage_4a',
  ]
  assert.deepEqual(beforeReload.sets.bestiarySeen.toSorted(), expectedBook.sort())
  assert.equal(beforeReload.progress['ach.collection.bestiary'], 29)
  assert(!beforeReload.unlocked['ach.collection.bestiary'])
  assert.equal(beforeReload.progress['ach.prog.upgrades_25'], 25)
  assert(beforeReload.unlocked['ach.prog.upgrades_25'])

  // Read-only reload verification
  await page.reload({ waitUntil: 'domcontentloaded' })
  await frames(4)
  const afterReload = await readSave(page)
  assert.deepEqual(afterReload, beforeReload)
  assert.equal(await page.evaluate(() => window.writes), 0)
  assert.equal(
    Object.values(afterReload.campaignStars).reduce((a, b) => a + b, 0),
    27,
  )
  assert.equal(afterReload.heroXp, 90)
  assert(afterReload.sets.bossesDefeated.includes('boss_velsara'))
  assert(afterReload.unlocked['ach.prog.hero_max'])
  assert(afterReload.unlocked['ach.prog.upgrades_25'])
  assert.equal(afterReload.challengeBadges.heroic.length, 9)
  assert.equal(afterReload.challengeBadges.iron.length, 9)
  assert.deepEqual(errors, [], `${label} console/page errors`)
  console.log(label, 'PASS: 27 stars, 9+9 badges, Lv.10 (90 XP), upgrades_25, boss_velsara, clean reload')
  await context.close()
}

async function captureScreenshots() {
  const full27 = {
    ...ch2Save(),
    heroXp: 90,
    campaignStars: Object.fromEntries(storyIds.slice(0, 9).map((id) => [id, 3])),
    challengeBadges: { heroic: storyIds.slice(0, 9), iron: storyIds.slice(0, 9) },
    sets: {
      bossesDefeated: ['boss_grulk', 'boss_skarg', 'boss_velsara'],
      lv4BranchesBuilt: [],
      veteranStagesCleared: [],
      bestiarySeen: [],
      heroesClearedWith: ['hero_kaelen'],
    },
  }
  const cases = [
    [1280, 720, 1, {}, '1280x720'],
    [390, 844, 2, { top: 47, bottom: 34 }, '390x844-safe'],
    [844, 390, 2, { left: 47, right: 47, bottom: 21 }, '844x390-safe'],
    [768, 1024, 2, { top: 24, bottom: 20 }, '768x1024-safe'],
  ]
  for (const [w, h, dpr, insets, tag] of cases) {
    const isTouch = w < 1200
    const { context, page, errors } = await openContext(w, h, dpr, insets, full27)
    const frames = (n) => page.evaluate((k) => window.advanceFrames(k), n)
    await tapEl(page, '#title-start', isTouch)
    await frames(2)
    assert(await page.locator('#atlas').isVisible(), `shot-${tag} title CTA should open world map`)
    // Chapter 2 bilateral nav
    while ((await page.locator('#chapter-title').textContent()) !== '霜脊隘口') {
      if ((await page.locator('#chapter-title').textContent()) === '翠谷古道') await tapEl(page, '#chapter-next', isTouch)
      else await tapEl(page, '#chapter-prev', isTouch)
    }
    await checkRowAlignment(page, '#chapter-title, #chapter-prev, #chapter-next', `shot-ch2-${tag}-top`)
    await checkRowAlignment(page, '#talents-open, #achievements-open, #map-back', `shot-ch2-${tag}-footer`)
    if (tag === '1280x720' || tag === '390x844-safe') {
      await page.screenshot({ path: join(shotsDir, `map-ch2-bilateral-${tag}.png`) })
    }
    // Chapter 3 map
    await tapEl(page, '#chapter-next', isTouch)
    await frames(2)
    assert.equal(await page.locator('#chapter-title').textContent(), '幽影林海')
    await checkRowAlignment(page, '#chapter-title, #chapter-prev, #chapter-next', `shot-ch3-${tag}-top`)
    await checkRowAlignment(page, '#talents-open, #achievements-open, #map-back', `shot-ch3-${tag}-footer`)
    if (tag === '1280x720' || tag === '390x844-safe' || tag === '844x390-safe') {
      await page.screenshot({ path: join(shotsDir, `map-ch3-${tag}.png`) })
    }
    // Stage 08 briefing shot on 390x844-safe
    if (tag === '390x844-safe') {
      await tapEl(page, '[data-stage="stage-08"]', isTouch)
      await frames(2)
      await page.screenshot({ path: join(shotsDir, 's08-briefing-390x844-safe.png') })
      await tapEl(page, '#deploy', isTouch)
      await frames(6)
      await page.screenshot({ path: join(shotsDir, 's08-390x844-safe.png') })
      await tapEl(page, '#pause', isTouch)
    }
    // Deploy stage-07, stage-08, stage-09 screenshots
    const targets =
      tag === '844x390-safe'
        ? [['stage-08', 's08']]
        : tag === '768x1024-safe'
          ? []
          : tag === '390x844-safe'
            ? [
                ['stage-07', 's07'],
                ['stage-09', 's09'],
              ]
            : [
                ['stage-07', 's07'],
                ['stage-08', 's08'],
                ['stage-09', 's09'],
              ]
    for (const [stage, short] of targets) {
      if (!(await page.locator('#atlas').isVisible())) {
        await tapEl(page, '#map-open', isTouch)
        while ((await page.locator('#chapter-title').textContent()) !== '幽影林海') {
          await tapEl(page, '#chapter-next', isTouch)
        }
      }
      await tapEl(page, `[data-stage="${stage}"]`, isTouch)
      await tapEl(page, '#deploy', isTouch)
      await frames(6)
      await page.screenshot({ path: join(shotsDir, `${short}-${tag}.png`) })
      await tapEl(page, '#pause', isTouch)
    }
    assert.deepEqual(errors, [], `shot errors ${tag}`)
    await context.close()
  }
}

try {
  if (captureMode) {
    await captureScreenshots()
  }
  await runFullCampaign(1280, 720, 1)
  await runFullCampaign(390, 844, 2)
  await runFullCampaign(844, 390, 2)
  await runFullCampaign(768, 1024, 2)
} finally {
  await browser.close()
  server?.httpServer?.close()
}
