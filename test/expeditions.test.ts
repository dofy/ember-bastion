import { deepEqual, equal, ok, throws } from 'node:assert/strict'
import { test } from 'node:test'
import { entries } from '../src/achievements/catalog.ts'
import { reconcile } from '../src/achievements/engine.ts'
import { Battle } from '../src/battle/game.ts'
import { entryProgress, unitScale } from '../src/battle/path.ts'
import { foes, type FoeKind } from '../src/battle/roster.ts'
import { bookIds } from '../src/bestiary/roster.ts'
import { Discoveries, landmarkAt, landmarks } from '../src/campaign/discoveries.ts'
import { localFinds } from '../src/campaign/gates.ts'
import {
  available, chapterOf, chapters, first, playableStages, prepare, secrets, storyIds, victoryMapStage,
  type Orders, type SecretId,
} from '../src/campaign/rules.ts'
import { balance, talentIds } from '../src/campaign/talents.ts'
import { step } from '../src/clock.ts'
import { CampaignStore, recordResult, saveKey } from '../src/save/campaign.ts'
import { decode, fresh, mainEggIds, secretUnlocks } from '../src/save/schema.ts'
import { distance, point, spawn, viewport } from '../src/world.ts'
import { purchases } from './expedition-plans.ts'

const all = [...mainEggIds]
const pair = ['egg.s01.waterfall_vault', 'egg.s05.moon_door']
const ten = all.filter((id) => !pair.includes(id)).slice(0, 10)
const both = [...pair, ...ten.slice(0, 8)]
const stars = Object.fromEntries(storyIds.map((id) => [id, 3]))
const full = Object.fromEntries(talentIds.map((id) => [id, 3]))
const seed = () => ({ ...fresh(), easterEggsFound: both.slice() })
const difficulties = ['normal', 'veteran', 'casual'] as const

function memory(value: unknown, key = saveKey) {
  const raw = JSON.stringify(value, null, 2)
  const data = new Map([[key, raw]])
  const writes: string[] = []
  const open = () => new CampaignStore(() => ({
    getItem: (k) => data.get(k) ?? null,
    setItem(k, v) {
      writes.push(k)
      data.set(k, v)
    },
  }))
  return { open, raw, data, writes }
}

test('playable orders validate proof independently of cached flags, display order and difficulty', () => {
  equal(entries.length, 41)
  equal(bookIds.length, 34)
  equal(chapters.length, 4)
  deepEqual(chapters.flatMap((c) => c.stages), storyIds)
  equal(Object.keys(playableStages).length, 14)
  for (const stage of secrets) {
    const order = { ...first, stage }
    const forged = fresh()
    forged.secretStages.unlocked.push(...secrets)
    forged.easterEggsFound.push(...Object.values(localFinds), 'egg.s01.invalid')
    equal(available(order, forged), false)
    throws(() => prepare(order, forged))
    ok(chapters[chapterOf(stage)])
    equal(victoryMapStage(order, seed()), stage)
    for (const difficulty of difficulties) {
      const mission = prepare({ ...order, difficulty }, seed())
      equal(mission.field, playableStages[stage].field)
      equal(mission.lives, 20)
    }
    for (const invalid of [
      { ...order, mode: 'iron' }, { ...order, mode: 'heroic' }, { ...order, mode: '__proto__' },
      { ...order, stage: 'constructor' }, { ...order, stage: 'secret-03' }, { ...order, difficulty: 'other' },
      { ...order, difficulty: ['normal'] }, { ...order, mode: ['campaign'] },
    ] as unknown as Orders[]) {
      equal(available(invalid, seed()), false)
      throws(() => prepare(invalid, seed()))
      const game = new Battle(undefined, order, seed())
      Object.assign(game.mission, invalid)
      game.phase = 'won'
      const save = seed()
      equal(recordResult(save, game), false)
      deepEqual(save, seed())
    }
  }
})

test('thresholds, duplicates, untrusted records and same-event persistence', () => {
  deepEqual(secretUnlocks(pair), [secrets[0]])
  deepEqual(secretUnlocks(ten), [secrets[1]])
  for (const partial of [pair.slice(1), pair.slice(0, 1), ten.slice(1)]) {
    const finds = [...partial, ...partial, 'egg.unknown', ...Object.values(localFinds)]
    const invalid = {
      ...fresh(), easterEggsFound: finds, secretStages: { unlocked: secrets, cleared: secrets },
      clears: Object.fromEntries(secrets.map((id) => [id, { campaign: ['veteran'] }])),
    }
    const { open, data, writes } = memory(invalid)
    const store = open()
    deepEqual(store.data.secretStages, fresh().secretStages)
    deepEqual(store.data.clears, {})
    deepEqual(store.data.easterEggsFound, partial)
    for (const id of Object.values(localFinds)) store.discover(id)
    const target = partial.length === 9 ? secrets[1] : secrets[0]
    const last = (target === secrets[1] ? ten : pair).find((id) => !partial.includes(id))!
    store.discover(last)
    const persisted = decode(JSON.parse(data.get(saveKey)!))
    deepEqual(persisted.secretStages, { unlocked: [target], cleared: [] })
    equal(persisted.progress['ach.egg.all'], partial.length + 1)
    const count = writes.length
    store.discover(last)
    open()
    equal(writes.length, count)
  }
})

test('local finds cannot advance a story-only threshold and stale tabs do not replay new openings', () => {
  const { open, writes } = memory({ ...fresh(), easterEggsFound: both.slice(0, 9) })
  const a = open(), b = open()
  deepEqual(a.discover(localFinds[secrets[0]]), [])
  equal(a.data.progress['ach.egg.all'], 10)
  equal(a.data.progress['ach.egg.ten'], 9)
  equal(a.data.unlocked['ach.egg.ten'], undefined)
  deepEqual(a.data.secretStages.unlocked, [secrets[0]])
  deepEqual(b.discover(both[9]!), [secrets[1]])
  const count = writes.length
  deepEqual(a.discover(both[9]!), [])
  equal(writes.length, count)
  equal(a.data.unlocked['ach.egg.ten'], b.data.unlocked['ach.egg.ten'])
  equal(a.data.progress['ach.egg.all'], 11)
})

test('v1/v2 repair retains raw backup, timestamps and allocation; future and recovered saves stay protected', () => {
  for (const version of [1, 2]) {
    const value = {
      ...seed(), version, secretStages: undefined, campaignStars: stars, talents: full, talentRevision: 19,
      unlocked: { 'ach.egg.first': 14, 'ach.egg.ten': 42, 'ach.combat.first_blood': 80 },
    }
    const key = version === 1 ? 'ember-bastion:campaign:v1' : saveKey
    const { raw, open, data, writes } = memory(value, key)
    const current = open().data
    deepEqual(current.secretStages.unlocked, secrets)
    equal(data.get(saveKey + ':backup'), raw)
    for (const [id, time] of Object.entries(value.unlocked)) equal(current.unlocked[id], time)
    if (version === 2) {
      deepEqual(current.talents, full)
      equal(current.talentRevision, 19)
    }
    deepEqual(open().data, current)
    deepEqual(writes, [saveKey + ':backup', saveKey])
    data.set(saveKey, '{')
    equal(open().status, 'recovered')
    data.set(saveKey, '{"version":3}')
    const future = open()
    future.discover(all[0]!)
    equal(future.status, 'session')
    equal(writes.length, 2)
  }
  const old = seed()
  reconcile(old)
  old.secretStages.unlocked = []
  const m = memory(old)
  deepEqual(m.open().data.secretStages.unlocked, secrets)
  equal(m.data.get(saveKey + ':backup'), m.raw)
  equal(m.open().data.progress['ach.egg.ten'], 10)
  equal(m.writes.length, 2)
})

test('clears are independent of story stars and accept campaign difficulties only', () => {
  const result = decode({
    ...seed(), secretStages: { cleared: [...secrets, ...secrets, 'secret-04'] },
    campaignStars: { 'secret-01': 3 }, challengeBadges: { heroic: secrets, iron: secrets },
    sets: { veteranStagesCleared: secrets },
    clears: Object.fromEntries(secrets.map((id) => [id, {
      heroic: ['normal'], iron: ['normal'], campaign: ['veteran', 'veteran', 'fake', 'normal'],
    }])),
  })
  deepEqual(result.campaignStars, {})
  deepEqual(result.challengeBadges, fresh().challengeBadges)
  deepEqual(result.sets.veteranStagesCleared, [])
  for (const id of secrets) deepEqual(result.clears[id], { campaign: ['veteran', 'normal'] })
  reconcile(result)
  equal(result.progress['ach.challenge.veteran_one'], 1)
  equal(result.unlocked['ach.challenge.veteran_all'], undefined)
  equal(result.progress['ach.egg.secret_stages'], 2)
})

test('action timing, retry, parent validation and completion without victories', () => {
  const { open } = memory({ ...seed(), easterEggsFound: all })
  for (const [i, stage] of secrets.entries()) {
    const store = open()
    const game = new Battle(undefined, { ...first, stage }, store.data)
    const state = new Discoveries()
    const view = viewport(390, 844, 2)
    const [spot] = landmarks(view, game.field.theme)
    ok(spot)
    equal(landmarkAt([spot], point(spot.screen.x + 22, spot.screen.y - 22)), spot)
    const n = i === 0 ? 6 : 5
    const taps = (battle: Battle, count: number, start: number) => {
      let hit
      for (let k = 0; k < count; k++) hit = state.tap(battle, spot.key, start + k * 2500)
      return hit
    }
    equal(taps(new Battle(), n, 0), undefined)
    equal(taps(game, 1, 0), undefined)
    equal(taps(game, n - 1, 2501), undefined)
    const hit = taps(game, 1, n * 2500 + 1)
    equal(hit?.id, localFinds[stage])
    store.discover(hit!.id)
    equal(open().data.progress['ach.egg.all'], 27 + i)
    state.elapsed = 7.999
    equal(taps(game, n, 20000), undefined)
    state.elapsed = 8
    equal(taps(game, n, 40000)?.id, hit!.id)
    equal(game.gold, game.mission.gold)
    game.phase = 'lost'
    store.observe(game, { type: 'battle.lose' })
    store.finish(game)
    deepEqual(open().data.secretStages.cleared, [])
    const retry = new Battle(undefined, { ...first, stage }, open().data)
    equal(new Discoveries().tap(retry, spot.key, 0), undefined)
  }
  ok(open().data.unlocked['ach.egg.all'])
  equal(open().data.unlocked['ach.egg.secret_stages'], undefined)
  equal(open().data.progress['ach.egg.ten'], 26)
})

function play(stage: SecretId, difficulty: Orders['difficulty'], build: boolean, store: CampaignStore) {
  const game: Battle = new Battle((event) => store.observe(game, event), { ...first, stage, difficulty }, store.data)
  const plan = build ? purchases(stage) : []
  for (let frame = 0; frame < 24000 && !game.ended; frame++) {
    if (frame % 180 === 0) {
      while (plan.length && plan[0]!.cost <= game.gold) {
        const { index, action } = plan.shift()!
        const id = game.field.sites[index]!.id
        ok(action === 'upgrade' || action === 'a' || action === 'b'
          ? game.upgrade(id, action) : game.build(id, action))
      }
      if (game.canLaunch) {
        const expected = game.gold + game.bonus + (game.mission.waves[game.wave]!.cargo ?? 0)
        ok(game.launch())
        equal(game.launch(), false)
        equal(game.gold, expected)
      }
    }
    game.update(step)
  }
  return game
}

for (const talents of [{}, full]) {
  test(`independent campaign: all grades, ${Object.keys(talents).length} active tracks and idempotent settlements`, () => {
    const { open, writes } = memory({ ...seed(), campaignStars: stars, talents })
    const store = open()
    const notices: string[] = []
    store.onUnlock = (entry) => notices.push(entry.id)
    const wallet = balance(store.data)
    const stamps = { ...store.data.unlocked }
    equal(store.data.progress['ach.egg.secret_stages'] ?? 0, 0)
    for (const [i, stage] of secrets.entries()) {
      equal(play(stage, 'casual', false, store).phase, 'lost')
      equal(open().data.clears[stage], undefined)
      for (const difficulty of difficulties) {
        const game = play(stage, difficulty, true, store)
        deepEqual(game.talents, talents)
        equal(game.phase, 'won')
        const count = writes.length
        store.finish(game)
        store.observe(game, { type: 'battle.win' })
        const data = open().data
        equal(writes.length, count)
        equal(data.progress['ach.egg.secret_stages'], i + 1)
        deepEqual(data.secretStages.cleared, secrets.slice(0, i + 1))
        deepEqual(balance(data), wallet)
        deepEqual(data.campaignStars, stars)
        deepEqual(data.challengeBadges, fresh().challengeBadges)
        deepEqual(data.sets.veteranStagesCleared, [])
        deepEqual(data.sets.heroesClearedWith, ['hero_kaelen'])
        ok(data.heroXp > 0)
        equal(data.unlocked['ach.challenge.perfect_stage'], undefined)
        equal(data.unlocked['ach.challenge.veteran_all'], undefined)
        equal(data.unlocked['ach.egg.all'], undefined)
        for (const [id, time] of Object.entries(stamps)) equal(data.unlocked[id], time)
        Object.assign(stamps, data.unlocked)
      }
      deepEqual(store.data.clears[stage], { campaign: difficulties })
    }
    ok(stamps['ach.challenge.veteran_one'])
    ok(stamps['ach.egg.secret_stages'])
    equal(notices.length, new Set(notices).size)
  })
}

test('interleaved tabs retain new discoveries, first stamps, book, clears and latest allocation', async () => {
  const { open } = memory({ ...seed(), campaignStars: stars })
  const a = open(), b = open()
  const game = new Battle(undefined, { ...first, stage: secrets[0] }, a.data)
  equal(await b.changeTalents('bow', 0), 'ok')
  a.observe(game, { type: 'enemy.enter', foeKind: 'ogre' })
  b.discover(localFinds[secrets[1]])
  game.phase = 'won'
  a.finish(game)
  const before = open().data
  b.observe(game, { type: 'battle.win' })
  const after = open().data
  deepEqual(after.talents, { bow: 1 })
  equal(after.talentRevision, 1)
  deepEqual(after.sets.bestiarySeen, ['ogre'])
  deepEqual(after.secretStages.cleared, [secrets[0]])
  ok(after.easterEggsFound.includes(localFinds[secrets[1]]))
  for (const [id, time] of Object.entries(before.unlocked)) equal(after.unlocked[id], time)
})

test('continuous offscreen approach survives rotation, and projected bridge anchors stay on dry ground', () => {
  const views = [viewport(390, 844, 2, { top: 59 }), viewport(2400, 320, 1, { left: 120 })]
  for (const stage of secrets) {
    const { field } = playableStages[stage]
    deepEqual(field.onRoad(0), spawn)
    if (field.bridge) {
      for (const dx of [-85, 85]) for (const dy of [-48, 48]) {
        const foot = point(field.bridge.x + dx, field.bridge.y + dy)
        ok(field.stream.every((p) => Math.abs(p.x - foot.x) > 72 * p.widthScale + 22))
      }
      for (const p of field.route) if (Math.abs(p.x - field.bridge.x) < 48) equal(p.y, field.bridge.y)
    }
    for (const kind of Object.keys(foes) as FoeKind[]) {
      for (const [i, view] of views.entries()) {
        const game = new Battle(undefined, { ...first, stage }, seed())
        game.mission.waves = [{ units: [kind, kind], gap: 0.5 }]
        game.setView(view)
        ok(game.launch())
        const enemy = game.approaching[0]!
        const start = enemy.progress
        const assertOutside = (index: number, v: typeof view) => {
          const p = game.approaching[index]!.pos
          ok(p.x < v.visible.left - 63)
          if (kind === 'boss_valkorn') ok(p.x < v.visible.left - (v.portrait ? 136 : 76) * unitScale(v))
        }
        assertOutside(0, view)
        const rotated = views[1 - i]!
        game.setView(rotated)
        equal(enemy.progress, start)
        for (let n = 0; n < 31; n++) game.update(step)
        assertOutside(1, rotated)
        ok(enemy.progress < entryProgress)
        ok(Math.abs(distance(enemy.pos, field.onRoad(start, enemy.lane)) - 31 * foes[kind].speed * step) < 1e-6)
        equal(game.enemies.length, 0)
      }
    }
  }
})
