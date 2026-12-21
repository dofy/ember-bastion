import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
import { saveKey } from '../src/save/campaign.ts'

const arg2 = process.argv[2] ?? ''
const negativeControl = arg2 === '--negative-control'
const shotDir = process.env.EMBER_SAVE_SHOTS ?? '/tmp/ember-save-fix-shots'
const offlineFile = negativeControl ? process.argv[3] : (arg2 || undefined)

const sixStars = {
  version: 2,
  campaignStars: Object.fromEntries([1, 2, 3, 4, 5, 6].map((i) => ['stage-0' + i, 3])),
  challengeBadges: { heroic: ['stage-01'], iron: ['stage-01'] },
  heroXp: 80,
  talents: { bow: 1 },
  talentRevision: 4,
}

const freshSeed = {
  version: 2,
  campaignStars: Object.fromEntries([1, 2, 3, 4, 5, 6].map((i) => ['stage-0' + i, 3])),
  heroXp: 80,
  talents: {},
  talentRevision: 0,
}

function rectsOverlap(a, b, pad = 0) {
  return !(
    a.right + pad <= b.left ||
    a.left >= b.right + pad ||
    a.bottom + pad <= b.top ||
    a.top >= b.bottom + pad
  )
}

async function runDelayedReloadCase(browser, url, offline, expectPersist, label) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, offline })
  const page = await context.newPage()
  await page.addInitScript(({ saveKey, seed }) => {
    if (!sessionStorage.getItem('__seeded_delayed')) {
      localStorage.clear()
      localStorage.setItem('ember-bastion:intro-seen:v1', '1')
      localStorage.setItem(saveKey, JSON.stringify(seed))
      sessionStorage.setItem('__seeded_delayed', '1')
    }
    // Hold navigator.locks.request callback pending so reload definitely races before lock fires.
    if (navigator.locks && typeof navigator.locks.request === 'function') {
      const orig = navigator.locks.request.bind(navigator.locks)
      window.__deferredLockCount = 0
      navigator.locks.request = () => {
        window.__deferredLockCount++
        return new Promise(() => {
          // Deliberately never resolve to simulate a slow/queued lock across immediate reload.
          void orig
        })
      }
    }
  }, { saveKey, seed: freshSeed })

  await page.goto(url)
  await page.locator('#title-start').click()
  await page.locator('#talents-open').click()
  await page.locator('[data-talent="magic"]').click()
  assert.equal(await page.locator('#talent-buy').getAttribute('aria-disabled'), 'false')

  // Trigger upgrade confirm and immediately reload in the very same JS turn (0ms).
  await page.evaluate(() => {
    document.getElementById('talent-buy').click()
    location.reload()
  })
  await page.waitForLoadState('domcontentloaded')
  await page.locator('#title-start').waitFor({ state: 'visible' })
  const afterBuy = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)), saveKey)

  if (expectPersist) {
    assert.equal(afterBuy.talentRevision, 1, `${label} upgrade revision persisted across delayed lock + 0ms reload`)
    assert.deepEqual(afterBuy.talents, { magic: 1 }, `${label} upgrade talents persisted`)
  } else {
    const lost = afterBuy.talentRevision === 0 && Object.keys(afterBuy.talents ?? {}).length === 0
    console.log(`[negative-control] ${label} upgrade after delayed lock + 0ms reload:`, JSON.stringify({
      talentRevision: afterBuy.talentRevision,
      talents: afterBuy.talents,
      lost,
    }))
    assert(lost, `${label} expected old path to lose un-flushed upgrade when lock stayed pending`)
    await context.close()
    return
  }

  // Now verify reset under delayed lock + 0ms immediate reload
  await page.locator('#title-start').click()
  await page.locator('#talents-open').click()
  await page.locator('#talent-reset').click()
  assert.equal(await page.locator('#talent-buy').textContent(), '确认洗点')
  await page.evaluate(() => {
    document.getElementById('talent-buy').click()
    location.reload()
  })
  await page.waitForLoadState('domcontentloaded')
  await page.locator('#title-start').waitFor({ state: 'visible' })
  const afterReset = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)), saveKey)
  assert.equal(afterReset.talentRevision, 2, `${label} reset revision persisted across delayed lock + 0ms reload`)
  assert.deepEqual(afterReset.talents, {}, `${label} reset talents persisted`)

  // Verify the backup save holds the pre-reset allocation cleanly
  const backupAfterReset = await page.evaluate((k) => JSON.parse(localStorage.getItem(k + ':backup')), saveKey)
  assert.equal(backupAfterReset.talentRevision, 1, `${label} backup preserved pre-reset revision`)
  assert.deepEqual(backupAfterReset.talents, { magic: 1 }, `${label} backup preserved pre-reset talents`)

  console.log(`[ok] ${label} delayed lock + 0ms reload (upgrade & reset) passed`)
  await context.close()
}

async function runNativeReloadCase(browser, url, offline, label) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, offline })
  const page = await context.newPage()
  await page.addInitScript(({ saveKey, seed }) => {
    if (!sessionStorage.getItem('__seeded_native')) {
      localStorage.clear()
      localStorage.setItem('ember-bastion:intro-seen:v1', '1')
      localStorage.setItem(saveKey, JSON.stringify(seed))
      sessionStorage.setItem('__seeded_native', '1')
    }
  }, { saveKey, seed: freshSeed })

  // Upgrade with real native navigator.locks + 0ms reload
  await page.goto(url)
  await page.locator('#title-start').click()
  await page.locator('#talents-open').click()
  await page.locator('[data-talent="camp"]').click()
  await page.evaluate(() => {
    document.getElementById('talent-buy').click()
    location.reload()
  })
  await page.waitForLoadState('domcontentloaded')
  await page.locator('#title-start').waitFor({ state: 'visible' })
  const afterBuy = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)), saveKey)
  assert.equal(afterBuy.talentRevision, 1, `${label} native lock upgrade revision === 1`)
  assert.deepEqual(afterBuy.talents, { camp: 1 }, `${label} native lock upgrade talents`)

  // Reset with real native navigator.locks + 0ms reload
  await page.locator('#title-start').click()
  await page.locator('#talents-open').click()
  await page.locator('#talent-reset').click()
  await page.evaluate(() => {
    document.getElementById('talent-buy').click()
    location.reload()
  })
  await page.waitForLoadState('domcontentloaded')
  await page.locator('#title-start').waitFor({ state: 'visible' })
  const afterReset = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)), saveKey)
  assert.equal(afterReset.talentRevision, 2, `${label} native lock reset revision === 2`)
  assert.deepEqual(afterReset.talents, {}, `${label} native lock reset talents`)

  console.log(`[ok] ${label} native navigator.locks + 0ms reload (upgrade & reset) passed`)
  await context.close()
}

async function runRecoveryBannerChecks(browser, url, offline, saveShots, label) {
  const cases = [
    { name: '1280x720', width: 1280, height: 720, dpr: 2, insets: {}, shot: 'recovery-title-1280x720.png' },
    { name: '390x844-safe', width: 390, height: 844, dpr: 2, insets: { top: 59, bottom: 34 }, shot: 'recovery-title-390x844-safe.png' },
    { name: '320x568-safe', width: 320, height: 568, dpr: 2, insets: { top: 20, bottom: 16 }, shot: 'recovery-title-320x568-safe.png' },
    { name: '844x390-safe', width: 844, height: 390, dpr: 2, insets: { left: 47, right: 47, bottom: 21 }, shot: 'recovery-title-844x390-safe.png' },
  ]

  // 1. Verify normal save does NOT show recovery banner
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, hasTouch: false, offline })
    const page = await ctx.newPage()
    await page.addInitScript(({ saveKey, seed }) => {
      localStorage.clear()
      localStorage.setItem('ember-bastion:intro-seen:v1', '1')
      localStorage.setItem(saveKey, JSON.stringify(seed))
    }, { saveKey, seed: sixStars })
    await page.goto(url)
    await page.locator('#title-start').waitFor({ state: 'visible' })
    assert.equal(await page.locator('#save-recovery-banner').isVisible(), false, `${label} normal save must not show banner`)
    await ctx.close()
  }

  // 2. Verify splash / intro do NOT show banner or steal focus
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, offline })
    const page = await ctx.newPage()
    await page.addInitScript(({ saveKey, seed }) => {
      localStorage.clear()
      localStorage.setItem(saveKey, '{corrupt-main')
      localStorage.setItem(saveKey + ':backup', JSON.stringify(seed))
    }, { saveKey, seed: sixStars })
    await page.goto(url)
    await page.locator('#intro-splash').waitFor({ state: 'visible' })
    assert.equal(await page.locator('#save-recovery-banner').isVisible(), false, `${label} splash must hide banner`)
    await page.locator('#intro-splash').click()
    await page.locator('#intro-overlay').waitFor({ state: 'visible' })
    assert.equal(await page.locator('#save-recovery-banner').isVisible(), false, `${label} intro must hide banner`)
    await page.locator('#intro-skip').click()
    await page.locator('#title-screen').waitFor({ state: 'visible' })
    await page.locator('#save-recovery-banner').waitFor({ state: 'visible' })
    const activeId = await page.evaluate(() => document.activeElement?.id ?? '')
    assert.notEqual(activeId, 'save-recovery-dismiss', `${label} banner must not steal initial focus`)
    await ctx.close()
  }

  // 3. Geometry, hit-target, safe-area, zero-overlap, button alignment, dismiss & screenshots across all 4 viewports
  for (const c of cases) {
    const ctx = await browser.newContext({
      viewport: { width: c.width, height: c.height },
      deviceScaleFactor: c.dpr,
      hasTouch: c.width !== 1280,
      isMobile: c.width !== 1280,
      offline,
    })
    const errors = []
    ctx.on('weberror', (event) => errors.push(event.error().message))
    const page = await ctx.newPage()
    const cdp = await ctx.newCDPSession(page)
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: c.insets })

    const backupRaw = JSON.stringify(sixStars)
    await page.addInitScript(({ saveKey, backupRaw }) => {
      localStorage.clear()
      localStorage.setItem('ember-bastion:intro-seen:v1', '1')
      localStorage.setItem(saveKey, '{corrupt-main')
      localStorage.setItem(saveKey + ':backup', backupRaw)
    }, { saveKey, backupRaw })

    await page.goto(url)
    await page.locator('#title-screen').waitFor({ state: 'visible' })
    await page.locator('#save-recovery-banner').waitFor({ state: 'visible' })
    // Allow rAF layout settling
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))

    const measure = async (scene) => page.evaluate((sceneName) => {
      const rectOf = (el) => {
        if (!el) return null
        const s = getComputedStyle(el)
        if (el.hidden || s.display === 'none' || s.visibility === 'hidden') return null
        const r = el.getBoundingClientRect()
        return r.width > 0 && r.height > 0
          ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }
          : null
      }
      const tl = getComputedStyle(document.getElementById('safe-probe-tl'))
      const br = getComputedStyle(document.getElementById('safe-probe-br'))
      const mainRect = document.querySelector('main').getBoundingClientRect()
      const safe = {
        left: mainRect.left + (parseFloat(tl.width) || 0),
        top: mainRect.top + (parseFloat(tl.height) || 0),
        right: mainRect.right - (parseFloat(br.width) || 0),
        bottom: mainRect.bottom - (parseFloat(br.height) || 0),
      }
      const bannerEl = document.getElementById('save-recovery-banner')
      const dismissEl = document.getElementById('save-recovery-dismiss')
      const banner = rectOf(bannerEl)
      const dismiss = rectOf(dismissEl)
      const role = bannerEl?.getAttribute('role')
      const ariaLive = bannerEl?.getAttribute('aria-live')
      const fallback = bannerEl?.dataset.fallback === 'true'
      const text = bannerEl?.querySelector('.save-recovery-text')?.textContent ?? ''

      const obstacleSelectors =
        sceneName === 'map'
          ? [
              ['#atlas-header', document.getElementById('atlas-header')],
              ['#atlas-bar', document.getElementById('atlas-bar')],
              ['#input-hints', document.getElementById('input-hints')],
              ...[...document.querySelectorAll('#chart [data-stage]')].map((el) => [
                `[data-stage=${el.dataset.stage}]`,
                el,
              ]),
            ]
          : [
              ['#title-start', document.getElementById('title-start')],
              ['#title-briefing', document.getElementById('title-briefing')],
              ['#title-replay', document.getElementById('title-replay')],
              ['#title-achievements', document.getElementById('title-achievements')],
              ['#title-bestiary', document.getElementById('title-bestiary')],
              ['#title-footer', document.getElementById('title-footer')],
              ['#audio-toggle', document.getElementById('audio-toggle')],
              ['#fullscreen-btn', document.getElementById('fullscreen-btn')],
              ['#pwa-update-banner', document.getElementById('pwa-update-banner')],
              ['#input-hints', document.getElementById('input-hints')],
              ['.title-heading', document.querySelector('.title-heading')],
              ['.title-crest-svg', document.querySelector('.title-crest-svg')],
            ]

      const obstacles = obstacleSelectors
        .map(([name, el]) => ({ name, rect: rectOf(el) }))
        .filter((o) => o.rect !== null)

      // Check equal-height/top/bottom/centerline for adjacent same-row buttons
      const rowChecks = []
      const rowSelectors =
        sceneName === 'map' ? ['#atlas-bar button'] : ['.title-secondary-row button']
      for (const sel of rowSelectors) {
        const btns = [...document.querySelectorAll(sel)]
          .map((el) => ({ id: el.id, rect: rectOf(el) }))
          .filter((b) => b.rect !== null)
        // Group buttons on the same visual row (center-Y within 8px)
        const groups = []
        for (const b of btns) {
          const cy = (b.rect.top + b.rect.bottom) / 2
          const g = groups.find((grp) => Math.abs(grp.cy - cy) <= 8)
          if (g) g.items.push(b)
          else groups.push({ cy, items: [b] })
        }
        for (const g of groups) {
          if (g.items.length < 2) continue
          const ref = g.items[0].rect
          const refCy = (ref.top + ref.bottom) / 2
          for (const item of g.items.slice(1)) {
            const cy = (item.rect.top + item.rect.bottom) / 2
            rowChecks.push({
              selector: sel,
              ids: `${g.items[0].id} vs ${item.id}`,
              dHeight: Math.abs(item.rect.height - ref.height),
              dTop: Math.abs(item.rect.top - ref.top),
              dBottom: Math.abs(item.rect.bottom - ref.bottom),
              dCenter: Math.abs(cy - refCy),
            })
          }
        }
      }

      return {
        safe,
        banner,
        dismiss,
        role,
        ariaLive,
        fallback,
        text,
        activeId: document.activeElement?.id ?? '',
        obstacles,
        rowChecks,
      }
    }, scene)

    const titleGeom = await measure('title')
    assert.equal(titleGeom.role, 'status', `${label} ${c.name} role="status"`)
    assert.equal(titleGeom.ariaLive, 'polite', `${label} ${c.name} aria-live="polite"`)
    assert.notEqual(titleGeom.activeId, 'save-recovery-dismiss', `${label} ${c.name} must not steal initial focus`)
    assert(titleGeom.banner && titleGeom.dismiss, `${label} ${c.name} banner and dismiss visible`)
    assert(titleGeom.dismiss.width >= 44 && titleGeom.dismiss.height >= 44,
      `${label} ${c.name} dismiss button ${titleGeom.dismiss.width}x${titleGeom.dismiss.height} < 44x44`)
    assert(!titleGeom.fallback, `${label} ${c.name} banner hit fallback layout: ${JSON.stringify(titleGeom.banner)}`)
    assert(
      titleGeom.banner.left >= titleGeom.safe.left - 0.5 &&
      titleGeom.banner.right <= titleGeom.safe.right + 0.5 &&
      titleGeom.banner.top >= titleGeom.safe.top - 0.5 &&
      titleGeom.banner.bottom <= titleGeom.safe.bottom + 0.5,
      `${label} ${c.name} banner ${JSON.stringify(titleGeom.banner)} outside safe ${JSON.stringify(titleGeom.safe)}`,
    )
    for (const obs of titleGeom.obstacles) {
      assert(!rectsOverlap(titleGeom.banner, obs.rect, 0),
        `${label} ${c.name} title banner ${JSON.stringify(titleGeom.banner)} overlaps ${obs.name} ${JSON.stringify(obs.rect)}`)
    }
    for (const rc of titleGeom.rowChecks) {
      assert(rc.dHeight <= 1 && rc.dTop <= 1 && rc.dBottom <= 1 && rc.dCenter <= 1,
        `${label} ${c.name} button alignment drift ${JSON.stringify(rc)}`)
    }

    if (saveShots) {
      await page.waitForTimeout(300)
      await page.screenshot({ path: join(shotDir, c.shot) })
    }

    if (c.name === '390x844-safe') {
      // Check world map with recovery banner still active
      await page.locator('#title-start').click()
      await page.locator('#atlas').waitFor({ state: 'visible' })
      await page.locator('#save-recovery-banner').waitFor({ state: 'visible' })
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
      const mapGeom = await measure('map')
      assert(mapGeom.banner && mapGeom.dismiss, `${label} map banner visible`)
      assert(mapGeom.dismiss.width >= 44 && mapGeom.dismiss.height >= 44, `${label} map dismiss >= 44x44`)
      assert(!mapGeom.fallback, `${label} map banner hit fallback layout`)
      assert(
        mapGeom.banner.left >= mapGeom.safe.left - 0.5 &&
        mapGeom.banner.right <= mapGeom.safe.right + 0.5 &&
        mapGeom.banner.top >= mapGeom.safe.top - 0.5 &&
        mapGeom.banner.bottom <= mapGeom.safe.bottom + 0.5,
        `${label} map banner ${JSON.stringify(mapGeom.banner)} outside safe ${JSON.stringify(mapGeom.safe)}`,
      )
      for (const obs of mapGeom.obstacles) {
        assert(!rectsOverlap(mapGeom.banner, obs.rect, 0),
          `${label} map banner ${JSON.stringify(mapGeom.banner)} overlaps ${obs.name} ${JSON.stringify(obs.rect)}`)
      }
      for (const rc of mapGeom.rowChecks) {
        assert(rc.dHeight <= 1 && rc.dTop <= 1 && rc.dBottom <= 1 && rc.dCenter <= 1,
          `${label} map button alignment drift ${JSON.stringify(rc)}`)
      }
      if (saveShots) {
        await page.screenshot({ path: join(shotDir, 'recovery-map-390x844-safe.png') })
      }

      // Keyboard confirm dismisses cleanly without mutating storage, and restores focus cleanly
      await page.locator('#save-recovery-dismiss').focus()
      await page.keyboard.press('Enter')
      assert.equal(await page.locator('#save-recovery-banner').isVisible(), false, `${label} banner dismissed`)
      const mainAfter = await page.evaluate((k) => localStorage.getItem(k), saveKey)
      const backupAfter = await page.evaluate((k) => localStorage.getItem(k + ':backup'), saveKey)
      assert.equal(mainAfter, '{corrupt-main', `${label} dismiss must not rewrite main save`)
      assert.equal(backupAfter, backupRaw, `${label} dismiss must not rewrite backup save`)
      const focusAfter = await page.evaluate(() => document.activeElement?.dataset.stage ?? document.activeElement?.id ?? '')
      assert(focusAfter && focusAfter !== 'save-recovery-dismiss', `${label} focus restored after dismiss: ${focusAfter}`)
      if (saveShots) {
        await page.screenshot({ path: join(shotDir, 'recovery-dismissed-390x844-safe.png') })
      }
    }

    assert.deepEqual(errors, [], `${label} ${c.name} runtime errors`)
    console.log(`[ok] ${label} ${c.name} banner geom=${JSON.stringify({ x: Math.round(titleGeom.banner.left), y: Math.round(titleGeom.banner.top), w: Math.round(titleGeom.banner.width), h: Math.round(titleGeom.banner.height), layout: await page.locator('#save-recovery-banner').getAttribute('data-layout') })}`)
    await ctx.close()
  }
}

await mkdir(shotDir, { recursive: true })
const server = offlineFile ? null : await preview({ preview: { host: '127.0.0.1', port: 0, open: false } })
const url = offlineFile ? pathToFileURL(offlineFile).href : server.resolvedUrls.local[0]
const browser = await chromium.launch({ headless: true, args: ['--mute-audio'] })
const label = offlineFile ? 'offline' : 'prod'

try {
  if (negativeControl) {
    await runDelayedReloadCase(browser, url, !!offlineFile, false, label)
  } else {
    await runRecoveryBannerChecks(browser, url, !!offlineFile, !offlineFile, label)
    await runDelayedReloadCase(browser, url, !!offlineFile, true, label)
    await runNativeReloadCase(browser, url, !!offlineFile, label)
  }
} finally {
  await browser.close()
  await server?.close()
}
