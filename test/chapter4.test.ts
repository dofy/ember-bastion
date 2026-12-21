import { test } from 'node:test'
import { deepEqual, equal, ok, throws } from 'node:assert/strict'
import { bookProgress } from '../src/achievements/engine.ts'
import { chartPalette, resolveChartTheme } from '../src/art/chart.ts'
import { fire } from '../src/battle/arsenal.ts'
import type { BattleEvent } from '../src/battle/events.ts'
import { Battle, type Enemy } from '../src/battle/game.ts'
import { forms } from '../src/battle/growth.ts'
import { entryProgress, unitHoverOffset } from '../src/battle/path.ts'
import { foes, isBoss, towerKinds, type FoeKind } from '../src/battle/roster.ts'
import { chapters, first, prepare, stages, storyIds } from '../src/campaign/rules.ts'
import { step } from '../src/clock.ts'
import { CampaignStore } from '../src/save/campaign.ts'
import { point } from '../src/world.ts'

function advance(game: Battle, ticks: number) {
  for (let i = 0; i < ticks; i++) game.update(step)
}

function place(game: Battle, enemy: Enemy, progress: number) {
  enemy.progress = progress
  enemy.pos = game.field.onRoad(progress, enemy.lane)
}

function encounter(kind: FoeKind, anotherWave = false) {
  const events: BattleEvent[] = []
  const storage = new Map<string, string>()
  const open = () => ({
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => { storage.set(k, v) },
  })
  const store = new CampaignStore(open)
  const game: Battle = new Battle((event) => {
    events.push(event)
    store.observe(game, event)
  }, { ...first, difficulty: 'veteran' })
  const wave = { gap: 1, units: [kind] }
  game.mission.waves = anotherWave ? [wave, { gap: 1, units: ['imp'] }] : [wave]
  ok(game.launch())
  const enemy = game.approaching[0]!
  game.hurt(enemy, 'spell', 99999, 0, 'rain')
  equal(enemy.hp, enemy.maxHp)
  game.update(step)
  equal(game.time, 0)
  equal(game.ashfalls.length, 0)
  place(game, enemy, 240)
  game.update(step)
  equal(game.enemies[0], enemy)
  return { game, enemy, events, store, reload: () => new CampaignStore(open).data }
}

test('obsidian is a chart theme, not a playable chapter; tower limits default to four across all existing modes', () => {
  equal(resolveChartTheme(3), 'obsidian')
  equal(resolveChartTheme('obsidian'), 'obsidian')
  equal(new Set(Object.values(chartPalette).map((p) => p.paper[0])).size, 4)
  deepEqual(chartPalette.obsidian.landmarks, ['焦岩前哨', '熔炉关隘', '余烬王座'])
  equal(chapters.length, 3)
  deepEqual(chapters.flatMap((c) => c.stages), storyIds.slice(0, 9))
  deepEqual(Object.keys(stages), storyIds.slice(0, 9))
  const progress = { heroXp: 90, campaignStars: Object.fromEntries(storyIds.map((id) => [id, 3])) }
  for (const stage of storyIds.slice(0, 9))
    for (const mode of ['campaign', 'heroic', 'iron'] as const) {
      const mission = prepare({ ...first, stage, mode }, progress)
      equal(mission.maxTowerLevel, 4)
      for (const wave of mission.waves)
        ok(wave.units.every((k) => !['beetle', 'golem', 'shard', 'boss_valkorn'].includes(k)))
    }
  for (const stage of storyIds.slice(9)) throws(() => prepare({ ...first, stage }, progress), /unavailable/)
})

test('isolated stage-12 heroic permits all four towers through Lv3 only, independently of Lv10 Kaelen', () => {
  const base = stages['stage-09']!
  stages['stage-12'] = {
    ...base, levelCap: 10,
    heroic: { ...base.heroic, gold: 4000, towers: towerKinds, maxTowerLevel: 3 },
  }
  try {
    const order = { ...first, stage: 'stage-12' } as const
    const progress = { heroXp: 90, campaignStars: { 'stage-11': 1, 'stage-12': 3 } }
    for (const mode of ['campaign', 'iron'] as const) equal(prepare({ ...order, mode }, progress).maxTowerLevel, 4)
    const events: BattleEvent[] = []
    const game = new Battle((e) => events.push(e), { ...order, mode: 'heroic' }, progress)
    equal(game.mission.maxTowerLevel, 3)
    equal(game.hero.level, 10)
    for (const [index, kind] of towerKinds.entries()) {
      const { id } = game.field.sites[index]!
      ok(game.build(id, kind) && game.upgrade(id) && game.upgrade(id))
      const tower = game.built.get(id)!
      const before = [game.gold, tower.spent, events.length]
      for (const action of ['upgrade', 'a', 'b'] as const) {
        equal(game.upgradeOffer(tower, action), undefined)
        equal(game.upgrade(id, action), false)
      }
      deepEqual([game.gold, tower.spent, events.length], before)
      equal(tower.form, forms[kind][2])
      if (kind === 'camp') ok(game.moveRally(id, tower.rally))
      ok(game.sell(id))
    }
  } finally {
    delete stages['stage-12']
  }
})

test('only the ten regular foes, four bosses and twenty forms count once, never a shard', () => {
  const forms = ['archer', 'barracks', 'mage', 'artillery'].flatMap((name) =>
    ['1', '2', '3', '4a', '4b'].map((tier) => name + '_' + tier))
  const all = [...Object.keys(foes), ...forms]
  equal(bookProgress(['shard', 'shard', 'unknown']), 0)
  equal(bookProgress([...all, ...all]), 34)
  for (const id of ['golem', 'beetle', 'boss_valkorn', 'archer_4b']) {
    const missing = all.filter((k) => k !== id)
    equal(bookProgress(missing), 33)
    equal(bookProgress(missing, all), 33)
  }
  for (const kind of ['beetle', 'golem', 'shard', 'boss_valkorn'] as const) {
    equal(foes[kind].flying, false)
    equal(unitHoverOffset(kind), 0)
    equal(isBoss(kind), kind === 'boss_valkorn')
  }
})

test('beetle eruption damages nearby live allies once, including militia; dead allies keep their timers', () => {
  const { game, enemy, events } = encounter('beetle')
  const { x, y } = enemy.pos
  ok(game.build('ford', 'camp'))
  const guards = game.built.get('ford')!.guards
  Object.assign(guards[0]!, { pos: point(x + 58, y), hp: 1, target: enemy })
  Object.assign(guards[1]!, { pos: point(x + 59, y) })
  Object.assign(guards[2]!, { pos: enemy.pos, hp: 0, respawn: 1.5 })
  ok(game.cast('aid', enemy.pos))
  const militia = game.aid[0]!.guards[0]!
  game.hero.pos = enemy.pos
  game.hurt(enemy, 'spell', 1000, 0, 'aid')
  game.hurt(enemy, 'hero', 1000)
  equal(game.kills, 1)
  equal(game.effects.filter((e) => e.kind === 'eruption').length, 1)
  equal(guards[0]!.target, null)
  equal(guards[0]!.respawn, 6)
  equal(guards[1]!.hp, guards[1]!.maxHp)
  equal(guards[2]!.respawn, 1.5)
  equal(militia.hp, militia.maxHp - 54)
  equal(game.hero.hp, game.hero.maxHp - 54)
  equal(events.find((e) => e.type === 'enemy.death')?.spellId, 'aid')
  const next = encounter('beetle')
  Object.assign(next.game.hero, { pos: next.enemy.pos, hp: 0, revive: 3 })
  next.game.hurt(next.enemy, 'bow', 1000)
  equal(next.game.hero.revive, 3)
})

test('leaks cannot erupt, split, reward, or record a boss', () => {
  for (const kind of ['beetle', 'golem', 'shard', 'boss_valkorn'] as const) {
    const { game, enemy, events, store } = encounter(kind)
    const gold = game.gold
    place(game, enemy, game.field.routeLength - 0.1)
    game.update(step)
    game.hurt(enemy, 'spell', 99999, 0, 'rain')
    equal(game.gold, gold)
    equal(game.kills, 0)
    equal(game.enemies.length, 0)
    equal(game.phase, kind === 'boss_valkorn' ? 'lost' : 'won')
    equal(game.effects.some((e) => e.kind === 'eruption' || e.kind === 'shatter'), false)
    deepEqual(store.data.sets.bossesDefeated, [])
    deepEqual(events.filter((e) => e.type === 'enemy.leak'), [
      { type: 'enemy.leak', enemyId: enemy.id, loss: foes[kind].loss },
    ])
  }
})

test('shard pair clamps at both ends, scales independently and gates victory through the last death', () => {
  for (const atGate of [false, true]) {
    const { game, enemy, events, store } = encounter('golem')
    const gold = game.gold
    const max = game.field.routeLength - 40
    place(game, enemy, atGate ? game.field.routeLength - 1 : entryProgress)
    game.hurt(enemy, 'spell', 1000, 0, 'rain')
    game.hurt(enemy, 'spell', 1000, 0, 'rain')
    equal(game.enemies.length, 1)
    game.update(step)
    equal(game.phase, 'running')
    equal(game.enemies.length, 2)
    equal(new Set([enemy.id, ...game.enemies.map((e) => e.id)]).size, 3)
    equal(new Set(game.enemies.map((e) => e.lane)).size, 2)
    for (const e of game.enemies) {
      equal(e.kind, 'shard')
      equal(e.hp, Math.round(foes.shard.hp * 1.22))
      equal(e.hp, e.maxHp)
      ok(e.progress >= entryProgress && e.progress <= max)
      deepEqual(e.pos, game.field.onRoad(e.progress, e.lane))
    }
    equal(game.enemies[0]!.progress, atGate ? max : entryProgress)
    game.hurt(game.enemies[0]!, 'spell', 999, 0, 'aid')
    game.update(step)
    equal(game.phase, 'running')
    game.hurt(game.enemies[0]!, 'bow', 999)
    game.update(step)
    equal(game.phase, 'won')
    equal(game.kills, 3)
    ok(foes.shard.gold >= 2 && foes.shard.gold <= 3)
    equal(foes.shard.loss, 1)
    equal(game.gold, gold + foes.golem.gold + 2 * foes.shard.gold)
    deepEqual(events.filter((e) => e.type === 'enemy.death').map((e) => e.spellId), ['rain', 'aid', undefined])
    equal(store.data.progress['ach.combat.kill_1000'], 3)
    equal(store.data.progress['ach.combat.militia_100'], 1)
    equal(store.data.progress['ach.combat.anti_air_50'], undefined)
  }
})

test('rain, mortar and spin cannot hit new shards in the same tick or alter the wave clock', () => {
  for (const source of ['rain', 'mortar', 'spin'] as const) {
    const { game, enemy } = encounter('golem', true)
    enemy.hp = 1
    equal(game.untilWave, 12)
    if (source === 'rain') {
      ok(game.cast('rain', enemy.pos))
      for (const m of game.meteors) m.remaining = step
    } else if (source === 'mortar') {
      const form = forms.mortar[2]!
      game.shots.push({
        target: enemy, to: enemy.pos, from: enemy.pos, age: 0, duration: step, kind: 'mortar', form, damage: 999,
      })
    } else {
      game.gold = 999
      ok(game.build('ford', 'camp') && game.upgrade('ford') && game.upgrade('ford') && game.upgrade('ford', 'b'))
      const tower = game.built.get('ford')!
      tower.rally = enemy.pos
      for (const g of tower.guards) g.pos = enemy.pos
    }
    game.update(step)
    equal(game.kills, 1)
    equal(game.enemies.length, 2)
    ok(game.enemies.every((e) => e.kind === 'shard' && e.hp === e.maxHp && !e.hit))
    deepEqual(game.mission.waves[0]!.units, ['golem'])
    equal(game.untilWave, 12 - step)
    ok(game.launch())
    equal(game.wave, 2)
    equal(game.approaching[0]!.id, 4)
  }
})

test('shards from a slash outside update can leak separately without rewards or recursive splits', () => {
  const { game, enemy, events } = encounter('golem')
  place(game, enemy, game.field.routeLength - 1)
  game.hero.pos = game.hero.destination = point(enemy.pos.x - 33, enemy.pos.y)
  enemy.hp = 1
  ok(game.cast('slash', enemy.pos))
  equal(game.kills, 1)
  const gold = game.gold
  game.hero.hurt(1000)
  advance(game, 40)
  equal(game.phase, 'won')
  equal(game.gold, gold)
  equal(game.lives, 18)
  deepEqual(events.filter((e) => e.type === 'enemy.leak').map((e) => e.enemyId), [2, 3])
  equal(events.at(-1)!.type, 'battle.win')
})

test('Valkorn locks the densest living squad, leaving the posted point and tower stats intact', () => {
  const { game, enemy } = encounter('boss_valkorn')
  const stats = structuredClone(forms)
  ok(game.build('ford', 'camp'))
  const tower = game.built.get('ford')!
  const post = tower.rally
  for (const g of tower.guards) g.pos = post
  enemy.ash = step
  game.update(step)
  const fall = game.ashfalls[0]!
  deepEqual(fall.pos, tower.guards[0]!.pos)
  equal(fall.age, 0)
  advance(game, 89)
  equal(fall.hits, 0)
  ok(tower.guards.every((g) => g.hp === g.maxHp))
  game.update(step)
  equal(fall.hits, 1)
  ok(tower.guards.every((g) => g.hp <= 0 && g.respawn === 6))
  advance(game, 180)
  equal(fall.hits, 7)
  equal(game.ashfalls.length, 0)
  ok(tower.guards.every((g) => Math.abs(g.respawn - 3) < 1e-8))
  equal(game.built.get('ford'), tower)
  deepEqual(forms, stats)
})

test('the impact hits a stationary hero at radius 64 but misses one step beyond', () => {
  for (const offset of [64, 65]) {
    const { game, enemy } = encounter('boss_valkorn')
    enemy.ash = step
    game.update(step)
    const h = game.hero
    h.pos = h.destination = point(h.pos.x - offset, h.pos.y)
    advance(game, 89)
    equal(h.hp, h.maxHp)
    game.update(step)
    equal(h.hp, h.maxHp - (offset === 64 ? 104 : 0))
  }
})

test('hero can dodge a locked impact, re-enter scorch, and revive without repeated damage resets', () => {
  const { game, enemy } = encounter('boss_valkorn')
  const h = game.hero
  enemy.ash = step
  game.update(step)
  const pos = { ...h.pos }
  ok(game.cast('move', game.field.onRoad(game.field.routeLength * 0.9)))
  advance(game, 90)
  deepEqual(game.ashfalls[0]!.pos, pos)
  equal(h.hp, h.maxHp)
  h.pos = h.destination = pos
  advance(game, 30)
  equal(h.hp, h.maxHp - 11)
  h.hp = 1
  advance(game, 30)
  equal(h.hp, 0)
  advance(game, 120)
  ok(Math.abs(h.revive - 8) < 1e-8)
  equal(game.ashfalls.length, 0)
})

test('Valkorn can fall back to a tower or skip a strike; mage beam cannot rewind him', () => {
  const { game, enemy } = encounter('boss_valkorn')
  game.hero.hurt(1000)
  enemy.ash = step
  game.update(step)
  equal(game.ashfalls.length, 0)
  game.gold = 999
  ok(game.build('ford', 'magic') && game.upgrade('ford') && game.upgrade('ford') && game.upgrade('ford', 'a'))
  const tower = game.built.get('ford')!
  enemy.pos = point(tower.site.x + 1, tower.site.y)
  const before = enemy.progress
  tower.volleys = 2
  ok(fire(game, tower, step))
  equal(enemy.progress, before)
  ok(enemy.hp < enemy.maxHp!)
  enemy.ash = step
  game.update(step)
  deepEqual(game.ashfalls[0]!.pos, point(tower.site.x, tower.site.y))
  advance(game, 90)
  equal(game.built.get('ford'), tower)
  equal(tower.form, forms.magic[3])
})

test('Valkorn defeat persists immediately, even on a later loss; no premature clear or stars', () => {
  const { game, enemy, events, reload } = encounter('boss_valkorn', true)
  equal(foes.boss_valkorn.loss, 20)
  game.hurt(enemy, 'spell', 99999, 0, 'rain')
  deepEqual(reload().sets.bossesDefeated, ['boss_valkorn'])
  equal(events.find((e) => e.type === 'enemy.death')?.bossId, 'boss_valkorn')
  equal(game.phase, 'running')
  ok(game.launch())
  game.lives = 1
  place(game, game.approaching[0]!, game.field.routeLength - 0.1)
  game.update(step)
  equal(game.phase, 'lost')
  const save = reload()
  deepEqual(save.sets.bossesDefeated, ['boss_valkorn'])
  deepEqual(save.campaignStars, {})
  deepEqual(save.clears, {})
  equal(save.unlocked['ach.prog.campaign_clear'], undefined)
  equal(events.some((e) => e.type === 'battle.win'), false)
})
