import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
import { entrance, entryProgress } from '../src/battle/path.ts'
import { foes, towerKinds } from '../src/battle/roster.ts'
import { landmarks } from '../src/campaign/discoveries.ts'
import { obsidianStages } from '../src/campaign/obsidian.ts'
import { talentIds } from '../src/campaign/talents.ts'
import { saveKey } from '../src/save/campaign.ts'
import { viewport } from '../src/world.ts'
import { purchases } from '../test/obsidian-plans.ts'
import { chapterFourBook, chapterThreeSave } from '../test/obsidian-save.ts'
import { launchWave } from './wave-helpers.mjs'

const folder = process.argv[2] ?? 'output/obsidian-campaign'
const file = process.argv[3]
const views = [
  [1280, 720, 1, {}],
  [390, 844, 2, { top: 47, bottom: 34 }],
  [844, 390, 2, { left: 47, right: 47, bottom: 21 }],
  [768, 1024, 2, { top: 24, bottom: 34 }],
  [1280, 720, 2, {}],
]
await mkdir(folder, { recursive: true })
const server = file ? null : await preview({ preview: { host: '127.0.0.1', port: 0, open: false } })
const url = file ? pathToFileURL(file).href : server.resolvedUrls.local[0]
const browser = await chromium.launch({ headless: true, args: ['--mute-audio'] })

function install({ seed, key }) {
  if (!sessionStorage.getItem('seeded')) {
    localStorage.setItem('ember-bastion:intro-seen:v1', '1')
    localStorage.setItem(key, JSON.stringify(seed))
    sessionStorage.setItem('seeded', '1')
  }
  window.writes = 0
  const set = Storage.prototype.setItem
  Storage.prototype.setItem = function (k, value) {
    if (k.startsWith(key)) window.writes++
    set.call(this, k, value)
  }
  const queue = new Map()
  let id = 0, now = 0
  window.requestAnimationFrame = (cb) => {
    queue.set(++id, cb)
    return id
  }
  window.cancelAnimationFrame = (n) => queue.delete(n)
  window.advanceFrames = (n) => {
    for (let i = 0; i < n; i++) {
      now += 100
      const pending = [...queue.values()]
      queue.clear()
      for (const cb of pending) cb(now)
    }
  }
  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }))
  const pad = { buttons, axes: [0, 0, 0, 0], connected: true, index: 0, mapping: 'standard' }
  Object.defineProperty(navigator, 'getGamepads', { value: () => [pad] })
  window.pad = (index) => {
    for (const pressed of [true, false]) {
      buttons[index] = { pressed, value: Number(pressed) }
      window.advanceFrames(2)
    }
  }
}

async function campaign([width, height, dpr, insets]) {
  const desktop = width === 1280
  const full = desktop && dpr === 1
  const label = `${file ? 'offline' : 'http'}-${width}x${height}@${dpr}`
  const seed = chapterThreeSave()
  const context = await browser.newContext({
    viewport: { width, height }, deviceScaleFactor: dpr, isMobile: !desktop, hasTouch: true,
    offline: Boolean(file),
    serviceWorkers: 'block', reducedMotion: dpr === 1 ? 'no-preference' : 'reduce',
  })
  const page = await context.newPage()
  const errors = [], wins = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  const cdp = await context.newCDPSession(page)
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets })
  if (file) {
    // File navigations can reset the context-level offline flag when a second CDP session is attached.
    await cdp.send('Network.enable')
    await cdp.send('Network.emulateNetworkConditions', {
      offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0,
    })
    page.on('request', (r) => { if (/^https?:/.test(r.url())) errors.push(r.url()) })
  }
  await page.addInitScript(install, { seed, key: saveKey })
  const v = viewport(width, height, dpr, insets)
  const frames = (n) => page.evaluate((count) => window.advanceFrames(count), n)
  const pad = (i) => page.evaluate((index) => window.pad(index), i)
  const text = (sel) => page.locator(sel).textContent({ timeout: 3000 })
  const visible = (sel) => page.locator(sel).isVisible()
  const gold = async () => Number(await text('#gold'))
  const read = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), saveKey)
  const shot = (name) => page.screenshot({ path: join(folder, `${label}-${name}.png`), animations: 'disabled' })
  const touch = ({ x, y }) => page.touchscreen.tap(x, y)
  const tap = async (sel) => {
    const box = await page.locator(sel).boundingBox({ timeout: 3000 })
    assert(box, `${label}: ${sel} not visible`)
    await touch({ x: box.x + box.width / 2, y: box.y + box.height / 2 })
  }
  const focus = () => page.evaluate(() => document.activeElement.dataset.stage)
  const dismissToast = async () => {
    if (await visible('#achievement-toast')) await tap('#achievement-toast')
  }
  const action = (key) => tap(`#ring [data-action="${key}"]`)
  const cancel = async (key) => {
    await tap(`[data-power="${key}"]`)
    assert(await visible('#cancel'))
    await tap('#cancel')
    assert(!(await visible('#cancel')))
  }
  try {
    await page.goto(url)
    await frames(4)
    assert.equal(await page.evaluate(() => navigator.onLine), !file)
    assert.deepEqual(await read(), seed)
    assert.equal(await page.evaluate(() => window.writes), 0)
    await tap('#title-start')
    await frames(2)
    if (desktop) {
      await page.keyboard.press('e')
      assert.equal(await focus(), 'stage-04')
      await pad(5)
      assert.equal(await focus(), 'stage-07')
      await pad(5)
      assert.equal(await focus(), 'stage-10')
      await pad(4)
      assert.equal(await focus(), 'stage-07')
      await page.keyboard.press('q')
      assert.equal(await focus(), 'stage-04')
      await page.keyboard.press('e')
      await page.mouse.click(1, 1)
    } else {
      await tap('#chapter-next')
      await tap('#chapter-next')
    }
    assert.equal(await text('#chapter-title'), '幽影林海')
    await shot('map-3')
    await tap('#chapter-next')
    assert.equal(await text('#chapter-title'), '黑曜焦土')
    assert.equal(await focus(), 'stage-10')
    assert(!(await visible('#chapter-next')))
    assert.equal(await page.locator('[data-stage^="secret-"]').count(), 0)
    for (const s of [11, 12]) assert(await page.locator(`[data-stage="stage-${s}"]`).isDisabled())
    await shot('map-4')
    for (const [stage, spec] of Object.entries(obsidianStages)) {
      const { field } = spec
      const site = (index) => touch(v.screen(field.sites[index]))
      const buy = async (i, key) => {
        await site(i)
        const before = await gold()
        await action(key)
        assert.equal(await gold(), before)
        await action(key)
        assert(!(await visible('#ring')))
      }
      const discover = async (key, count, valid = true) => {
        const spot = landmarks(v, field.theme).find((s) => s.key === key)
        const before = (await read()).easterEggsFound.length
        for (let i = 0; i < count; i++) await touch(spot.screen)
        assert.equal((await read()).easterEggsFound.length, before + Number(valid), `${label}: ${key}`)
        if (valid) {
          await frames(10)
          assert(await visible('#whisper'))
          await shot(`${stage}-${key}`)
        }
      }
      const modes = full ? ['normal', 'casual', 'veteran', 'heroic', 'iron'] : ['normal', 'heroic', 'iron']
      if (full && stage === 'stage-12') modes.push('iron')
      for (const kind of modes) {
        const mode = ['heroic', 'iron'].includes(kind) ? kind : 'campaign'
        const before = await read()
        const tag = `${label} ${stage} ${kind}`
        await tap(`[data-stage="${stage}"]`)
        assert.equal(await text('#stage-name'), spec.name)
        if (kind === 'normal') {
          assert.equal(await page.locator('[data-mode="heroic"]').getAttribute('aria-disabled'), 'true')
          await shot(`${stage}-brief`)
        }
        if (mode === 'campaign') await tap(`[data-difficulty="${kind}"]`)
        else await tap(`[data-mode="${mode}"]`)
        const capped = stage === 'stage-12' && mode === 'heroic'
        if (capped) {
          assert.match(await text('#warden-cap'), /凯兰上限 10 级.*防御塔上限 3 级/)
          await shot('cap-brief')
        }
        await tap('#deploy')
        await frames(2)
        assert.equal(await text('#lives'), mode === 'campaign' ? '20' : '1')
        if (kind === 'normal') {
          await dismissToast()
          await shot(stage)
          await cancel('move')
          await cancel('rain')
          if (stage === 'stage-10') {
            await buy(0, 'bow')
            await buy(0, 'upgrade')
            await buy(0, 'sell')
            assert.equal(await gold(), spec.gold - 125 + Math.floor(125 * 0.7))
            await tap('#pause')
            await tap('#pause-speed')
            await tap('#pause-speed')
            await tap('#retry')
            await frames(2)
            assert.equal(await gold(), spec.gold)
            await discover('sign', 5)
            await discover('fisher', 5)
          } else if (stage === 'stage-11') {
            await discover('eagles', 3, false)
            await discover('anvil', 6)
          } else {
            await discover('banner', 3, false)
            await discover('fissure', 6)
            await discover('shutter', 8)
          }
        }
        assert.equal(await text('#speed'), '3×')
        if (mode !== 'campaign') {
          await site(1)
          for (const k of towerKinds)
            assert.equal(await visible(`#ring [data-action="${k}"]`), spec[mode].towers.includes(k), `${tag} ${k}`)
          await tap('#ring .close')
          for (const k of ['rain', 'aid']) assert.equal(await visible(`[data-power="${k}"]`), mode !== 'iron')
        }
        const plan = purchases(stage, mode)
        let testedCap = false, eagle = false, banner = false, cast = false
        for (let n = 0; n < 135 && !(await visible('dialog')); n++) {
          while (plan.length && await gold() >= plan[0].cost) {
            const { index, action: key, cost } = plan.shift()
            const funds = await gold()
            await buy(index, key)
            assert.equal(await gold(), funds - cost, `${tag} ${index} ${key}`)
            if (capped && key === 'upgrade' && plan[0]?.index !== index && !testedCap) {
              testedCap = true
              await site(index)
              const unchanged = await gold()
              assert.equal(await page.locator('#ring [data-action]').count(), 1)
              assert(await visible('#ring [data-action="sell"]'))
              await shot('cap-ring')
              if (desktop) {
                for (const k of ['u', 'a', 'b']) {
                  await page.keyboard.press(k)
                  await page.keyboard.press(k)
                  assert.equal(await gold(), unchanged)
                  assert.match(await text('output'), /3级/)
                }
                await pad(2)
                assert.equal(await page.locator('main').getAttribute('data-input'), 'gamepad')
                assert.equal(await gold(), unchanged)
                assert.deepEqual(await page.locator('#ring [data-action]').evaluateAll(
                  (els) => els.map((el) => el.dataset.action)), ['sell'])
                await pad(1)
              }
              if (await visible('#ring')) await tap('#ring .close')
            }
          }
          if (await visible('#incoming')) await launchWave(page, tap, { label: tag })
          const wave = Number((await text('#wave')).split('/')[0])
          if (kind === 'normal' && stage === 'stage-10' && n === 3) {
            await tap('[data-power="rain"]')
            await touch(v.screen(field.onRoad(415)))
            assert(!(await visible('#cancel')))
            assert(Number(await text('[data-power="rain"] i')) > 0)
            cast = true
          }
          if (kind === 'normal' && stage === 'stage-11' && wave >= 4 && !eagle) {
            await discover('eagles', 3)
            eagle = true
          }
          if (kind === 'normal' && stage === 'stage-12' && wave === spec.campaign.length && !banner) {
            await discover('banner', 3, false)
            const last = spec.campaign.at(-1)
            const spawn = last.gap * last.units.indexOf('boss_valkorn')
            const approach = (entryProgress - entrance(v)('boss_valkorn')) / foes.boss_valkorn.speed
            await frames(Math.ceil((spawn + approach + 2.7) / 0.3))
            await dismissToast()
            const header = await page.locator('header').boundingBox()
            for (const sel of ['#fullscreen-btn', '#audio-toggle', '#pause']) {
              const button = await page.locator(sel).boundingBox()
              if (button) assert(header.x + header.width <= button.x, `${tag} header covers ${sel}`)
            }
            await shot('boss-warning')
            await tap('[data-power="move"]')
            await touch(v.screen(field.onRoad(field.routeLength * 0.81)))
            assert(!(await visible('#cancel')))
            await frames(6)
            await shot('boss-impact')
            await discover('banner', 3)
            banner = true
            await frames(36)
            await shot('boss')
          }
          await frames(10)
        }
        assert.equal(await text('dialog h1'), '守卫成功', tag)
        if (kind === 'normal') assert(cast || eagle || banner)
        assert.equal(testedCap, capped)
        const after = await read()
        assert.equal(after.campaignStars[stage], 3, tag)
        assert.equal(after.heroXp, 90)
        assert.deepEqual(after.talents, seed.talents)
        assert.equal(after.talentRevision, seed.talentRevision)
        for (const [id, time] of Object.entries(before.unlocked)) assert.equal(after.unlocked[id], time)
        if (mode !== 'campaign') {
          assert.deepEqual(after.campaignStars, before.campaignStars)
          assert.equal(after.challengeBadges[mode].filter((s) => s === stage).length, 1)
          assert.deepEqual(after.clears[stage][mode], ['normal'])
        } else {
          assert(after.clears[stage].campaign.includes(kind))
          assert.deepEqual(after.challengeBadges, before.challengeBadges)
        }
        if (stage === 'stage-12') await shot(`result-${kind}`)
        await tap('#map-open')
        assert.equal(await focus(), mode === 'campaign' && stage !== 'stage-12' ? `stage-${Number(stage.slice(-2)) + 1}` : stage)
        if (mode !== 'campaign') assert(await visible(`[data-stage="${stage}"] .${mode}`))
        wins.push([stage, kind])
        console.log(tag, 'won')
      }
    }
    await shot('badges')
    await tap('#talents-open')
    assert.equal(await text('#talent-stars'), '可用 ★ 35　已投 1 / 36')
    let revision = seed.talentRevision
    for (const track of talentIds) {
      await tap(`[data-talent="${track}"]`)
      for (let i = seed.talents[track] ?? 0; i < 3; i++) {
        await tap('#talent-buy')
        await page.waitForFunction(({ k, r }) => JSON.parse(localStorage.getItem(k)).talentRevision === r,
          { k: saveKey, r: ++revision }, { polling: 30, timeout: 3000 })
      }
    }
    assert.equal(await text('#talent-stars'), '可用 ★ 0　已投 36 / 36')
    await shot('talents')
    const final = await read()
    assert.equal(final.version, 2)
    assert.equal(final.talentRevision, 18)
    assert.equal(final.easterEggsFound.length, 26)
    assert.equal(final.progress['ach.egg.all'], 26)
    assert.equal(final.progress['ach.prog.upgrades_25'], 36)
    assert.deepEqual(final.sets.bestiarySeen.toSorted(), chapterFourBook)
    assert.equal(final.progress['ach.collection.bestiary'], 34)
    assert(final.unlocked['ach.collection.bestiary'])
    assert.deepEqual(final.secretStages.cleared, [])
    assert.deepEqual(final.sets.heroesClearedWith, ['hero_kaelen'])
    assert.equal(final.sets.bossesDefeated.length, 4)
    for (const id of ['combat.all_bosses', 'egg.great_eagles', 'challenge.all_36_stars', 'challenge.heroic_all',
      'challenge.iron_all', 'prog.campaign_clear', 'prog.upgrades_25', ...(full ? ['challenge.veteran_all'] : [])])
      assert(final.unlocked[`ach.${id}`], id)
    for (const id of ['egg.all', 'egg.secret_stages', 'prog.all_heroes'])
      assert(!final.unlocked[`ach.${id}`])
    for (const mode of ['heroic', 'iron']) assert.equal(new Set(final.challengeBadges[mode]).size, 12)
    await page.reload()
    await frames(4)
    assert.equal(await page.evaluate(() => navigator.onLine), !file)
    assert.deepEqual(await read(), final)
    assert.equal(await page.evaluate(() => window.writes), 0)
    assert.deepEqual(errors, [])
    await writeFile(join(folder, `${label}.json`), JSON.stringify({
      label, insets, node: process.version, browser: browser.version(), network: !file,
      wins, seed, final, reloadWrites: 0, errors,
    }, null, 2))
    console.log(label, wins.length, 'wins, 36/36 stars, 12+12 badges, 26 discoveries, read-only reload')
  } catch (err) {
    console.error(label, wins, errors)
    await shot('failure')
    throw err
  } finally {
    await context.close()
  }
}

try {
  if (process.env.OBSIDIAN_VIEW) await campaign(views[Number(process.env.OBSIDIAN_VIEW)])
  else for (const view of views) await campaign(view)
} finally {
  await browser.close()
  server?.httpServer?.close()
}
