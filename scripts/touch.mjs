import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
import { distance, sites, spawn, stream, viewport } from '../src/world.ts'
import { marchTicks } from '../test/entry-steps.ts'
import { nearestRoad, onRoad } from '../src/battle/path.ts'
import { powers } from '../src/battle/hero.ts'
import { chapter } from './greenvale.mjs'
import { watchMapTaps } from './map-taps.mjs'
import { assertFullBleed } from './fullbleed-check.mjs'
import { launchWave, peekScout } from './wave-helpers.mjs'
import { towers } from '../src/battle/roster.ts'

const smoke = process.env.EMBER_SMOKE === '1'
const safeOnly = process.env.EMBER_SAFE_ONLY === '1'
const folder = process.argv[2] ?? 'output/touch'
const localFile = process.argv[3]
await mkdir(folder, { recursive: true })
const server = localFile ? null : await preview({ preview: { host: '127.0.0.1', port: 0, open: false } })
const url = localFile ? pathToFileURL(localFile).href : server.resolvedUrls.local[0]
const browser = await chromium.launch({ headless: true, args: ['--mute-audio'] })

// Drive the production loop in 100 ms frames. No state injection or level skips.
function frameClock() {
  const callbacks = new Map()
  let serial = 0,
    now = 0
  window.requestAnimationFrame = (callback) => {
    callbacks.set(++serial, callback)
    return serial
  }
  window.cancelAnimationFrame = (id) => callbacks.delete(id)
  window.advanceFrames = (count) => {
    for (let n = 0; n < count; n++) {
      now += 100 * Math.min(1, count - n)
      const batch = [...callbacks.values()]
      callbacks.clear()
      for (const callback of batch) callback(now)
    }
  }
}

async function observeBattleResult(page) {
  const handle = await page.evaluateHandle(() => {
    const dialog = document.querySelector('#battle-dialog')
    const reward = document.querySelector('#reward')
    const resume = document.querySelector('#resume')
    const pauseSpeed = document.querySelector('#pause-speed')
    const caption = document.querySelector('#battle-caption')
    const h1 = dialog?.querySelector('h1')
    if (!dialog || !reward || !resume || !pauseSpeed || !caption || !h1) {
      throw new Error('Missing battle result DOM elements')
    }
    if (dialog.open) {
      throw new Error('Expected #battle-dialog to be closed before observing battle result')
    }
    let resultOpened = false
    let resultCount = 0
    let pauseCount = 0
    let rewardUpdated = false
    let captionUpdated = false
    let prevOpen = dialog.open

    const process = (records) => {
      for (const record of records) {
        const target = record.target
        if (target === reward || reward.contains(target)) {
          if (record.type === 'childList' || record.type === 'characterData') {
            rewardUpdated = true
          }
        } else if (target === caption || caption.contains(target)) {
          if (record.type === 'childList' || record.type === 'characterData') {
            captionUpdated = true
          }
        } else if (target === dialog && record.attributeName === 'open') {
          const nowOpen = dialog.open
          if (!prevOpen && nowOpen) {
            if (resume.hidden && pauseSpeed.hidden) {
              resultOpened = true
              resultCount++
            } else {
              pauseCount++
              rewardUpdated = false
              captionUpdated = false
            }
          }
          prevOpen = nowOpen
        }
      }
    }

    const observer = new MutationObserver(process)
    observer.observe(dialog, { attributes: true, attributeFilter: ['open'] })
    observer.observe(reward, { childList: true, characterData: true, subtree: true })
    observer.observe(caption, { childList: true, characterData: true, subtree: true })

    return {
      status() {
        process(observer.takeRecords())
        return {
          settled:
            resultOpened &&
            dialog.open &&
            resume.hidden &&
            pauseSpeed.hidden &&
            captionUpdated &&
            (reward.hidden || rewardUpdated),
          resultOpened,
          resultCount,
          pauseCount,
          rewardUpdated,
          captionUpdated,
          open: dialog.open,
          resumeHidden: resume.hidden,
          pauseSpeedHidden: pauseSpeed.hidden,
          rewardHidden: reward.hidden,
          h1: h1.textContent ?? '',
          reward: reward.textContent ?? '',
          caption: caption.textContent ?? '',
          wave: document.querySelector('#wave')?.textContent ?? '',
          lives: document.querySelector('#lives')?.textContent ?? '',
          gold: document.querySelector('#gold')?.textContent ?? '',
          speed: document.querySelector('#speed')?.textContent ?? '',
        }
      },
      dispose() {
        observer.disconnect()
        observer.takeRecords()
      },
    }
  })

  let disposed = false
  const isPageUnavailable = (error) => {
    const message = error instanceof Error ? error.message : String(error)
    return (
      page.isClosed() ||
      /Target (?:page, context or browser has been )?closed|Execution context was destroyed|Cannot find context|Frame was detached/i.test(
        message,
      )
    )
  }

  return {
    status() {
      return handle.evaluate((w) => w.status())
    },
    async dispose({ suppressError = false } = {}) {
      if (disposed) return
      disposed = true
      let cleanupError
      try {
        await handle.evaluate((w) => w.dispose())
      } catch (error) {
        if (!suppressError && !isPageUnavailable(error)) cleanupError = error
      } finally {
        try {
          await handle.dispose()
        } catch (error) {
          if (!cleanupError && !suppressError && !isPageUnavailable(error)) cleanupError = error
        }
      }
      if (cleanupError) throw cleanupError
    },
  }
}

async function waitForBattleResult(watch, { frames, stepFrames = 5, maxFrames = 360, label, mode }) {
  let advanced = 0
  let state = await watch.status()
  while (!state.settled && advanced < maxFrames) {
    const step = Math.min(stepFrames, maxFrames - advanced)
    await frames(step)
    advanced += step
    state = await watch.status()
  }
  assert(
    state.settled,
    label +
      ' ' +
      mode +
      ' timed out waiting for battle result after ' +
      advanced +
      ' frames (max ' +
      maxFrames +
      '): ' +
      JSON.stringify(state),
  )
  return { ...state, advanced }
}

async function run(width, height, dpr, insets) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: dpr,
    hasTouch: true,
    isMobile: width !== 1280,
    offline: !!localFile,
  })
  const page = await context.newPage()
  const label = width + 'x' + height + '@' + dpr + (insets ? '-safe' : '')
  const errors = []
  const requests = []
  page.on('console', (m) => {
    if (['warning', 'error'].includes(m.type())) errors.push(m.text())
  })
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('requestfailed', (r) => errors.push(r.url()))
  page.on('response', (r) => {
    requests.push(r.url())
    if (!r.ok()) errors.push(r.status())
  })
  const cdp = insets ? await context.newCDPSession(page) : null
  if (cdp) {
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets })
  }
  await page.addInitScript(frameClock)
  await page.goto(url)
  const frames = (count) => page.evaluate((n) => window.advanceFrames(n), count)
  let prefix = ''
  const capture = (name) =>
    page.screenshot({ path: join(folder, label + '-' + prefix + name + '.png'), animations: 'disabled' })
  const text = (selector) => page.locator(selector).textContent()
  const gold = async () => Number(await text('#gold'))
  const box = async (selector) => {
    const rect = await page.locator(selector).boundingBox()
    assert(rect, label + ' missing ' + selector)
    return rect
  }
  const touch = async (selector) => {
    const b = await box(selector)
    assert(b.width >= 44 && b.height >= 44, label + ' too small ' + selector)
    await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2)
  }
  const checkButtons = async () => {
    const issues = await page.evaluate((safeInsets) => {
      const limit = {
        left: safeInsets?.left ?? 0,
        top: safeInsets?.top ?? 0,
        right: window.innerWidth - (safeInsets?.right ?? 0),
        bottom: window.innerHeight - (safeInsets?.bottom ?? 0),
      }
      const issues = []
      const modal = document.querySelector('dialog[open]')
      for (const el of (modal ?? document).querySelectorAll(
        'button,#ring small,output,header,#scout,#level',
      )) {
        if (!el.checkVisibility({ visibilityProperty: true })) continue
        const b = el.getBoundingClientRect()
        const name = el.id || el.getAttribute('aria-label') || el.textContent
        if (
          b.left < limit.left - 0.5 ||
          b.top < limit.top - 0.5 ||
          b.right > limit.right + 0.5 ||
          b.bottom > limit.bottom + 0.5
        )
          issues.push(name + ' outside')
        if (el.tagName !== 'BUTTON') continue
        if (b.width < 44 || b.height < 44) issues.push(name + ' size')
        for (const x of [-21.8, 0, 21.8])
          for (const y of [-21.8, 0, 21.8]) {
            const p = document.elementFromPoint(b.x + b.width / 2 + x, b.y + b.height / 2 + y)
            if (p?.closest('button') !== el) issues.push(name + ' blocked at ' + x + ',' + y)
          }
      }
      return issues
    }, insets ?? null)
    assert.deepEqual(issues, [], label + ' ' + JSON.stringify(issues))
  }
  const enterFromTitle = async (expectContinue) => {
    assert(await page.locator('#intro-splash').isHidden(), label + ' splash should be hidden on title')
    assert(await page.locator('#intro-overlay').isHidden(), label + ' intro should be hidden on title')
    assert(await page.locator('#title-screen').isVisible(), label + ' title should be visible')
    assert.equal(await text('#title-start'), expectContinue ? '继续征程' : '开始守卫', label + ' title CTA')
    await checkButtons()
    await assertFullBleed(page, { width, height, insets, scene: 'title', label })
    await touch('#title-start')
    assert(await page.locator('#atlas').isVisible(), label + ' title start should open world map')
    await checkButtons()
    await assertFullBleed(page, { width, height, insets, scene: 'atlas', label })
    await touch('#chart [data-stage="stage-01"]')
    assert(await page.locator('#briefing').isVisible(), label + ' stage select should open briefing')
    await checkButtons()
    await touch('#deploy')
    assert(await page.locator('#title-screen').isHidden(), label + ' title should hide after deploy')
  }
  await frames(2)
  assert(await page.locator('#intro-splash').isVisible(), label + ' splash should show on cold start')
  assert(await page.locator('#splash-canvas').isVisible(), label + ' splash canvas should be visible')
  assert(await page.locator('#intro-overlay').isHidden(), label + ' intro should wait behind splash')
  await checkButtons()
  await assertFullBleed(page, { width, height, insets, scene: 'splash', label })
  const splashBox = await box('#intro-splash')
  await page.touchscreen.tap(splashBox.x + splashBox.width / 2, splashBox.y + splashBox.height * 0.72)
  await page.locator('#intro-splash').waitFor({ state: 'hidden', timeout: 2000 })
  await frames(2)
  assert(await page.locator('#intro-overlay').isVisible(), label + ' intro should start after splash embark')
  assert(await page.locator('#intro-canvas').isVisible(), label + ' intro canvas should be visible')
  await checkButtons()
  await assertFullBleed(page, { width, height, insets, scene: 'intro', label })
  await touch('#intro-skip')
  await enterFromTitle(false)
  const field = await box('main > canvas')
  assert.equal(field.x, 0)
  assert.equal(field.y, 0)
  assert.equal(field.width, width)
  assert.equal(field.height, height)
  const view = viewport(field.width, field.height, dpr, insets)
  const openingFrames = marchTicks('imp', view) / 6
  await assertFullBleed(page, { width, height, insets, scene: 'battle', label })
  const choose = async (index, dx = 0, dy = 0) => {
    const p = view.screen(sites[index])
    await page.touchscreen.tap(field.x + p.x + dx, field.y + p.y + dy)
    assert.equal(await page.locator('#ring').getAttribute('aria-label'), sites[index].name + '塔位', label)
    assert(await page.locator('#ring').isVisible(), [label, sites[index].id, dx, dy].join(' '))
  }
  const action = (kind) => touch('[data-action="' + kind + '"]')
  const build = async (index, kind) => {
    const before = await gold()
    await choose(index)
    await action(kind)
    assert.equal(await gold(), before)
    assert(await page.locator('#ring .confirm').isVisible())
    await action(kind)
    assert.equal(await gold(), before - towers[kind].cost)
    assert(await page.locator('#ring').isHidden())
  }
  const power = (key) => '[data-power="' + key + '"]'
  const tapField = async (p) => {
    const q = view.screen(p)
    await page.touchscreen.tap(field.x + q.x, field.y + q.y)
  }
  const select = async (key) => {
    if ((key === 'slash' || key === 'horn') && (await page.locator(power(key)).isHidden()))
      await touch(power('move'))
    await touch(power(key))
    assert.equal(await page.locator(power(key)).getAttribute('aria-pressed'), 'true', label + key)
    await checkButtons()
  }
  const cast = async (key, goal) => {
    await select(key)
    if (key === 'rain') await capture('rain-aim')
    await tapField(goal)
    assert(await page.locator('#cancel').isHidden(), label + ' ' + key)
    assert.equal(await text(power(key) + ' i'), String(powers[key].cd || ''))
  }
  const upgrade = async (index, choice, cost) => {
    const before = await gold()
    await choose(index)
    await checkButtons()
    await action(choice)
    assert.equal(await gold(), before)
    if (choice !== 'upgrade') {
      assert((await text('output')).includes(choice === 'a' ? '银叶神射手' : '疾风连弩楼'))
      await capture('branches')
    }
    await action(choice)
    assert.equal(await gold(), before - cost)
    assert(await page.locator('#ring').isHidden())
    if (choice !== 'upgrade') {
      await frames(4)
      await capture('specialist')
      await choose(index)
      assert((await text('output')).includes('4级'))
      assert.equal(await page.locator('#ring [data-action]').count(), 1)
      await touch('#ring .close')
    }
  }
  const retry = async () => {
    await touch('#pause')
    await touch('#retry')
    await frames(1)
    assert.equal(await gold(), 250)
    assert.equal(await text(power('move') + ' b'), 'Lv.1')
  }
  await frames(1)
  assert.equal(await gold(), 250)
  assert(
    await page.locator('main > canvas').evaluate((c) => {
      const p = c.getContext('2d').getImageData(0, 0, c.width, c.height)
      const colors = new Set()
      for (let i = 0; i < p.data.length; i += 4000) colors.add(p.data[i])
      return colors.size > 40
    }),
  )
  if (localFile) {
    assert.equal(requests.length, 1, label + ' offline bundle must make exactly 1 request')
  } else {
    const base = new URL(url)
    const allowedPwaPaths = [
      /^$/,
      /^index\.html$/,
      /^assets\/index-[\w-]+\.js$/,
      /^assets\/index-[\w-]+\.css$/,
      /^manifest\.webmanifest$/,
      /^sw\.js$/,
      /^icons\/(icon-192|icon-512|icon-maskable-512|apple-touch-icon)\.png$/,
    ]
    const relPaths = requests.map((reqUrl) => {
      const parsed = new URL(reqUrl)
      assert.equal(parsed.origin, base.origin, label + ' unexpected origin: ' + reqUrl)
      assert(parsed.pathname.startsWith(base.pathname), label + ' outside scope: ' + reqUrl)
      const rel = parsed.pathname.slice(base.pathname.length)
      assert(
        allowedPwaPaths.some((re) => re.test(rel)),
        label + ' unexpected asset request: ' + rel,
      )
      return rel
    })
    assert(
      relPaths.some((p) => p === '' || p === 'index.html'),
      label + ' missing document response',
    )
    assert(
      relPaths.some((p) => /^assets\/index-[\w-]+\.js$/.test(p)),
      label + ' missing script response',
    )
    assert(
      relPaths.some((p) => /^assets\/index-[\w-]+\.css$/.test(p)),
      label + ' missing style response',
    )
  }
  await checkButtons()
  const idleWrites = await page.evaluate(() => {
    const observer = new MutationObserver(() => {})
    for (const node of document.querySelectorAll('header,#powers,#summon,#incoming,#scout')) {
      observer.observe(node, { attributes: true, characterData: true, childList: true, subtree: true })
    }
    window.advanceFrames(5)
    const count = observer.takeRecords().length
    observer.disconnect()
    return count
  })
  assert.equal(idleWrites, 0, label + ' unnecessary HUD mutations')
  await capture('start')
  await touch('#pause')
  await checkButtons()
  for (const rate of [2, 3, 1]) {
    await touch('#pause-speed')
    assert.equal(await text('#speed'), rate + '×')
    await frames(6)
    assert.equal(await text('#wave'), '0 / 6')
  }
  await touch('#map-open')
  await checkButtons()
  await capture('map')
  assert(await page.locator('[data-stage=stage-02]').isDisabled())
  const pin = '[data-stage=stage-01]'
  const taps = cdp && width <= 390 ? await page.evaluateHandle(watchMapTaps) : null
  const expectBriefing = async (captureName) => {
    if (taps) {
      const result = await taps.evaluate((observer) => observer.result())
      const { trace } = result
      const why = label + ' ' + JSON.stringify(result)
      assert.deepEqual(
        trace.filter((e) => e.type !== 'pointermove').map((e) => e.type),
        ['pointerdown', 'pointerup', 'touchend', 'click'],
        why,
      )
      assert(
        trace.every((e) => e.trusted && e.connected && e.sameFlag && e.stage === 'stage-01'),
        why,
      )
      const click = trace.at(-1)
      const end = trace.find((e) => e.type === 'touchend')
      console.log(
        label,
        'tap',
        result.id,
        'immediate',
        result.immediate,
        'touchend to click ms',
        (click.time - end.time).toFixed(2),
        'same node',
        trace.every((e) => e.sameNode),
        'focus',
        click.focus,
      )
    }
    assert(await page.locator('#brief-back').isVisible(), label + ' missing #brief-back after first tap')
    assert.equal(await text('#stage-name'), '风车哨所')
    await checkButtons()
    if (captureName) await capture(captureName)
    await touch('#brief-back')
    assert(await page.locator('#atlas').isVisible())
    assert.equal(await page.evaluate(() => document.activeElement.dataset.stage), 'stage-01')
  }
  if (taps) {
    const gesture = async (moves, end = 'touchEnd', offset = 0) => {
      const b = await box(pin)
      const x = Math.round(b.x + b.width / 2 + offset)
      const y = Math.round(b.y + b.height / 2)
      const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
      await send('touchStart', [{ x, y }])
      for (const [dx, dy] of moves) await send('touchMove', [{ x: x + dx, y: y + dy }])
      await send(end, [])
    }
    const expectMap = async () => {
      assert(await page.locator('#atlas').isVisible(), label + ' drag selected a stage')
      assert(await page.locator('#briefing').isHidden())
      await checkButtons()
    }
    const before = await box(pin)
    await gesture([
      [28, 0],
      [62, 0],
    ])
    await expectMap()
    const after = await box(pin)
    const moved = after.x - before.x
    assert(moved > 0 && moved <= width * 0.04 + 1, label + ' unbounded map drag')
    assert.equal(after.y, before.y, label + ' horizontal pan moved the flag vertically')
    await touch(pin)
    await expectBriefing('first-tap')

    // Start again at the lower pan limit. A 1px wobble within this single tap
    // must not move the flag out from underneath the browser's click.
    await gesture([
      [28, 45],
      [62, 99],
    ])
    await expectMap()
    await gesture([[1, 0]])
    await expectBriefing()
    await gesture([
      [62, 0],
      [0, 0],
    ])
    await expectMap()
    await gesture([[-32, -20]], 'touchCancel')
    await expectMap()
    await gesture([[1, 0]], 'touchEnd', 20)
    await expectBriefing()
    const events = await taps.evaluate((observer) => observer.finish())
    await taps.dispose()
    assert.equal(events.filter((e) => e.type === 'pointercancel').length, 1)
    assert.deepEqual(
      events.filter((e) => e.type === 'click').map((e) => e.stage),
      ['stage-01', 'stage-01', 'stage-01'],
      label + ' expected one stage click per tap',
    )
    console.log(label, 'map drag, one-tap selection, jitter, cancellation and focus passed')
  } else {
    await touch(pin)
    await expectBriefing()
  }
  await touch('#map-back')
  await touch('#brief-open')
  await capture('briefing')
  await checkButtons()
  await touch('[data-mode=iron]')
  assert((await text('#mode-hint')).includes('尚未解锁'))
  assert.equal(await page.locator('[data-mode=campaign]').getAttribute('aria-pressed'), 'true')
  for (const [key, scale] of [
    ['casual', 80],
    ['veteran', 122],
  ]) {
    await touch('[data-difficulty=' + key + ']')
    assert((await text('#conditions')).includes(scale + '%'))
  }
  await touch('#brief-back')
  await checkButtons()
  assert((await text('#battle-caption')).includes('标准'))
  await touch('#resume')
  await frames(1)
  const badge = await box('#incoming')
  const center = { x: badge.x + badge.width / 2 - field.x, y: badge.y + badge.height / 2 - field.y }
  assert(view.world(center).x < spawn.x, label + ' wave marker beyond the approach')
  for (const p of stream) {
    const bank = 72 * p.widthScale * view.scale
    assert(distance(center, view.screen(p)) > badge.width / 2 + bank, label + ' wave marker over creek')
  }
  await peekScout(page, touch, label)
  assert((await text('#scout')).includes('灰皮地精'))
  assert.equal(await text('#incoming-pill'), '迎战 ▶')
  assert.equal(await text('#wave'), '0 / 6')
  const scout = await box('#scout')
  const headerBox = await box('header')
  assert(
    scout.x + scout.width <= headerBox.x + 1 ||
      headerBox.x + headerBox.width <= scout.x + 1 ||
      scout.y + scout.height <= headerBox.y + 1 ||
      headerBox.y + headerBox.height <= scout.y + 1,
    label + ' #scout overlaps header',
  )
  assert(
    scout.x + scout.width <= badge.x ||
      badge.x + badge.width <= scout.x ||
      scout.y + scout.height <= badge.y ||
      badge.y + badge.height <= scout.y,
    label + ' wave preview covers marker',
  )
  await checkButtons()
  if (width === 768) await capture('preview')
  // Tapping a tower site while #scout is open must close #scout without launching AND open the ring in one tap
  await choose(0)
  assert(await page.locator('#scout').isHidden(), label + ' tapping site should close #scout')
  assert.equal(await text('#wave'), '0 / 6', label + ' tapping site while #scout open launched wave')
  await touch('#ring .close')
  await select('move')
  await touch('#cancel')
  assert.equal(await page.locator(power('move')).getAttribute('aria-pressed'), 'false')
  await touch(power('rain'))
  assert((await text('output')).includes('迎战后可用'))
  await touch('#cancel')
  await build(6, 'bow')
  await choose(6)
  await action('upgrade')
  await touch('#ring .close')
  assert.equal(await gold(), 180)
  await upgrade(6, 'upgrade', 55)
  await upgrade(6, 'upgrade', 75)
  await choose(6)
  await action('a')
  await action('b')
  assert((await text('output')).includes('还差'))
  assert.equal(await gold(), 50)
  await action('sell')
  await action('sell')
  assert.equal(await gold(), 190)
  await retry()
  await launchWave(page, touch, { label })
  await frames(3)
  for (const key of ['rain', 'slash']) {
    await select(key)
    await tapField(onRoad(115))
    assert((await text('output')).includes('暂不可释放'))
    assert.equal(await text(power(key) + ' i'), '')
    await touch('#cancel')
  }
  // Keep the original spell timing relative to the first targetable unit.
  await frames(openingFrames - 3)
  assert.equal(await gold(), 250)
  await frames(15)
  await select('rain')
  await touch(power('rain'))
  assert(await page.locator('#cancel').isHidden())
  await select('aid')
  await tapField({ x: 1080, y: 610 })
  assert(await page.locator('#cancel').isHidden())
  assert.equal(await text(power('aid') + ' i'), '')
  await select('rain')
  await touch('#audio-toggle')
  assert(await page.locator('#audio-panel').isVisible())
  await tapField(onRoad(320))
  assert(await page.locator('#audio-panel').isHidden())
  assert.equal(await page.locator(power('rain')).getAttribute('aria-pressed'), 'true')
  await touch('#cancel')
  await cast('move', onRoad(350))
  await cast('aid', onRoad(290))
  await cast('rain', onRoad(115))
  await cast('slash', onRoad(130))
  await cast('horn', onRoad(130))
  await frames(5)
  await capture('powers')
  await frames(4)
  assert((await gold()) > 250)
  if (smoke) {
    assert.deepEqual(errors, [])
    console.log(label, 'touch smoke passed')
    await context.close()
    return
  }
  await retry()
  for (let i = 0; i < sites.length; i++) {
    await choose(i)
    await checkButtons()
    if (i === 0 || i === 2) await capture('menu-' + sites[i].id)
    await touch('#ring .close')
    for (const x of [-22, 22])
      for (const y of [-22, 22]) {
        await choose(i, x, y)
        await touch('#ring .close')
      }
  }
  await choose(2)
  await action('magic')
  await capture('range')
  assert.equal(await gold(), 250)
  await action('magic')
  assert.equal(await gold(), 150)
  await choose(2)
  assert((await text('output')).includes('学徒法坛'))
  await checkButtons()
  await action('sell')
  assert.equal(await gold(), 150)
  await touch('#ring .close')
  await choose(2)
  await action('sell')
  await action('sell')
  assert.equal(await gold(), 220)
  await touch('#pause')
  await checkButtons()
  await touch('#retry')
  await frames(1)
  assert.equal(await gold(), 250)
  // Occupied sites have a wider menu than empty ones, especially at the right edge.
  for (let i = 0; i < sites.length; i++) {
    await build(i, 'camp')
    await choose(i)
    await checkButtons()
    if (sites[i].id === 'meadow') {
      await frames(9)
      await capture('menu-camp')
    }
    await action('sell')
    await checkButtons()
    await action('sell')
  }
  assert.equal(await gold(), 82)
  await launchWave(page, touch, { via: 'incoming', label })
  await frames(64)
  assert(await page.locator('#incoming').isHidden())
  assert(await page.locator('#summon').isHidden())
  assert.equal(await gold(), 82)
  await frames(openingFrames)
  await peekScout(page, touch, label)
  const reward = Number((await text('#summon')).match(/\+(\d+)/)[1])
  assert(reward > 0)
  assert.equal(await text('#incoming-pill'), '+' + reward)
  await checkButtons()
  await touch('#summon')
  assert.equal(await gold(), 82 + reward)
  assert.equal(await text('#wave'), '2 / 6')
  await touch('#pause')
  await touch('#retry')
  await frames(1)
  assert.equal(await gold(), 250)
  if (!insets) {
    // Start with an undefended loss, then play the full campaign wave sequence.
    await launchWave(page, touch, { label })
    for (let n = 0; n < 8 && !(await page.locator('dialog').isVisible()); n++) await frames(100)
    assert.equal(await text('dialog h1'), '城门失守')
    assert.equal(await text('#lives'), '0')
    await checkButtons()
    await capture('lost')
    await touch('#retry')
    await frames(1)
    assert.equal(await gold(), 250)
    await build(1, 'bow')
    await build(4, 'magic')
    await build(0, 'camp')
    await choose(0)
    await checkButtons()
    await action('rally')
    await checkButtons()
    await touch('#cancel')
    assert(await page.locator('output').isHidden())
    await choose(0)
    await action('rally')
    await tapField(nearestRoad(sites[7]))
    await capture('invalid-rally')
    assert((await text('output')).includes('集结点无效'))
    assert(await page.locator('#cancel').isVisible())
    const goal = view.screen(nearestRoad(sites[0]))
    await page.touchscreen.tap(field.x + goal.x, field.y + goal.y)
    assert(await page.locator('output').isHidden())
    assert.equal(await gold(), 10)
    await choose(5)
    await action('mortar')
    assert((await text('output')).includes('还差'))
    assert.equal(await gold(), 10)
    await touch('#ring .close')
    await launchWave(page, touch, { label })
    const canvasPixels = () => page.locator('main > canvas').evaluate((c) => c.toDataURL())
    const rotate = async (w, h) => {
      await page.setViewportSize({ width: w, height: h })
      await page.waitForFunction((w) => document.querySelector('main > canvas').width === w, w * dpr, {
        polling: 40,
      })
    }
    const roundTrip = async (name, rotated) => {
      const before = await canvasPixels()
      const hud = await text('header')
      await capture(name)
      await rotate(height, width)
      await capture(rotated)
      assert.equal(await text('header'), hud)
      await rotate(width, height)
      assert.equal(await text('header'), hud)
      assert(before === (await canvasPixels()), label + ' battlefield changed across rotation')
      return hud
    }
    await frames(6.5)
    await roundTrip('approach', 'approach-rotated')
    await frames(openingFrames + 47 - 6.5)
    const hud = await roundTrip('first-wave', 'rotated')
    await touch('#pause')
    await frames(50)
    assert.equal(await text('header'), hud)
    await touch('#resume')
    await frames(1)
    const road = nearestRoad(sites[1])
    await cast('move', road)
    await cast('aid', onRoad(410))
    await cast('rain', onRoad(260))
    await frames(3)
    await capture('rain')
    await frames(45)
    await cast('slash', onRoad(310))
    await cast('horn', road)
    await frames(2)
    await capture('hero')
    const orders = [
      [5, 'mortar'],
      [2, 'magic'],
      [3, 'bow'],
      [1, 'upgrade', 55],
      [1, 'upgrade', 75],
      width === 1280 && dpr === 2 ? [1, 'b', 120] : [1, 'a', 110],
      [7, 'bow'],
      [6, 'magic'],
    ]
    let next = 0
    const played = new Set()
    for (let second = 0; second < 220; second++) {
      if (await page.locator('dialog').isVisible()) break
      const wave = await text('#wave')
      played.add(wave)
      const order = orders[next]
      if (order && (await gold()) >= (order[2] ?? towers[order[1]].cost)) {
        if (order[2]) await upgrade(...order)
        else await build(...order)
        next++
      }
      await frames(10)
      if (second === 112 || second === 122) await capture('siege-' + second)
    }
    assert.equal(played.size, 6)
    assert.equal(next, orders.length)
    assert.equal(await text('dialog h1'), '守卫成功')
    assert.equal(await text(power('move') + ' b'), 'Lv.3')
    assert.equal(await text('#reward'), '★★★')
    await checkButtons()
    await capture('won')
    console.log(label, await text('dialog p'))
    await touch('#retry')
    assert.equal(await gold(), 250)
    assert.equal(await text('#wave'), '0 / 6')
    assert.equal(await text('#lives'), '20')
    assert.equal(await text(power('move') + ' b'), 'Lv.3')

    // Reload the real document offline, retaining only the player's saved progress.
    if (!localFile) {
      await page.waitForFunction(() => navigator.serviceWorker.controller !== null, undefined, {
        polling: 50,
        timeout: 6000,
      })
      await context.setOffline(true)
    }
    const openRecords = async () => {
      const response = await page.reload()
      if (!localFile) assert(response?.fromServiceWorker(), label + ' expected cached game')
      assert.deepEqual(errors, [])
      await frames(1)
      await enterFromTitle(true)
      await frames(1)
      assert.equal(await text(power('move') + ' b'), 'Lv.3')
      await touch('#pause')
      await touch('#brief-open')
      assert.equal(await text('#stars'), '★★★')
      await checkButtons()
    }
    await openRecords()
    for (const mode of ['heroic', 'iron']) {
      prefix = mode + '-'
      await touch('[data-mode=' + mode + ']')
      await checkButtons()
      await capture('briefing')
      await touch('#deploy')
      await frames(1)
      // Observe end-of-battle modal & reward DOM updates before combat actions so stale closed DOM text cannot pass.
      const resultWatch = await observeBattleResult(page)
      let failed = false
      try {
        const iron = mode === 'iron'
        assert.equal(await text('#lives'), '1')
        assert.equal(await text('#wave'), iron ? '0 / 3' : '0 / 1')
        assert.equal(await gold(), iron ? 345 : 495)
        assert.equal(await page.locator(power('aid')).isHidden(), iron)
        assert.equal(await page.locator(power('rain')).isHidden(), iron)
        await choose(1)
        await checkButtons()
        assert.equal(await page.locator('[data-action=magic]').count(), 0)
        assert.equal(await page.locator('[data-action=mortar]').count(), iron ? 0 : 1)
        await capture('allowed')
        await touch('#ring .close')
        await build(1, 'bow')
        await upgrade(1, 'upgrade', 55)
        await upgrade(1, 'upgrade', 75)
        await upgrade(1, 'b', 120)
        if (!iron) {
          await build(0, 'camp')
          await build(4, 'bow')
          await touch('#pause')
          await touch('#pause-speed')
          await touch('#pause-speed')
          await touch('#resume')
          await frames(1)
        }
        assert.equal(await text('#speed'), '3×')
        await launchWave(page, touch, { label })
        await frames(26)
        await capture('battle')
        const settlement = await waitForBattleResult(resultWatch, { frames, label, mode })
        assert.equal(await text('dialog h1'), '守卫成功', label + ' ' + mode)
        assert(settlement.rewardUpdated, label + ' ' + mode + ' missing #reward update')
        assert(await page.locator('#reward').isVisible(), label + ' ' + mode + ' #reward should be visible')
        assert.equal(await text('#reward'), iron ? '钢铁徽章' : '银翼徽章')
        await checkButtons()
        await capture('won')
        console.log(label, mode, await text('dialog p'), await text('#reward'))
        await touch('#brief-open')
      } catch (error) {
        failed = true
        throw error
      } finally {
        await resultWatch.dispose({ suppressError: failed })
      }
    }
    prefix = ''
    await openRecords()
    assert.equal(await page.locator('[data-mode].cleared').count(), 3)
    assert.equal(await page.locator('[data-difficulty].cleared').count(), 1)
    await capture('records')
    await chapter({
      page,
      touch,
      frames,
      capture,
      text,
      gold,
      action,
      checkButtons,
      enterFromTitle,
      field,
      view,
      label,
      localFile,
    })
    await openRecords()
    // All three wins above were touch-only. Verify shortcut enforcement independently.
    if (width === 1280 && dpr === 1) {
      await touch('[data-mode=iron]')
      await touch('#deploy')
      await frames(1)
      await page.keyboard.press('ArrowRight')
      await page.keyboard.press('3')
      await page.keyboard.press('3')
      await page.keyboard.press('4')
      await page.keyboard.press('4')
      assert.equal(await gold(), 345)
      assert.equal(await page.locator('#ring .confirm').count(), 0)
      await page.keyboard.press('Escape')
      await launchWave(page, touch, { label })
      await page.keyboard.press('2')
      assert((await text('output')).includes('禁用'))
      await page.keyboard.press('Escape')
      await page.keyboard.press('f')
      assert.equal(await page.locator('#powers').getAttribute('data-active'), 'slash')
      await page.keyboard.press('Escape')
      await openRecords()
    }
    await touch('#brief-back')
    await touch('#resume')
    await frames(1)
    console.log(label, 'offline saved stars, both badges and capped XP passed')
  }
  if (insets || width === 1280) {
    // Start another game before mixing pointer types. Victory above uses touch only.
    await page.keyboard.press('ArrowRight')
    const input = () => page.locator('main').getAttribute('data-input')
    assert.equal(await input(), 'keys')
    await page.keyboard.press('1')
    assert.equal(await gold(), 250)
    await action('bow')
    assert.equal(await gold(), 180)
    assert.equal(await input(), 'touch')
    const pos = view.screen(sites[0])
    await page.mouse.click(pos.x + field.x, pos.y + field.y)
    assert.equal(await input(), 'mouse')
    assert((await text('output')).includes('猎手木哨'))
    await page.keyboard.press('Escape')
    assert.equal(await gold(), 180)
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('s')
    await page.keyboard.press('Enter')
    assert.equal(await gold(), 229)
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('1')
    await page.keyboard.press('Enter')
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('u')
    await page.keyboard.press('Enter')
    assert.equal(await gold(), 104)
    await launchWave(page, touch, { label })
    await page.keyboard.press('1')
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.press('Enter')
    assert(await page.locator('#cancel').isHidden())
    await page.keyboard.press('f')
    assert.equal(await page.locator('#powers').getAttribute('data-active'), 'rain')
    await page.keyboard.press('f')
    assert.equal(await page.locator('#powers').getAttribute('data-active'), 'aid')
    await page.keyboard.press('Escape')
    assert.equal(await text(power('aid') + ' i'), '')
    await touch('#audio-toggle')
    await page.keyboard.press('q')
    assert(await page.locator('#cancel').isHidden())
    await page.keyboard.press('Escape')
    assert(await page.locator('#audio-panel').isHidden())
    assert(await page.locator('dialog').isHidden())
    await page.keyboard.press('q')
    await page.keyboard.press('Enter')
    assert((await text('output')).includes('暂不可释放'))
    assert.equal(await text(power('slash') + ' i'), '')
    await frames(openingFrames + 1)
    assert.equal(await text(power('slash') + ' i'), '')
    await page.keyboard.press('Enter')
    assert.equal(await text(power('slash') + ' i'), '12')
    await page.keyboard.press('v')
    assert.equal(await text('#speed'), '2×')
    await frames(10)
    assert.equal(await text(power('slash') + ' i'), '10')
    await touch('#pause')
    await touch('#map-open')
    await page.keyboard.press('v')
    await page.keyboard.press('q')
    await frames(40)
    assert.equal(await text('#speed'), '2×')
    assert.equal(await text(power('slash') + ' i'), '10')
    await page.keyboard.press('Enter')
    assert(await page.locator('#briefing').isVisible())
    await page.keyboard.press('Escape')
    assert(await page.locator('#atlas').isVisible())
    await page.keyboard.press('Escape')
    assert(await page.locator('#pause-speed').isVisible())
    await touch('#brief-open')
    await page.keyboard.press('v')
    await page.keyboard.press('q')
    assert.equal(await text('#speed'), '2×')
    await frames(15)
    assert.equal(await text(power('slash') + ' i'), '10')
    await touch('#brief-back')
    await touch('#resume')
    console.log(label, 'mixed input passed')
    if (insets && (width === 390 || width === 320)) {
      // Unsupported Fullscreen API: the guide is reachable directly or from pause.
      await page.addInitScript(() => {
        for (const key of ['fullscreenEnabled', 'webkitFullscreenEnabled'])
          Object.defineProperty(document, key, { value: false })
      })
      await page.reload()
      await frames(1)
      await enterFromTitle(false)
      await frames(1)
      await launchWave(page, touch, { label })
      await frames(5)
      await select('rain')
      const paused = width === 320
      if (paused) await touch('#pause')
      await touch(paused ? '#dialog-fullscreen-btn' : '#fullscreen-btn')
      assert(await page.locator('#fullscreen-tip').isVisible())
      assert(await page.locator('#cancel').isHidden())
      const still = () => page.locator('main > canvas').evaluate((c) => c.toDataURL())
      const frozen = await still()
      await page.keyboard.press('v')
      await page.keyboard.press('q')
      assert(await page.locator('#cancel').isHidden())
      assert.equal(await page.evaluate(() => document.activeElement?.id), 'fullscreen-tip-close')
      await frames(90)
      assert.equal(await text('#speed'), '1×')
      assert(frozen === (await still()))
      await capture('guide')
      await touch('#fullscreen-tip-close')
      assert.equal(await page.locator('dialog').isVisible(), paused)
      if (paused) {
        const activeAtlasControl = () =>
          page.evaluate(() => document.activeElement?.dataset.stage || document.activeElement?.id)
        await frames(30)
        assert(frozen === (await still()))
        await touch('#map-open')
        await page.keyboard.press('ArrowLeft')
        assert.equal(await activeAtlasControl(), 'stage-01')
        for (const expected of ['achievements-open', 'talents-open', 'bestiary-open', 'map-back', 'stage-01']) {
          await page.keyboard.press('Tab')
          assert.equal(await activeAtlasControl(), expected)
        }
        for (const expected of ['map-back', 'bestiary-open', 'talents-open', 'achievements-open', 'stage-01']) {
          await page.keyboard.press('Shift+Tab')
          assert.equal(await activeAtlasControl(), expected)
        }
        await page.keyboard.press('Shift+Tab')
        assert.equal(await activeAtlasControl(), 'map-back')
        await page.keyboard.press('Alt+f')
        assert(await page.locator('#fullscreen-tip').isVisible())
        await frames(20)
        await touch('#fullscreen-tip-close')
        assert.equal(await activeAtlasControl(), 'map-back')
        assert(frozen === (await still()))
        await touch('#map-back')
        await touch('#resume')
      }
      await frames(10)
      assert(frozen !== (await still()))
      assert.equal(await text('#wave'), '1 / 6')
      console.log(label, 'fullscreen guide resumed correct scene')
    }
  }
  assert.deepEqual(errors, [])
  await context.close()
}
try {
  let runs = 0
  for (const args of smoke
    ? [[390, 844, 2, { top: 47, bottom: 34 }]]
    : [
        [390, 844, 2],
        [844, 390, 2],
        [768, 1024, 2],
        [1280, 720, 1],
        [1280, 720, 2],

        [568, 320, 2, { left: 24, right: 24, bottom: 12 }],
        [320, 568, 2, { top: 20, bottom: 16 }],
        [390, 844, 2, { top: 47, bottom: 34 }],
        [768, 1024, 2, { top: 24, bottom: 34 }],
        [844, 390, 2, { left: 47, right: 47, bottom: 21 }],
        [1280, 720, 1, { top: 16, left: 32, right: 32, bottom: 18 }],
        [1280, 720, 2, { top: 16, left: 32, right: 32, bottom: 18 }],
      ]) {
    if (process.env.EMBER_VIEW && args.slice(0, 3).join('x') !== process.env.EMBER_VIEW) continue
    if (!safeOnly || args[3]) {
      await run(...args)
      runs++
    }
  }
  assert(runs > 0, 'No matching touch test viewport')
} finally {
  await browser.close()
  await server?.close()
}
