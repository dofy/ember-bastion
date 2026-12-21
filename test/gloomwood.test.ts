import { test } from 'node:test'
import { step } from '../src/clock.ts'
import { waitForContact } from './entry-steps.ts'
import { equal, ok, deepEqual } from 'node:assert/strict'
import { Battle, type Enemy } from '../src/battle/game.ts'
import type { Upgrade } from '../src/battle/growth.ts'
import { foes, towerKinds, type TowerKind } from '../src/battle/roster.ts'
import { available, first, stages, storyIds, type Orders } from '../src/campaign/rules.ts'
import { gloomwoodStages } from '../src/campaign/gloomwood.ts'
import { Discoveries, landmarks, markerAvoidance } from '../src/campaign/discoveries.ts'
import { CampaignStore } from '../src/save/campaign.ts'
import { decode, fresh } from '../src/save/schema.ts'
import { balance } from '../src/campaign/talents.ts'
import { distance, point, viewport, waveMarker } from '../src/world.ts'
import { purchases } from './gloomwood-plans.ts'

const weald = ['stage-07', 'stage-08', 'stage-09'] as const
const progress = {
  campaignStars: Object.fromEntries(storyIds.slice(0, 9).map((id) => [id, 3])),
  heroXp: 80,
}

function defend(order: Orders & { stage: (typeof weald)[number] }, build = true) {
  const plan = purchases(order.stage, order.mode)
  let bossWaves = 0,
    kills = 0
  const game = new Battle(
    (event) => {
      if (event.type === 'wave.start' && event.isBoss) bossWaves++
      if (event.type === 'enemy.death' && event.bossId === 'boss_velsara') kills++
    },
    order,
    progress,
  )
  for (let i = 0; i < 22000 && !game.ended; i++) {
    const tick = Math.round(game.time / step)
    if (i === 0 || (tick > 0 && tick % 180 === 0)) {
      if (build && order.difficulty === 'veteran') {
        const target = game.enemies.find((e) => e.kind === 'boss_velsara') ?? game.enemies[0]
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
  const boss = build && order.stage === 'stage-09' && order.mode === 'campaign'
  equal(kills, boss ? 1 : 0)
  if (build) equal(bossWaves, kills)
  return game
}

const choices = {
  'stage-07': { heroic: ['bow', 'camp', 'magic'], iron: ['bow', 'magic'] },
  'stage-08': { heroic: ['camp', 'magic', 'mortar'], iron: ['magic', 'mortar'] },
  'stage-09': { heroic: ['bow', 'camp', 'magic'], iron: ['bow', 'magic'] },
}

for (const stage of weald) {
  test(stage + ' campaign is reachable, losable, and winnable on each difficulty', () => {
    equal(available({ ...first, stage }, { campaignStars: {}, heroXp: 80 }), false)
    equal(defend({ ...first, stage }, false).phase, 'lost')
    for (const difficulty of ['casual', 'normal', 'veteran'] as const) {
      const game = defend({ ...first, stage, difficulty })
      equal(game.phase, 'won', `${stage} ${difficulty} lives=${game.lives} wave=${game.wave}`)
      equal(game.wave, gloomwoodStages[stage].campaign.length)
      equal(game.hero.level, gloomwoodStages[stage].levelCap)
      if (difficulty === 'normal') equal(game.lives, 20, `${stage} normal lives`)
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
      equal(retry.phase, 'won', `${stage} ${mode} failed`)
      equal(retry.wave, mode === 'heroic' ? 1 : 4)
    })
}

test('ch3 discovery state machine handles ordered sequence, marsh set, and tap counts cleanly', () => {
  // stage-07 ordered sequence resets on wrong order
  const g7 = new Battle(undefined, { ...first, stage: 'stage-07' }, progress)
  const d7 = new Discoveries()
  for (const key of ['m1', 'm3', 'm2', 'm4', 'm1', 'm2', 'm3'] as const)
    equal(d7.tap(g7, key, 0), undefined)
  equal(d7.tap(g7, 'm4', 0)?.id, 'egg.s07.glow_chime')
  for (const key of ['m1', 'm2', 'm3', 'm4'] as const) equal(d7.tap(g7, key, 10), undefined)

  // stage-08 3-point marsh lights (any order, all 3 required)
  const g8 = new Battle(undefined, { ...first, stage: 'stage-08' }, progress)
  const d8 = new Discoveries()
  equal(d8.tap(g8, 'wisp2', 0), undefined)
  equal(d8.tap(g8, 'wisp2', 100), undefined)
  equal(d8.tap(g8, 'wisp1', 200), undefined)
  equal(d8.tap(g8, 'wisp3', 300)?.id, 'egg.s08.marsh_lights')
  equal(d8.tap(g8, 'wisp1', 400), undefined)

  // Tap-count discoveries expire on >2500ms gaps and give zero gold
  for (const [stage, key, n, id] of [
    ['stage-07', 'cloak', 5, 'egg.s07.cloak_rock'],
    ['stage-08', 'spider', 4, 'egg.s08.tiny_spider'],
    ['stage-09', 'mirror', 5, 'egg.s09.mirror_basin'],
    ['stage-09', 'basket', 5, 'egg.s09.elven_bread'],
  ] as const) {
    const run = new Battle(undefined, { ...first, stage }, progress)
    const state = new Discoveries()
    const gold = run.gold
    state.tap(run, key, 0)
    for (let i = 1; i < n; i++) equal(state.tap(run, key, 1 + i * 2501), undefined)
    // Now valid consecutive chain
    const t0 = 50000
    for (let i = 0; i < n - 1; i++) equal(state.tap(run, key, t0 + i * 500), undefined)
    equal(state.tap(run, key, t0 + (n - 1) * 500)?.id, id)
    equal(run.gold, gold)
  }
})

test('all 9 stages have 65 globally unique tower site IDs, dry bridge supports, and clear road margins', () => {
  const seen = new Set<string>()
  let count = 0
  for (const id of storyIds.slice(0, 9)) {
    const f = stages[id]!.field
    for (const site of f.sites) {
      equal(seen.has(site.id), false, `duplicate site id: ${site.id}`)
      seen.add(site.id)
      count++
      if (id >= 'stage-04') ok(distance(site, f.nearestRoad(site)) > 74, `${id}/${site.id} too close to road`)
    }
  }
  equal(count, 65)

  const f = gloomwoodStages['stage-08'].field
  ok(f.bridge)
  for (const x of [-96, 96])
    for (const y of [-36, 36]) {
      const footing = point(f.bridge!.x + x, f.bridge!.y + y)
      ok(f.stream.every((p) => distance(p, footing) > 72 * p.widthScale + 22), `footing ${x},${y} wet`)
    }
})

test('hero and incoming wave button leave all Ch3 discovery squares reachable at deployment', () => {
  for (const { field } of Object.values(gloomwoodStages))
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
          ok(Math.max(Math.abs(p.x - screen.x), Math.abs(p.y - screen.y)) >= 46, `${field.theme}@${w}x${h} ${key}`)
        }
    }
})

test('Save v2 18-star Ch2 save upgrades seamlessly to Ch3, 27 stars, Lv.10 (90 XP) and ach.prog.upgrades_25', async () => {
  const ch2 = fresh()
  for (const id of storyIds.slice(0, 6)) ch2.campaignStars[id] = 3
  ch2.heroXp = 80
  const raw = JSON.parse(JSON.stringify(ch2))
  const decoded = decode(raw)
  equal(balance(decoded).total, 18)
  equal(available({ ...first, stage: 'stage-07' }, decoded), true)
  equal(available({ ...first, stage: 'stage-08' }, decoded), false)

  const mem = new Map<string, string>()
  const store = new CampaignStore(() => ({
    getItem: (k) => mem.get(k) ?? null,
    setItem: (k, v) => {
      mem.set(k, v)
    },
  }))
  store.data = decoded
  for (const id of weald) {
    const game = defend({ ...first, stage: id, difficulty: 'normal' })
    store.finish(game)
  }
  equal(balance(store.data).total, 27)
  equal(store.data.heroXp, 90)
  ok(store.data.unlocked['ach.prog.hero_max'])

  // Spend >= 25 stars across talent tracks
  for (const track of ['bow', 'camp', 'magic', 'mortar'] as const) {
    for (let r = 0; r < 3; r++) {
      equal(await store.changeTalents(track, store.data.talentRevision), 'ok')
    }
  }
  // 4 tracks * 6 = 24 stars spent -> still locked
  equal(store.data.unlocked['ach.prog.upgrades_25'], undefined)
  equal(await store.changeTalents('rain', store.data.talentRevision), 'ok') // +1 -> 25 spent
  ok(store.data.unlocked['ach.prog.upgrades_25'])
  equal(store.data.progress['ach.prog.upgrades_25'], 25)
})

test('stage-09 boss_velsara defeat persists without stage clear when escort leaks', () => {
  const store = new CampaignStore(() => ({ getItem: () => null, setItem: () => {} }))
  const game = new Battle(
    (event) => {
      if (event.type === 'enemy.death' && event.bossId) store.defeat(event.bossId)
    },
    { ...first, stage: 'stage-09' },
    progress,
  )
  const boss: Enemy = {
    id: 500,
    kind: 'boss_velsara',
    hp: Math.floor(foes.boss_velsara.hp * 0.4),
    maxHp: foes.boss_velsara.hp,
    progress: 320,
    pos: game.field.onRoad(320),
    lane: 0,
    attack: 0,
    heal: 0,
    hit: 0,
  }
  game.enemies = [boss]
  game.phase = 'running'
  game.update(step) // triggers 2 escort gargoyles
  game.hurt(boss, 'magic', 99999)
  deepEqual(store.data.sets.bossesDefeated, ['boss_velsara'])
  game.lives = 1
  for (const escort of game.enemies) escort.progress = game.field.routeLength - 0.1
  game.update(step)
  equal(game.phase, 'lost')
  store.finish(game)
  deepEqual(store.data.sets.bossesDefeated, ['boss_velsara'])
  equal(store.data.campaignStars['stage-09'], undefined)
})
