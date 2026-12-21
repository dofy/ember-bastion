import assert from 'node:assert/strict'
import { stages } from '../src/campaign/rules.ts'
import { landmarks } from '../src/campaign/discoveries.ts'
import { purchases } from '../test/greenvale-plans.ts'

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
        if (await visible('#summon')) {
          if (stage === 'stage-03' && mode === 'campaign' && (await text('#wave')) === '7 / 8') {
            await touch('#incoming')
            await checkButtons()
            await capture('grulk-scout')
            await touch('#incoming')
            boss = t
          }
          await touch('#summon')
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
    await touch('#pause')
  }
  await reload()
  await touch('#map-open')
  await checkButtons()
  assert.equal(await text('#tally'), '★ 9 / 9')
  for (const badge of ['.iron', '.heroic']) assert.equal(await page.locator('#chart ' + badge).count(), 3)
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
}
