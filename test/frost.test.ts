import { test } from 'node:test'
import { step } from '../src/clock.ts'
import { waitForContact } from './entry-steps.ts'
import { equal, ok, deepEqual } from 'node:assert/strict'
import { Battle, type Enemy } from '../src/battle/game.ts'
import type { Upgrade } from '../src/battle/growth.ts'
import { towerKinds, type TowerKind } from '../src/battle/roster.ts'
import { available, first, type Orders } from '../src/campaign/rules.ts'
import { frostStages } from '../src/campaign/frost.ts'
import { Discoveries, landmarks, markerAvoidance } from '../src/campaign/discoveries.ts'
import { CampaignStore } from '../src/save/campaign.ts'
import { distance, point, viewport, waveMarker } from '../src/world.ts'
import { purchases } from './frost-plans.ts'

const pass = ['stage-04', 'stage-05', 'stage-06'] as const
const progress = { campaignStars: { 'stage-03': 3, 'stage-04': 3, 'stage-05': 3, 'stage-06': 3 }, heroXp: 50 }
const last = { ...first, stage: 'stage-06' } as const

function defend(order: Orders & { stage: (typeof pass)[number] }, build = true) {
  const plan = purchases(order.stage, order.mode)
  let bossWaves = 0,
    kills = 0
  const game = new Battle(
    (event) => {
      if (event.type === 'wave.start' && event.isBoss) bossWaves++
      if (event.type === 'enemy.death' && event.bossId === 'boss_skarg') kills++
    },
    order,
    progress,
  )
  for (let i = 0; i < 18000 && !game.ended; i++) {
    // Poll once at launch, then every three seconds of active battle.
    const tick = Math.round(game.time / step)
    if (i === 0 || (tick > 0 && tick % 180 === 0)) {
      if (build && order.difficulty === 'veteran') {
        for (const tower of game.built.values()) if (tower.frozen) ok(game.thaw(tower.site.id))
        const target = game.enemies.find((e) => e.kind === 'boss_skarg') ?? game.enemies[0]
        if (target) for (const spell of ['aid', 'rain'] as const) game.cast(spell, target.pos)
      }
      while (build && plan.length && game.gold >= plan[0]!.cost) {
        const { index, action, build: placing } = plan.shift()!
        const id = game.field.sites[index]!.id
        ok(placing ? game.build(id, action as TowerKind) : game.upgrade(id, action as Upgrade))
      }
      if (game.canLaunch) ok(game.launch())
    }
    game.update(1 / 60)
  }
  const boss = build && order.stage === 'stage-06' && order.mode === 'campaign'
  equal(kills, boss ? 1 : 0)
  if (build) equal(bossWaves, kills)
  return game
}

const choices = {
  'stage-04': { heroic: ['camp', 'magic', 'mortar'], iron: ['bow', 'magic'] },
  'stage-05': { heroic: ['bow', 'camp', 'mortar'], iron: ['camp', 'mortar'] },
  'stage-06': { heroic: ['bow', 'magic', 'mortar'], iron: ['bow', 'camp', 'magic'] },
}
for (const stage of pass) {
  test(stage + ' campaign is reachable, losable, and winnable on each difficulty', () => {
    equal(available({ ...first, stage }, { campaignStars: {}, heroXp: 80 }), false)
    equal(defend({ ...first, stage }, false).phase, 'lost')
    for (const difficulty of ['casual', 'normal', 'veteran'] as const) {
      const game = defend({ ...first, stage, difficulty })
      equal(game.phase, 'won')
      equal(game.wave, frostStages[stage].campaign.length)
      equal(game.hero.level, frostStages[stage].levelCap)
      if (difficulty === 'normal') equal(game.lives, 20)
    }
  })
  for (const mode of ['heroic', 'iron'] as const)
    test(stage + ' ' + mode + ' validates roster, spells, stars and restart', () => {
      const order = { ...first, stage, mode }
      equal(
        available(order, { ...progress, campaignStars: { ...progress.campaignStars, [stage]: 2 } }),
        false,
      )
      equal(available({ ...order, difficulty: 'casual' }, progress), false)
      const game = new Battle(undefined, order, progress)
      equal(game.lives, 1)
      deepEqual(game.mission.towers, choices[stage][mode])
      for (const [i, kind] of towerKinds.entries())
        equal(game.build(game.field.sites[i]!.id, kind), choices[stage][mode].includes(kind))
      game.launch()
      equal(game.cast('rain', game.field.onRoad(220)), false)
      waitForContact(game)
      for (const spell of ['aid', 'rain'] as const)
        equal(game.cast(spell, game.field.onRoad(220)), mode !== 'iron')
      equal(defend(order, false).phase, 'lost')
      const retry = defend(order)
      equal(retry.phase, 'won')
      equal(retry.wave, mode === 'heroic' ? 1 : 4)
    })
}

function skarg(game: Battle, progress = 120): Enemy {
  return {
    kind: 'boss_skarg',
    id: 99,
    hp: 20000,
    pos: game.field.onRoad(progress),
    progress,
    lane: 0,
    heal: 0,
    attack: 0,
    hit: 0,
  }
}
function tick(game: Battle, n: number) {
  for (let i = 0; i < n; i++) game.update(1 / 60)
}

test('Skarg chills nearby soldiers, launches at the nearest tower, and ice breaks exactly once', () => {
  for (const method of ['tap', 'wait', 'replace']) {
    const game = new Battle(undefined, last, progress)
    ok(game.build('stone', 'bow'))
    ok(game.build('anvil', 'camp'))
    const boss = skarg(game, 225)
    const soldier = game.built.get('anvil')!.guards[0]!
    soldier.pos = boss.pos
    boss.hammer = boss.throwIce = 0
    game.enemies.push(boss)
    tick(game, 1)
    equal(soldier.chill, 3)
    equal(game.ice?.target.site.id, 'stone')
    if (method === 'replace') {
      ok(game.sell('stone'))
      ok(game.build('stone', 'bow'))
    }
    tick(game, 35)
    const tower = game.built.get('stone')!
    equal(tower.frozen > 0, method !== 'replace')
    if (method === 'tap') ok(game.thaw('stone'))
    if (method === 'wait') {
      const shots = tower.volleys
      tick(game, 165)
      equal(tower.volleys, shots)
      ok(tower.frozen)
      tick(game, 20)
    }
    equal(tower.frozen, 0)
    equal(game.thaw('stone'), false)
    equal(game.thaw('anvil'), false)
  }
})

test('boss credit comes from a kill, even if another enemy later breaks through', () => {
  const store = new CampaignStore(() => ({ getItem: () => null, setItem: () => {} }))
  const game = new Battle(
    (event) => {
      if (event.type === 'enemy.death' && event.bossId) store.defeat(event.bossId)
    },
    last,
    progress,
  )
  const leaked = skarg(game, game.field.routeLength - 0.1)
  game.enemies.push(leaked)
  tick(game, 1)
  equal(game.phase, 'lost')
  deepEqual(store.data.sets.bossesDefeated, [])
  const retry = new Battle(
    (event) => {
      if (event.type === 'enemy.death' && event.bossId) store.defeat(event.bossId)
    },
    last,
    progress,
  )
  const boss = skarg(retry)
  retry.hurt(boss, 'magic', 100000)
  retry.hurt(boss, 'magic', 100000)
  retry.lives = 1
  retry.enemies.push({ ...skarg(retry, retry.field.routeLength - 0.1), kind: 'imp' })
  tick(retry, 1)
  equal(retry.phase, 'lost')
  store.finish(retry)
  deepEqual(store.data.sets.bossesDefeated, ['boss_skarg'])
  equal(store.data.campaignStars['stage-06'], undefined)
})

test('ridge order resets on mistakes and discovery windows expire without rewards', () => {
  const game = new Battle(undefined, { ...first, stage: 'stage-04' }, progress)
  const state = new Discoveries()
  for (const key of ['west', 'east', 'middle', 'east', 'west', 'middle'] as const)
    equal(state.tap(game, key, 0), undefined)
  equal(state.tap(game, 'east', 0)?.id, 'egg.s04.seven_beacons')
  for (const key of ['west', 'middle', 'east'] as const) equal(state.tap(game, key, 1), undefined)
  for (const [key, n] of [
    ['recruit', 5],
    ['moon', 4],
    ['ball', 4],
    ['mug', 5],
  ] as const) {
    const stage = key === 'recruit' ? 'stage-04' : key === 'mug' ? 'stage-06' : 'stage-05'
    const run = new Battle(undefined, { ...first, stage }, progress)
    const clues = new Discoveries()
    const gold = run.gold
    clues.tap(run, key, 0)
    for (let i = 1; i < n; i++) equal(clues.tap(run, key, 1 + i * 2500), undefined)
    ok(clues.tap(run, key, 1 + n * 2500))
    for (let i = 1; i <= n; i++) equal(clues.tap(run, key, 20000 + i), undefined)
    equal(run.gold, gold)
  }
})

test('tally counts just this run, both current families and actual killing blows', () => {
  const game = new Battle(undefined, last, progress)
  const clues = new Discoveries()
  for (let i = 0; i < 20; i++) {
    const target = { ...skarg(game), hp: 1, kind: 'imp' } as const
    game.hurt(target, i === 0 ? 'magic' : i % 2 ? 'bow' : 'camp', 20)
    game.hurt(target, 'bow', 20)
  }
  equal(game.patrolKills, 19)
  ok(game.build('stone', 'bow'))
  ok(game.build('anvil', 'camp'))
  equal(clues.tap(game, 'tally', 0), undefined)
  ok(game.sell('anvil'))
  game.hurt(skarg(game), 'bow', 100000)
  equal(clues.tap(game, 'tally', 0), undefined)
  ok(game.build('anvil', 'camp'))
  equal(clues.tap(game, 'tally', 0)?.id, 'egg.s06.tally_board')
  equal(new Battle(undefined, last, progress).patrolKills, 0)
})

test('the hero and incoming wave button leave all discovery squares reachable at deployment', () => {
  for (const { field } of Object.values(frostStages))
    for (const [w, h] of [
      [320, 532],
      [520, 308],
      [390, 763],
      [750, 369],
      [768, 966],
      [1280, 720],
    ] as const) {
      const view = viewport(w, h, 2)
      const hero = view.screen(field.onRoad(field.startFraction * field.routeLength))
      hero.y -= 14 * view.scale
      for (const { screen, key } of landmarks(view, field.theme))
        for (const p of [hero, waveMarker(view, field.sites, markerAvoidance(view, field))]) {
          ok(Math.max(Math.abs(p.x - screen.x), Math.abs(p.y - screen.y)) >= 46, key)
        }
    }
})

test('the ice span has four dry supports and all snow foundations clear the road', () => {
  const f = frostStages['stage-05'].field
  for (const x of [-96, 96])
    for (const y of [-36, 36]) {
      const footing = point(f.bridge!.x + x, f.bridge!.y + y)
      ok(f.stream.every((p) => distance(p, footing) > 72 * p.widthScale + 22))
    }
  for (const { field } of Object.values(frostStages))
    for (const site of field.sites) ok(distance(site, field.nearestRoad(site)) > 74, site.id)
})
