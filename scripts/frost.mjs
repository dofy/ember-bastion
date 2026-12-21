import assert from 'node:assert/strict'
import { landmarks } from '../src/campaign/discoveries.ts'
import { frostStages } from '../src/campaign/frost.ts'
import { marchTicks } from '../test/entry-steps.ts'
import { purchases } from '../test/frost-plans.ts'
import { towerKinds } from '../src/battle/roster.ts'
import { viewport } from '../src/world.ts'
import { launchWave, peekScout } from './wave-helpers.mjs'

const flag = (stage) => '#chart [data-stage="' + stage + '"]'
const ids = Object.keys(frostStages)
const save = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('ember-bastion:campaign:v2')))

// Ordered freeze checks after launching stage-06 wave 9 (Skarg's throws 1..3).
// On 1280x720 wave 8 clears sooner, so Skarg's 3rd throw targets site 1 (anvil) instead of site 3 (wolf).
const throwsFor = (view) => {
  const third = view.width >= 1280 ? 1 : 3
  return [
    { target: 0, sale: 6 }, // another tower's ring
    { target: 0, sale: null }, // no ring
    { target: third, sale: third }, // this tower's pending sale
  ]
}

// Continue the same offline, touch-only run from Greenvale, before gamepad emulation.
export async function crossPass({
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
}) {
  const before = await save(page)
  assert.equal(before.heroXp, 50)
  const visible = (s) => page.locator(s).isVisible()
  const tap = ({ x, y }) => page.touchscreen.tap(x + field.x, y + field.y)
  const open = async (stage, mode, review = false) => {
    await touch('#map-open')
    // The chapter victory lands in Gloomwood; turn back to replay its predecessor.
    if (stage === 'stage-06' && mode === 'heroic') {
      assert.equal(await text('#chapter-title'), '幽影林海')
      assert(await visible(flag('stage-07') + ':enabled:focus'))
      await touch('#chapter-prev')
    } else if (await visible(flag('stage-01'))) await touch('#chapter-next')
    assert.equal(await text('#chapter-title'), '霜脊隘口')
    await checkButtons()
    if (!review && mode === 'campaign') {
      await capture(stage + '-map')
      const next = ids[ids.indexOf(stage) + 1]
      if (next) assert(await page.locator(flag(next)).isDisabled())
    }
    await touch(flag(stage))
    assert.equal(await text('#stage-name'), frostStages[stage].name)
    assert((await text('#brief-chapter')).includes('霜脊隘口'))
    if (mode !== 'campaign') await touch('[data-mode=' + mode + ']')
    await checkButtons()
    if (!review) await capture(stage + '-' + mode + '-brief')
    await touch('#deploy')
    await frames(1)
    assert.equal(await text('#lives'), mode === 'campaign' ? '20' : '1')
    await checkButtons()
  }
  await touch('#pause-speed')
  await touch('#pause-speed')
  assert.equal(await text('#speed'), '3×')
  const pixels = () => page.locator('main > canvas').evaluate((c) => c.toDataURL())
  for (const stage of ids) {
    const spec = frostStages[stage]
    const site = (i) => view.screen(spec.field.sites[i])
    for (const mode of ['campaign', 'heroic', 'iron']) {
      const id = stage + '-' + mode
      await open(stage, mode)
      assert.equal(
        await text('#wave'),
        '0 / ' + (mode === 'campaign' ? spec.campaign : spec[mode].waves).length,
      )
      if (mode === 'campaign') {
        await capture(id + '-start')
        for (const pad of spec.field.sites) {
          const p = view.screen(pad)
          for (const [x, y] of [
            [0, 0],
            [-22, -22],
            [22, -22],
            [-22, 22],
            [22, 22],
          ]) {
            await tap({ x: p.x + x, y: p.y + y })
            assert(await visible('#ring'), label + ' ' + pad.name + ' ' + x + ' ' + y)
            assert.equal(await page.locator('#ring').getAttribute('aria-label'), pad.name + '塔位')
            if (!x) await checkButtons()
            await touch('#ring .close')
          }
        }
      } else {
        await tap(site(0))
        for (const kind of towerKinds)
          assert.equal(
            await page.locator('[data-action=' + kind + ']').count(),
            spec[mode].towers.includes(kind) ? 1 : 0,
          )
        await touch('#ring .close')
        if (mode === 'iron')
          for (const power of ['rain', 'aid']) assert(!(await visible('[data-power=' + power + ']')))
      }
      const plan = purchases(stage, mode)
      const firstFoe = (mode === 'campaign' ? spec.campaign : spec[mode].waves)[0].units[0]
      const openingFrames = Math.ceil((marchTicks(firstFoe, view) + 1) / 3) / 6
      const iceRatio = (targetIndex) => {
        const center = site(targetIndex)
        return page.evaluate(
          ({ x, y, scale, vw, vh }) => {
            const canvas = document.querySelector('main > canvas')
            const sx = canvas.width / vw
            const sy = canvas.height / vh
            const left = Math.max(0, Math.floor((x - 26 * scale) * sx))
            const top = Math.max(0, Math.floor((y - 56 * scale) * sy))
            const right = Math.min(canvas.width, Math.ceil((x + 26 * scale) * sx))
            const bottom = Math.min(canvas.height, Math.ceil((y + 6 * scale) * sy))
            const w = right - left
            const h = bottom - top
            if (w <= 0 || h <= 0) return 0
            const off = new OffscreenCanvas(w, h)
            const ctx = off.getContext('2d')
            ctx.drawImage(canvas, left, top, w, h, 0, 0, w, h)
            const { data } = ctx.getImageData(0, 0, w, h)
            let icy = 0
            for (let i = 0; i < data.length; i += 4) {
              const r = data[i],
                g = data[i + 1],
                b = data[i + 2]
              if (b >= 135 && g >= 115 && b >= g && b - r >= 45) icy++
            }
            return icy / (w * h)
          },
          { x: center.x, y: center.y, scale: view.scale, vw: view.width, vh: view.height },
        )
      }
      let boss = -1
      let thaws = 0
      for (let t = 0; t < 240 && !(await visible('dialog')); t += 3) {
        while (plan.length && (await gold()) >= plan[0].cost) {
          const { index, action: order, cost } = plan.shift()
          const funds = await gold()
          await tap(site(index))
          assert.equal(
            await page.locator('#ring').getAttribute('aria-label'),
            spec.field.sites[index].name + '塔位',
          )
          await action(order)
          assert.equal(await gold(), funds)
          await action(order)
          assert.equal(await gold(), funds - cost)
        }
        if (await visible('#incoming')) {
          if (stage === 'stage-06' && mode === 'campaign' && (await text('#wave')) === '8 / 9') {
            await peekScout(page, touch, label)
            assert((await text('#scout')).includes('斯卡格'))
            await checkButtons()
            await capture('skarg-scout')
            boss = t
            await launchWave(page, touch, { label })
            const skargApproach = Math.floor(marchTicks('boss_skarg', view) / 18)
            let spentFrames = 0
            const advanceBoss = async (n) => {
              if (n <= 0) return
              if (spentFrames < 40 && spentFrames + n >= 40) {
                const first = 40 - spentFrames
                await frames(first)
                spentFrames += first
                await capture('skarg-9')
                const rest = n - first
                if (rest > 0) {
                  await frames(rest)
                  spentFrames += rest
                }
                return
              }
              await frames(n)
              spentFrames += n
            }
            const checks = throwsFor(view)
            // Wait until just before the 1st boulder lands after Skarg crosses the line.
            await advanceBoss(skargApproach + 8)
            for (const { target, sale } of checks) {
              if (thaws > 0) await advanceBoss(10)
              const baseline = await iceRatio(target)
              if (sale !== null) {
                await tap(site(sale))
                await action('sell')
                assert(await visible('#ring .confirm'))
              }
              let froze = false
              const maxWait = 25
              for (let waited = 0; waited <= maxWait; waited++) {
                const ratio = await iceRatio(target)
                const ringCleared = sale !== target || !(await visible('#ring'))
                if (ringCleared && ratio >= Math.max(0.22, baseline + 0.12)) {
                  froze = true
                  break
                }
                if (waited < maxWait) await advanceBoss(1)
              }
              assert(froze, label + ' timed out waiting for skarg freeze on site ' + target)
              if (!thaws) await capture('skarg-impact')
              const otherRing = sale !== null && sale !== target
              assert.equal(await visible('#ring'), otherRing, label + ' wrong ring after impact')
              assert.equal(await visible('#ring .confirm'), otherRing, label + ' stale sale on impact')
              const funds = await gold()
              await tap(site(target))
              assert(!(await visible('#ring')), label + ' thaw should consume one tap')
              assert.equal(await text('output'), '')
              assert.equal(await gold(), funds)
              await tap(site(target))
              assert(await visible('#ring'))
              assert.equal(
                await page.locator('#ring').getAttribute('aria-label'),
                spec.field.sites[target].name + '塔位',
              )
              assert(!(await visible('#ring .confirm')))
              assert(await visible('#ring [data-action=sell]'))
              assert.equal(await gold(), funds)
              await touch('#ring .close')
              thaws++
            }
            t += Math.ceil(spentFrames / 10) * 3 - 3
            const rem = spentFrames % 10
            if (rem) await frames(10 - rem)
            continue
          }
          await launchWave(page, touch, { label })
          if (t === 0) await frames(openingFrames)
        }
        if (stage === 'stage-04' && mode === 'heroic' && t === 15) {
          const goal = view.screen(spec.field.nearestRoad(spec.field.sites[1]))
          for (const key of ['aid', 'rain']) {
            await touch('[data-power=' + key + ']')
            assert.equal(await page.locator('[data-power=' + key + ']').getAttribute('aria-pressed'), 'true')
            await tap(goal)
            assert(await page.locator('#cancel').isHidden(), label + ' ' + id + ' ' + key)
          }
        }
        await frames(10)
        if (boss >= 0 && [21, 36].includes(t - boss)) await capture('skarg-' + (t - boss))
        if (t === 12 || (t === 45 && mode === 'campaign')) await capture(id + '-battle-' + t)
        if (mode === 'campaign' && t === 15) {
          const state = await pixels(),
            hud = await text('header')
          for (const [width, height] of [
            [view.height, view.width],
            [view.width, view.height],
          ]) {
            await page.setViewportSize({ width, height })
            const w = viewport(width, height, await page.evaluate(() => devicePixelRatio)).pixelsX
            await page.waitForFunction((w) => document.querySelector('main > canvas').width === w, w, {
              polling: 40,
            })
            assert.equal(await text('header'), hud)
          }
          assert(state === (await pixels()), id + ' rotation')
        }
      }
      if (stage === 'stage-06' && mode === 'campaign') assert.equal(thaws, 3)
      assert.equal(await text('dialog h1'), '守卫成功', label + id)
      assert.equal(
        await text('#reward'),
        mode === 'campaign' ? '★★★' : mode === 'heroic' ? '银翼徽章' : '钢铁徽章',
      )
      const record = await save(page)
      assert.equal(record.campaignStars[stage], 3)
      assert.equal(record.heroXp, (spec.levelCap - 1) * 10)
      assert.equal(record.challengeBadges.heroic.includes(stage), mode !== 'campaign')
      assert.equal(record.challengeBadges.iron.includes(stage), mode === 'iron')
      if (stage === 'stage-06') assert.deepEqual(record.sets.bossesDefeated, ['boss_grulk', 'boss_skarg'])
      await checkButtons()
      await capture(id + '-won')
      console.log(label, id, await text('dialog p'), 'XP', record.heroXp)
    }
  }
  let count = 7
  for (const stage of ids) {
    await open(stage, 'campaign', true)
    const spec = frostStages[stage]
    const spots = landmarks(view, spec.field.theme)
    for (const { screen, key } of spots) {
      for (const dx of [-22, 22])
        for (const dy of [-22, 22]) {
          assert(
            await page.evaluate(
              ([x, y]) => document.elementFromPoint(x, y) === document.querySelector('main > canvas'),
              [screen.x + dx + field.x, screen.y + dy + field.y],
            ),
            label + ' ' + key + ' covered',
          )
        }
    }
    const touchSpot = async (key) => tap(spots.find((p) => p.key === key).screen)
    const found = async () => {
      await frames(4)
      assert(await visible('#whisper'), label + ' missing discovery ' + (count + 1))
      assert.equal((await save(page)).easterEggsFound.length, ++count)
      await frames(25)
      assert(!(await visible('#whisper')))
    }
    if (stage === 'stage-04') {
      for (const key of ['west', 'east', 'middle', 'east']) await touchSpot(key)
      assert.equal((await save(page)).easterEggsFound.length, count)
      for (const key of ['west', 'middle', 'east']) await touchSpot(key)
      await found()
    }
    for (const [key, n] of [
      ['recruit', 5],
      ['moon', 4],
      ['ball', 4],
      ['mug', 5],
    ]) {
      if (!spots.some((p) => p.key === key)) continue
      for (let i = 0; i < n - 1; i++) await touchSpot(key)
      assert.equal((await save(page)).easterEggsFound.length, count)
      await touchSpot(key)
      await found()
    }
    if (stage === 'stage-06') {
      const buy = async (index, order) => {
        await tap(view.screen(spec.field.sites[index]))
        await action(order)
        await action(order)
      }
      for (const order of ['bow', 'upgrade', 'upgrade', 'b']) await buy(1, order)
      await launchWave(page, touch, { label })
      await frames(60)
      await touchSpot('tally')
      assert(!(await visible('#whisper')))
      await buy(2, 'camp')
      await touchSpot('tally')
      assert(!(await visible('#whisper')))
      await launchWave(page, touch, { label })
      await frames(65)
      await touchSpot('tally')
      await found()
    }
    await touch('#pause')
  }
  const response = await page.reload()
  if (!localFile) assert(response.fromServiceWorker())
  assert.equal(await page.evaluate(() => navigator.onLine), false)
  await frames(1)
  assert.equal(await text('#title-progress'), '★ 18 / 36 星 · 银翼 6 · 钢铁 6')
  await capture('frost-title')
  await enterFromTitle(true)
  await frames(1)
  const after = await save(page)
  assert.equal(new Set(after.easterEggsFound).size, 13)
  assert.equal(after.heroXp, 80)
  assert.deepEqual(after.sets.bossesDefeated, ['boss_grulk', 'boss_skarg'])
  assert.deepEqual(after.secretStages.unlocked, ['secret-01', 'secret-02'])
  for (const [id, record] of Object.entries(before.clears)) assert.deepEqual(after.clears[id], record)
  assert.equal(
    Object.values(after.campaignStars).reduce((a, b) => a + b, 0),
    18,
  )
  for (const mode of ['heroic', 'iron']) assert.equal(after.challengeBadges[mode].length, 6)
  await touch('#pause')
  await touch('#map-open')
  await touch('#chapter-next')
  await checkButtons()
  assert.equal(await text('#tally'), '★ 9 / 9')
  for (const badge of ['.iron', '.heroic']) assert.equal(await page.locator('#chart ' + badge).count(), 3)
  await capture('frost-complete')
  await touch('#map-back')
  console.log(label, 'offline 18 stars, 12 badges, 13 discoveries, 2 bosses, XP 80')
}
