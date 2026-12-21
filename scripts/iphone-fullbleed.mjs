import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium, webkit } from 'playwright-core'
import { preview } from 'vite'
import { point, sites, spawn, viewport } from '../src/world.ts'
import { entrance } from '../src/battle/path.ts'
import { approachOuterX } from '../src/art/ground.ts'
import { jadeField, millField, wheatField } from '../src/campaign/fields.ts'
import { frostStages } from '../src/campaign/frost.ts'
import { landmarks } from '../src/campaign/discoveries.ts'
import { chapterThreeSave } from '../test/obsidian-save.ts'
import { assertFullBleed } from './fullbleed-check.mjs'
import { launchWave, peekScout } from './wave-helpers.mjs'

const outDir = process.argv[2] ?? '/tmp/ember-iphone-shots'
const localFile = process.argv[3]
await mkdir(outDir, { recursive: true })

const pkgJson = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
const expectedAppVersion = String(pkgJson.version)
const expectedBuildSha = (() => {
  const envSha = process.env.GITHUB_SHA?.trim()
  if (envSha && /^[0-9a-f]{7,40}$/i.test(envSha)) return envSha.slice(0, 7).toLowerCase()
  try {
    return execFileSync('git', ['rev-parse', '--short=7', 'HEAD'], { encoding: 'utf8' }).trim().toLowerCase()
  } catch {
    return ''
  }
})()
const expectedFooterText = expectedBuildSha
  ? `v${expectedAppVersion} · ${expectedBuildSha} · © 2026 Ember Bastion`
  : `v${expectedAppVersion} · © 2026 Ember Bastion`

const server = localFile ? null : await preview({ preview: { host: '127.0.0.1', port: 0, open: false } })
const url = localFile ? pathToFileURL(localFile).href : server.resolvedUrls.local[0]

const UNLOCKED_SAVE = JSON.stringify({
  version: 2,
  campaignStars: {
    'stage-01': 3,
    'stage-02': 3,
    'stage-03': 3,
    'stage-04': 3,
    'stage-05': 3,
    'stage-06': 3,
  },
  challengeBadges: {
    heroic: ['stage-01', 'stage-02', 'stage-03', 'stage-04', 'stage-05', 'stage-06'],
    iron: ['stage-01', 'stage-02', 'stage-03', 'stage-04', 'stage-05', 'stage-06'],
  },
  clears: {
    'stage-01': { campaign: 'normal', heroic: true, iron: true },
    'stage-02': { campaign: 'normal', heroic: true, iron: true },
    'stage-03': { campaign: 'normal', heroic: true, iron: true },
    'stage-04': { campaign: 'normal', heroic: true, iron: true },
    'stage-05': { campaign: 'normal', heroic: true, iron: true },
    'stage-06': { campaign: 'normal', heroic: true, iron: true },
  },
  heroXp: 80,
  easterEggsFound: [],
  sets: { bossesDefeated: ['boss_grulk', 'boss_skarg'] },
})

function frameClock() {
  const callbacks = new Map()
  let serial = 0
  let now = 0
  window.requestAnimationFrame = (cb) => {
    callbacks.set(++serial, cb)
    return serial
  }
  window.cancelAnimationFrame = (id) => callbacks.delete(id)
  window.advanceFrames = (count) => {
    for (let i = 0; i < count; i++) {
      now += 100
      const batch = [...callbacks.values()]
      callbacks.clear()
      for (const cb of batch) cb(now)
    }
  }
}

function standalonePatch() {
  Object.defineProperty(navigator, 'standalone', { value: true, configurable: true })
  const origMatchMedia = window.matchMedia.bind(window)
  window.matchMedia = (query) => {
    if (query.includes('display-mode: standalone') || query.includes('display-mode: fullscreen')) {
      return {
        matches: true,
        media: query,
        onchange: null,
        addListener() {},
        removeListener() {},
        addEventListener() {},
        removeEventListener() {},
        dispatchEvent: () => false,
      }
    }
    return origMatchMedia(query)
  }
}

const browser = await chromium.launch({ headless: true, args: ['--mute-audio'] })
const report = []

async function openContext({
  width,
  height,
  dpr = 2,
  insets,
  standalone = false,
  unlockedSave = false,
  isMobile = true,
}) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: dpr,
    hasTouch: true,
    isMobile,
    userAgent: isMobile
      ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
      : 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
  })
  const page = await context.newPage()
  const errors = []
  page.on('console', (m) => {
    if (['warning', 'error'].includes(m.type())) errors.push(m.text())
  })
  page.on('pageerror', (e) => errors.push(e.message))

  const cdp = await context.newCDPSession(page)
  if (insets) {
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets })
  }
  await page.addInitScript(frameClock)
  if (standalone) {
    await page.addInitScript(standalonePatch)
  }
  if (unlockedSave) {
    await page.addInitScript((raw) => {
      localStorage.setItem('ember-bastion:campaign:v2', raw)
    }, unlockedSave === 'chapter4' ? JSON.stringify(chapterThreeSave()) : UNLOCKED_SAVE)
  }
  await page.goto(url)
  const frames = (n) => page.evaluate((count) => window.advanceFrames(count), n)
  const tap = async (selector) => {
    const b = await page.locator(selector).boundingBox()
    assert(b && b.width >= 44 && b.height >= 44, `tap target too small or missing: ${selector}`)
    await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2)
  }
  const dismissSplash = async () => {
    if (await page.locator('#intro-splash').isVisible()) {
      const sb = await page.locator('#intro-splash').boundingBox()
      assert(sb, 'missing #intro-splash')
      await page.touchscreen.tap(sb.x + sb.width / 2, sb.y + sb.height * 0.72)
      await page.locator('#intro-splash').waitFor({ state: 'hidden', timeout: 2500 })
      await frames(2)
    }
  }
  return { context, page, cdp, errors, frames, tap, dismissSplash }
}

async function verifyScenario({
  name,
  width,
  height,
  dpr = 2,
  insets,
  standalone = false,
  shots = {},
  verifyDynamic = false,
}) {
  const { context, page, cdp, errors, frames, tap, dismissSplash } = await openContext({
    width,
    height,
    dpr,
    insets,
    standalone,
  })
  try {
    // 0. First-visit audio unlock splash (#intro-splash)
    await frames(2)
    assert(await page.locator('#intro-splash').isVisible(), `${name}: splash should be visible on cold start`)
    const splashRes = await assertFullBleed(page, {
      width,
      height,
      insets,
      scene: 'splash',
      label: name,
      ...(shots.splash ? { screenshotPath: join(outDir, shots.splash) } : {}),
    })
    await dismissSplash()

    // 1. Intro cutscene
    await frames(12)
    assert(await page.locator('#intro-overlay').isVisible(), `${name}: intro should be visible`)
    const introRes = await assertFullBleed(page, {
      width,
      height,
      insets,
      scene: 'intro',
      label: name,
      ...(shots.intro ? { screenshotPath: join(outDir, shots.intro) } : {}),
    })

    // 2. Title screen
    await tap('#intro-skip')
    await frames(2)
    assert(await page.locator('#title-screen').isVisible(), `${name}: title should be visible`)
    if (standalone) {
      assert.equal(
        await page.locator('#fullscreen-btn').getAttribute('data-standalone'),
        'true',
        `${name}: standalone mode should be detected`,
      )
    }
    const titleRes = await assertFullBleed(page, {
      width,
      height,
      insets,
      scene: 'title',
      label: name,
      ...(shots.title ? { screenshotPath: join(outDir, shots.title) } : {}),
    })

    // 3. World map (#atlas)
    await tap('#title-start')
    await frames(2)
    assert(await page.locator('#atlas').isVisible(), `${name}: atlas should be visible`)
    const atlasRes = await assertFullBleed(page, {
      width,
      height,
      insets,
      scene: 'atlas',
      label: name,
      ...(shots.atlas ? { screenshotPath: join(outDir, shots.atlas) } : {}),
    })

    // 4. Battle scene
    await tap('#chart [data-stage="stage-01"]')
    assert(await page.locator('#briefing').isVisible(), `${name}: briefing should be visible`)
    await tap('#deploy')
    await frames(2)
    assert(await page.locator('#title-screen').isHidden(), `${name}: battle should be active`)
    const battleRes = await assertFullBleed(page, {
      width,
      height,
      insets,
      scene: 'battle',
      label: name,
      ...(shots.battle ? { screenshotPath: join(outDir, shots.battle) } : {}),
    })

    const dynamicLog = []
    if (verifyDynamic) {
      // Verify DOM contract: #summon lives inside #scout, zero standalone main > #summon
      const domContract = await page.evaluate(() => ({
        floatingSummon: !!document.querySelector('main > #summon'),
        scoutSummon: !!document.querySelector('#scout #summon'),
        incomingPill: !!document.querySelector('#incoming #incoming-pill'),
      }))
      assert.equal(domContract.floatingSummon, false, `${name}: standalone main > #summon must not exist`)
      assert.equal(domContract.scoutSummon, true, `${name}: #summon must live inside #scout`)
      assert.equal(domContract.incomingPill, true, `${name}: #incoming-pill must live inside #incoming`)

      // Capture touch-expanded #scout with #summon & armed gold #incoming
      await peekScout(page, tap, name)
      assert.equal(await page.locator('#incoming-pill').textContent(), '迎战 ▶')
      if (shots.scoutOpen) {
        await page.screenshot({ path: join(outDir, shots.scoutOpen), animations: 'disabled' })
      }

      // Tapping site 0 while #scout is open must dismiss #scout without launching and open ring in 1 tap
      const view = viewport(width, height, dpr, insets)
      const s0 = view.screen(sites[0])
      await page.touchscreen.tap(s0.x, s0.y)
      assert(await page.locator('#scout').isHidden(), `${name}: tapping site should dismiss #scout`)
      assert.equal(await page.locator('#wave').textContent(), '0 / 6', `${name}: tapping site must not launch wave`)
      assert(await page.locator('#ring').isVisible(), `${name}: tower ring should open in 1 tap`)
      await tap('[data-action="bow"]')
      await tap('[data-action="bow"]')
      assert.equal(await page.locator('#gold').textContent(), '180')
      await launchWave(page, tap, { label: name })
      for (let n = 0; n < 45 && !(await page.locator('#incoming').isVisible()); n++) {
        await frames(5)
      }
      assert(await page.locator('#incoming').isVisible(), `${name}: early-call #incoming should appear`)
      const earlyPill = (await page.locator('#incoming-pill').textContent()) ?? ''
      assert(/^\+\d+$/.test(earlyPill.trim()), `${name}: expected compact +N early pill, got "${earlyPill}"`)
      if (shots.earlyPill) {
        await page.screenshot({ path: join(outDir, shots.earlyPill), animations: 'disabled' })
      }
      const stateBefore = await page.evaluate(() => window.__emberState)
      const goldBefore = Number(await page.locator('#gold').textContent())
      assert(stateBefore.battleTime > 0, `${name}: battle time should have advanced`)

      for (const [stepName, vw, vh, stepInsets, shot] of [
        ['safari-toolbar-expanded', 390, 664, { top: 0, bottom: 0 }, shots.toolbar],
        ['safari-toolbar-mid', 390, 748, { top: 0, bottom: 0 }, undefined],
        ['rotate-landscape', 844, 390, { left: 59, right: 59, bottom: 21 }, undefined],
        ['rotate-back-portrait', 390, 844, { top: 59, bottom: 34 }, undefined],
      ]) {
        await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: stepInsets })
        await page.setViewportSize({ width: vw, height: vh })
        await page.waitForFunction(
          ({ ew, eh, edpr }) => {
            const c = document.querySelector('main > canvas')
            return c && c.width === ew * edpr && c.height === eh * edpr
          },
          { ew: vw, eh: vh, edpr: dpr },
          { polling: 30, timeout: 4000 },
        )
        await frames(2)
        const stepRes = await assertFullBleed(page, {
          width: vw,
          height: vh,
          insets: stepInsets,
          scene: 'battle',
          label: `${name}:${stepName}`,
          ...(shot ? { screenshotPath: join(outDir, shot) } : {}),
        })
        const stateAfter = await page.evaluate(() => window.__emberState)
        assert.equal(await page.locator('#wave').textContent(), '1 / 6', `${stepName}: wave lost`)
        assert(
          Number(await page.locator('#gold').textContent()) >= goldBefore,
          `${stepName}: gold regressed below ${goldBefore}`,
        )
        assert(
          stateAfter.battleTime >= stateBefore.battleTime,
          `${stepName}: Battle was rebuilt (time regressed)`,
        )
        dynamicLog.push({ stepName, vw, vh, insets: stepInsets, edgeStats: stepRes.edgeStats })
      }
    }

    assert.deepEqual(errors, [], `${name}: unexpected page/console errors`)
    report.push({
      name,
      viewport: `${width}x${height}@${dpr}`,
      insets: insets ?? null,
      standalone,
      splash: splashRes.edgeStats,
      intro: introRes.edgeStats,
      title: titleRes.edgeStats,
      atlas: atlasRes.edgeStats,
      battle: battleRes.edgeStats,
      dynamic: dynamicLog,
    })
  } finally {
    await context.close()
  }
}

/** P1/structural regression: unified #incoming + #scout > #summon across short landscape & all 6 stages (43 sites) */
async function verifyShortLandscapeQuayAndAllSites() {
  const results = []
  const configs = [
    {
      name: '844x320-r47',
      width: 844,
      height: 320,
      insets: { top: 0, right: 47, bottom: 21, left: 0 },
      quayShot: 'iphone-844x320-quay-safe.png',
      stage5Shot: 'iphone-844x320-stage05-moon-safe.png',
    },
    { name: '844x320-sym47', width: 844, height: 320, insets: { top: 0, right: 47, bottom: 21, left: 47 } },
    { name: '844x320-l47', width: 844, height: 320, insets: { top: 0, right: 0, bottom: 21, left: 47 } },
    { name: '641x320-sym47', width: 641, height: 320, insets: { top: 0, right: 47, bottom: 21, left: 47 } },
    {
      name: '641x280-sym47',
      width: 641,
      height: 280,
      insets: { top: 0, right: 47, bottom: 21, left: 47 },
      watchShot: 'iphone-641x280-watch-safe.png',
      stage6Shot: 'iphone-641x280-stage06-stone-safe.png',
    },
    {
      name: '568x320-sym47',
      width: 568,
      height: 320,
      insets: { top: 0, right: 47, bottom: 21, left: 47 },
      battleShot: 'iphone-568x320-battle-safe.png',
    },
    { name: '568x280-sym47', width: 568, height: 280, insets: { top: 0, right: 47, bottom: 21, left: 47 } },
  ]
  const stageSpecs = [
    { id: 'stage-01', chapter: 0, name: '风车哨所', waves: 6, field: millField, probeSiteId: 'meadow' },
    { id: 'stage-02', chapter: 0, name: '碧石古桥', waves: 7, field: jadeField, probeSiteId: 'quay' },
    { id: 'stage-03', chapter: 0, name: '金穗堡垒', waves: 8, field: wheatField, probeSiteId: 'watch' },
    { id: 'stage-04', chapter: 1, name: frostStages['stage-04'].name, waves: frostStages['stage-04'].campaign.length, field: frostStages['stage-04'].field, probeSiteId: 'ledge' },
    { id: 'stage-05', chapter: 1, name: frostStages['stage-05'].name, waves: frostStages['stage-05'].campaign.length, field: frostStages['stage-05'].field, probeSiteId: 'drum' },
    { id: 'stage-06', chapter: 1, name: frostStages['stage-06'].name, waves: frostStages['stage-06'].campaign.length, field: frostStages['stage-06'].field, probeSiteId: 'stone' },
  ]

  const rectsOverlap = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top

  const assertIncomingZeroOverlap = async (page, view, stage, tag) => {
    const geom = await page.evaluate(() => {
      const box = (el) => {
        if (!el) return null
        const r = el.getBoundingClientRect()
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }
      }
      return {
        floatingSummon: !!document.querySelector('main > #summon'),
        scoutSummon: !!document.querySelector('#scout #summon'),
        incoming: box(document.getElementById('incoming')),
        pill: box(document.getElementById('incoming-pill')),
        header: box(document.querySelector('header')),
        powers: box(document.getElementById('powers')),
      }
    })
    assert.equal(geom.floatingSummon, false, `${tag}: standalone main > #summon must not exist`)
    assert.equal(geom.scoutSummon, true, `${tag}: #summon must live inside #scout`)
    assert(geom.incoming && geom.pill, `${tag}: missing #incoming or #incoming-pill`)
    assert(
      geom.incoming.width >= 44 && geom.incoming.height >= 44,
      `${tag}: #incoming hitbox too small (${geom.incoming.width}x${geom.incoming.height})`,
    )
    for (const [partName, rect] of [
      ['#incoming', geom.incoming],
      ['#incoming-pill', geom.pill],
    ]) {
      assert(
        rect.left >= view.safe.left - 0.5 &&
          rect.top >= view.safe.top - 0.5 &&
          rect.right <= view.safe.right + 0.5 &&
          rect.bottom <= view.safe.bottom + 0.5,
        `${tag}: ${partName} ${JSON.stringify(rect)} outside safe ${JSON.stringify(view.safe)}`,
      )
      if (geom.header) {
        assert.equal(rectsOverlap(rect, geom.header), false, `${tag}: ${partName} overlaps header`)
      }
      if (geom.powers && geom.powers.width > 0 && geom.powers.height > 0) {
        const powersPadded = {
          left: geom.powers.left - 8,
          top: geom.powers.top - 8,
          right: geom.powers.right + 8,
          bottom: geom.powers.bottom + 8,
        }
        assert.equal(
          rectsOverlap(rect, powersPadded),
          false,
          `${tag}: ${partName} violates 8px clearance from #powers (${JSON.stringify(rect)} vs ${JSON.stringify(geom.powers)})`,
        )
      }
      for (const site of stage.field.sites) {
        const sp = view.screen(site)
        const sb = { left: sp.x - 22, top: sp.y - 22, right: sp.x + 22, bottom: sp.y + 22 }
        assert.equal(rectsOverlap(rect, sb), false, `${tag}: ${partName} overlaps site ${site.id} 44x44`)
      }
      const heroStart = view.screen(stage.field.onRoad(stage.field.routeLength * stage.field.startFraction))
      const hb = { left: heroStart.x - 22, top: heroStart.y - 22, right: heroStart.x + 22, bottom: heroStart.y + 22 }
      assert.equal(rectsOverlap(rect, hb), false, `${tag}: ${partName} overlaps hero initial spawn 44x44`)
      for (const spot of landmarks(view, stage.field.theme)) {
        const lb = {
          left: spot.screen.x - 22,
          top: spot.screen.y - 22,
          right: spot.screen.x + 22,
          bottom: spot.screen.y + 22,
        }
        assert.equal(rectsOverlap(rect, lb), false, `${tag}: ${partName} overlaps landmark ${spot.key} 44x44`)
      }
    }
  }

  for (const cfg of configs) {
    const { context, page, errors, frames, tap, dismissSplash } = await openContext({
      width: cfg.width,
      height: cfg.height,
      insets: cfg.insets,
      unlockedSave: true,
    })
    try {
      await frames(2)
      await dismissSplash()
      await tap('#intro-skip')
      await frames(2)
      await tap('#title-start')
      await frames(2)

      const view = viewport(cfg.width, cfg.height, 2, cfg.insets)
      let stageIdx = 0

      // Explicitly re-enter every stage (all 6 stages across both chapters) via the world map
      for (const stage of stageSpecs) {
        if (stageIdx > 0) {
          await tap('#pause')
          await frames(1)
          await tap('#map-open')
          await frames(2)
        }
        const stagePin = `[data-stage="${stage.id}"]`
        if (!(await page.locator(stagePin).isVisible())) {
          await tap('#atlas .chapter-turn:not([hidden])')
          await frames(2)
        }
        await tap(stagePin)
        await frames(1)
        await tap('#deploy')
        await frames(2)

        const tag = `${cfg.name} ${stage.id}`
        assert.equal(
          await page.locator('main > canvas').getAttribute('aria-label'),
          `${stage.name}战场`,
          `${tag}: unexpected canvas stage`,
        )
        assert.equal(
          await page.locator('#wave').textContent(),
          `0 / ${stage.waves}`,
          `${tag}: unexpected initial wave`,
        )
        assert.equal(await page.locator('#incoming-pill').textContent(), '迎战 ▶', `${tag}: ready pill text`)
        await assertIncomingZeroOverlap(page, view, stage, `${tag} ready`)

        // Step 1: Tap #incoming -> opens #scout inside view.safe, wave stays 0 / N
        await peekScout(page, tap, tag)
        const scoutBox = await page.locator('#scout').boundingBox()
        assert(
          scoutBox &&
            scoutBox.x >= view.safe.left - 0.5 &&
            scoutBox.y >= view.safe.top - 0.5 &&
            scoutBox.x + scoutBox.width <= view.safe.right + 0.5 &&
            scoutBox.y + scoutBox.height <= view.safe.bottom + 0.5,
          `${tag}: #scout outside safe area (${JSON.stringify(scoutBox)})`,
        )
        if (cfg.battleShot && stage.id === 'stage-01') {
          await page.screenshot({ path: join(outDir, cfg.battleShot), animations: 'disabled' })
        }

        // Step 2: Tap target tower site directly while #scout is open -> closes #scout, opens ring in 1 tap, wave stays 0 / N
        const probeSite = stage.field.sites.find((s) => s.id === stage.probeSiteId)
        const pp = view.screen(probeSite)
        await page.touchscreen.tap(pp.x, pp.y)
        await frames(2)
        assert(await page.locator('#scout').isHidden(), `${tag}: tapping ${probeSite.id} must close #scout`)
        assert.equal(
          await page.locator('#ring').getAttribute('aria-label'),
          `${probeSite.name}塔位`,
          `${tag}: tapping ${probeSite.id} while #scout open must open ring in 1 tap`,
        )
        assert.equal(
          await page.locator('#wave').textContent(),
          `0 / ${stage.waves}`,
          `${tag}: tapping ${probeSite.id} must not launch wave`,
        )
        if (cfg.quayShot && stage.id === 'stage-02') {
          await page.screenshot({ path: join(outDir, cfg.quayShot), animations: 'disabled' })
        }
        if (cfg.watchShot && stage.id === 'stage-03') {
          await page.screenshot({ path: join(outDir, cfg.watchShot), animations: 'disabled' })
        }
        if (cfg.stage5Shot && stage.id === 'stage-05') {
          await page.screenshot({ path: join(outDir, cfg.stage5Shot), animations: 'disabled' })
        }
        if (cfg.stage6Shot && stage.id === 'stage-06') {
          await page.screenshot({ path: join(outDir, cfg.stage6Shot), animations: 'disabled' })
        }
        await tap('#ring .close')
        await frames(1)

        // Step 3: Launch via unified 2-step flow (alternate confirm via #summon and 2nd tap on #incoming)
        const via = stageIdx % 2 === 0 ? 'summon' : 'incoming'
        await launchWave(page, tap, { via, label: tag })
        assert.equal(
          await page.locator('#wave').textContent(),
          `1 / ${stage.waves}`,
          `${tag}: unexpected wave after launch (${via})`,
        )
        for (let n = 0; n < 30 && !(await page.locator('#incoming').isVisible()); n++) {
          await frames(10)
        }
        assert(await page.locator('#incoming').isVisible(), `${tag}: early-call #incoming should appear`)
        const earlyPill = ((await page.locator('#incoming-pill').textContent()) ?? '').trim()
        assert(/^\+\d+$/.test(earlyPill), `${tag}: expected compact +N pill, got "${earlyPill}"`)
        await assertIncomingZeroOverlap(page, view, stage, `${tag} early`)
        stageIdx++
      }
      assert.deepEqual(errors, [], `${cfg.name}: errors`)
      results.push({ name: cfg.name, stagesChecked: 6, all43SitesHeroLandmarksClear: true })
    } finally {
      await context.close()
    }
  }

  // Rotation path: 390x844 -> 844x390 -> 844x320 (r47, b21) then tap stage-02 quay
  const { context, page, cdp, errors, frames, tap, dismissSplash } = await openContext({
    width: 390,
    height: 844,
    insets: { top: 59, bottom: 34 },
    unlockedSave: true,
  })
  try {
    await frames(2)
    await dismissSplash()
    await tap('#intro-skip')
    await frames(1)
    await tap('#title-start')
    await frames(1)
    await tap('[data-stage="stage-02"]')
    await frames(1)
    await tap('#deploy')
    await frames(2)
    for (const [w, h, ins] of [
      [844, 390, { top: 0, right: 47, bottom: 21, left: 0 }],
      [844, 320, { top: 0, right: 47, bottom: 21, left: 0 }],
    ]) {
      await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: ins })
      await page.setViewportSize({ width: w, height: h })
      await page.waitForFunction(
        ({ ew, eh }) => {
          const c = document.querySelector('main > canvas')
          return c && c.width === ew * 2 && c.height === eh * 2
        },
        { ew: w, eh: h },
        { polling: 30, timeout: 4000 },
      )
      await frames(2)
    }
    const v = viewport(844, 320, 2, { top: 0, right: 47, bottom: 21, left: 0 })
    const qp = v.screen(jadeField.sites.find((s) => s.id === 'quay'))
    await page.touchscreen.tap(qp.x, qp.y)
    await frames(2)
    assert.equal(await page.locator('#ring').getAttribute('aria-label'), '西埠塔位', 'rotated 844x320 quay ring')
    assert.equal(await page.locator('#wave').textContent(), '0 / 7', 'rotated 844x320 quay launched wave')
    assert.deepEqual(errors, [])
    results.push({ name: 'rotate-390x844->844x390->844x320', quayRing: '西埠塔位', wave: '0 / 7' })
  } finally {
    await context.close()
  }
  return results
}

/** P2 regression: 568x320 atlas extreme pan keeps all stage pins & stars inside [47, 521] and off #map-back */
async function verifyAtlasPanSafeClamp() {
  const width = 568
  const height = 320
  const insets = { top: 0, right: 47, bottom: 21, left: 47 }
  const { context, page, cdp, errors, frames, tap, dismissSplash } = await openContext({
    width,
    height,
    insets,
    unlockedSave: true,
  })
  try {
    await frames(2)
    await dismissSplash()
    await tap('#intro-skip')
    await frames(2)
    await tap('#title-start')
    await frames(2)

    const send = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x ? [{ x, y }] : [] })
    const checkMarkers = async (dir) => {
      const info = await page.evaluate(() => {
        const back = document.getElementById('map-back').getBoundingClientRect()
        const chart = document.getElementById('chart').getBoundingClientRect()
        const stages = Array.from(document.querySelectorAll('#chart [data-stage]')).map((el) => {
          const b = el.getBoundingClientRect()
          let left = b.left
          let top = b.top
          let right = b.right
          let bottom = b.bottom
          for (const ch of el.children) {
            const cb = ch.getBoundingClientRect()
            if (cb.width <= 0 || cb.height <= 0) continue
            left = Math.min(left, cb.left)
            top = Math.min(top, cb.top)
            right = Math.max(right, cb.right)
            bottom = Math.max(bottom, cb.bottom)
          }
          const span = el.querySelector('span')?.getBoundingClientRect() ?? null
          return {
            stage: el.dataset.stage,
            left,
            top,
            right,
            bottom,
            span: span ? { left: span.left, top: span.top, right: span.right, bottom: span.bottom } : null,
          }
        })
        return {
          chart: { left: chart.left, top: chart.top, right: chart.right, bottom: chart.bottom },
          back: { left: back.left, top: back.top, right: back.right, bottom: back.bottom },
          stages,
        }
      })
      assert(
        info.chart.left <= 0.5 &&
          info.chart.top <= 0.5 &&
          info.chart.right >= width - 0.5 &&
          info.chart.bottom >= height - 0.5,
        `568x320 atlas pan ${dir}: chart exposed edge gap ${JSON.stringify(info.chart)}`,
      )
      for (const s of info.stages) {
        assert(
          s.left >= 46.5 && s.right <= 521.5 && s.top >= -0.5 && s.bottom <= 299.5,
          `568x320 atlas pan ${dir}: ${s.stage} outside safe [47..521, 0..299]: ${JSON.stringify(s)}`,
        )
        const overlapsBack =
          s.right > info.back.left &&
          s.left < info.back.right &&
          s.bottom > info.back.top &&
          s.top < info.back.bottom
        assert.equal(
          overlapsBack,
          false,
          `568x320 atlas pan ${dir}: ${s.stage} overlaps #map-back (${JSON.stringify(s)} vs ${JSON.stringify(info.back)})`,
        )
      }
      return info
    }

    for (const d of [-1, 1]) {
      await send('touchStart', width / 2, height * 0.65)
      for (const k of [20, 70, 145]) await send('touchMove', width / 2 + d * k, height * 0.65 + d * k * 0.6)
      await send('touchEnd')
      await frames(2)
      await checkMarkers(d < 0 ? 'top-left' : 'bottom-right')
    }
    await page.screenshot({ path: join(outDir, 'iphone-568x320-atlas-pan-safe.png'), animations: 'disabled' })
    assert.deepEqual(errors, [])
  } finally {
    await context.close()
  }

  // Late safe-area swap on atlas after extreme pan (right:47 -> left:47 with zero resize/scroll/further drag)
  {
    const { context, page, cdp, errors, frames, tap, dismissSplash } = await openContext({
      width,
      height,
      insets: { top: 0, right: 47, bottom: 21, left: 0 },
    })
    try {
      await frames(2)
      await dismissSplash()
      await tap('#intro-skip')
      await frames(2)
      await tap('#title-start')
      await frames(2)

      const send = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x ? [{ x, y }] : [] })
      await send('touchStart', 284, 208)
      await send('touchMove', 220, 240)
      await send('touchMove', 139, 295)
      await send('touchEnd')
      await frames(2)

      // Swap safe area from right:47 to left:47 without any resize/orientationchange/drag
      await cdp.send('Emulation.setSafeAreaInsetsOverride', {
        insets: { top: 0, right: 0, bottom: 21, left: 47 },
      })
      await page.waitForFunction(
        () => {
          const el = document.querySelector('#chart [data-stage="stage-01"]')
          if (!el) return false
          let left = el.getBoundingClientRect().left
          for (const ch of el.children) {
            const cb = ch.getBoundingClientRect()
            if (cb.width > 0) left = Math.min(left, cb.left)
          }
          return left >= 46.5
        },
        { polling: 20, timeout: 2500 },
      )

      // Enter briefing and return to map: marker must still remain inside left >= 47
      await tap('[data-stage="stage-01"]')
      await frames(1)
      await tap('#brief-back')
      await frames(2)
      const stage1Left = await page.evaluate(() => {
        const el = document.querySelector('#chart [data-stage="stage-01"]')
        let left = el.getBoundingClientRect().left
        for (const ch of el.children) {
          const cb = ch.getBoundingClientRect()
          if (cb.width > 0) left = Math.min(left, cb.left)
        }
        return left
      })
      assert(stage1Left >= 46.5, `568x320 atlas late swap after brief-back: stage-01 left=${stage1Left} < 47`)
      assert.deepEqual(errors, [])
    } finally {
      await context.close()
    }
  }

  // PR #18 + P3 verification: blank atlas cursor (default when fit, grab when pannable, grabbing ONLY during active drag,
  // and resizing mid-hold immediately clears data-dragging & restores grab cursor instead of lingering grabbing)
  {
    const { context, page, errors, frames, tap, dismissSplash } = await openContext({
      width: 568,
      height: 320,
      insets: { top: 0, right: 47, bottom: 21, left: 47 },
      unlockedSave: true,
    })
    try {
      await frames(2)
      await dismissSplash()
      await tap('#intro-skip')
      await frames(2)
      await tap('#title-start')
      await frames(2)

      const chartState = () =>
        page.evaluate(() => {
          const el = document.getElementById('chart')
          return {
            pannable: el.dataset.pannable,
            dragging: el.dataset.dragging ?? null,
            cursor: getComputedStyle(el).cursor,
          }
        })

      // 1. Pannable mobile map at rest -> grab
      assert.deepEqual(await chartState(), { pannable: 'true', dragging: null, cursor: 'grab' })

      // 2. Press & drag on blank map area -> grabbing; resize while STILL holding -> clears drag & grabbing immediately
      await page.mouse.move(284, 210)
      await page.mouse.down()
      await page.mouse.move(260, 210)
      assert.deepEqual(await chartState(), { pannable: 'true', dragging: 'true', cursor: 'grabbing' })
      await page.setViewportSize({ width: 640, height: 320 })
      await page.waitForFunction(
        () => document.getElementById('chart')?.dataset.dragging === undefined,
        undefined,
        { polling: 20, timeout: 2500 },
      )
      assert.deepEqual(await chartState(), { pannable: 'true', dragging: null, cursor: 'grab' })
      await page.mouse.up()

      // 3. Resize to non-pannable desktop (1280x720) -> default cursor, drag never clicks flag
      await page.setViewportSize({ width: 1280, height: 720 })
      await page.waitForFunction(
        () => document.getElementById('chart')?.dataset.pannable === 'false',
        undefined,
        { polling: 20, timeout: 2500 },
      )
      assert.deepEqual(await chartState(), { pannable: 'false', dragging: null, cursor: 'default' })
      assert.deepEqual(errors, [])
    } finally {
      await context.close()
    }
  }
  return { ok: true, safeRangeX: [47, 521], safeBottom: 299, lateSwapReclamped: true, cursorAndDragReset: true }
}

/** P2 regression: late same-sum single-side safe-area swap (right:47 -> left:47) with zero resize/orientationchange */
async function verifyLateSafeAreaSwap() {
  const width = 568
  const height = 320
  const { context, page, cdp, errors, frames, tap, dismissSplash } = await openContext({
    width,
    height,
    insets: { top: 0, right: 47, bottom: 21, left: 0 },
  })
  try {
    await frames(2)
    await dismissSplash()
    await tap('#intro-skip')
    await frames(1)
    await tap('#title-start')
    await frames(1)
    await tap('[data-stage="stage-01"]')
    await frames(1)
    await tap('#deploy')
    await frames(2)

    const rev = { top: 0, right: 0, bottom: 21, left: 47 }
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: rev })
    await page.waitForFunction(() => {
      const b = document.getElementById('incoming')?.getBoundingClientRect()
      return b && b.left >= 47
    }, { polling: 20, timeout: 2500 })
    await frames(2)

    const newView = viewport(width, height, 2, rev)
    // Verify #15+#19 offscreen entry edge & approach road coverage after single-side safe-area swap
    const edgeWorldX = newView.world(point(0, newView.height)).x
    assert(
      Math.abs(edgeWorldX - newView.visible.left) < 1e-6,
      `late swap: entrance edge ${edgeWorldX} != visible.left ${newView.visible.left}`,
    )
    const reach = Math.max(newView.width, newView.height) / newView.scale + 320
    const outerX = approachOuterX(reach, newView.visible.left)
    const landscapeFurthest = Math.min(
      entrance(newView)('boss_grulk'),
      entrance(newView)('boss_skarg'),
      entrance(newView)('boss_velsara'),
    )
    assert(
      outerX <= Math.min(newView.visible.left - 40, spawn.x + landscapeFurthest) + 1e-6,
      `late swap: approachOuterX ${outerX} does not cover visible.left-40 and furthest boss spawn (${spawn.x + landscapeFurthest})`,
    )
    const portraitView = viewport(390, 844, 2, { top: 59, bottom: 34 })
    const portraitReach = Math.max(portraitView.width, portraitView.height) / portraitView.scale + 320
    const portraitOuterX = approachOuterX(portraitReach, portraitView.visible.left)
    const portraitFurthest = Math.min(
      entrance(portraitView)('boss_skarg'),
      entrance(portraitView)('boss_velsara'),
    )
    assert(
      portraitOuterX <= Math.min(portraitView.visible.left - 40, spawn.x + portraitFurthest) + 1e-6,
      `portrait approachOuterX ${portraitOuterX} does not cover boss_skarg/boss_velsara spawn`,
    )
    const ford = newView.screen(sites[0])
    await page.touchscreen.tap(ford.x, ford.y)
    await frames(2)
    assert.equal(await page.locator('#ring').getAttribute('aria-label'), '渡口塔位', 'late swap missed ford')
    assert.deepEqual(errors, [])
    return { ok: true, swappedTo: rev, ford, visibleLeft: newView.visible.left, approachOuterX: outerX }
  } finally {
    await context.close()
  }
}

/** P2 regression: standalone visualViewport shrink & offset (incoming vs militia + overlay bounds) */
async function verifyStandaloneVisualViewport() {
  const setVV = async (page, props, event = 'resize') => {
    await page.evaluate(
      ({ props, event }) => {
        for (const [k, v] of Object.entries(props)) {
          Object.defineProperty(visualViewport, k, { configurable: true, value: v })
        }
        visualViewport.dispatchEvent(new Event(event))
      },
      { props, event },
    )
    await page.waitForTimeout(120)
  }

  // Case A: 390x844 layout (insets 0), vvHeight=664, offsetTop=12 -> tap #incoming must open #scout, not militia
  {
    const { context, page, errors, frames, tap, dismissSplash } = await openContext({ width: 390, height: 844 })
    try {
      await frames(2)
      await dismissSplash()
      await tap('#intro-skip')
      await frames(1)
      await tap('#title-start')
      await frames(1)
      await tap('[data-stage="stage-01"]')
      await frames(1)
      await tap('#deploy')
      await frames(2)
      await setVV(page, { width: 390, height: 664, offsetTop: 12, offsetLeft: 0, scale: 1 })
      await frames(2)

      const incBox = await page.locator('#incoming').boundingBox()
      assert(incBox, 'missing #incoming')
      await page.touchscreen.tap(Math.floor(incBox.x + 21), Math.floor(incBox.y + 39))
      await frames(2)
      assert.equal(
        await page.locator('#incoming').getAttribute('aria-expanded'),
        'true',
        'vv=664: tapping #incoming must open scout preview, not militia',
      )
      assert.equal(await page.locator('#powers').getAttribute('data-active'), '', 'vv=664: militia armed')
      assert.deepEqual(errors, [])
    } finally {
      await context.close()
    }
  }

  // Case B: 390x844 layout (top:59, bottom:34), vvHeight=664, offsetTop=12 -> map #input-hints inside visual bottom 676
  {
    const { context, page, errors, frames, tap, dismissSplash } = await openContext({
      width: 390,
      height: 844,
      insets: { top: 59, bottom: 34 },
    })
    try {
      await frames(2)
      await setVV(page, { width: 390, height: 664, offsetTop: 12, offsetLeft: 0, scale: 1 })
      await frames(2)
      await dismissSplash()
      await tap('#intro-skip')
      await frames(1)
      await tap('#title-start')
      await frames(2)
      await page.keyboard.press('ArrowRight')
      await frames(2)
      const hintBox = await page.locator('#input-hints').boundingBox()
      assert(hintBox, 'vv=664: missing #input-hints on map')
      assert(
        hintBox.y + hintBox.height <= 12 + 664 - 34 + 0.5,
        `vv=664: #input-hints bottom ${(hintBox.y + hintBox.height).toFixed(1)} exceeds visual safe bottom 642`,
      )
      assert.deepEqual(errors, [])
    } finally {
      await context.close()
    }
  }

  // Case C: 844x390 layout (left:47, right:47, bottom:21), vvHeight=280, offsetTop=6 -> briefing #deploy, pause #map-open, #audio-panel <= 265
  {
    const { context, page, errors, frames, tap, dismissSplash } = await openContext({
      width: 844,
      height: 390,
      insets: { top: 0, right: 47, bottom: 21, left: 47 },
    })
    try {
      await frames(2)
      await dismissSplash()
      await tap('#intro-skip')
      await frames(1)
      await tap('#title-start')
      await frames(1)
      await tap('[data-stage="stage-01"]')
      await frames(2)
      await setVV(page, { width: 844, height: 280, offsetTop: 6, offsetLeft: 0, scale: 1 })
      await frames(2)
      const safeBottom = 6 + 280 - 21 // 265
      const deployBox = await page.locator('#deploy').boundingBox()
      assert(deployBox && deployBox.y + deployBox.height <= safeBottom + 0.5, `vv=280 briefing #deploy bottom ${deployBox?.y + deployBox?.height} > ${safeBottom}`)
      await tap('#deploy')
      await frames(2)
      await tap('#pause')
      await frames(2)
      const mapBtnBox = await page.locator('#map-open').boundingBox()
      assert(mapBtnBox && mapBtnBox.y + mapBtnBox.height <= safeBottom + 0.5, `vv=280 pause #map-open bottom ${mapBtnBox?.y + mapBtnBox?.height} > ${safeBottom}`)
      await tap('#resume')
      await frames(1)
      await tap('#audio-toggle')
      await frames(2)
      const audioBox = await page.locator('#audio-panel').boundingBox()
      assert(audioBox && audioBox.y + audioBox.height <= safeBottom + 0.5, `vv=280 #audio-panel bottom ${audioBox?.y + audioBox?.height} > ${safeBottom}`)
      assert.deepEqual(errors, [])
    } finally {
      await context.close()
    }
  }
  return { ok: true }
}

/** P2 regression: stage-03 #scout must not cover 向阳坡 (sun) center on 844x390 (right:47 & sym 47) */
async function verifyStage3ScoutClearOfSun() {
  for (const insets of [
    { top: 0, right: 47, bottom: 21, left: 0 },
    { top: 0, right: 47, bottom: 21, left: 47 },
  ]) {
    const { context, page, errors, frames, tap, dismissSplash } = await openContext({
      width: 844,
      height: 390,
      insets,
      unlockedSave: true,
    })
    try {
      await frames(2)
      await dismissSplash()
      await tap('#intro-skip')
      await frames(1)
      await tap('#title-start')
      await frames(1)
      await tap('[data-stage="stage-03"]')
      await frames(1)
      await tap('#deploy')
      await frames(2)
      await tap('#incoming')
      await frames(2)
      const scoutBox = await page.locator('#scout').boundingBox()
      assert(scoutBox, 'missing #scout on stage-03')
      const view = viewport(844, 390, 2, insets)
      const sun = view.screen(wheatField.sites[6])
      const covers =
        sun.x >= scoutBox.x &&
        sun.x <= scoutBox.x + scoutBox.width &&
        sun.y >= scoutBox.y &&
        sun.y <= scoutBox.y + scoutBox.height
      assert.equal(covers, false, `stage-03 #scout ${JSON.stringify(scoutBox)} covers sun ${JSON.stringify(sun)}`)
      await page.touchscreen.tap(sun.x, sun.y)
      await frames(2)
      assert.equal(await page.locator('#ring').getAttribute('aria-label'), '向阳坡塔位')
      assert.deepEqual(errors, [])
    } finally {
      await context.close()
    }
  }
  return { ok: true }
}

/** Read hit target & all 5 required gate elements (hit, ring, map/briefing, wave, gold, scout) at (x, y). */
async function probeFiveElements(page, x, y) {
  return page.evaluate(
    ([px, py]) => {
      const el = document.elementFromPoint(px, py)
      const btn = el?.closest('button')
      const ring = document.getElementById('ring')
      const briefing = document.getElementById('briefing')
      const scout = document.getElementById('scout')
      const incoming = document.getElementById('incoming')
      const moveBtn = document.querySelector('#powers [data-power="move"]')
      return {
        hit: {
          tag: el?.tagName ?? null,
          id: el?.id ?? null,
          label: btn?.dataset.stage || btn?.id || el?.id || el?.tagName || null,
          closestStage: btn?.dataset.stage ?? null,
          insideScout: !!el?.closest('#scout'),
          insideSummon: !!el?.closest('#summon'),
          insideIncoming: !!el?.closest('#incoming'),
          insideChapterTurn: !!el?.closest('#atlas .chapter-turn'),
          insideSpeed: !!el?.closest('#speed'),
        },
        ring: {
          visible: !!ring && !ring.hidden,
          label: ring && !ring.hidden ? ring.getAttribute('aria-label') : null,
        },
        map: {
          chapterTitle: document.getElementById('chapter-title')?.textContent?.trim() ?? null,
          briefingVisible: !!briefing && !briefing.hidden,
          stageName: document.getElementById('stage-name')?.textContent?.trim() ?? null,
        },
        wave: document.getElementById('wave')?.textContent?.trim() ?? null,
        gold: document.getElementById('gold')?.textContent?.trim() ?? null,
        speed: document.getElementById('speed')?.textContent?.trim() ?? null,
        movePressed: moveBtn?.getAttribute('aria-pressed') ?? null,
        scout: {
          hidden: !!scout?.hidden,
          open: scout?.dataset.open ?? null,
          armed: incoming?.dataset.armed ?? null,
          expanded: incoming?.getAttribute('aria-expanded') ?? null,
        },
      }
    },
    [x, y],
  )
}

/** Real-input helper: navigate via real touchscreen taps from cold start to a given stage battle. */
async function enterStageBattle(page, frames, tap, dismissSplash, stageId = 'stage-01') {
  await frames(2)
  await dismissSplash()
  await tap('#intro-skip')
  await frames(1)
  await tap('#title-start')
  await frames(2)
  const stagePin = `[data-stage="${stageId}"]`
  if (!(await page.locator(stagePin).isVisible())) {
    await tap('#atlas .chapter-turn:not([hidden])')
    await frames(2)
  }
  await tap(stagePin)
  await frames(1)
  await tap('#deploy')
  await frames(2)
}

/** PM Gate 1: Tapping #speed unconditionally disarms #scout; next real touch tap on #incoming only re-arms. */
async function verifyGate1SpeedDisarmsWaveScout() {
  const results = []
  for (const cfg of [
    { name: '844x390-sym47', width: 844, height: 390, insets: { top: 0, right: 47, bottom: 21, left: 47 }, shot: 'r5-gate1-844x390-speed-disarm.png' },
    { name: '568x320-l47', width: 568, height: 320, insets: { top: 0, right: 0, bottom: 21, left: 47 } },
  ]) {
    const { context, page, errors, frames, tap, dismissSplash } = await openContext({
      width: cfg.width,
      height: cfg.height,
      insets: cfg.insets,
    })
    try {
      await enterStageBattle(page, frames, tap, dismissSplash, 'stage-01')
      const incBox = await page.locator('#incoming').boundingBox()
      const spdBox = await page.locator('#speed').boundingBox()
      assert(incBox && spdBox, `${cfg.name}: missing #incoming or #speed`)
      const incPt = [Math.round(incBox.x + incBox.width / 2), Math.round(incBox.y + incBox.height / 2)]
      const spdPt = [Math.round(spdBox.x + spdBox.width / 2), Math.round(spdBox.y + spdBox.height / 2)]

      // Step 1: Real touch tap on #incoming arms scout
      const pre1 = await probeFiveElements(page, ...incPt)
      assert.equal(pre1.hit.insideIncoming, true, `${cfg.name}: incoming hit target`)
      await page.touchscreen.tap(...incPt)
      await frames(2)
      const afterArm = await probeFiveElements(page, ...spdPt)
      assert.equal(afterArm.hit.insideSpeed, true, `${cfg.name}: speed hit target`)
      assert.equal(afterArm.scout.hidden, false, `${cfg.name}: scout should open on 1st tap`)
      assert.equal(afterArm.scout.armed, 'true', `${cfg.name}: incoming should be armed`)
      assert.equal(afterArm.ring.visible, false, `${cfg.name}: ring must remain hidden`)
      assert.equal(afterArm.map.briefingVisible, false, `${cfg.name}: briefing hidden`)
      assert.equal(afterArm.wave, '0 / 6', `${cfg.name}: wave stays 0 / 6`)
      assert.equal(afterArm.gold, '250', `${cfg.name}: gold stays 250`)

      // Step 2: Real touch tap on #speed switches speed to 2× and unconditionally disarms #scout
      await page.touchscreen.tap(...spdPt)
      await frames(2)
      const afterSpeed = await probeFiveElements(page, ...incPt)
      assert.equal(afterSpeed.speed, '2×', `${cfg.name}: speed must advance to 2×`)
      assert.equal(afterSpeed.scout.hidden, true, `${cfg.name}: #speed must close #scout`)
      assert.equal(afterSpeed.scout.armed, null, `${cfg.name}: #speed must disarm #incoming`)
      assert.equal(afterSpeed.scout.expanded, 'false', `${cfg.name}: #speed must clear aria-expanded`)
      assert.equal(afterSpeed.ring.visible, false, `${cfg.name}: ring hidden after #speed`)
      assert.equal(afterSpeed.wave, '0 / 6', `${cfg.name}: wave unchanged after #speed`)
      assert.equal(afterSpeed.gold, '250', `${cfg.name}: gold unchanged after #speed`)

      // Step 3: Next real touch tap on #incoming MUST only re-arm (NEVER launch!)
      await page.touchscreen.tap(...incPt)
      await frames(2)
      const afterReopen = await probeFiveElements(page, ...incPt)
      assert.equal(afterReopen.hit.insideIncoming, true, `${cfg.name}: reopen incoming hit`)
      assert.equal(afterReopen.scout.hidden, false, `${cfg.name}: reopen must show #scout`)
      assert.equal(afterReopen.scout.armed, 'true', `${cfg.name}: reopen must set armed=true`)
      assert.equal(afterReopen.ring.visible, false, `${cfg.name}: ring stays hidden on reopen`)
      assert.equal(afterReopen.map.briefingVisible, false, `${cfg.name}: briefing stays hidden`)
      assert.equal(afterReopen.wave, '0 / 6', `${cfg.name}: 1st tap after #speed MUST NOT launch wave`)
      assert.equal(afterReopen.gold, '250', `${cfg.name}: gold unchanged on reopen`)
      if (cfg.shot) {
        await page.screenshot({ path: join(outDir, cfg.shot), animations: 'disabled' })
      }
      assert.deepEqual(errors, [])
      results.push({ name: cfg.name, speed: afterReopen.speed, wave: afterReopen.wave, gold: afterReopen.gold })
    } finally {
      await context.close()
    }
  }
  return results
}

/** PM Gate 2: Real touch on tower pads & hero real hit centers while #scout is open matches collapsed behavior. */
async function verifyGate2ScoutExpandedTargets() {
  const cases = [
    {
      name: '844x390-sym47-pine',
      width: 844,
      height: 390,
      insets: { top: 0, right: 47, bottom: 21, left: 47 },
      stageId: 'stage-01',
      field: millField,
      waves: 6,
      targetType: 'site',
      siteId: 'pine',
      mode: 'ready',
      checkTopBarGap: true,
      shot: 'r5-gate2-844x390-sym47-scout-pine.png',
    },
    {
      name: '844x390-sym59-pine',
      width: 844,
      height: 390,
      insets: { top: 0, right: 59, bottom: 21, left: 59 },
      stageId: 'stage-01',
      field: millField,
      waves: 6,
      targetType: 'site',
      siteId: 'pine',
      mode: 'ready',
      shot: 'r5-gate2-844x390-sym59-scout-pine.png',
    },
    {
      name: '844x320-r47-pine',
      width: 844,
      height: 320,
      insets: { top: 0, right: 47, bottom: 21, left: 0 },
      stageId: 'stage-01',
      field: millField,
      waves: 6,
      targetType: 'site',
      siteId: 'pine',
      mode: 'ready',
      shot: 'r5-gate2-844x320-scout-pine.png',
    },
    {
      name: '641x280-sym47-fern-ready',
      width: 641,
      height: 280,
      insets: { top: 0, right: 47, bottom: 21, left: 47 },
      stageId: 'stage-02',
      field: jadeField,
      waves: 7,
      targetType: 'site',
      siteId: 'fern',
      mode: 'ready',
      shot: 'r5-gate2-641x280-scout-fern-ready.png',
    },
    {
      name: '641x280-sym47-fern-early',
      width: 641,
      height: 280,
      insets: { top: 0, right: 47, bottom: 21, left: 47 },
      stageId: 'stage-02',
      field: jadeField,
      waves: 7,
      targetType: 'site',
      siteId: 'fern',
      mode: 'early',
      shot: 'r5-gate2-641x280-scout-fern-early.png',
    },
    {
      name: '641x280-sym47-saddle-early',
      width: 641,
      height: 280,
      insets: { top: 0, right: 47, bottom: 21, left: 47 },
      stageId: 'stage-06',
      field: frostStages['stage-06'].field,
      waves: 9,
      targetType: 'site',
      siteId: 'saddle',
      mode: 'early',
      shot: 'r5-gate2-641x280-scout-saddle-early.png',
    },
    {
      name: '641x280-sym47-ridge',
      width: 641,
      height: 280,
      insets: { top: 0, right: 47, bottom: 21, left: 47 },
      stageId: 'stage-01',
      field: millField,
      waves: 6,
      targetType: 'site',
      siteId: 'ridge',
      mode: 'ready',
      shot: 'r5-gate2-641x280-scout-ridge.png',
    },
    {
      name: '641x280-sym47-stage4-hero',
      width: 641,
      height: 280,
      insets: { top: 0, right: 47, bottom: 21, left: 47 },
      stageId: 'stage-04',
      field: frostStages['stage-04'].field,
      waves: 7,
      targetType: 'hero',
      mode: 'ready',
      shot: 'r5-gate2-641x280-stage4-hero.png',
    },
    {
      name: '844x320-r47-stage5-hero',
      width: 844,
      height: 320,
      insets: { top: 0, right: 47, bottom: 21, left: 0 },
      stageId: 'stage-05',
      field: frostStages['stage-05'].field,
      waves: 8,
      targetType: 'hero',
      mode: 'ready',
      shot: 'r5-gate2-844x320-stage5-hero.png',
    },
    {
      name: '844x320-r47-stage5-pillar',
      width: 844,
      height: 320,
      insets: { top: 0, right: 47, bottom: 21, left: 0 },
      stageId: 'stage-05',
      field: frostStages['stage-05'].field,
      waves: 8,
      targetType: 'site',
      siteId: 'pillar',
      mode: 'ready',
      shot: 'r5-gate2-844x320-stage5-pillar.png',
    },
  ]
  const results = []
  for (const c of cases) {
    const { context, page, errors, frames, tap, dismissSplash } = await openContext({
      width: c.width,
      height: c.height,
      insets: c.insets,
      unlockedSave: true,
    })
    try {
      await enterStageBattle(page, frames, tap, dismissSplash, c.stageId)
      const view = viewport(c.width, c.height, 2, c.insets)
      if (c.mode === 'early') {
        await launchWave(page, tap, { via: 'summon', label: c.name })
        for (let n = 0; n < 30 && !(await page.locator('#incoming').isVisible()); n++) {
          await frames(10)
        }
        assert(await page.locator('#incoming').isVisible(), `${c.name}: early #incoming not visible`)
      }
      const waveBefore = (await page.locator('#wave').textContent())?.trim()
      const goldBefore = (await page.locator('#gold').textContent())?.trim()
      let tx
      let ty
      let expectedRing = null
      if (c.targetType === 'site') {
        const site = c.field.sites.find((s) => s.id === c.siteId)
        assert(site, `${c.name}: missing site ${c.siteId}`)
        const sp = view.screen(site)
        tx = Math.round(sp.x)
        ty = Math.round(sp.y)
        expectedRing = `${site.name}塔位`
      } else {
        const hs = view.screen(c.field.onRoad(c.field.routeLength * c.field.startFraction))
        tx = Math.round(hs.x)
        ty = Math.round(hs.y - 14 * view.scale)
      }

      // Real touch tap on #incoming to open #scout
      await tap('#incoming')
      await frames(2)
      const scoutBox = await page.locator('#scout').boundingBox()
      const summonBox = await page.locator('#summon').boundingBox()
      assert(scoutBox && summonBox, `${c.name}: #scout or #summon missing`)
      assert(
        summonBox.width >= 44 && summonBox.height >= 44,
        `${c.name}: #summon smaller than 44x44 (${JSON.stringify(summonBox)})`,
      )
      assert(
        scoutBox.x >= view.safe.left - 0.5 &&
          scoutBox.y >= view.safe.top - 0.5 &&
          scoutBox.x + scoutBox.width <= view.safe.right + 0.5 &&
          scoutBox.y + scoutBox.height <= view.safe.bottom + 0.5,
        `${c.name}: #scout outside safe area`,
      )
      if (c.checkTopBarGap) {
        const headerBox = await page.locator('header').boundingBox()
        const pauseBox = await page.locator('#pause').boundingBox()
        assert(headerBox && pauseBox, `${c.name}: missing top bar boxes`)
        assert(
          scoutBox.height >= 44 && scoutBox.height <= 49.5,
          `${c.name}: top-bar #scout height ${scoutBox.height} outside 44..48px`,
        )
        assert(
          scoutBox.x >= headerBox.x + headerBox.width + 7.5,
          `${c.name}: top-bar #scout clearance from header ${(scoutBox.x - (headerBox.x + headerBox.width)).toFixed(1)} < 8px`,
        )
      }
      if (c.shot) {
        await page.screenshot({ path: join(outDir, c.shot), animations: 'disabled' })
      }

      // Probe elementFromPoint at exact target coordinate BEFORE real tap
      const beforeTap = await probeFiveElements(page, tx, ty)
      assert.equal(beforeTap.hit.tag, 'CANVAS', `${c.name}: target (${tx},${ty}) hit ${JSON.stringify(beforeTap.hit)} instead of CANVAS`)
      assert.equal(beforeTap.hit.insideScout, false, `${c.name}: target covered by #scout`)
      assert.equal(beforeTap.hit.insideSummon, false, `${c.name}: target covered by #summon`)

      // Real touchscreen tap at exact target coordinate
      await page.touchscreen.tap(tx, ty)
      await frames(2)
      const afterTap = await probeFiveElements(page, tx, ty)
      assert.equal(afterTap.scout.hidden, true, `${c.name}: real tap must close #scout`)
      assert.equal(afterTap.scout.armed, null, `${c.name}: real tap must disarm #incoming`)
      assert.equal(afterTap.wave, waveBefore, `${c.name}: wave changed (${waveBefore} -> ${afterTap.wave})`)
      assert.equal(afterTap.gold, goldBefore, `${c.name}: gold changed (${goldBefore} -> ${afterTap.gold})`)
      assert.equal(afterTap.map.briefingVisible, false, `${c.name}: briefing must remain hidden`)
      if (c.targetType === 'site') {
        assert.equal(afterTap.ring.visible, true, `${c.name}: ring must open on 1st tap`)
        assert.equal(afterTap.ring.label, expectedRing, `${c.name}: unexpected ring label`)
      } else {
        assert.equal(afterTap.movePressed, 'true', `${c.name}: tapping hero hit center must select move`)
        assert.equal(afterTap.ring.visible, false, `${c.name}: ring stays hidden when selecting hero`)
      }
      assert.deepEqual(errors, [])
      results.push({ name: c.name, pt: [tx, ty], wave: afterTap.wave, gold: afterTap.gold })
    } finally {
      await context.close()
    }
  }
  return results
}

/** PM Gate 3: Mouse hover on #incoming >= 305ms (without click) then 1st real touch tap MUST only arm, never launch. */
async function verifyGate3HoverThenFirstTouchArms() {
  const results = []
  for (const cfg of [
    {
      name: '844x390-dpr2-mobile',
      width: 844,
      height: 390,
      dpr: 2,
      isMobile: true,
      insets: { top: 0, right: 47, bottom: 21, left: 47 },
      blank: [705, 190],
      shot: 'r5-gate3-hover-then-touch-armed.png',
    },
    {
      name: '1280x720-dpr1-hybrid',
      width: 1280,
      height: 720,
      dpr: 1,
      isMobile: false,
      insets: null,
      blank: [920, 360],
    },
  ]) {
    const { context, page, errors, frames, tap, dismissSplash } = await openContext({
      width: cfg.width,
      height: cfg.height,
      dpr: cfg.dpr,
      insets: cfg.insets,
      isMobile: cfg.isMobile,
    })
    try {
      await enterStageBattle(page, frames, tap, dismissSplash, 'stage-01')
      const incBox = await page.locator('#incoming').boundingBox()
      assert(incBox, `${cfg.name}: missing #incoming`)
      const skull = [Math.round(incBox.x + incBox.width / 2), Math.round(incBox.y + incBox.height / 2)]

      // Sequence A: touch deploy -> mouse.move hover >= 305ms (no click) -> 1st real touch tap
      await page.mouse.move(...skull)
      await page.waitForTimeout(330)
      await frames(2)
      const hoveredA = await probeFiveElements(page, ...skull)
      assert.equal(hoveredA.scout.hidden, false, `${cfg.name} seqA: hover should open #scout`)
      assert.equal(hoveredA.scout.armed, null, `${cfg.name} seqA: hover must NOT arm`)
      assert.equal(hoveredA.wave, '0 / 6', `${cfg.name} seqA: hover wave unchanged`)
      assert.equal(hoveredA.gold, '250', `${cfg.name} seqA: hover gold unchanged`)

      await page.touchscreen.tap(...skull)
      await frames(2)
      const afterTapA = await probeFiveElements(page, ...skull)
      assert.equal(afterTapA.hit.insideIncoming, true, `${cfg.name} seqA: hit #incoming`)
      assert.equal(afterTapA.scout.hidden, false, `${cfg.name} seqA: 1st touch keeps #scout open`)
      assert.equal(afterTapA.scout.armed, 'true', `${cfg.name} seqA: 1st touch arms #incoming`)
      assert.equal(afterTapA.ring.visible, false, `${cfg.name} seqA: ring hidden`)
      assert.equal(afterTapA.map.briefingVisible, false, `${cfg.name} seqA: briefing hidden`)
      assert.equal(afterTapA.wave, '0 / 6', `${cfg.name} seqA: 1st touch after hover MUST NOT launch`)
      assert.equal(afterTapA.gold, '250', `${cfg.name} seqA: gold unchanged`)
      if (cfg.shot) {
        await page.screenshot({ path: join(outDir, cfg.shot), animations: 'disabled' })
      }

      // Sequence B: mouse.click blank canvas -> mouse.move hover >= 305ms -> 1st real touch tap -> arms (0 / 6) -> 2nd touch launches (1 / 6)
      await page.mouse.click(...cfg.blank)
      await frames(2)
      const dismissedB = await probeFiveElements(page, ...skull)
      assert.equal(dismissedB.scout.hidden, true, `${cfg.name} seqB: blank click closes #scout`)
      assert.equal(dismissedB.scout.armed, null, `${cfg.name} seqB: blank click clears armed`)

      await page.mouse.move(...skull)
      await page.waitForTimeout(330)
      await frames(2)
      const hoveredB = await probeFiveElements(page, ...skull)
      assert.equal(hoveredB.scout.hidden, false, `${cfg.name} seqB: hover opens #scout`)
      assert.equal(hoveredB.scout.armed, null, `${cfg.name} seqB: hover stays unarmed`)

      await page.touchscreen.tap(...skull)
      await frames(2)
      const afterTapB = await probeFiveElements(page, ...skull)
      assert.equal(afterTapB.scout.hidden, false, `${cfg.name} seqB: 1st touch keeps #scout open`)
      assert.equal(afterTapB.scout.armed, 'true', `${cfg.name} seqB: 1st touch arms`)
      assert.equal(afterTapB.wave, '0 / 6', `${cfg.name} seqB: 1st touch MUST NOT launch`)
      assert.equal(afterTapB.gold, '250', `${cfg.name} seqB: gold unchanged`)

      await page.touchscreen.tap(...skull)
      await frames(2)
      const afterLaunchB = await probeFiveElements(page, ...skull)
      assert.equal(afterLaunchB.wave, '1 / 6', `${cfg.name} seqB: 2nd touch launches wave 1`)
      assert.equal(afterLaunchB.scout.hidden, true, `${cfg.name} seqB: launch closes #scout`)
      assert.deepEqual(errors, [])
      results.push({ name: cfg.name, seqAWave: afterTapA.wave, seqBWave: afterTapB.wave, launched: afterLaunchB.wave })
    } finally {
      await context.close()
    }
  }
  return results
}

/** PM Gate 4: 390x844 portrait map (top 59, bottom 34, 6-stage 3-star + 2-badge save) extreme pan keeps star bars clear of #chapter-turn. */
async function verifyGate4PortraitAtlasChapterTurnClearance() {
  const width = 390
  const height = 844
  const insets = { top: 59, bottom: 34 }
  const { context, page, cdp, errors, frames, tap, dismissSplash } = await openContext({
    width,
    height,
    insets,
    unlockedSave: true,
  })
  const results = []
  try {
    await frames(2)
    await dismissSplash()
    await tap('#intro-skip')
    await frames(1)
    await tap('#title-start')
    await frames(2)

    const send = (type, x, y) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ x, y }] })

    for (const ch of [
      {
        title: '翠谷古道',
        stageId: 'stage-01',
        stageName: '风车哨所',
        shot: 'r5-gate4-390x844-atlas-ch1-pan.png',
        switchFirst: false,
      },
      {
        title: '霜脊隘口',
        stageId: 'stage-04',
        stageName: '白狼烽火台',
        shot: 'r5-gate4-390x844-atlas-ch2-pan.png',
        switchFirst: true,
      },
    ]) {
      if (ch.switchFirst) {
        await tap('#atlas .chapter-turn:not([hidden])')
        await frames(2)
      }
      assert.equal((await page.locator('#chapter-title').textContent())?.trim(), ch.title)
      const initialPan = await page.evaluate(() => document.getElementById('chart').style.transform)
      // Real CDP touch drag from (195, 532) to (110, 617)
      await send('touchStart', 195, 532)
      for (let i = 1; i <= 5; i++) await send('touchMove', 195 - 17 * i, 532 + 17 * i)
      await send('touchEnd')
      await frames(2)

      const geom = await page.evaluate((targetStage) => {
        const box = (el) => {
          if (!el || el.hidden) return null
          const r = el.getBoundingClientRect()
          return r.width > 0 && r.height > 0
            ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
            : null
        }
        const chart = document.getElementById('chart')
        const chartRect = chart.getBoundingClientRect()
        const turns = [...document.querySelectorAll('#atlas .chapter-turn')]
          .map((el) => ({ id: el.id, box: box(el) }))
          .filter((x) => x.box)
        const title = box(document.getElementById('chapter-title'))
        const tally = box(document.getElementById('tally'))
        const talents = box(document.getElementById('talents-open'))
        const back = box(document.getElementById('map-back'))
        const stages = Array.from(document.querySelectorAll('#chart [data-stage]')).map((el) => {
          const b = el.getBoundingClientRect()
          let left = b.left
          let top = b.top
          let right = b.right
          let bottom = b.bottom
          for (const child of el.children) {
            const cb = child.getBoundingClientRect()
            if (cb.width <= 0 || cb.height <= 0) continue
            left = Math.min(left, cb.left)
            top = Math.min(top, cb.top)
            right = Math.max(right, cb.right)
            bottom = Math.max(bottom, cb.bottom)
          }
          const sp = el.querySelector('span')?.getBoundingClientRect() ?? null
          return {
            stage: el.dataset.stage,
            left,
            top,
            right,
            bottom,
            span: sp ? { left: sp.left, top: sp.top, right: sp.right, bottom: sp.bottom } : null,
          }
        })
        const target = stages.find((s) => s.stage === targetStage)
        return {
          pan: chart.style.transform,
          chart: { left: chartRect.left, top: chartRect.top, right: chartRect.right, bottom: chartRect.bottom },
          turns,
          title,
          tally,
          talents,
          back,
          stages,
          target,
        }
      }, ch.stageId)

      assert.notEqual(geom.pan, initialPan, `${ch.title}: map pan was not applied`)
      assert(
        geom.chart.left <= 0.5 &&
          geom.chart.top <= 0.5 &&
          geom.chart.right >= width - 0.5 &&
          geom.chart.bottom >= height - 0.5,
        `${ch.title}: chart lost full-bleed after pan`,
      )
      for (const s of geom.stages) {
        assert(
          s.left >= -0.5 && s.right <= width + 0.5 && s.top >= 58.5 && s.bottom <= 810.5,
          `${ch.title}: ${s.stage} outside portrait safe area: ${JSON.stringify(s)}`,
        )
        const chromeBoxes = [
          ...geom.turns.map((t) => ['#' + t.id, t.box]),
          ['#chapter-title', geom.title],
          ['#tally', geom.tally],
          ['#talents-open', geom.talents],
          ['#map-back', geom.back],
        ].filter(([, b]) => b)
        for (const [bName, box] of chromeBoxes) {
          const hit = s.right > box.left && s.left < box.right && s.bottom > box.top && s.top < box.bottom
          assert.equal(hit, false, `${ch.title}: ${s.stage} overlaps ${bName}`)
        }
      }
      await page.screenshot({ path: join(outDir, ch.shot), animations: 'disabled' })

      assert(geom.target?.span, `${ch.title}: missing star bar for ${ch.stageId}`)
      const tapX = Math.round(geom.target.span.left + (geom.target.span.right - geom.target.span.left) * 0.25)
      const tapY = Math.round((geom.target.span.top + geom.target.span.bottom) / 2)
      const before = await probeFiveElements(page, tapX, tapY)
      assert.equal(
        before.hit.closestStage,
        ch.stageId,
        `${ch.title}: star-bar left-1/4 hit ${JSON.stringify(before.hit)} instead of ${ch.stageId}`,
      )
      assert.equal(before.hit.insideChapterTurn, false, `${ch.title}: star-bar left-1/4 occluded by #chapter-turn`)

      await page.touchscreen.tap(tapX, tapY)
      await frames(2)
      const after = await probeFiveElements(page, tapX, tapY)
      assert.equal(after.map.briefingVisible, true, `${ch.title}: tapping star bar must open briefing`)
      assert.equal(after.map.stageName, ch.stageName, `${ch.title}: unexpected briefing stage name`)
      assert.equal(after.map.chapterTitle, ch.title, `${ch.title}: tapping star bar MUST NOT turn chapter`)
      assert.equal(after.ring.visible, false, `${ch.title}: ring hidden`)
      assert.equal(after.wave, before.wave, `${ch.title}: wave unchanged`)
      assert.equal(after.gold, before.gold, `${ch.title}: gold unchanged`)

      await tap('#brief-back')
      await frames(2)
      results.push({ chapter: ch.title, stageId: ch.stageId, stageName: after.map.stageName, tap: [tapX, tapY] })
    }
    assert.deepEqual(errors, [])
    return results
  } finally {
    await context.close()
  }
}

/** PM Gate 5 (P2): 568x320 left:47 bottom:21 keeps #incoming + right pill clear of entry hero (85, 413) & combat line x=74..85. */
async function verifyGate5EntryHeroAndCombatLineClearance() {
  const width = 568
  const height = 320
  const insets = { top: 0, right: 0, bottom: 21, left: 47 }
  const { context, page, errors, frames, tap, dismissSplash } = await openContext({
    width,
    height,
    insets,
  })
  try {
    await enterStageBattle(page, frames, tap, dismissSplash, 'stage-01')
    const view = viewport(width, height, 2, insets)

    // Verify right pill has Designer's 4px gap from #incoming countdown ring
    const badgeAndPill = await page.evaluate(() => {
      const inc = document.getElementById('incoming')
      const pill = document.getElementById('incoming-pill')
      const ib = inc.getBoundingClientRect()
      const pb = pill.getBoundingClientRect()
      return {
        pillDir: inc.dataset.pill,
        badge: { left: ib.left, top: ib.top, right: ib.right, bottom: ib.bottom },
        pill: { left: pb.left, top: pb.top, right: pb.right, bottom: pb.bottom },
      }
    })
    assert.equal(badgeAndPill.pillDir, 'right', `568x320-l47 expected right pill, got ${badgeAndPill.pillDir}`)
    const sideGap = badgeAndPill.pill.left - badgeAndPill.badge.right
    assert(sideGap >= 3.5 && sideGap <= 5.5, `568x320-l47 expected 4px right pill gap, got ${sideGap.toFixed(2)}px`)

    // Move Kaelen to approach start (85, 413) using real touch taps
    const ep = view.screen(point(spawn.x, spawn.y))
    await tap('#powers [data-power="move"]')
    await frames(1)
    await page.touchscreen.tap(Math.round(ep.x), Math.round(ep.y))
    await frames(90)
    await page.screenshot({ path: join(outDir, 'r5-gate5-568x320-l47-entry-hero-right-pill.png'), animations: 'disabled' })

    // Real tap on Kaelen's real hit center (ep.x, ep.y - 14 * view.scale) MUST select move, NOT open #scout!
    const hx = Math.round(ep.x)
    const hy = Math.round(ep.y - 14 * view.scale)
    const beforeHeroTap = await probeFiveElements(page, hx, hy)
    assert.equal(beforeHeroTap.hit.tag, 'CANVAS', `entry hero center (${hx},${hy}) occluded by ${JSON.stringify(beforeHeroTap.hit)}`)
    assert.equal(beforeHeroTap.hit.insideIncoming, false, 'entry hero center occluded by #incoming')
    await page.touchscreen.tap(hx, hy)
    await frames(2)
    const afterHeroTap = await probeFiveElements(page, hx, hy)
    assert.equal(afterHeroTap.movePressed, 'true', 'tapping entry hero must select move')
    assert.equal(afterHeroTap.scout.hidden, true, 'tapping entry hero must NOT open #scout')
    assert.equal(afterHeroTap.wave, '0 / 6', 'wave stays 0 / 6')
    assert.equal(afterHeroTap.gold, '250', 'gold stays 250')
    await tap('#cancel')
    await frames(1)

    // Launch wave 1 and verify first frame of early-call #incoming (+N) does not cover combat line x=74..85
    await launchWave(page, tap, { via: 'summon', label: 'gate5' })
    for (let n = 0; n < 30 && !(await page.locator('#incoming').isVisible()); n++) {
      await frames(10)
    }
    assert(await page.locator('#incoming').isVisible(), 'gate5: early #incoming should appear')
    await page.screenshot({ path: join(outDir, 'r5-gate5-568x320-l47-early-combat-line.png'), animations: 'disabled' })
    const earlyBoxes = await page.evaluate(() => {
      const ib = document.getElementById('incoming').getBoundingClientRect()
      const pb = document.getElementById('incoming-pill').getBoundingClientRect()
      return [
        { left: ib.left, top: ib.top, right: ib.right, bottom: ib.bottom },
        { left: pb.left, top: pb.top, right: pb.right, bottom: pb.bottom },
      ]
    })
    for (const wx of [74, 80, 85]) {
      const rp = view.screen(point(wx, spawn.y))
      for (const b of earlyBoxes) {
        const hit = rp.x >= b.left && rp.x <= b.right && rp.y >= b.top && rp.y <= b.bottom
        assert.equal(hit, false, `gate5: early #incoming covers combat line x=${wx} (${rp.x.toFixed(1)},${rp.y.toFixed(1)})`)
      }
    }
    assert.deepEqual(errors, [])
    return { ok: true, pillDir: badgeAndPill.pillDir, sideGap: Number(sideGap.toFixed(2)), heroHitCenter: [hx, hy] }
  } finally {
    await context.close()
  }
}

/**
 * iOS standalone bottom-chin contract check (simulated 750px WebKit ICB truncation on 393x852 screen).
 * Note: Headless Chromium cannot natively reproduce iOS WebKit's standalone ICB shrink bug; this test
 * injects a 750px ICB truncation style + mocked innerHeight/vv.height=750 to verify that our JS/CSS
 * html[data-standalone="true"] + --ios-standalone-h: 852px override recovers full 852px across title,
 * atlas, and battle (while disabling that override under the same 750px ICB fails assertFullBleed with
 * a 102px bottom black chin). Real-device iOS WebKit behavior still requires final Owner hardware check.
 */
async function verifyIosStandaloneChinRecovery() {
  const width = 393
  const height = 852
  const dpr = 2
  const insets = { top: 59, bottom: 34 }
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: dpr,
    hasTouch: true,
    isMobile: true,
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  })
  const page = await context.newPage()
  const errors = []
  page.on('console', (m) => {
    if (['warning', 'error'].includes(m.type())) errors.push(m.text())
  })
  page.on('pageerror', (e) => errors.push(e.message))
  const cdp = await context.newCDPSession(page)
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets })
  await page.addInitScript(frameClock)
  await page.addInitScript(standalonePatch)
  await page.addInitScript(() => {
    Object.defineProperty(window, 'screen', {
      configurable: true,
      value: { width: 393, height: 852, availWidth: 393, availHeight: 852 },
    })
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 393 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 750 })
    if (window.visualViewport) {
      Object.defineProperty(window.visualViewport, 'width', { configurable: true, value: 393 })
      Object.defineProperty(window.visualViewport, 'height', { configurable: true, value: 750 })
      Object.defineProperty(window.visualViewport, 'offsetTop', { configurable: true, value: 0 })
      Object.defineProperty(window.visualViewport, 'offsetLeft', { configurable: true, value: 0 })
    }
  })

  try {
    await page.goto(url)
    // Simulate WebKit's truncated 750px ICB (100% / 100lvh resolving to 750px without standalone override).
    // Specificity matches base html/body/main and #battle-dialog:has(#atlas:not([hidden])), so only
    // html[data-standalone='true'] + var(--ios-standalone-h) overrides it to 852px.
    await page.addStyleTag({
      content:
        'html, body, main { height: 750px; min-height: 750px; }\n' +
        '#battle-dialog:has(#atlas:not([hidden])) { height: 750px; min-height: 750px; }',
    })
    const frames = (n) => page.evaluate((count) => window.advanceFrames(count), n)
    const tap = async (selector) => {
      const b = await page.locator(selector).boundingBox()
      assert(b && b.width >= 44 && b.height >= 44, `ios-standalone: tap target too small: ${selector}`)
      await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2)
    }
    await frames(2)
    if (await page.locator('#intro-splash').isVisible()) {
      const sb = await page.locator('#intro-splash').boundingBox()
      await page.touchscreen.tap(sb.x + sb.width / 2, sb.y + sb.height * 0.72)
      await page.locator('#intro-splash').waitFor({ state: 'hidden', timeout: 2500 })
      await frames(2)
    }
    await tap('#intro-skip')
    await frames(2)

    const rootMeta = await page.evaluate(() => {
      const root = document.documentElement
      const cs = getComputedStyle(root)
      const mainRect = document.querySelector('main').getBoundingClientRect()
      const titleCanvas = document.getElementById('title-canvas')
      return {
        standaloneAttr: root.dataset.standalone,
        iosStandaloneH: cs.getPropertyValue('--ios-standalone-h').trim(),
        vvBottomGap: cs.getPropertyValue('--vv-bottom-gap').trim(),
        mainH: mainRect.height,
        titleCanvasH: titleCanvas.getBoundingClientRect().height,
        titleCanvasPixelsH: titleCanvas.height,
      }
    })
    assert.equal(rootMeta.standaloneAttr, 'true', 'ios-standalone: html[data-standalone] must be true')
    assert.equal(rootMeta.iosStandaloneH, '852px', 'ios-standalone: --ios-standalone-h must be 852px')
    assert.equal(rootMeta.vvBottomGap, '0px', 'ios-standalone: --vv-bottom-gap must remain 0px')
    assert(Math.abs(rootMeta.mainH - 852) < 0.5, `ios-standalone: <main> height ${rootMeta.mainH} != 852`)
    assert(Math.abs(rootMeta.titleCanvasH - 852) < 0.5, `ios-standalone: #title-canvas height ${rootMeta.titleCanvasH} != 852`)
    assert.equal(rootMeta.titleCanvasPixelsH, 852 * dpr, 'ios-standalone: #title-canvas backing height != 1704')

    const titleRes = await assertFullBleed(page, {
      width,
      height,
      insets,
      scene: 'title',
      label: 'ios-standalone-852',
      screenshotPath: join(outDir, 'title-ios-standalone-852.png'),
    })

    // Honest negative control under the same simulated 750px ICB: removing data-standalone + --ios-standalone-h
    // reproduces the 102px bottom black chin (main height drops to 750px) and assertFullBleed MUST fail.
    await page.evaluate(() => {
      document.documentElement.removeAttribute('data-standalone')
      document.documentElement.style.removeProperty('--ios-standalone-h')
    })
    await frames(2)
    let negFailed = false
    let negReason = ''
    try {
      await assertFullBleed(page, { width, height, insets, scene: 'title', label: 'ios-standalone-750-neg' })
    } catch (err) {
      negFailed = true
      negReason = err.message
    }
    assert.equal(negFailed, true, 'ios-standalone negative control: 750px truncated ICB without override MUST fail')
    // Restore override via resize event so syncVisualViewport re-applies data-standalone + --ios-standalone-h
    await page.evaluate(() => window.dispatchEvent(new Event('resize')))
    await frames(2)

    await tap('#title-start')
    await frames(2)
    const atlasH = await page.evaluate(() => document.getElementById('atlas').getBoundingClientRect().height)
    assert(Math.abs(atlasH - 852) < 0.5, `ios-standalone: #atlas height ${atlasH} != 852`)
    const atlasRes = await assertFullBleed(page, {
      width,
      height,
      insets,
      scene: 'atlas',
      label: 'ios-standalone-852',
      screenshotPath: join(outDir, 'atlas-ios-standalone-852.png'),
    })

    await tap('#chart [data-stage="stage-01"]')
    await frames(1)
    await tap('#deploy')
    await frames(2)
    const battleMeta = await page.evaluate(() => {
      const c = document.querySelector('main > canvas')
      return { rectH: c.getBoundingClientRect().height, pixelsH: c.height }
    })
    assert(Math.abs(battleMeta.rectH - 852) < 0.5, `ios-standalone: battle canvas height ${battleMeta.rectH} != 852`)
    assert.equal(battleMeta.pixelsH, 852 * dpr, 'ios-standalone: battle canvas backing height != 1704')
    const battleRes = await assertFullBleed(page, {
      width,
      height,
      insets,
      scene: 'battle',
      label: 'ios-standalone-852',
      screenshotPath: join(outDir, 'battle-ios-standalone-852.png'),
    })
    assert.deepEqual(errors, [], 'ios-standalone: unexpected errors')
    return {
      ok: true,
      simulatedIcbTruncatedTo750px: true,
      icbNegControlRejected: negFailed,
      icbNegReason: negReason,
      rootMeta,
      title: titleRes.edgeStats.outermost,
      atlas: atlasRes.edgeStats.outermost,
      battle: battleRes.edgeStats.outermost,
    }
  } finally {
    await context.close()
  }
}

/** Safari floating bottom bar (layout 390x844, vv.height=730, safe bottom=34): full-bleed 844px bg + interactive HUD <= 696px */
async function verifySafariFloatingBottomBar() {
  const width = 390
  const height = 844
  const vvH = 730
  const insets = { top: 59, bottom: 34 }
  const safeBottomLimit = vvH - insets.bottom // 696
  const { context, page, errors, frames, tap, dismissSplash } = await openContext({
    width,
    height,
    insets,
    unlockedSave: true,
  })
  const applyVv = async () => {
    await page.evaluate((targetH) => {
      Object.defineProperty(visualViewport, 'width', { configurable: true, value: 390 })
      Object.defineProperty(visualViewport, 'height', { configurable: true, value: targetH })
      Object.defineProperty(visualViewport, 'offsetTop', { configurable: true, value: 0 })
      Object.defineProperty(visualViewport, 'offsetLeft', { configurable: true, value: 0 })
      visualViewport.dispatchEvent(new Event('resize'))
    }, vvH)
    await page.waitForTimeout(100)
    await frames(2)
  }

  try {
    await frames(2)
    await dismissSplash()
    await tap('#intro-skip')
    await frames(2)
    await applyVv()

    // Title: background full-bleed 844px, buttons & #title-footer strictly <= 696px
    const titleGeom = await page.evaluate(() => {
      const box = (sel) => {
        const el = document.querySelector(sel)
        if (!el) return null
        const r = el.getBoundingClientRect()
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, height: r.height }
      }
      return {
        main: box('main'),
        titleCanvas: box('#title-canvas'),
        start: box('#title-start'),
        briefing: box('#title-briefing'),
        replay: box('#title-replay'),
        footer: box('#title-footer'),
      }
    })
    assert(Math.abs(titleGeom.main.height - height) < 0.5, `safari-bar title: <main> clipped to ${titleGeom.main.height}`)
    assert(Math.abs(titleGeom.titleCanvas.height - height) < 0.5, `safari-bar title: #title-canvas clipped to ${titleGeom.titleCanvas.height}`)
    for (const [k, b] of [
      ['#title-start', titleGeom.start],
      ['#title-briefing', titleGeom.briefing],
      ['#title-replay', titleGeom.replay],
      ['#title-footer', titleGeom.footer],
    ]) {
      assert(b && b.bottom <= safeBottomLimit + 0.5, `safari-bar title: ${k} bottom ${b?.bottom} > ${safeBottomLimit}`)
    }
    await assertFullBleed(page, { width, height, insets, scene: 'title', label: 'safari-bar-730' })

    // Atlas: #atlas full-bleed 844px, map buttons & pins strictly <= 696px
    await tap('#title-start')
    await frames(2)
    const atlasGeom = await page.evaluate(() => {
      const box = (el) => {
        const r = el.getBoundingClientRect()
        return { top: r.top, bottom: r.bottom, height: r.height }
      }
      const stages = Array.from(document.querySelectorAll('#chart [data-stage]')).map((el) => {
        let bottom = el.getBoundingClientRect().bottom
        for (const ch of el.children) {
          const cb = ch.getBoundingClientRect()
          if (cb.height > 0) bottom = Math.max(bottom, cb.bottom)
        }
        return { stage: el.dataset.stage, bottom }
      })
      return {
        atlas: box(document.getElementById('atlas')),
        mapBack: box(document.getElementById('map-back')),
        talentsOpen: box(document.getElementById('talents-open')),
        chapterTurns: [...document.querySelectorAll('#atlas .chapter-turn')]
          .filter((el) => !el.hidden)
          .map((el) => box(el)),
        stages,
      }
    })
    assert(Math.abs(atlasGeom.atlas.height - height) < 0.5, `safari-bar atlas: #atlas clipped to ${atlasGeom.atlas.height}`)
    assert(atlasGeom.mapBack.bottom <= safeBottomLimit + 0.5, `safari-bar atlas: #map-back bottom ${atlasGeom.mapBack.bottom} > ${safeBottomLimit}`)
    assert(atlasGeom.talentsOpen.bottom <= safeBottomLimit + 0.5, `safari-bar atlas: #talents-open bottom ${atlasGeom.talentsOpen.bottom} > ${safeBottomLimit}`)
    for (const turnBox of atlasGeom.chapterTurns) {
      assert(turnBox.bottom <= safeBottomLimit + 0.5, `safari-bar atlas: chapter-turn bottom ${turnBox.bottom} > ${safeBottomLimit}`)
    }
    for (const s of atlasGeom.stages) {
      assert(s.bottom <= safeBottomLimit + 0.5, `safari-bar atlas: ${s.stage} bottom ${s.bottom} > ${safeBottomLimit}`)
    }
    await assertFullBleed(page, { width, height, insets, scene: 'atlas', label: 'safari-bar-730' })

    // Briefing dialog stays <= 696px
    await tap('#chart [data-stage="stage-01"]')
    await frames(2)
    const dialogBottom = await page.evaluate(() => document.getElementById('battle-dialog').getBoundingClientRect().bottom)
    assert(dialogBottom <= safeBottomLimit + 0.5, `safari-bar briefing: dialog bottom ${dialogBottom} > ${safeBottomLimit}`)

    // Battle: canvas full-bleed 844px, #powers & #incoming strictly <= 696px
    await tap('#deploy')
    await frames(2)
    const battleGeom = await page.evaluate(() => {
      const box = (sel) => {
        const el = document.querySelector(sel)
        if (!el) return null
        const r = el.getBoundingClientRect()
        return { top: r.top, bottom: r.bottom, height: r.height }
      }
      return {
        canvas: box('main > canvas'),
        powers: box('#powers'),
        incoming: box('#incoming'),
        pill: box('#incoming-pill'),
      }
    })
    assert(Math.abs(battleGeom.canvas.height - height) < 0.5, `safari-bar battle: canvas clipped to ${battleGeom.canvas.height}`)
    assert(battleGeom.powers.bottom <= safeBottomLimit + 0.5, `safari-bar battle: #powers bottom ${battleGeom.powers.bottom} > ${safeBottomLimit}`)
    assert(battleGeom.incoming.bottom <= safeBottomLimit + 0.5, `safari-bar battle: #incoming bottom ${battleGeom.incoming.bottom} > ${safeBottomLimit}`)
    assert(battleGeom.pill.bottom <= safeBottomLimit + 0.5, `safari-bar battle: #incoming-pill bottom ${battleGeom.pill.bottom} > ${safeBottomLimit}`)
    await assertFullBleed(page, { width, height, insets, scene: 'battle', label: 'safari-bar-730' })

    assert.deepEqual(errors, [], 'safari-bar: unexpected errors')
    return { ok: true, safeBottomLimit, titleFooterBottom: Number(titleGeom.footer.bottom.toFixed(1)), battlePowersBottom: Number(battleGeom.powers.bottom.toFixed(1)) }
  } finally {
    await context.close()
  }
}

/** Post-first-paint viewport height expansion (730 -> 844): #title-canvas, #atlas, battle <canvas> pixel height syncs to 844 * dpr */
async function verifyPostFirstPaintHeightExpansion() {
  const width = 390
  const startH = 730
  const endH = 844
  const dpr = 2
  const insets = { top: 59, bottom: 34 }
  const { context, page, errors, frames, tap, dismissSplash } = await openContext({
    width,
    height: startH,
    dpr,
    insets,
  })
  try {
    await frames(2)
    await dismissSplash()
    await tap('#intro-skip')
    await frames(2)

    // 1. Expand on Title: 730 -> 844
    const titleBefore = await page.evaluate(() => document.getElementById('title-canvas').height)
    assert.equal(titleBefore, startH * dpr, 'post-paint: initial #title-canvas height != 730*2')
    await page.setViewportSize({ width, height: endH })
    await page.waitForFunction(
      (eh) => document.getElementById('title-canvas')?.height === eh,
      endH * dpr,
      { polling: 20, timeout: 4000 },
    )
    await frames(2)
    await assertFullBleed(page, { width, height: endH, insets, scene: 'title', label: 'post-paint-expand' })

    // 2. Shrink back to 730, open Atlas, then expand 730 -> 844
    await page.setViewportSize({ width, height: startH })
    await frames(2)
    await tap('#title-start')
    await frames(2)
    await page.setViewportSize({ width, height: endH })
    await page.waitForFunction(
      (eh) => Math.abs(document.getElementById('atlas').getBoundingClientRect().height - eh) < 0.5,
      endH,
      { polling: 20, timeout: 4000 },
    )
    await frames(2)
    await assertFullBleed(page, { width, height: endH, insets, scene: 'atlas', label: 'post-paint-expand' })

    // 3. Shrink back to 730, enter Battle, then expand 730 -> 844
    await page.setViewportSize({ width, height: startH })
    await frames(2)
    await tap('#chart [data-stage="stage-01"]')
    await frames(1)
    await tap('#deploy')
    await frames(2)
    const battleBefore = await page.evaluate(() => document.querySelector('main > canvas').height)
    assert.equal(battleBefore, startH * dpr, 'post-paint: initial battle canvas height != 730*2')
    await page.setViewportSize({ width, height: endH })
    await page.waitForFunction(
      (eh) => document.querySelector('main > canvas')?.height === eh,
      endH * dpr,
      { polling: 20, timeout: 4000 },
    )
    await frames(2)
    await assertFullBleed(page, { width, height: endH, insets, scene: 'battle', label: 'post-paint-expand' })

    assert.deepEqual(errors, [], 'post-paint-expand: unexpected errors')
    return { ok: true, expandedPixelHeight: endH * dpr }
  } finally {
    await context.close()
  }
}

/** Title version & copyright footer (#title-footer) layout, safe-area & anti-collision verification + Designer screenshots */
async function verifyTitleFooterMatrixAndScreenshots() {
  const rectsOverlap = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
  const cases = [
    {
      name: 'desktop-1280x720',
      width: 1280,
      height: 720,
      dpr: 1,
      isMobile: false,
      insets: null,
      mode: 'mouse',
      shot: 'title-desktop-1280x720.png',
    },
    {
      name: 'portrait-390x844-safe',
      width: 390,
      height: 844,
      dpr: 2,
      isMobile: true,
      insets: { top: 59, bottom: 34 },
      mode: 'touch',
      shot: 'title-portrait-390x844-safe.png',
    },
    {
      name: 'portrait-320x568-safe',
      width: 320,
      height: 568,
      dpr: 2,
      isMobile: true,
      insets: { top: 20, bottom: 16 },
      mode: 'touch',
      shot: 'title-portrait-320x568-safe.png',
    },
    {
      name: 'landscape-844x390-safe',
      width: 844,
      height: 390,
      dpr: 2,
      isMobile: true,
      insets: { left: 59, right: 59, bottom: 21 },
      mode: 'touch',
      shot: 'title-landscape-844x390-safe.png',
    },
    {
      name: 'desktop-1280x720-keys',
      width: 1280,
      height: 720,
      dpr: 1,
      isMobile: false,
      insets: null,
      mode: 'keys',
      shot: 'title-desktop-keys-hints.png',
    },
    {
      name: 'portrait-390x844-keys',
      width: 390,
      height: 844,
      dpr: 2,
      isMobile: true,
      insets: { top: 59, bottom: 34 },
      mode: 'keys',
      shot: 'title-portrait-390x844-keys-hints.png',
    },
    {
      name: 'portrait-390x844-gamepad',
      width: 390,
      height: 844,
      dpr: 2,
      isMobile: true,
      insets: { top: 59, bottom: 34 },
      mode: 'gamepad',
      shot: null,
    },
    {
      name: 'portrait-320x568-keys',
      width: 320,
      height: 568,
      dpr: 2,
      isMobile: true,
      insets: { top: 20, bottom: 16 },
      mode: 'keys',
      shot: null,
    },
    {
      name: 'landscape-844x390-gamepad',
      width: 844,
      height: 390,
      dpr: 2,
      isMobile: true,
      insets: { left: 59, right: 59, bottom: 21 },
      mode: 'gamepad',
      shot: 'title-landscape-844x390-gamepad-hints.png',
    },
  ]

  const results = []
  for (const c of cases) {
    const { context, page, errors, frames, tap, dismissSplash } = await openContext({
      width: c.width,
      height: c.height,
      dpr: c.dpr,
      insets: c.insets,
      isMobile: c.isMobile,
    })
    try {
      await frames(2)
      if (c.mode === 'gamepad') {
        await page.evaluate(() => {
          const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }))
          const pad = { buttons, axes: [0, 0, 0, 0], connected: true, index: 0, mapping: 'standard' }
          Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad] })
          window.dispatchEvent(new Event('gamepadconnected'))
          window.__tapPad = (idx) => {
            buttons[idx] = { pressed: true, value: 1 }
            window.advanceFrames(2)
            buttons[idx] = { pressed: false, value: 0 }
            window.advanceFrames(1)
          }
        })
      }
      await dismissSplash()
      await tap('#intro-skip')
      await frames(2)
      assert(await page.locator('#title-screen').isVisible(), `${c.name}: title screen visible`)

      if (c.mode === 'keys') {
        await page.keyboard.press('ArrowDown')
        await frames(2)
        assert.equal(await page.locator('main').getAttribute('data-input'), 'keys', `${c.name}: keys mode`)
      } else if (c.mode === 'gamepad') {
        await page.evaluate(() => window.__tapPad(13)) // D-pad down
        await frames(2)
        assert.equal(await page.locator('main').getAttribute('data-input'), 'gamepad', `${c.name}: gamepad mode`)
      }

      const geom = await page.evaluate(() => {
        const rectOf = (el) => {
          if (!el) return null
          const r = el.getBoundingClientRect()
          return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }
        }
        const footer = document.getElementById('title-footer')
        const hints = document.getElementById('input-hints')
        const actions = Array.from(document.querySelectorAll('.title-actions button')).map((b) => ({
          id: b.id,
          rect: rectOf(b),
        }))
        const hintsVisible = !!hints && hints.checkVisibility({ visibilityProperty: true })
        return {
          text: footer?.textContent?.trim() ?? '',
          footer: rectOf(footer),
          footerOverflowX: footer ? footer.scrollWidth > footer.clientWidth + 1 : true,
          hints: hintsVisible ? rectOf(hints) : null,
          actions,
        }
      })

      assert.equal(geom.text, expectedFooterText, `${c.name}: unexpected #title-footer text "${geom.text}"`)
      assert(geom.footer && geom.footer.width > 0 && geom.footer.height > 0, `${c.name}: missing #title-footer`)
      assert.equal(geom.footerOverflowX, false, `${c.name}: #title-footer overflows horizontally`)

      const safe = {
        left: c.insets?.left ?? 0,
        top: c.insets?.top ?? 0,
        right: c.width - (c.insets?.right ?? 0),
        bottom: c.height - (c.insets?.bottom ?? 0),
      }
      assert(
        geom.footer.left >= safe.left - 0.5 &&
          geom.footer.top >= safe.top - 0.5 &&
          geom.footer.right <= safe.right + 0.5 &&
          geom.footer.bottom <= safe.bottom + 0.5,
        `${c.name}: #title-footer ${JSON.stringify(geom.footer)} outside safe ${JSON.stringify(safe)}`,
      )

      // Check clearance from all .title-actions buttons (including 6px focus ring: 3px outline + 3px offset)
      const isPortraitHints = (c.mode === 'keys' || c.mode === 'gamepad') && c.width < 1080 && c.height > 480
      const minBtnGap = isPortraitHints ? 6 : 8
      let minObservedBtnGap = Infinity
      for (const a of geom.actions) {
        const focusRingBox = {
          left: a.rect.left - 6,
          top: a.rect.top - 6,
          right: a.rect.right + 6,
          bottom: a.rect.bottom + 6,
        }
        assert.equal(
          rectsOverlap(geom.footer, focusRingBox),
          false,
          `${c.name}: #title-footer overlaps ${a.id} focus ring (${JSON.stringify(geom.footer)} vs ${JSON.stringify(focusRingBox)})`,
        )
        const vGap = geom.footer.top - focusRingBox.bottom
        if (vGap < minObservedBtnGap) minObservedBtnGap = vGap
        assert(
          vGap >= minBtnGap - 0.5,
          `${c.name}: #title-footer vertical clearance from ${a.id} focus ring is ${vGap.toFixed(1)}px < ${minBtnGap}px`,
        )
      }

      let hintsGap = null
      if (geom.hints) {
        assert.equal(
          rectsOverlap(geom.footer, geom.hints),
          false,
          `${c.name}: #title-footer overlaps #input-hints (${JSON.stringify(geom.footer)} vs ${JSON.stringify(geom.hints)})`,
        )
        if (isPortraitHints) {
          hintsGap = geom.hints.top - geom.footer.bottom
          assert(
            hintsGap >= 6 - 0.5,
            `${c.name}: portrait #title-footer gap to #input-hints is ${hintsGap.toFixed(1)}px < 6px`,
          )
        } else {
          hintsGap = Math.max(
            geom.hints.left - geom.footer.right,
            geom.footer.left - geom.hints.right,
            geom.footer.top - geom.hints.bottom,
            geom.hints.top - geom.footer.bottom,
          )
          assert(hintsGap >= 8 - 0.5, `${c.name}: #title-footer gap to #input-hints is ${hintsGap.toFixed(1)}px < 8px`)
        }
      }

      if (c.shot) {
        await page.screenshot({ path: join(outDir, c.shot), animations: 'disabled' })
      }
      assert.deepEqual(errors, [], `${c.name}: unexpected errors`)
      results.push({
        name: c.name,
        text: geom.text,
        minBtnFocusGapPx: Number(minObservedBtnGap.toFixed(1)),
        hintsGapPx: hintsGap !== null ? Number(hintsGap.toFixed(1)) : null,
      })
    } finally {
      await context.close()
    }
  }
  return results
}

/** PR #22 R2 Fix 1: Open #atlas at 390x844 (top 59, bottom 34, Ch2 unlocked) -> shrink vv 844->664 -> pan + tap star bar -> restore 844 */
async function verifyAtlasOpenThenSafariBarCycle() {
  const width = 390
  const height = 844
  const insets = { top: 59, bottom: 34 }
  const shrunkVvH = 664
  const safeBottom664 = shrunkVvH - insets.bottom // 630
  const { context, page, cdp, errors, frames, tap, dismissSplash } = await openContext({
    width,
    height,
    insets,
    unlockedSave: true,
  })
  const setVvHeight = async (targetH) => {
    await page.evaluate((h) => {
      Object.defineProperty(visualViewport, 'width', { configurable: true, value: 390 })
      Object.defineProperty(visualViewport, 'height', { configurable: true, value: h })
      Object.defineProperty(visualViewport, 'offsetTop', { configurable: true, value: 0 })
      Object.defineProperty(visualViewport, 'offsetLeft', { configurable: true, value: 0 })
      visualViewport.dispatchEvent(new Event('resize'))
    }, targetH)
    await page.waitForTimeout(100)
    await frames(2)
  }
  const readAtlasState = () =>
    page.evaluate(() => {
      const box = (el) => {
        const r = el.getBoundingClientRect()
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }
      }
      const atlas = box(document.getElementById('atlas'))
      const chart = document.getElementById('chart')
      const turns = [...document.querySelectorAll('#atlas .chapter-turn')]
        .filter((el) => !el.hidden)
        .map((el) => box(el))
      const title = box(document.getElementById('chapter-title'))
      const tally = box(document.getElementById('tally'))
      const talents = box(document.getElementById('talents-open'))
      const back = box(document.getElementById('map-back'))
      const stages = Array.from(document.querySelectorAll('#chart [data-stage]')).map((el) => {
        const b = el.getBoundingClientRect()
        let left = b.left
        let top = b.top
        let right = b.right
        let bottom = b.bottom
        for (const ch of el.children) {
          const cb = ch.getBoundingClientRect()
          if (cb.width <= 0 || cb.height <= 0) continue
          left = Math.min(left, cb.left)
          top = Math.min(top, cb.top)
          right = Math.max(right, cb.right)
          bottom = Math.max(bottom, cb.bottom)
        }
        const sp = el.querySelector('span')?.getBoundingClientRect() ?? null
        return {
          stage: el.dataset.stage,
          left,
          top,
          right,
          bottom,
          span: sp ? { left: sp.left, top: sp.top, right: sp.right, bottom: sp.bottom } : null,
        }
      })
      return {
        atlas,
        turns,
        title,
        tally,
        talents,
        back,
        pannable: chart.dataset.pannable,
        transform: chart.style.transform,
        stages,
      }
    })
  const rectsOverlap = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top

  try {
    await frames(2)
    await dismissSplash()
    await tap('#intro-skip')
    await frames(1)
    await tap('#title-start')
    await frames(2)

    // 1. Baseline open at vv.height=844
    const initial = await readAtlasState()
    assert(Math.abs(initial.atlas.height - height) < 0.5, `atlas-cycle: initial #atlas height ${initial.atlas.height} != 844`)
    const initialStage1Bottom = initial.stages.find((s) => s.stage === 'stage-01').bottom

    // 2. Pop Safari floating bar AFTER #atlas is already open (844 -> 664)
    await setVvHeight(shrunkVvH)
    const shrunk = await readAtlasState()
    assert(Math.abs(shrunk.atlas.height - height) < 0.5, `atlas-cycle 664: #atlas clipped to ${shrunk.atlas.height}`)
    for (const s of shrunk.stages) {
      assert(
        s.left >= -0.5 && s.right <= width + 0.5 && s.top >= insets.top - 0.5 && s.bottom <= safeBottom664 + 0.5,
        `atlas-cycle 664 ch1: ${s.stage} outside [0..390, 59..630]: ${JSON.stringify(s)}`,
      )
      for (const box of [...shrunk.turns, shrunk.title, shrunk.tally, shrunk.talents, shrunk.back]) {
        assert.equal(rectsOverlap(s, box), false, `atlas-cycle 664 ch1: ${s.stage} overlaps atlas chrome`)
      }
    }
    assert.equal(shrunk.pannable, 'true', 'atlas-cycle 664 ch1: chart should remain pannable')
    await page.screenshot({ path: join(outDir, 'atlas-open-844-to-664-safe.png'), animations: 'disabled' })

    // Verify pan gesture works cleanly under 664 and keeps markers strictly inside safe area and off buttons
    const send = (type, x, y) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ x, y }] })
    await send('touchStart', 195, 360)
    for (let i = 1; i <= 4; i++) await send('touchMove', 195 - 15 * i, 360 + 18 * i)
    await send('touchEnd')
    await frames(2)
    const panned = await readAtlasState()
    assert.notEqual(panned.transform, '', 'atlas-cycle 664: drag pan must not collapse to zero')
    for (const s of panned.stages) {
      assert(
        s.left >= -0.5 && s.right <= width + 0.5 && s.top >= insets.top - 0.5 && s.bottom <= safeBottom664 + 0.5,
        `atlas-cycle 664 panned: ${s.stage} outside safe: ${JSON.stringify(s)}`,
      )
      for (const box of [...panned.turns, panned.title, panned.tally, panned.talents, panned.back]) {
        assert.equal(rectsOverlap(s, box), false, `atlas-cycle 664 panned: ${s.stage} overlaps atlas chrome`)
      }
    }

    // Real touchscreen tap on stage-01 star bar opens briefing
    const st1 = panned.stages.find((s) => s.stage === 'stage-01')
    assert(st1?.span, 'atlas-cycle 664: missing stage-01 star bar')
    await page.touchscreen.tap(
      Math.round((st1.span.left + st1.span.right) / 2),
      Math.round((st1.span.top + st1.span.bottom) / 2),
    )
    await frames(2)
    assert(await page.locator('#briefing').isVisible(), 'atlas-cycle 664: tapping stage-01 star bar must open briefing')
    assert.equal((await page.locator('#stage-name').textContent())?.trim(), '风车哨所')
    await tap('#brief-back')
    await frames(2)

    // Switch to Chapter 2 under vv.height=664 and verify all markers stay <= 630 & clear of controls
    await tap('#chapter-next')
    await frames(2)
    const ch2 = await readAtlasState()
    for (const s of ch2.stages) {
      assert(
        s.left >= -0.5 && s.right <= width + 0.5 && s.top >= insets.top - 0.5 && s.bottom <= safeBottom664 + 0.5,
        `atlas-cycle 664 ch2: ${s.stage} outside [0..390, 59..630]: ${JSON.stringify(s)}`,
      )
      for (const box of [...ch2.turns, ch2.title, ch2.tally, ch2.talents, ch2.back]) {
        assert.equal(rectsOverlap(s, box), false, `atlas-cycle 664 ch2: ${s.stage} overlaps atlas chrome`)
      }
    }
    await tap('#chapter-prev')
    await frames(2)

    // 3. Restore vv.height 664 -> 844 and verify pins & pannable state restore cleanly
    await setVvHeight(height)
    const restored = await readAtlasState()
    const restoredStage1Bottom = restored.stages.find((s) => s.stage === 'stage-01').bottom
    assert(
      Math.abs(restoredStage1Bottom - initialStage1Bottom) < 2,
      `atlas-cycle restore 844: stage-01 bottom ${restoredStage1Bottom} did not restore to ${initialStage1Bottom}`,
    )
    assert.equal(restored.pannable, 'true', 'atlas-cycle restore 844: chart should be pannable')
    await assertFullBleed(page, { width, height, insets, scene: 'atlas', label: 'atlas-cycle-restored-844' })
    assert.deepEqual(errors, [], 'atlas-cycle: unexpected errors')
    return {
      ok: true,
      initialStage1Bottom: Number(initialStage1Bottom.toFixed(1)),
      shrunkStage1Bottom: Number(shrunk.stages.find((s) => s.stage === 'stage-01').bottom.toFixed(1)),
      pannedTransform: panned.transform,
      restoredStage1Bottom: Number(restoredStage1Bottom.toFixed(1)),
    }
  } finally {
    await context.close()
  }
}

/** PR #22 R2 Fix 2: Portrait 390x844 (top 59, bottom 34) with vv.height=460 in keys & gamepad modes -> 0 overlap & >= 6px gaps */
async function verifyPortraitCompactVv460TitleFooter() {
  const width = 390
  const height = 844
  const vvH = 460
  const insets = { top: 59, bottom: 34 }
  const safeBottom = vvH - insets.bottom // 426
  const rectsOverlap = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
  const cases = [
    { name: 'portrait-vv460-keys', mode: 'keys', audioLocked: false, shot: 'title-portrait-vv460-keys-safe.png' },
    { name: 'portrait-vv460-gamepad', mode: 'gamepad', audioLocked: false, shot: 'title-portrait-vv460-gamepad-safe.png' },
    { name: 'portrait-vv460-gamepad-locked', mode: 'gamepad', audioLocked: true, shot: null },
  ]
  const results = []
  for (const c of cases) {
    const { context, page, errors, frames, tap, dismissSplash } = await openContext({
      width,
      height,
      insets,
    })
    try {
      await frames(2)
      if (c.audioLocked) {
        // Reload straight into title without user gesture unlock so gamepad audio-locked 2-line hint renders
        await page.evaluate(() => localStorage.setItem('ember-bastion:intro-seen:v1', '1'))
        await page.reload()
        await frames(2)
      } else {
        await dismissSplash()
        await tap('#intro-skip')
        await frames(2)
      }
      assert(await page.locator('#title-screen').isVisible(), `${c.name}: title screen visible`)

      if (c.mode === 'keys') {
        await page.keyboard.press('ArrowDown')
        await frames(2)
      } else {
        await page.evaluate(() => {
          const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }))
          const pad = { buttons, axes: [0, 0, 0, 0], connected: true, index: 0, mapping: 'standard' }
          Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad] })
          window.dispatchEvent(new Event('gamepadconnected'))
          buttons[13] = { pressed: true, value: 1 }
          window.advanceFrames(2)
          buttons[13] = { pressed: false, value: 0 }
          window.advanceFrames(1)
        })
      }
      assert.equal(await page.locator('main').getAttribute('data-input'), c.mode, `${c.name}: mode`)

      await page.evaluate((targetH) => {
        Object.defineProperty(visualViewport, 'width', { configurable: true, value: 390 })
        Object.defineProperty(visualViewport, 'height', { configurable: true, value: targetH })
        Object.defineProperty(visualViewport, 'offsetTop', { configurable: true, value: 0 })
        Object.defineProperty(visualViewport, 'offsetLeft', { configurable: true, value: 0 })
        visualViewport.dispatchEvent(new Event('resize'))
      }, vvH)
      await page.waitForTimeout(100)
      await frames(2)

      const geom = await page.evaluate(() => {
        const rectOf = (el) => {
          if (!el) return null
          const r = el.getBoundingClientRect()
          return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }
        }
        const footer = document.getElementById('title-footer')
        const hints = document.getElementById('input-hints')
        const actions = Array.from(document.querySelectorAll('.title-actions button')).map((b) => ({
          id: b.id,
          rect: rectOf(b),
        }))
        return {
          compactAttr: document.documentElement.dataset.vvCompactH ?? null,
          text: footer?.textContent?.trim() ?? '',
          footer: rectOf(footer),
          footerOverflowX: footer ? footer.scrollWidth > footer.clientWidth + 1 : true,
          hints: hints && hints.checkVisibility({ visibilityProperty: true }) ? rectOf(hints) : null,
          hintsAudioLocked: hints?.dataset.audioLocked ?? null,
          actions,
        }
      })

      assert.equal(geom.compactAttr, 'true', `${c.name}: expected data-vv-compact-h=true`)
      assert.equal(geom.text, expectedFooterText, `${c.name}: unexpected footer text`)
      assert.equal(geom.footerOverflowX, false, `${c.name}: footer overflow`)
      assert(geom.footer && geom.hints, `${c.name}: missing footer or hints`)
      for (const [label, box] of [
        ['#title-footer', geom.footer],
        ['#input-hints', geom.hints],
      ]) {
        assert(
          box.left >= -0.5 && box.right <= width + 0.5 && box.top >= insets.top - 0.5 && box.bottom <= safeBottom + 0.5,
          `${c.name}: ${label} ${JSON.stringify(box)} outside [0..390, 59..${safeBottom}]`,
        )
      }
      assert.equal(rectsOverlap(geom.footer, geom.hints), false, `${c.name}: footer overlaps hints`)
      const hintsGap = geom.hints.top - geom.footer.bottom
      assert(hintsGap >= 6 - 0.5, `${c.name}: footer-to-hints gap ${hintsGap.toFixed(1)}px < 6px`)

      let minBtnGap = Infinity
      for (const a of geom.actions) {
        assert(a.rect.height >= 44 - 0.5, `${c.name}: ${a.id} height ${a.rect.height} < 44px`)
        assert(
          a.rect.top >= insets.top - 0.5 && a.rect.bottom <= safeBottom + 0.5,
          `${c.name}: ${a.id} outside safe vertical bounds`,
        )
        const focusRingBox = {
          left: a.rect.left - 6,
          top: a.rect.top - 6,
          right: a.rect.right + 6,
          bottom: a.rect.bottom + 6,
        }
        assert.equal(rectsOverlap(geom.footer, focusRingBox), false, `${c.name}: footer overlaps ${a.id} focus ring`)
        assert.equal(rectsOverlap(geom.hints, focusRingBox), false, `${c.name}: hints overlaps ${a.id} focus ring`)
        const gap = geom.footer.top - focusRingBox.bottom
        if (gap < minBtnGap) minBtnGap = gap
        assert(gap >= 6 - 0.5, `${c.name}: ${a.id} focus-ring-to-footer gap ${gap.toFixed(1)}px < 6px`)
      }

      if (c.shot) {
        await page.screenshot({ path: join(outDir, c.shot), animations: 'disabled' })
      }
      assert.deepEqual(errors, [], `${c.name}: unexpected errors`)
      results.push({
        name: c.name,
        btnFocusToFooterGapPx: Number(minBtnGap.toFixed(1)),
        footerToHintsGapPx: Number(hintsGap.toFixed(1)),
        hintsAudioLocked: geom.hintsAudioLocked,
      })
    } finally {
      await context.close()
    }
  }
  return results
}

/** PR-3A Gate: Multi-chapter top-bar & 3-button bottom-bar equal-height alignment (<= 1px) across viewports & input modes. */
async function verifyAtlasMultiChapterAlignment() {
  const matrix = [
    { name: '1280x720', width: 1280, height: 720, insets: {} },
    { name: '768x1024', width: 768, height: 1024, insets: { top: 24, bottom: 20 } },
    { name: '640x720-med', width: 640, height: 720, insets: {} },
    { name: '390x844-safe', width: 390, height: 844, insets: { top: 59, bottom: 34 } },
    { name: '320x568-safe', width: 320, height: 568, insets: { top: 20, bottom: 16 } },
    { name: '568x320-21', width: 568, height: 320, insets: { left: 47, right: 47, bottom: 21 } },
    { name: '640x360-12', width: 640, height: 360, insets: { left: 24, right: 24, bottom: 12 } },
    { name: '844x390-21', width: 844, height: 390, insets: { left: 47, right: 47, bottom: 21 } },
  ]
  const results = []
  for (const cfg of matrix) {
    const { context, page, errors, frames, tap, dismissSplash } = await openContext({
      width: cfg.width,
      height: cfg.height,
      insets: cfg.insets,
      unlockedSave: 'chapter4',
    })
    try {
      await frames(2)
      await dismissSplash()
      await tap('#intro-skip')
      await frames(1)
      await tap('#title-start')
      await frames(2)

      const inspect = (tag) =>
        page.evaluate(
          ({ width, height, insets, tag }) => {
            const box = (el) => {
              if (!el || el.hidden || !el.checkVisibility()) return null
              const r = el.getBoundingClientRect()
              return r.width > 0 && r.height > 0
                ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }
                : null
            }
            const safe = {
              left: insets.left ?? 0,
              top: insets.top ?? 0,
              right: width - (insets.right ?? 0),
              bottom: height - (insets.bottom ?? 0),
            }
            const header = box(document.getElementById('atlas-header'))
            const title = box(document.getElementById('chapter-title'))
            const prev = box(document.getElementById('chapter-prev'))
            const next = box(document.getElementById('chapter-next'))
            const tally = box(document.getElementById('tally'))
            const talentsEl = document.getElementById('talents-open')
            const achEl = document.getElementById('achievements-open')
            const bookEl = document.getElementById('bestiary-open')
            const backEl = document.getElementById('map-back')
            const talents = box(talentsEl)
            const achievements = box(achEl)
            const book = box(bookEl)
            const back = box(backEl)
            const hints = box(document.getElementById('input-hints'))
            const overlap = (a, b) => a && b && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
            const issues = []
            const assertSameRow = (label, items) => {
              const present = items.filter(([, b]) => b)
              for (let i = 1; i < present.length; i++) {
                const [na, a] = present[0]
                const [nb, b] = present[i]
                if (Math.abs(a.height - b.height) > 1)
                  issues.push(`${tag} ${label} height ${na}=${a.height.toFixed(1)} vs ${nb}=${b.height.toFixed(1)}`)
                if (Math.abs(a.top - b.top) > 1)
                  issues.push(`${tag} ${label} top ${na}=${a.top.toFixed(1)} vs ${nb}=${b.top.toFixed(1)}`)
                if (Math.abs(a.bottom - b.bottom) > 1)
                  issues.push(`${tag} ${label} bottom ${na}=${a.bottom.toFixed(1)} vs ${nb}=${b.bottom.toFixed(1)}`)
                const aCy = (a.top + a.bottom) / 2
                const bCy = (b.top + b.bottom) / 2
                if (Math.abs(aCy - bCy) > 1)
                  issues.push(`${tag} ${label} centerY ${na}=${aCy.toFixed(1)} vs ${nb}=${bCy.toFixed(1)}`)
              }
            }
            assertSameRow('top-bar', [
              ['#chapter-title', title],
              ['#chapter-prev', prev],
              ['#chapter-next', next],
            ])
            const footerItems = [
              ['#talents-open', talents],
              ['#achievements-open', achievements],
              ['#bestiary-open', book],
              ['#map-back', back],
            ]
            for (const [name, b] of footerItems) {
              if (!b) issues.push(`${tag} missing ${name}`)
            }
            assertSameRow('bottom-bar', footerItems)
            for (let i = 0; i < footerItems.length; i++) {
              for (let j = i + 1; j < footerItems.length; j++) {
                const [na, a] = footerItems[i]
                const [nb, b] = footerItems[j]
                if (overlap(a, b)) issues.push(`${tag} ${na} overlaps ${nb}`)
              }
            }
            if (header && title) {
              const hMid = (header.left + header.right) / 2
              const tMid = (title.left + title.right) / 2
              if (Math.abs(hMid - tMid) > 1.5)
                issues.push(`${tag} title not centered: ${tMid.toFixed(1)} vs ${hMid.toFixed(1)}`)
            }
            for (const [name, b] of [
              ['#chapter-title', title],
              ['#chapter-prev', prev],
              ['#chapter-next', next],
              ['#tally', tally],
              ...footerItems,
            ]) {
              if (!b) continue
              if (b.left < safe.left - 0.5 || b.top < safe.top - 0.5 || b.right > safe.right + 0.5 || b.bottom > safe.bottom + 0.5)
                issues.push(`${tag} ${name} outside safe: ${JSON.stringify(b)} vs ${JSON.stringify(safe)}`)
              if (name !== '#chapter-title' && name !== '#tally' && (b.width < 44 || b.height < 44))
                issues.push(`${tag} ${name} < 44x44: ${b.width.toFixed(1)}x${b.height.toFixed(1)}`)
            }
            if (tally && title) {
              if (width <= 540) {
                if (tally.top < title.bottom + 1.5)
                  issues.push(`${tag} narrow #tally overlaps #chapter-title`)
                const tMid = (title.left + title.right) / 2
                const sMid = (tally.left + tally.right) / 2
                if (Math.abs(tMid - sMid) > 2)
                  issues.push(`${tag} narrow #tally off-center: ${sMid.toFixed(1)} vs ${tMid.toFixed(1)}`)
              } else {
                if (overlap(tally, prev) || overlap(tally, title) || overlap(tally, next))
                  issues.push(`${tag} wide #tally overlaps top nav`)
              }
            }
            if (hints) {
              for (const [name, el, b] of [
                ['#talents-open', talentsEl, talents],
                ['#achievements-open', achEl, achievements],
                ['#bestiary-open', bookEl, book],
                ['#map-back', backEl, back],
              ]) {
                if (!b || !el) continue
                if (overlap(hints, b)) issues.push(`${tag} ${name} overlaps #input-hints`)
                const cs = getComputedStyle(el)
                const outline =
                  parseFloat(cs.outlineWidth) > 0 ? parseFloat(cs.outlineWidth) + parseFloat(cs.outlineOffset) : 6
                const gap = hints.top - (b.bottom + outline)
                if (gap < 6) issues.push(`${tag} ${name} hints gap ${gap.toFixed(1)} < 6`)
              }
            }
            return {
              issues,
              topH: title?.height ?? 0,
              footerH: footerItems.map(([, b]) => b?.height ?? 0),
              footerTop: footerItems.map(([, b]) => b?.top ?? 0),
            }
          },
          { width: cfg.width, height: cfg.height, insets: cfg.insets, tag },
        )

      // Check Ch1 touch, Ch2 touch, Ch2 keys, Ch2 gamepad (with #input-hints open!)
      const ch1Touch = await inspect(`${cfg.name}:ch1-touch`)
      assert.deepEqual(ch1Touch.issues, [], `${cfg.name} ch1-touch alignment issues`)
      await tap('#chapter-next')
      await frames(2)
      const ch2Touch = await inspect(`${cfg.name}:ch2-touch`)
      assert.deepEqual(ch2Touch.issues, [], `${cfg.name} ch2-touch alignment issues`)
      await page.keyboard.press('ArrowRight')
      await frames(2)
      const ch2Keys = await inspect(`${cfg.name}:ch2-keys`)
      assert.deepEqual(ch2Keys.issues, [], `${cfg.name} ch2-keys alignment issues`)
      await page.evaluate(() => {
        const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }))
        const pad = { buttons, axes: [0, 0, 0, 0], connected: true, index: 0, mapping: 'standard' }
        Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad] })
        window.dispatchEvent(new Event('gamepadconnected'))
        buttons[14].pressed = true
        buttons[14].value = 1
        window.advanceFrames(2)
        buttons[14].pressed = false
        buttons[14].value = 0
        window.advanceFrames(2)
      })
      const ch2Gamepad = await inspect(`${cfg.name}:ch2-gamepad`)
      assert.deepEqual(ch2Gamepad.issues, [], `${cfg.name} ch2-gamepad alignment issues`)

      const check = async (chapter, input) => {
        const tag = `${cfg.name}:ch${chapter}-${input}`
        const titles = ['翠谷古道', '霜脊隘口', '幽影林海', '黑曜焦土']
        assert.equal(await page.locator('#chapter-title').textContent(), titles[chapter - 1], tag)
        assert.equal(await page.locator('main').getAttribute('data-input'), input, tag)
        assert.deepEqual((await inspect(tag)).issues, [], tag)
        for (const [id, title] of [['prev', titles[chapter - 2]], ['next', titles[chapter]]]) {
          const turn = page.locator(`#chapter-${id}`)
          assert.equal(await turn.isVisible(), Boolean(title), tag)
          if (!title) continue
          assert.equal(await turn.locator('.turn-label').textContent(), title)
          assert.equal(await turn.locator('.turn-label').isVisible(), cfg.width >= 768)
          const box = await turn.boundingBox()
          if (cfg.width < 768) assert(Math.abs(box.width - box.height) <= 1, `${tag} medallion`)
        }
        if (input !== 'touch')
          assert.equal(await page.evaluate(() => document.activeElement.dataset.stage),
            ['stage-01', 'stage-04', 'stage-07', 'stage-10'][chapter - 1], tag)
      }
      for (const input of ['gamepad', 'keys', 'touch']) {
        for (const chapter of [3, 4, 3, 2]) {
          const next = await page.locator('#atlas').getAttribute('data-chapter')
          const forward = chapter - 1 > Number(next)
          if (input === 'gamepad') {
            await page.evaluate((index) => {
              const b = navigator.getGamepads()[0].buttons[index]
              for (const pressed of [true, false]) {
                b.pressed = pressed
                b.value = Number(pressed)
                window.advanceFrames(2)
              }
            }, forward ? 5 : 4)
          } else if (input === 'keys') await page.keyboard.press(forward ? 'e' : 'q')
          else await tap(forward ? '#chapter-next' : '#chapter-prev')
          await frames(2)
          await check(chapter, input)
        }
      }

      assert.deepEqual(errors, [], `${cfg.name}: unexpected errors`)
      results.push({ name: cfg.name, ok: true, topH: ch2Touch.topH, footerH: ch2Gamepad.footerH })
    } finally {
      await context.close()
    }
  }
  return results
}

/** P2 negative controls: assertFullBleed MUST fail on 5px border, 24px left black bar, flat gray canvas, 59px top bar */
async function verifyNegativeControls() {
  const width = 390
  const height = 844
  const insets = { top: 59, bottom: 34 }
  const { context, page, frames, tap, dismissSplash } = await openContext({ width, height, insets })
  try {
    await frames(2)
    await dismissSplash()
    await tap('#intro-skip')
    await frames(1)
    await tap('#title-start')
    await frames(1)
    await tap('[data-stage="stage-01"]')
    await frames(1)
    await tap('#deploy')
    await frames(2)

    const controls = [
      'border:5px solid #140e0e',
      'border-left:24px solid #000',
      'filter:brightness(0) invert(30%)',
      'border-top:59px solid #140e0e',
    ]
    const results = []
    for (const css of controls) {
      const tag = await page.addStyleTag({ content: `main > canvas { ${css} !important; }` })
      await frames(2)
      let failed = false
      let reason = ''
      try {
        await assertFullBleed(page, { width, height, insets, scene: 'battle', label: 'neg:' + css })
      } catch (err) {
        failed = true
        reason = err.message
      }
      await tag.evaluate((el) => el.remove())
      assert.equal(failed, true, `Negative control MUST fail assertFullBleed: ${css}`)
      results.push({ css, rejected: true, reason })
    }
    return results
  } finally {
    await context.close()
  }
}

try {
  const onlyGate = process.env.RUN_R5_GATE
  if (onlyGate) {
    const runners = {
      gate1: verifyGate1SpeedDisarmsWaveScout,
      gate2: verifyGate2ScoutExpandedTargets,
      gate3: verifyGate3HoverThenFirstTouchArms,
      gate4: verifyGate4PortraitAtlasChapterTurnClearance,
      gate5: verifyGate5EntryHeroAndCombatLineClearance,
      iosStandalone: verifyIosStandaloneChinRecovery,
      safariBar: verifySafariFloatingBottomBar,
      postPaint: verifyPostFirstPaintHeightExpansion,
      footer: verifyTitleFooterMatrixAndScreenshots,
      atlasCycle: verifyAtlasOpenThenSafariBarCycle,
      portraitVv460: verifyPortraitCompactVv460TitleFooter,
      atlasAlign: verifyAtlasMultiChapterAlignment,
    }
    assert(Object.hasOwn(runners, onlyGate), `Unknown RUN_R5_GATE=${onlyGate}`)
    const out = await runners[onlyGate]()
    console.log(JSON.stringify({ ok: true, gate: onlyGate, out }, null, 2))
  } else {
    await verifyScenario({
      name: 'iphone-portrait-safe',
      width: 390,
      height: 844,
      insets: { top: 59, bottom: 34 },
      shots: {
        splash: 'iphone-portrait-splash-safe.png',
        intro: 'iphone-portrait-intro-safe.png',
        title: 'iphone-portrait-title-safe.png',
        atlas: 'iphone-portrait-atlas-safe.png',
        battle: 'iphone-portrait-battle-safe.png',
        scoutOpen: 'iphone-portrait-scout-open-safe.png',
        earlyPill: 'iphone-portrait-early-pill-safe.png',
        toolbar: 'iphone-safari-toolbar-battle.png',
      },
      verifyDynamic: true,
    })

    await verifyScenario({
      name: 'iphone-landscape-safe',
      width: 844,
      height: 390,
      insets: { left: 59, right: 59, bottom: 21 },
      shots: {
        splash: 'iphone-landscape-splash-safe.png',
        battle: 'iphone-landscape-battle-safe.png',
      },
    })

    await verifyScenario({
      name: 'iphone-320x568-safe',
      width: 320,
      height: 568,
      insets: { top: 20, bottom: 16 },
      shots: {
        title: 'iphone-320x568-title-safe.png',
      },
    })

    await verifyScenario({
      name: 'iphone-pwa-standalone-safe',
      width: 390,
      height: 844,
      insets: { top: 59, bottom: 34 },
      standalone: true,
    })

    const regressions = {
      shortLandscapeQuay: await verifyShortLandscapeQuayAndAllSites(),
      atlasPanClamp: await verifyAtlasPanSafeClamp(),
      lateSafeAreaSwap: await verifyLateSafeAreaSwap(),
      standaloneVisualViewport: await verifyStandaloneVisualViewport(),
      stage3ScoutClear: await verifyStage3ScoutClearOfSun(),
      gate1SpeedDisarms: await verifyGate1SpeedDisarmsWaveScout(),
      gate2ScoutExpandedTargets: await verifyGate2ScoutExpandedTargets(),
      gate3HoverThenFirstTouch: await verifyGate3HoverThenFirstTouchArms(),
      gate4PortraitAtlasChapterTurn: await verifyGate4PortraitAtlasChapterTurnClearance(),
      gate5EntryHeroAndCombatLine: await verifyGate5EntryHeroAndCombatLineClearance(),
      iosStandaloneChinRecovery: await verifyIosStandaloneChinRecovery(),
      safariFloatingBottomBar: await verifySafariFloatingBottomBar(),
      postFirstPaintHeightExpansion: await verifyPostFirstPaintHeightExpansion(),
      titleFooterMatrix: await verifyTitleFooterMatrixAndScreenshots(),
      atlasOpenThenSafariBarCycle: await verifyAtlasOpenThenSafariBarCycle(),
      portraitCompactVv460TitleFooter: await verifyPortraitCompactVv460TitleFooter(),
      atlasMultiChapterAlignment: await verifyAtlasMultiChapterAlignment(),
      negativeControls: await verifyNegativeControls(),
    }

    let webkitStatus = 'skipped'
    if (!process.env.CHROMIUM_ONLY) {
      try {
        const wk = await webkit.launch({ headless: true })
        await wk.close()
        webkitStatus = 'available'
      } catch {
        webkitStatus = 'not-installed'
      }
    }

    console.log(JSON.stringify({ ok: true, outDir, webkitStatus, scenarios: report, regressions }, null, 2))
  }
} finally {
  await browser.close()
  await server?.close()
}
