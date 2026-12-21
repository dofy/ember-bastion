import { crossPass } from './frost.mjs'
import assert from 'node:assert/strict'
import { stages } from '../src/campaign/rules.ts'
import { landmarks } from '../src/campaign/discoveries.ts'
import { marchTicks } from '../test/entry-steps.ts'
import { purchases } from '../test/greenvale-plans.ts'
import { launchWave, peekScout } from './wave-helpers.mjs'

const flag = (stage) => '#chart [data-stage="' + stage + '"]'
const read = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('ember-bastion:campaign:v2')))
const thresholds = { mill: 5, waterfall: 6, sheep: 7, warden: 4, sparkle: 5, oak: 6, straw: 5 }

export async function chapter({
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
  const saved = await read(page)
  assert.equal(saved.campaignStars['stage-01'], 3)
  await touch('#brief-back')
  await touch('#pause-speed')
  await touch('#pause-speed')
  assert.equal(await text('#speed'), '3×')
  const open = async (stage, mode, review = false) => {
    await touch('#map-open')
    // The chapter victory lands in Frost; turn back to replay its predecessor.
    if (stage === 'stage-03' && mode === 'heroic') {
      assert.equal(await text('#chapter-title'), '霜脊隘口')
      assert(await visible(flag('stage-04') + ':enabled:focus'))
      await touch('#chapter-prev')
    }
    if (mode === 'iron') assert(await visible(flag(stage) + ':enabled:focus'))
    await checkButtons()
    if (!review && mode === 'campaign') {
      await capture(stage + '-map')
      if (stage === 'stage-02') assert(await page.locator(flag('stage-03')).isDisabled())
    }
    await touch(flag(stage))
    await checkButtons()
    assert.equal(await text('#stage-name'), stages[stage].name)
    if (mode !== 'campaign') await touch('[data-mode=' + mode + ']')
    if (!review) await capture(stage + '-' + mode + '-brief')
    await touch('#deploy')
    await frames(1)
    await checkButtons()
    assert.equal(await text('#lives'), mode === 'campaign' ? '20' : '1')
  }
  const visible = (selector) => page.locator(selector).isVisible()
  const tap = (p) => page.touchscreen.tap(p.x + field.x, p.y + field.y)
  for (const stage of ['stage-02', 'stage-03']) {
    const spec = stages[stage]
    for (const mode of ['campaign', 'heroic', 'iron']) {
      const id = stage + '-' + mode
      await open(stage, mode)
      if (mode === 'campaign') {
        await capture(id + '-start')
        for (const site of spec.field.sites) {
          await tap(view.screen(site))
          assert.equal(
            await page.locator('#ring').getAttribute('aria-label'),
            site.name + '塔位',
            label + site.id,
          )
          await checkButtons()
          await touch('#ring .close')
        }
      }
      if (mode === 'iron') {
        assert(!(await visible('[data-power=rain]')))
        assert(!(await visible('[data-power=aid]')))
      }
      const plan = purchases(stage, mode)
      const firstFoe = (mode === 'campaign' ? spec.campaign : spec[mode].waves)[0].units[0]
      const openingFrames = Math.ceil((marchTicks(firstFoe, view) + 1) / 3) / 6
      let boss = 0
      for (let t = 0; t < 200 && !(await visible('dialog')); t += 3) {
        while (plan.length && (await gold()) >= plan[0].cost) {
          const { index, action: name, cost } = plan.shift()
          const site = spec.field.sites[index]
          const before = await gold()
          await tap(view.screen(site))
          assert.equal(
            await page.locator('#ring').getAttribute('aria-label'),
            site.name + '塔位',
            label + site.id,
          )
          await action(name)
          assert.equal(await gold(), before)
          await action(name)
          assert.equal(await gold(), before - cost, id + ' ' + name)
        }
        if (await visible('#incoming')) {
          if (stage === 'stage-03' && mode === 'campaign' && (await text('#wave')) === '7 / 8') {
            await peekScout(page, touch, label)
            await checkButtons()
            await capture('grulk-scout')
            boss = t
          }
          await launchWave(page, touch, { label })
          if (t === 0) await frames(openingFrames)
        }
        if (stage === 'stage-03' && mode === 'heroic' && t === 15) {
          const goal = view.screen(spec.field.nearestRoad(spec.field.sites[2]))
          for (const key of ['aid', 'rain']) {
            await touch('[data-power=' + key + ']')
            assert.equal(await page.locator('[data-power=' + key + ']').getAttribute('aria-pressed'), 'true')
            await tap(goal)
            assert(await page.locator('#cancel').isHidden(), label + ' ' + id + ' ' + key)
          }
        }
        await frames(10)
        if (t === 9 || (t === 42 && mode === 'campaign')) await capture(id + '-battle-' + t)
        if (boss && [3, 9, 15].includes(t - boss)) await capture('grulk-' + (t - boss))
      }
      assert.equal(await text('dialog h1'), '守卫成功', label + id)
      assert.equal(
        await text('#reward'),
        mode === 'campaign' ? '★★★' : mode === 'heroic' ? '银翼徽章' : '钢铁徽章',
      )
      await checkButtons()
      await capture(id + '-won')
      const record = await read(page)
      assert.equal(record.campaignStars[stage], 3)
      assert.equal(record.challengeBadges.heroic.includes(stage), mode !== 'campaign')
      assert.equal(record.challengeBadges.iron.includes(stage), mode === 'iron')
      if (stage === 'stage-03') assert.deepEqual(record.sets.bossesDefeated, ['boss_grulk'])
      assert.deepEqual(record.clears['stage-01'], saved.clears['stage-01'])
      console.log(label, id, await text('dialog p'), 'xp', record.heroXp)
    }
  }
  const reload = async () => {
    const response = await page.reload()
    if (!localFile) assert(response?.fromServiceWorker(), label + ' expected cached game')
    assert.equal(await page.evaluate(() => navigator.onLine), false)
    await frames(1)
    await enterFromTitle(true)
    await frames(1)
    await touch('#pause')
  }
  await reload()
  await touch('#map-open')
  await checkButtons()
  assert.equal(await text('#tally'), '★ 9 / 9')
  for (const badge of ['.iron', '.heroic']) assert.equal(await page.locator('#chart ' + badge).count(), 3)
  assert.equal(await page.locator('[data-stage^="secret-"]').count(), 0)
  await capture('chapter-complete')
  await touch(flag('stage-03'))
  await touch('#brief-back')
  assert.equal(await page.evaluate(() => document.activeElement.dataset.stage), 'stage-03')
  await touch('#map-back')
  let count = 0
  for (const stage of ['stage-01', 'stage-02', 'stage-03']) {
    await open(stage, 'campaign', true)
    const spots = landmarks(view, stages[stage].field.theme)
    const first = spots[0]
    const site = stages[stage].field.sites[0]
    await tap(view.screen(site))
    await tap(first.screen)
    assert(!(await visible('#ring')))
    await touch('[data-power=move]')
    await tap(first.screen)
    assert(!(await visible('#cancel')))
    assert.equal((await read(page)).easterEggsFound.length, count)
    for (const spot of spots) {
      const before = await gold()
      const { x, y } = spot.screen
      for (const dx of [-22, 22])
        for (const dy of [-22, 22]) {
          assert(
            await page.evaluate(
              ([x, y]) => document.elementFromPoint(x, y) === document.querySelector('main > canvas'),
              [x + dx + field.x, y + dy + field.y],
            ),
            label + ' ' + spot.key + ' obstructed',
          )
        }
      for (let i = 1; i < thresholds[spot.key]; i++) await tap(spot.screen)
      assert.equal((await read(page)).easterEggsFound.length, count)
      await tap(spot.screen)
      await frames(5)
      assert(await visible('#whisper'), label + ' ' + spot.key)
      assert.equal((await read(page)).easterEggsFound.length, ++count)
      assert.equal(await gold(), before + (spot.key === 'waterfall' ? 10 : 0))
      if (label === '1280x720@1' || label === '390x844@2') await capture('discovery-' + count)
      await frames(25)
      assert(!(await visible('#whisper')))
    }
    await touch('#pause')
  }
  await reload()
  const after = await read(page)
  assert.equal(new Set(after.easterEggsFound).size, 7)
  assert.equal(after.heroXp, 50)
  assert.equal(after.campaignStars['stage-01'], 3)
  for (const badge of ['heroic', 'iron'])
    assert.deepEqual(after.challengeBadges[badge], ['stage-01', 'stage-02', 'stage-03'])
  console.log(label, 'offline reload: 9 stars, 6 badges, 7 discoveries, XP 50')
  await crossPass({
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
  await controller({ page, touch, frames, capture, text, gold, label, view })
}

// A fresh emulated standard pad after all pure-touch victories. Only the browser
// device API changes. Inputs still use the production poll loop and router.
async function controller({ page, touch, frames, capture, text, gold, label, view }) {
  await page.evaluate(() => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }))
    const pad = { buttons, axes: [0, 0, 0, 0], connected: true, index: 0, mapping: 'standard' }
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad] })
    window.dispatchEvent(new Event('gamepadconnected'))
  })
  const press = (key) =>
    page.evaluate((index) => {
      const b = navigator.getGamepads()[0].buttons[index]
      b.pressed = true
      b.value = 1
      window.advanceFrames(2)
      b.pressed = false
      b.value = 0
      window.advanceFrames(1)
    }, key)
  const A = 0,
    B = 1,
    LB = 4,
    RB = 5,
    Y = 3,
    START = 9,
    LEFT = 14,
    RIGHT = 15
  const active = () =>
    page.evaluate(
      () =>
        document.activeElement.dataset.stage ||
        document.activeElement.id ||
        document.activeElement.dataset.mode,
    )
  const input = () => page.locator('main').getAttribute('data-input')
  const pixels = () => page.locator('main > canvas').evaluate((c) => c.toDataURL())
  const visible = (selector) => page.locator(selector).isVisible()
  await touch('#map-open')
  assert.equal(await input(), 'touch')
  assert.equal(await active(), 'stage-01')
  await press(RB)
  assert.equal(await active(), 'stage-04')
  await capture('frost-pad-map')
  assert.deepEqual(
    await page.evaluate(() => {
      const hints = document.querySelector('#input-hints').getBoundingClientRect()
      return [...document.querySelectorAll('#atlas button, #chart [data-stage] span')]
        .filter((el) => {
          const b = el.getBoundingClientRect()
          return b.left < hints.right && b.right > hints.left && b.top < hints.bottom && b.bottom > hints.top
        })
        .map((el) => el.id || el.dataset.stage || el.textContent)
    }),
    [],
    label + ' map hints',
  )
  await press(RIGHT)
  assert.equal(await active(), 'stage-05')
  await press(RIGHT)
  assert.equal(await active(), 'stage-06')
  await press(A)
  assert.equal(await text('#stage-name'), '寒铁雪堡')
  await press(B)
  assert.equal(await active(), 'stage-06')
  await press(LB)
  assert.equal(await active(), 'stage-01')
  await press(LEFT)
  assert.equal(await active(), 'secret-02')
  assert.equal(await page.locator('#chart button').count(), 4)
  await press(LEFT)
  assert.equal(await active(), 'stage-03')
  await press(LEFT)
  assert.equal(await active(), 'stage-02')
  assert.equal(await input(), 'gamepad')
  await press(A)
  assert.equal(await text('#stage-name'), '碧石古桥')
  await press(Y)
  await press(LB)
  await press(B)
  assert.equal(await active(), 'stage-02')
  await press(A)
  await page.keyboard.press('Escape')
  assert.equal(await active(), 'stage-02')
  assert.equal(await input(), 'keys')
  if (label === '1280x720@1') {
    const b = await page.locator(flag('stage-03')).boundingBox()
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2)
    assert.equal(await input(), 'mouse')
    assert.equal(await text('#stage-name'), '金穗堡垒')
    await touch('#brief-back')
    assert.equal(await active(), 'stage-03')
    await press(LEFT)
  }
  await press(A)
  assert.equal(await active(), 'campaign')
  await press(LEFT)
  assert.equal(await active(), 'deploy')
  await press(A)
  assert(!(await visible('dialog')))
  assert.equal(await gold(), 285)
  assert.equal(await text('#wave'), '0 / 7')
  await press(RIGHT)
  assert.equal(await text('#input-focus'), '柳坡')
  const p = view.screen(stages['stage-02'].field.sites[0])
  const focus = await page
    .locator('#input-focus')
    .evaluate((el) => [parseFloat(el.style.left), parseFloat(el.style.top)])
  assert(Math.abs(p.x - focus[0]) < 0.1 && Math.abs(p.y - focus[1]) < 0.1, label + ' focus drift')
  await press(A)
  assert.equal(await page.locator('#ring').getAttribute('aria-label'), '柳坡塔位')
  await press(A)
  assert.equal(await gold(), 285)
  await press(A)
  assert.equal(await gold(), 215)
  await press(LB)
  assert.equal(await text('#speed'), '2×')
  await press(Y)
  await frames(7)
  await press(START)
  assert.equal(await active(), 'resume')
  const frozen = await pixels()
  await press(LEFT)
  if (await visible('#dialog-fullscreen-btn')) {
    assert.equal(await active(), 'dialog-fullscreen-btn')
    await press(LEFT)
  }
  assert.equal(await active(), 'map-open')
  await press(A)
  assert.equal(await active(), 'stage-02')
  await capture('controller-map')
  await press(LB)
  assert.equal(await active(), 'stage-02')
  await press(Y)
  assert(await visible('#bestiary'))
  await press(RB)
  assert(await visible('#bestiary'))
  await press(B)
  assert.equal(await active(), 'bestiary-open')
  assert.equal(await text('#wave'), '1 / 7')
  await press(RB)
  assert.equal(await active(), 'stage-04')
  await press(RB)
  assert.equal(await active(), 'stage-07')
  await press(RB)
  assert.equal(await active(), 'stage-07')
  await press(LB)
  assert.equal(await active(), 'stage-04')
  await press(LB)
  assert.equal(await active(), 'stage-01')
  await press(RIGHT)
  assert.equal(await active(), 'stage-02')
  await press(A)
  assert.equal(await text('#stage-name'), '碧石古桥')
  await frames(80)
  await press(B)
  assert.equal(await active(), 'stage-02')
  await press(B)
  assert.equal(await active(), 'map-open')
  assert.equal(await text('#wave'), '1 / 7')
  assert.equal(await text('#speed'), '2×')
  assert(frozen === (await pixels()), label + ' combat advanced under map')
  await press(START)
  assert(!(await visible('dialog')))
  await frames(5)
  assert(frozen !== (await pixels()), label + ' battle failed to resume')
  await press(START)
  await touch('#retry')
  await press(Y)
  for (let i = 0; i < 12 && !(await visible('dialog')); i++) await frames(60)
  assert.equal(await text('dialog h1'), '城门失守')
  assert.equal(await active(), 'retry')
  await press(LEFT)
  if ((await active()) === 'dialog-fullscreen-btn') await press(LEFT)
  assert.equal(await active(), 'map-open')
  await press(A)
  assert.equal(await active(), 'stage-02')
  await press(B)
  assert.equal(await active(), 'map-open')
  assert.equal(await text('dialog h1'), '城门失守')
  assert(!(await visible('#resume')))
  console.log(label, 'simulated controller map, focus, deploy, tower, LB, pause, back, resume, result passed')
}
