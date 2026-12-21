import { deepEqual, equal, ok, throws } from 'node:assert/strict'
import { test } from 'node:test'
import { Battle } from '../src/battle/game.ts'
import { foes, isFlying, towerKinds } from '../src/battle/roster.ts'
import { Discoveries, landmarks, type Key } from '../src/campaign/discoveries.ts'
import { obsidianStages } from '../src/campaign/obsidian.ts'
import { available, first, prepare, stages, storyIds, victoryMapStage, type Mode, type Orders } from '../src/campaign/rules.ts'
import { balance, talentIds } from '../src/campaign/talents.ts'
import { step } from '../src/clock.ts'
import { CampaignStore, saveKey } from '../src/save/campaign.ts'
import { mainEggIds } from '../src/save/schema.ts'
import { viewport } from '../src/world.ts'
import { purchases } from './obsidian-plans.ts'
import { chapterFourBook, chapterThreeSave } from './obsidian-save.ts'

const ids = ['stage-10', 'stage-11', 'stage-12'] as const
const zero = { heroXp: 90, campaignStars: Object.fromEntries(storyIds.map((id) => [id, 3])) }
type Stage = typeof ids[number]
type Order = Orders & { stage: Stage }

function simulate(order: Order, build: boolean, withoutHero = false, store?: CampaignStore) {
  const game: Battle = new Battle((e) => store?.observe(game, e), order, store?.data ?? zero)
  const plan = build ? purchases(order.stage, order.mode) : []
  if (withoutHero) {
    game.hero.hurt(9999)
    game.hero.revive = 600
  }
  let last = -1, shards = 0, warnings = 0
  for (let frame = 0; frame < 22000 && !game.ended; frame++) {
    const tick = Math.round(game.time * 60)
    if (tick !== last && tick % 180 === 0) {
      last = tick
      while (plan.length && plan[0]!.cost <= game.gold) {
        const { index, action } = plan.shift()!
        const id = game.field.sites[index]!.id
        ok(action === 'upgrade' || action === 'a' || action === 'b'
          ? game.upgrade(id, action)
          : game.build(id, action))
      }
      if (game.canLaunch) ok(game.launch())
    }
    game.update(step)
    if (game.ashfalls.some((fall) => !fall.hits)) warnings++
    if (game.enemies.some((e) => e.kind === 'shard')) shards++
  }
  ok(game.ended)
  if (withoutHero) equal(game.hero.hp, 0)
  if (build && order.mode === 'campaign') {
    ok(shards > 0)
    equal(game.approaching.length + game.enemies.length, 0)
    equal(warnings > 0, order.stage === 'stage-12')
  }
  return game
}

for (const stage of ids) {
  test(`${stage}: all three difficulties and two challenges beatable without talents or spells; no build loses`, () => {
    const orders: Order[] = [
      { ...first, stage, difficulty: 'casual' }, { ...first, stage }, { ...first, stage, difficulty: 'veteran' },
      { ...first, stage, mode: 'heroic' }, { ...first, stage, mode: 'iron' },
    ]
    for (const order of orders) {
      const game = simulate(order, true)
      deepEqual(game.talents, {})
      equal(game.hero.level, 10)
      equal(game.phase, 'won', JSON.stringify(order))
      equal(game.lives, game.mission.lives)
      equal(simulate(order, false).phase, 'lost', JSON.stringify(order))
    }
  })
}

test('six challenge rosters, boss placement, anti-air independence, caps and three-star gate', () => {
  const allowed = {
    'stage-10': { heroic: ['bow', 'magic', 'mortar'], iron: ['camp', 'mortar'] },
    'stage-11': { heroic: ['bow', 'camp', 'mortar'], iron: ['bow', 'magic', 'mortar'] },
    'stage-12': { heroic: towerKinds, iron: ['camp', 'magic', 'mortar'] },
  }
  const fields = Object.values(stages).map((s) => s.field)
  const sites = fields.flatMap((f) => f.sites.map((s) => s.id))
  equal(new Set(sites).size, sites.length)
  equal(new Set(fields.map((f) => JSON.stringify(f.route))).size, 12)
  for (const stage of ids) {
    const spec = obsidianStages[stage]
    const bosses = spec.campaign.flatMap((wave) => wave.units.filter((k) => k.startsWith('boss_')))
    deepEqual(bosses, stage === 'stage-12' ? ['boss_valkorn'] : [])
    for (const mode of ['heroic', 'iron'] as const) {
      const order = { ...first, stage, mode }
      for (const stars of [0, 1, 2]) {
        const progress = { ...zero, campaignStars: { ...zero.campaignStars, [stage]: stars } }
        equal(available(order, progress), false)
        throws(() => prepare(order, progress))
      }
      const game = new Battle(undefined, order, zero)
      deepEqual(game.mission.towers, allowed[stage][mode])
      equal(game.mission.maxTowerLevel, stage === 'stage-12' && mode === 'heroic' ? 3 : 4)
      equal(game.lives, 1)
      for (const kind of towerKinds) {
        if (game.mission.towers.includes(kind)) continue
        const before = game.gold
        equal(game.build(spec.field.sites[0]!.id, kind), false)
        equal(game.gold, before)
      }
      if (mode === 'iron') {
        ok(game.launch())
        while (game.awaitingFirstEnemy) game.update(step)
        for (const power of ['rain', 'aid'] as const) equal(game.cast(power, game.hero.pos), false)
      }
      for (const wave of [...spec.campaign, ...spec[mode].waves]) ok(!wave.units.includes('shard'))
    }
  }
  const iron = obsidianStages['stage-10'].iron
  ok(iron.gold >= 780 && iron.gold <= 860)
  equal(iron.waves[0]!.units.some(isFlying), false)
  for (const wave of iron.waves.slice(1)) {
    const n = wave.units.filter(isFlying).length
    ok(n > 0 && n * 8 <= wave.units.length)
  }
  const plan = purchases('stage-10', 'iron').slice(0, 8)
  deepEqual(plan.map((p) => p.action), ['mortar', 'upgrade', 'upgrade', 'b', 'camp', 'upgrade', 'upgrade', 'b'])
  ok(plan.reduce((sum, p) => sum + p.cost, 0) <= iron.gold)
  equal(simulate({ ...first, stage: 'stage-10', mode: 'iron' }, true, true).phase, 'won')
  const heroic = obsidianStages['stage-12'].heroic
  ok(heroic.gold >= 1150 && heroic.gold <= 1350)
  const line = heroic.waves[0]!.units
  const peak = line.filter((kind) => foes[kind].resist >= 0.55)
  ok(peak.length > 0 && line.includes('golem'))
  for (const [i, kind] of line.entries())
    if (foes[kind].armor >= 0.5) ok(!line.slice(Math.max(0, i - 1), i + 2).some((k) => peak.includes(k)))
})

function storage() {
  const seed = chapterThreeSave()
  const data = new Map([[saveKey, JSON.stringify(seed)]])
  let writes = 0
  const open = () => new CampaignStore(() => ({
    getItem: (key) => data.get(key) ?? null,
    setItem(key, value) { writes++; data.set(key, value) },
  }))
  return { seed, open, writes: () => writes }
}

const interactions = {
  'stage-10': [['sign', 5], ['fisher', 5]],
  'stage-11': [['eagles', 3], ['anvil', 6]],
  'stage-12': [['fissure', 6], ['shutter', 8], ['banner', 3]],
} satisfies Record<Stage, [Key, number][]>

test('seven discoveries: deadlines, wave and boss gates are per deployment; repeated finds never grant gold', () => {
  const { open } = storage()
  const store = open()
  for (const stage of ids) {
    const game = new Battle(undefined, { ...first, stage }, zero)
    const hints = new Discoveries()
    const expected = interactions[stage].map(([key]) => key)
    for (const v of [viewport(390, 844, 2), viewport(844, 390, 2)])
      deepEqual(landmarks(v, game.field.theme).map((s) => s.key), expected)
    for (const [key, count] of interactions[stage]) {
      const fresh = new Battle(undefined, { ...first, stage }, zero)
      if (key === 'eagles' || key === 'banner') {
        const prior = new Discoveries()
        fresh.wave = key === 'eagles' ? 3 : 10
        for (let i = 0; i < count; i++) equal(prior.tap(fresh, key, 100 * i), undefined)
        game.wave = key === 'eagles' ? 4 : 10
        if (key === 'banner') game.valkornEntered = true
      }
      const before = game.gold
      equal(hints.tap(game, key, 0), undefined)
      for (let i = 1; i < count; i++) equal(hints.tap(game, key, 1 + i * 2500), undefined)
      const hit = hints.tap(game, key, 1 + count * 2500)!
      ok(hit && mainEggIds.has(hit.id))
      store.discover(hit.id)
      const time = store.data.unlocked['ach.egg.great_eagles']
      for (let i = 0; i < count; i++) equal(hints.tap(game, key, 25000 + i), undefined)
      hints.elapsed += 8
      for (let i = 1; i < count; i++) equal(hints.tap(game, key, 30000 + i), undefined)
      const again = hints.tap(game, key, 30000 + count)!
      deepEqual(again, hit)
      store.discover(again.id)
      equal(store.data.unlocked['ach.egg.great_eagles'], time)
      equal(game.gold, before)
    }
  }
  const final = open().data
  equal(final.easterEggsFound.length, 26)
  deepEqual(new Set(final.easterEggsFound), mainEggIds)
  equal(final.progress['ach.egg.all'], 26)
  ok(final.unlocked['ach.egg.great_eagles'])
  equal(final.unlocked['ach.egg.all'], undefined)
})

test('real final wave: entry latches once and a boss kill persists before a fatal leak without clear or medals', () => {
  const { open } = storage()
  const store = open()
  for (const stage of ['stage-10', 'stage-11'] as const)
    simulate({ ...first, stage }, true, false, store)
  const order = { ...first, stage: 'stage-12' } as const
  const game: Battle = new Battle((e) => store.observe(game, e), order, store.data)
  game.wave = game.mission.waves.length - 1
  game.phase = 'running'
  game.untilWave = 1
  ok(game.launch())
  const state = new Discoveries()
  for (let i = 0; i < 400 && !game.approaching.some((e) => e.kind === 'boss_valkorn'); i++) game.update(step)
  ok(game.approaching.some((e) => e.kind === 'boss_valkorn'))
  equal(game.valkornEntered, false)
  for (let i = 0; i < 3; i++) equal(state.tap(game, 'banner', i), undefined)
  for (let i = 0; i < 500 && !game.valkornEntered; i++) game.update(step)
  const boss = game.enemies.find((e) => e.kind === 'boss_valkorn')!
  ok(boss && game.valkornEntered)
  game.hurt(boss, 'spell', 99999, 0, 'rain')
  const firstKill = open().data.unlocked['ach.combat.all_bosses']
  ok(firstKill)
  for (let i = 0; i < 2; i++) equal(state.tap(game, 'banner', i + 3), undefined)
  ok(state.tap(game, 'banner', 5))
  equal(new Battle(undefined, order, store.data).valkornEntered, false)
  for (let i = 0; i < 8000 && !game.ended; i++) game.update(step)
  equal(game.phase, 'lost')
  store.finish(game)
  const final = open().data
  equal(final.unlocked['ach.combat.all_bosses'], firstKill)
  equal(final.sets.bossesDefeated.length, 4)
  equal(final.campaignStars['stage-12'], undefined)
  equal(final.clears['stage-12'], undefined)
  equal(final.unlocked['ach.prog.campaign_clear'], undefined)
  equal(final.unlocked['ach.challenge.all_36_stars'], undefined)
  for (const mode of ['heroic', 'iron'] as const) ok(!final.challengeBadges[mode].includes('stage-12'))
})

test('one v2 seed: 27 to 36 stars, independent challenges, veteran, retry and read-only reload', async () => {
  const { open, writes, seed } = storage()
  const store = open()
  deepEqual(store.data, seed)
  equal(writes(), 0)
  deepEqual(balance(seed), { total: 27, spent: 1, free: 26 })
  equal(victoryMapStage({ ...first, stage: 'stage-09' }, seed), 'stage-10')
  for (const stage of ids) {
    const play = (mode: Mode) => simulate({
      stage, mode, difficulty: mode === 'campaign' ? 'veteran' : 'normal',
    }, true, false, store)
    const badges = structuredClone(store.data.challengeBadges)
    equal(play('campaign').phase, 'won')
    deepEqual(store.data.challengeBadges, badges)
    equal(store.data.campaignStars[stage], 3)
    const stars = { ...store.data.campaignStars }
    for (const mode of ['heroic', 'iron'] as const) {
      equal(play(mode).phase, 'won')
      deepEqual(store.data.campaignStars, stars)
      deepEqual(store.data.challengeBadges[mode], [...badges[mode], stage])
    }
  }
  const save = store.data
  equal(victoryMapStage({ ...first, stage: 'stage-12' }, save), 'stage-12')
  equal(save.heroXp, 90)
  deepEqual(save.talents, seed.talents)
  equal(save.talentRevision, 1)
  for (const track of talentIds)
    for (let i = save.talents[track] ?? 0; i < 3; i++) await store.changeTalents(track, store.data.talentRevision)
  deepEqual(balance(store.data), { total: 36, spent: 36, free: 0 })
  equal(store.data.talentRevision, 18)
  const prior = structuredClone(store.data)
  equal(simulate({ ...first, stage: 'stage-12', mode: 'iron' }, true, false, store).phase, 'won')
  const count = writes()
  const after = open().data
  equal(writes(), count)
  deepEqual(after.challengeBadges, prior.challengeBadges)
  deepEqual(after.clears, prior.clears)
  deepEqual(after.talents, prior.talents)
  deepEqual(after.sets.bestiarySeen.toSorted(), chapterFourBook)
  equal(after.progress['ach.collection.bestiary'], 34)
  deepEqual(after.secretStages.cleared, [])
  for (const id of ['challenge.veteran_all', 'challenge.heroic_all', 'challenge.iron_all', 'challenge.all_36_stars',
    'combat.all_bosses', 'prog.campaign_clear', 'prog.hero_max', 'prog.upgrades_25', 'collection.bestiary']) {
    ok(prior.unlocked['ach.' + id])
    equal(after.unlocked['ach.' + id], prior.unlocked['ach.' + id])
  }
  for (const id of ['prog.all_heroes', 'egg.secret_stages', 'egg.all'])
    equal(after.unlocked['ach.' + id], undefined)
})
