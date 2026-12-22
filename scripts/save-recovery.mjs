import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
import { pendingTalentPrefix, saveKey } from '../src/save/campaign.ts'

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

async function runTwoTabHeldLockReloadCase(browser, url, offline, label) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, offline })
  const tabA = await context.newPage()
  const tabB = await context.newPage()

  await tabA.addInitScript(({ saveKey, seed }) => {
    if (!localStorage.getItem(saveKey)) {
      localStorage.setItem('ember-bastion:intro-seen:v1', '1')
      localStorage.setItem(saveKey, JSON.stringify(seed))
    }
  }, { saveKey, seed: freshSeed })

  await tabA.goto(url)
  await tabA.locator('#title-start').click()
  await tabA.locator('#talents-open').click()
  await tabA.locator('[data-talent="camp"]').click()

  await tabB.goto(url)
  await tabB.locator('#title-start').click()
  await tabB.locator('#talents-open').click()
  await tabB.locator('[data-talent="magic"]').click()

  // Tab A holds the saveKey Web Lock, paused before writing main save.
  await tabA.evaluate((key) => new Promise((ready) => {
    navigator.locks.request(key, () => new Promise((release) => {
      window.__releaseHeldLock = release
      ready()
    }))
  }), saveKey)

  // Tab B clicks confirm upgrade and immediately reloads (0ms) while A still holds the lock.
  await tabB.evaluate(() => {
    document.getElementById('talent-buy').click()
    location.reload()
  })
  await tabB.waitForLoadState('domcontentloaded')
  await tabB.locator('#title-start').waitFor({ state: 'visible' })

  // Verify B's unload did NOT touch saveKey and only wrote an independent pending key.
  const midState = await tabA.evaluate(({ saveKey, pendingTalentPrefix }) => {
    const pending = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k && k.startsWith(pendingTalentPrefix)) pending.push(JSON.parse(localStorage.getItem(k)))
    }
    return { main: JSON.parse(localStorage.getItem(saveKey)), pending }
  }, { saveKey, pendingTalentPrefix })
  assert.equal(midState.main.talentRevision, 0, `${label} two-tab: B unload must NOT bypass Web Lock to write saveKey`)
  assert.deepEqual(midState.main.talents, {}, `${label} two-tab: saveKey must remain untouched while A holds lock`)
  assert.equal(midState.pending.length, 1, `${label} two-tab: B intent must be spooled to independent pending key`)
  assert.equal(midState.pending[0].action, 'magic')
  assert.equal(midState.pending[0].revision, 0)

  // Now Tab A commits its own revision 1 (camp) and releases the held lock.
  await tabA.evaluate(({ saveKey }) => {
    const next = JSON.parse(localStorage.getItem(saveKey))
    next.talents = { camp: 1 }
    next.talentRevision = 1
    localStorage.setItem(saveKey + ':backup', localStorage.getItem(saveKey))
    localStorage.setItem(saveKey, JSON.stringify(next))
    window.__releaseHeldLock()
  }, { saveKey })

  // Reloaded Tab B must acquire the lock, reject its stale magic(rev 0) intent, and clear pending keys.
  await tabB.waitForFunction((prefix) => {
    for (let i = 0; i < localStorage.length; i++) {
      if (localStorage.key(i)?.startsWith(prefix)) return false
    }
    return true
  }, pendingTalentPrefix, { timeout: 5000 })
  const finalA = await tabA.evaluate((k) => JSON.parse(localStorage.getItem(k)), saveKey)
  const finalB = await tabB.evaluate((k) => JSON.parse(localStorage.getItem(k)), saveKey)
  assert.equal(finalA.talentRevision, 1, `${label} two-tab: Tab A revision 1 preserved`)
  assert.deepEqual(finalA.talents, { camp: 1 }, `${label} two-tab: Tab A camp preserved (never overwritten by stale B)`)
  assert.deepEqual(finalB, finalA, `${label} two-tab: both tabs converge cleanly`)

  console.log(`[ok] ${label} two-tab held-lock race (B reload -> independent pending key -> A commits rev 1 -> stale B rejected) passed`)
  await context.close()
}

async function runDisabledStorageSessionCase(browser, url, offline, label) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, offline })
  const errors = []
  context.on('weberror', (e) => errors.push(e.error().message))
  const page = await context.newPage()
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() {
        throw new DOMException('storage disabled', 'SecurityError')
      },
    })
  })
  await page.goto(url)
  // Even with disabled localStorage, intro/title work cleanly and we can verify session-mode dial upgrade/reset
  // by seeding stars in session via UI? With 0 stars dial is disabled, so just verify zero errors & boot works.
  await page.locator('#intro-splash').waitFor({ state: 'visible' })
  assert.deepEqual(errors, [], `${label} disabled localStorage must throw zero runtime errors`)
  console.log(`[ok] ${label} disabled localStorage (SecurityError) boot passed`)
  await context.close()
}

async function runQuotaRollbackAndRetryCase(browser, url, offline, label) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, offline })
  const errors = []
  context.on('weberror', (e) => errors.push(e.error().message))
  const page = await context.newPage()
  await page.addInitScript(({ saveKey, seed }) => {
    if (!sessionStorage.getItem('__seeded_quota')) {
      localStorage.clear()
      localStorage.setItem('ember-bastion:intro-seen:v1', '1')
      localStorage.setItem(saveKey, JSON.stringify(seed))
      sessionStorage.setItem('__seeded_quota', '1')
    }
    const origSet = Storage.prototype.setItem
    window.__quotaBlocked = false
    Storage.prototype.setItem = function (key, value) {
      if (window.__quotaBlocked && key === saveKey) {
        throw new DOMException('quota exceeded', 'QuotaExceededError')
      }
      return origSet.call(this, key, value)
    }
  }, { saveKey, seed: freshSeed })

  await page.goto(url)
  await page.locator('#title-start').click()
  await page.locator('#talents-open').click()
  await page.locator('[data-talent="magic"]').click()
  await page.evaluate(() => { window.__quotaBlocked = true })
  await page.locator('#talent-buy').click()
  await page.waitForFunction(() => document.getElementById('talent-notice')?.textContent?.includes('无法保存'))
  const afterFail = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)), saveKey)
  assert.equal(afterFail.talentRevision, 0, `${label} quota error must not commit saveKey`)
  assert.deepEqual(afterFail.talents, {}, `${label} quota error must roll back talents`)
  assert.equal(await page.locator('#talent-stars').textContent(), '可用 ★ 18　已投 0 / 18',
    `${label} quota error must roll back displayed stars`)

  // Unblock quota -> retry succeeds cleanly
  await page.evaluate(() => { window.__quotaBlocked = false })
  await page.locator('#talent-buy').click()
  await page.waitForFunction((k) => JSON.parse(localStorage.getItem(k)).talentRevision === 1, saveKey, { timeout: 5000 })
  assert.deepEqual((await page.evaluate((k) => JSON.parse(localStorage.getItem(k)), saveKey)).talents, { magic: 1 })

  // Pending independent key retained across reload while main save hits QuotaExceededError,
  // then commits cleanly once quota clears.
  const retryKey = pendingTalentPrefix + 'retry_q1'
  await page.evaluate(({ rk, pk }) => {
    localStorage.setItem(rk, JSON.stringify({ id: pk, action: 'camp', revision: 1 }))
  }, { rk: retryKey, pk: 'retry_q1' })
  await page.addInitScript(({ saveKey }) => {
    const origSet = Storage.prototype.setItem
    window.__quotaBlockedBoot = sessionStorage.getItem('__quota_boot_once') !== '1'
    sessionStorage.setItem('__quota_boot_once', '1')
    Storage.prototype.setItem = function (key, value) {
      if (window.__quotaBlockedBoot && key === saveKey) {
        throw new DOMException('quota exceeded', 'QuotaExceededError')
      }
      return origSet.call(this, key, value)
    }
  }, { saveKey })
  await page.reload()
  await page.locator('#title-start').waitFor({ state: 'visible' })
  await page.evaluate(() => new Promise((r) => setTimeout(r, 150)))
  assert.equal(await page.evaluate((rk) => localStorage.getItem(rk) !== null, retryKey), true,
    `${label} pending key must stay intact while main save fails quota on boot`)
  assert.equal((await page.evaluate((k) => JSON.parse(localStorage.getItem(k)), saveKey)).talentRevision, 1)

  // Unblock quota & reload -> pending independent key drains and commits rev 2!
  await page.reload()
  await page.waitForFunction(
    ([sk, rk]) => localStorage.getItem(rk) === null && JSON.parse(localStorage.getItem(sk)).talentRevision === 2,
    [saveKey, retryKey],
    { timeout: 5000 },
  )
  assert.deepEqual((await page.evaluate((k) => JSON.parse(localStorage.getItem(k)), saveKey)).talents, { magic: 1, camp: 1 })
  assert.deepEqual(errors, [], `${label} quota rollback/retry zero uncaught errors`)
  console.log(`[ok] ${label} QuotaExceededError rollback & pending-key recovery retry passed`)
  await context.close()
}

async function runSingleShotSecurityErrorDrainCase(browser, url, offline, label) {
  for (const mode of ['control', 'saveKey', 'pendingKey']) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, offline })
    const errors = []
    context.on('weberror', (e) => errors.push(e.error().message))
    const page = await context.newPage()
    const seed = {
      version: 2,
      campaignStars: Object.fromEntries([1, 2, 3, 4, 5, 6].map((i) => ['stage-0' + i, 3])),
      heroXp: 80,
      talents: { bow: 1 },
      talentRevision: 1,
    }
    const intentKey = pendingTalentPrefix + 'sec_' + mode
    const intentValue = JSON.stringify({ id: 'sec_' + mode, action: 'magic', revision: 1 })

    await page.addInitScript(({ saveKey, seed, intentKey, intentValue, mode }) => {
      if (!sessionStorage.getItem('__seeded_sec')) {
        localStorage.clear()
        localStorage.setItem('ember-bastion:intro-seen:v1', '1')
        localStorage.setItem(saveKey, JSON.stringify(seed))
        localStorage.setItem(intentKey, intentValue)
        sessionStorage.setItem('__seeded_sec', '1')
        sessionStorage.setItem('__sec_inject_armed', mode === 'control' ? '0' : '1')
      }
      if (sessionStorage.getItem('__sec_inject_armed') === '1') {
        sessionStorage.setItem('__sec_inject_armed', '0')
        const origGet = Storage.prototype.getItem
        let mainCalls = 0
        let pendingCalls = 0
        Storage.prototype.getItem = function (key) {
          if (mode === 'saveKey' && key === saveKey) {
            mainCalls++
            // First 2 reads occur in constructor (saveKey check + persist skip check if any);
            // throw once when locked drainUnderLock calls refresh() -> getItem(saveKey).
            if (mainCalls === 2) {
              window.__secTriggered = 'saveKey'
              throw new DOMException('single saveKey read failure', 'SecurityError')
            }
          }
          if (mode === 'pendingKey' && key === intentKey) {
            pendingCalls++
            if (pendingCalls === 1) {
              window.__secTriggered = 'pendingKey'
              throw new DOMException('single pendingKey read failure', 'SecurityError')
            }
          }
          return origGet.call(this, key)
        }
      }
    }, { saveKey, seed, intentKey, intentValue, mode })

    await page.goto(url)
    await page.locator('#title-start').waitFor({ state: 'visible' })
    await page.evaluate(() => new Promise((r) => setTimeout(r, 150)))

    if (mode === 'control') {
      await page.waitForFunction(
        ([sk, ik]) => localStorage.getItem(ik) === null && JSON.parse(localStorage.getItem(sk)).talentRevision === 2,
        [saveKey, intentKey],
        { timeout: 5000 },
      )
      const snap = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)), saveKey)
      assert.equal(snap.talentRevision, 2, `${label} sec-control rev 2`)
      assert.deepEqual(snap.talents, { bow: 1, magic: 1 })
      console.log(`[ok] ${label} single-shot SecurityError [control] rev=${snap.talentRevision} talents=${JSON.stringify(snap.talents)}`)
      await context.close()
      continue
    }

    const firstSnap = await page.evaluate(({ sk, ik }) => ({
      triggered: window.__secTriggered ?? null,
      rev: JSON.parse(localStorage.getItem(sk)).talentRevision,
      talents: JSON.parse(localStorage.getItem(sk)).talents,
      keyPresent: localStorage.getItem(ik) !== null,
    }), { sk: saveKey, ik: intentKey })
    assert.equal(firstSnap.triggered, mode, `${label} sec-${mode} injected SecurityError actually fired`)
    assert.equal(firstSnap.rev, 1, `${label} sec-${mode} rev stays 1 after failed read`)
    assert.deepEqual(firstSnap.talents, { bow: 1 })
    assert.equal(firstSnap.keyPresent, true, `${label} sec-${mode} pending key preserved after SecurityError`)

    // Reload with fault cleared -> commits exactly once to rev 2 and clears pending key
    await page.reload()
    await page.waitForFunction(
      ([sk, ik]) => localStorage.getItem(ik) === null && JSON.parse(localStorage.getItem(sk)).talentRevision === 2,
      [saveKey, intentKey],
      { timeout: 5000 },
    )
    const afterRecovery = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)), saveKey)
    assert.equal(afterRecovery.talentRevision, 2)
    assert.deepEqual(afterRecovery.talents, { bow: 1, magic: 1 })

    // Reload a second time -> strictly remains rev 2 (exactly once)
    await page.reload()
    await page.locator('#title-start').waitFor({ state: 'visible' })
    await page.evaluate(() => new Promise((r) => setTimeout(r, 100)))
    const afterSecondReload = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)), saveKey)
    assert.equal(afterSecondReload.talentRevision, 2)
    assert.deepEqual(afterSecondReload.talents, { bow: 1, magic: 1 })
    assert.deepEqual(errors, [], `${label} sec-${mode} zero uncaught errors`)
    console.log(`[ok] ${label} single-shot SecurityError [${mode}] fail(rev=${firstSnap.rev},kept=${firstSnap.keyPresent})->recover(rev=${afterRecovery.talentRevision})->reload2(rev=${afterSecondReload.talentRevision})`)
    await context.close()
  }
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
      sessionStorage.setItem('__hold_lock_next', '1')
    }
    // Hold navigator.locks.request callback pending ONLY on the pre-reload visit
    // so unload strictly races before the lock fires, and the reloaded page can drain under lock.
    const holdKey = '__hold_lock_next'
    if (sessionStorage.getItem(holdKey) === '1') {
      sessionStorage.removeItem(holdKey)
      if (navigator.locks && typeof navigator.locks.request === 'function') {
        const orig = navigator.locks.request.bind(navigator.locks)
        navigator.locks.request = () => new Promise(() => {
          void orig
        })
      }
    }
  }, { saveKey, seed: freshSeed })

  // 1. Upgrade under delayed lock + 0ms reload
  await page.goto(url)
  await page.locator('#title-start').click()
  await page.locator('#talents-open').click()
  await page.locator('[data-talent="magic"]').click()
  assert.equal(await page.locator('#talent-buy').getAttribute('aria-disabled'), 'false')

  await page.evaluate(() => {
    document.getElementById('talent-buy').click()
    location.reload()
  })
  await page.waitForLoadState('domcontentloaded')
  await page.locator('#title-start').waitFor({ state: 'visible' })

  if (!expectPersist) {
    const afterBuy = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)), saveKey)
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

  // Wait for reloaded page's async lock drain to commit & clear pending keys.
  await page.waitForFunction(
    ([sk, prefix]) => {
      for (let i = 0; i < localStorage.length; i++) {
        if (localStorage.key(i)?.startsWith(prefix)) return false
      }
      return JSON.parse(localStorage.getItem(sk)).talentRevision === 1
    },
    [saveKey, pendingTalentPrefix],
    { timeout: 5000 },
  )
  const afterBuy = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)), saveKey)
  assert.equal(afterBuy.talentRevision, 1, `${label} upgrade revision persisted after drain`)
  assert.deepEqual(afterBuy.talents, { magic: 1 }, `${label} upgrade talents persisted after drain`)

  // 2. Reset under delayed lock + 0ms immediate reload
  await page.evaluate(() => sessionStorage.setItem('__hold_lock_next', '1'))
  await page.reload()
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

  await page.waitForFunction(
    ([sk, prefix]) => {
      for (let i = 0; i < localStorage.length; i++) {
        if (localStorage.key(i)?.startsWith(prefix)) return false
      }
      return JSON.parse(localStorage.getItem(sk)).talentRevision === 2
    },
    [saveKey, pendingTalentPrefix],
    { timeout: 5000 },
  )
  const afterReset = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)), saveKey)
  assert.equal(afterReset.talentRevision, 2, `${label} reset revision persisted after drain`)
  assert.deepEqual(afterReset.talents, {}, `${label} reset talents persisted after drain`)

  const backupAfterReset = await page.evaluate((k) => JSON.parse(localStorage.getItem(k + ':backup')), saveKey)
  assert.equal(backupAfterReset.talentRevision, 1, `${label} backup preserved pre-reset revision`)
  assert.deepEqual(backupAfterReset.talents, { magic: 1 }, `${label} backup preserved pre-reset talents`)

  console.log(`[ok] ${label} delayed lock + 0ms reload -> pending key -> locked drain (upgrade & reset) passed`)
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
  await page.waitForFunction(
    ([sk, prefix]) => {
      for (let i = 0; i < localStorage.length; i++) {
        if (localStorage.key(i)?.startsWith(prefix)) return false
      }
      return JSON.parse(localStorage.getItem(sk)).talentRevision === 1
    },
    [saveKey, pendingTalentPrefix],
    { timeout: 5000 },
  )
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
  await page.waitForFunction(
    ([sk, prefix]) => {
      for (let i = 0; i < localStorage.length; i++) {
        if (localStorage.key(i)?.startsWith(prefix)) return false
      }
      return JSON.parse(localStorage.getItem(sk)).talentRevision === 2
    },
    [saveKey, pendingTalentPrefix],
    { timeout: 5000 },
  )
  const afterReset = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)), saveKey)
  assert.equal(afterReset.talentRevision, 2, `${label} native lock reset revision === 2`)
  assert.deepEqual(afterReset.talents, {}, `${label} native lock reset talents`)

  console.log(`[ok] ${label} native navigator.locks + 0ms reload (upgrade & reset) passed`)
  await context.close()
}

async function runCompactMapFirstTapChecks(browser, url, offline, label) {
  const cases = [
    { name: '320x568-safe', width: 320, height: 568, insets: { top: 20, bottom: 16 } },
    { name: '568x320-12', width: 568, height: 320, insets: { left: 24, right: 24, bottom: 12 } },
    { name: '568x320-21', width: 568, height: 320, insets: { left: 47, right: 47, bottom: 21 } },
    { name: '641x280-21', width: 641, height: 280, insets: { left: 47, right: 47, bottom: 21 } },
  ]

  for (const c of cases) {
    const ctx = await browser.newContext({
      viewport: { width: c.width, height: c.height },
      deviceScaleFactor: 2,
      hasTouch: true,
      isMobile: true,
      offline,
    })
    const page = await ctx.newPage()
    const cdp = await ctx.newCDPSession(page)
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: c.insets })
    await page.addInitScript(({ saveKey, seed }) => {
      localStorage.clear()
      localStorage.setItem('ember-bastion:intro-seen:v1', '1')
      localStorage.setItem(saveKey, '{corrupt-main')
      localStorage.setItem(saveKey + ':backup', JSON.stringify(seed))
    }, { saveKey, seed: sixStars })

    await page.goto(url)
    await page.locator('#title-start').click()
    await page.locator('#atlas').waitFor({ state: 'visible' })
    await page.locator('#chapter-next').waitFor({ state: 'visible' })
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))

    const state = await page.evaluate(() => {
      const rectOf = (el) => {
        if (!el) return null
        const s = getComputedStyle(el)
        if (el.hidden || s.display === 'none' || s.visibility === 'hidden') return null
        const r = el.getBoundingClientRect()
        return r.width > 0 && r.height > 0
          ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }
          : null
      }
      const bannerEl = document.getElementById('save-recovery-banner')
      const nextEl = document.getElementById('chapter-next')
      const nr = nextEl.getBoundingClientRect()
      const hitEl = document.elementFromPoint(nr.left + nr.width / 2, nr.top + nr.height / 2)
      const obstacles = [
        '#atlas-header', '#chapter-prev', '#chapter-next', '#chapter-title', '#tally',
        '#atlas-bar', '#atlas-bar button', '#chart [data-stage]', '#input-hints', '#pwa-update-banner',
      ].flatMap((sel) => [...document.querySelectorAll(sel)].map((el) => ({ sel, rect: rectOf(el) }))).filter((o) => o.rect)

      return {
        chapterTitle: document.getElementById('chapter-title')?.textContent ?? '',
        bannerRect: rectOf(bannerEl),
        deferred: bannerEl?.dataset.deferred === 'true',
        hitIsNext: hitEl?.closest('#chapter-next') === nextEl,
        hitId: hitEl?.id || hitEl?.tagName || 'none',
        obstacles,
      }
    })

    assert.equal(state.chapterTitle, '翠谷古道', `${label} ${c.name} starts on chapter 1`)
    assert(state.hitIsNext, `${label} ${c.name} #chapter-next center hit ${state.hitId} instead of #chapter-next`)
    if (state.bannerRect) {
      for (const obs of state.obstacles) {
        assert(!rectsOverlap(state.bannerRect, obs.rect, 0),
          `${label} ${c.name} visible banner ${JSON.stringify(state.bannerRect)} overlaps ${obs.sel} ${JSON.stringify(obs.rect)}`)
      }
    } else {
      assert(state.deferred, `${label} ${c.name} hidden banner must be deferred (not dismissed)`)
    }

    // Real single touch tap on the center of #chapter-next must turn chapter immediately.
    const nextBox = await page.locator('#chapter-next').boundingBox()
    assert(nextBox && nextBox.width >= 44 && nextBox.height >= 44, `${label} ${c.name} #chapter-next >= 44x44`)
    await page.touchscreen.tap(nextBox.x + nextBox.width / 2, nextBox.y + nextBox.height / 2)
    assert.equal(await page.locator('#chapter-title').textContent(), '霜脊隘口',
      `${label} ${c.name} single first tap on #chapter-next must switch chapter`)

    // Rotating/enlarging back to a roomy viewport or returning to title shows banner again.
    await page.setViewportSize({ width: 1280, height: 720 })
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: {} })
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
    await page.locator('#save-recovery-banner').waitFor({ state: 'visible', timeout: 3000 })
    assert.equal(await page.locator('#save-recovery-banner').getAttribute('data-deferred'), null,
      `${label} ${c.name} banner recovers when roomy viewport opens`)
    await page.locator('#save-recovery-dismiss').click()
    assert.equal(await page.locator('#save-recovery-banner').isVisible(), false,
      `${label} ${c.name} banner dismisses cleanly after reappearing`)

    console.log(`[ok] ${label} compact map ${c.name} deferred=${state.deferred} first-tap-turn=ok`)
    await ctx.close()
  }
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
      const deferred = bannerEl?.dataset.deferred === 'true'
      const text = bannerEl?.querySelector('.save-recovery-text')?.textContent ?? ''

      const obstacleSelectors =
        sceneName === 'map'
          ? [
              ['#atlas-header', document.getElementById('atlas-header')],
              ['#chapter-prev', document.getElementById('chapter-prev')],
              ['#chapter-next', document.getElementById('chapter-next')],
              ['#chapter-title', document.getElementById('chapter-title')],
              ['#tally', document.getElementById('tally')],
              ['#atlas-bar', document.getElementById('atlas-bar')],
              ['#input-hints', document.getElementById('input-hints')],
              ['#pwa-update-banner', document.getElementById('pwa-update-banner')],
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

      const rowChecks = []
      const rowSelectors =
        sceneName === 'map' ? ['#atlas-bar button'] : ['.title-secondary-row button']
      for (const sel of rowSelectors) {
        const btns = [...document.querySelectorAll(sel)]
          .map((el) => ({ id: el.id, rect: rectOf(el) }))
          .filter((b) => b.rect !== null)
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
        deferred,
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
    assert(!titleGeom.fallback && !titleGeom.deferred, `${label} ${c.name} banner hit fallback/deferred: ${JSON.stringify(titleGeom.banner)}`)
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
      await page.locator('#title-start').click()
      await page.locator('#atlas').waitFor({ state: 'visible' })
      await page.locator('#save-recovery-banner').waitFor({ state: 'visible' })
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
      const mapGeom = await measure('map')
      assert(mapGeom.banner && mapGeom.dismiss, `${label} map banner visible`)
      assert(mapGeom.dismiss.width >= 44 && mapGeom.dismiss.height >= 44, `${label} map dismiss >= 44x44`)
      assert(!mapGeom.fallback && !mapGeom.deferred, `${label} map banner hit fallback/deferred`)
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
        await page.waitForTimeout(260)
        await page.screenshot({ path: join(shotDir, 'recovery-map-390x844-safe.png') })
      }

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
    await runCompactMapFirstTapChecks(browser, url, !!offlineFile, label)
    await runTwoTabHeldLockReloadCase(browser, url, !!offlineFile, label)
    await runDisabledStorageSessionCase(browser, url, !!offlineFile, label)
    await runQuotaRollbackAndRetryCase(browser, url, !!offlineFile, label)
    await runSingleShotSecurityErrorDrainCase(browser, url, !!offlineFile, label)
    await runDelayedReloadCase(browser, url, !!offlineFile, true, label)
    await runNativeReloadCase(browser, url, !!offlineFile, label)
  }
} finally {
  await browser.close()
  await server?.close()
}
