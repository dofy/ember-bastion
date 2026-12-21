import { test } from 'node:test'
import { deepEqual, equal, ok } from 'node:assert/strict'
import { Battle, type Enemy } from '../src/battle/game.ts'
import { fire, impact } from '../src/battle/arsenal.ts'
import { updatePowers } from '../src/battle/abilities.ts'
import { entrance, entryProgress, unitScale } from '../src/battle/path.ts'
import { foes, type FoeKind } from '../src/battle/roster.ts'
import { first, stages } from '../src/campaign/rules.ts'
import { marchTicks } from './entry-steps.ts'
import { distance, point, spawn, viewport } from '../src/world.ts'
import { step } from '../src/clock.ts'

const ticks = marchTicks('imp')
function advance(game: Battle, count: number) {
  for (let i = 0; i < count; i++) game.update(step)
}

test('all roads start off canvas and keep the same stride through the combat line and first waypoint', () => {
  for (const { field } of Object.values(stages)) {
    deepEqual(field.onRoad(0), spawn)
    deepEqual(field.nearestRoad(field.onRoad(-100)), spawn)
    for (const lane of [-10, 10]) equal(field.onRoad(entryProgress, lane).x, 74)
  }
  // Independent lower bounds for the weapon, hover elevation, wings, glow and upright sprite at spawn.
  const bounds: Record<FoeKind, [number, number]> = {
    imp: [17, 28], brute: [21, 38], knight: [20, 42], wolf: [27, 37],
    shaman: [31, 46], ogre: [34, 60], gargoyle: [32, 68], wraith: [24, 52],
    beetle: [18, 27], golem: [32, 60], shard: [17, 28], boss_valkorn: [69, 132],
    boss_grulk: [69, 88], boss_skarg: [68, 96], boss_velsara: [73, 122],
  }
  for (const [width, height] of [
    [390, 844], [844, 390], [768, 1024], [1280, 720], [320, 568], [568, 320], [910, 390],
    [320, 2400], [2400, 320], [3840, 2160], [600, 601],
  ] as const) {
    const view = viewport(width, height, 2)
    for (const kind of Object.keys(foes) as FoeKind[]) {
      const game = new Battle()
      game.setView(view)
      game.mission.waves = [{ units: [kind], gap: 1 }]
      ok(game.launch())
      const enemy = game.approaching[0]!
      const start = entrance(view)(kind)
      const inward = () => {
        const p = view.screen(enemy.pos)
        return view.portrait ? height - p.y : p.x
      }
      equal(enemy.progress, start)
      const extent = bounds[kind][view.portrait ? 1 : 0]
      ok(inward() + extent * unitScale(view) * view.scale < 0)
      const stride = foes[kind].speed * step
      const contact = marchTicks(kind, view) + 1
      const end = Math.ceil((15 - start) / stride)
      for (let tick = 1; tick <= end; tick++) {
        const before = inward()
        game.update(step)
        ok(Math.abs(enemy.progress - start - tick * stride) < 1e-8)
        equal(game.enemies.includes(enemy), tick >= contact)
        if (enemy.progress <= entryProgress) ok(Math.abs((inward() - before) / view.scale - stride) < 1e-8)
        // On the bend the lane follows the authored road normal.
        const expected = game.field.onRoad(start + tick * stride, enemy.lane)
        ok(distance(enemy.pos, expected) < 1e-8)
      }
    }
  }
})

test('rotating changes only future spawn positions, never current targets or first-contact protection', () => {
  for (const [w, h, at] of [[768, 1024, 45], [1024, 768, 4]] as const) {
    const game = new Battle()
    const view = viewport(w, h, 2)
    const rotated = viewport(h, w, 2)
    game.setView(view)
    ok(game.launch())
    advance(game, at)
    const first = game.approaching[0]!
    const pos = first.pos
    game.setView(rotated)
    equal(game.approaching[0], first)
    equal(first.pos, pos)
    equal(game.nearestGate(pos, 1), null)
    ok(game.awaitingFirstEnemy)
    advance(game, marchTicks('imp', view) + 1 - at)
    const active = game.enemies.slice()
    const pending = game.approaching.slice()
    game.setView(view)
    deepEqual(game.enemies, active)
    deepEqual(game.approaching, pending)
    equal(game.nearestGate(first.pos, 1), first)
    equal(game.awaitingFirstEnemy, false)
  }
})

function encounter(gap: number, ...units: FoeKind[]) {
  const game = new Battle(undefined, { ...first, stage: 'stage-02' }, {
    campaignStars: { 'stage-01': 3 }, heroXp: 0,
  })
  game.mission.waves = [{ units, gap }]
  ok(game.launch())
  return game
}

test('damage spells cannot consume cooldowns or queue hits before the first target', () => {
  for (const at of [18, 90, ticks + 90]) {
    const game = new Battle()
    ok(game.launch())
    advance(game, at)
    const opening = at < ticks
    const { onRoad } = game.field
    ok(game.cast('move', onRoad(350)))
    ok(game.cast('aid', onRoad(290)))
    equal(game.cast('rain', onRoad(115)), !opening)
    equal(game.cast('slash', onRoad(130)), !opening)
    ok(game.cast('horn', onRoad(130)))
    equal(game.meteors.filter((m) => m.target).length, opening ? 0 : 4)
    if (opening) {
      equal(game.time, 0)
      equal(game.hero.cooldown.rain, 0)
      equal(game.hero.cooldown.slash, 0)
      equal(game.hero.buff, 7)
      equal(game.aid[0]!.time, 12)
      ok(game.approaching.every((enemy) => enemy.hp === enemy.maxHp))
    }
    advance(game, 54)
    const kills = opening ? 0 : at === 90 ? 1 : 2
    equal(game.kills, kills)
    equal(game.gold, 250 + 7 * kills)
    if (opening) {
      equal(game.hero.cooldown.rain + game.hero.cooldown.slash, 0)
      equal(game.meteors.length, 0)
      ok(game.enemies.every((enemy) => enemy.hp === enemy.maxHp))
    }
  }
})

test('guards, tower, hero, rain and boss clocks all wait for the same line', () => {
  for (const kind of ['boss_skarg', 'boss_grulk', 'shaman'] as const) {
    const game = encounter(1, kind)
    ok(game.build('willow', 'bow'))
    const tower = game.built.get('willow')!
    game.hero.pos = game.hero.destination = spawn
    ok(game.cast('aid', spawn))
    advance(game, marchTicks(kind) - 1)
    const enemy = game.approaching[0]!
    const line = game.field.onRoad(entryProgress)
    ok(distance(enemy.pos, line) < 12)
    equal(game.phase, 'running')
    equal(game.nearestGate(spawn, 500), null)
    equal(tower.target, null)
    equal(tower.volleys, 0)
    equal(game.hero.swing, 0)
    ok(game.aid[0]!.guards.every((g) => !g.target))
    equal(enemy.throwIce ?? enemy.roar ?? enemy.hammer, undefined)
    equal(game.ice, null)
    equal(enemy.heal, 1.75)
    equal(game.cast('rain', spawn), false)
    equal(game.meteors.length, 0)
    game.hurt(enemy, 'spell', 99999)
    equal(enemy.hp, enemy.maxHp)
    advance(game, 1)
    equal(game.time, 0)
    equal(game.enemies.length, 0)
    equal(game.aid[0]!.time, 12)
    equal(game.hero.cooldown.aid, 15)
    equal(game.hero.cooldown.rain, 0)
    const crossed = enemy.progress
    ok(crossed >= entryProgress && crossed < entryProgress + foes[kind].speed * step)
    advance(game, 1)
    equal(game.enemies[0], enemy)
    equal(enemy.progress, crossed)
    equal(game.nearestGate(line, 12), enemy)
    equal(tower.target, enemy)
    equal(tower.volleys, 1)
    ok(game.hero.swing > 0)
    // A boss can kill the blocker in this same tick, clearing its target.
    ok(game.aid[0]!.guards.some((g) => g.target === enemy || g.hp <= 0))
    if (kind === 'boss_skarg') equal(enemy.throwIce, 1.3 - step)
    if (kind === 'boss_grulk') equal(enemy.roar, 2.6 - step)
    if (kind === 'shaman') equal(enemy.heal, 1.75 - step)
  }
})

test('chain, splash, lava, slash and meteor hits stop at the line even at point blank range', () => {
  for (const branch of ['a', 'b'] as const) {
    const game = encounter((marchTicks('boss_skarg') - ticks + 15) * step, 'boss_skarg', 'imp')
    game.gold = 500
    ok(game.build('willow', 'mortar'))
    for (const action of ['upgrade', 'upgrade', branch] as const) ok(game.upgrade('willow', action))
    const tower = game.built.get('willow')!
    tower.cool = step * 10.5
    advance(game, marchTicks('boss_skarg') + 10)
    const front = game.enemies[0]!
    const rear = game.approaching[0]!
    ok(distance(rear.pos, front.pos) < 40)
    ok(fire(game, tower, step))
    if (branch === 'a') {
      impact(game, game.shots[0]!)
      game.lava[0]!.tick = 0
    } else equal(game.effects.filter((e) => e.kind === 'bolt').length, 1)
    ok(front.hp < front.maxHp!)
    game.hero.pos = game.hero.destination = point(110, spawn.y)
    const hp = front.hp
    ok(game.cast('slash', spawn))
    ok(front.hp < hp)
    ok(game.cast('rain', spawn))
    for (const meteor of game.meteors) {
      equal(meteor.target, front)
      meteor.remaining = 0
    }
    updatePowers(game, step, new Set())
    ok(front.hp < hp - 280)
    equal(rear.hp, rear.maxHp)
    equal(rear.hit, 0)
    equal(game.kills, 0)
  }
})

test('a nearby roar or heal cannot affect a unit that is still approaching', () => {
  for (const kind of ['boss_grulk', 'shaman'] as const) {
    // The faster brute can overtake the boss. Keep one on each side of the line.
    const game = encounter(kind === 'boss_grulk' ? 0.95 : 0.25, kind, 'brute', 'brute')
    advance(game, marchTicks(kind) + 10)
    const caster = game.enemies.find((e) => e.kind === kind)
    const ally = game.enemies.find((e) => e.kind === 'brute')
    const rear = game.approaching[0]!
    ok(caster && ally)
    ok(distance(caster.pos, rear.pos) < 95)
    const wounded = rear.hp - 20
    rear.hp = ally.hp = wounded
    if (kind === 'boss_grulk') caster.roar = 0
    else caster.heal = 0
    advance(game, 1)
    if (kind === 'boss_grulk') ok(ally.haste)
    else equal(ally.hp, wounded + 18)
    equal(rear.haste, undefined)
    equal(rear.hp, wounded)
  }
})

test('overlapping early waves retain their gaps, payment, order and pending final units', () => {
  const game = new Battle()
  game.mission.waves = [
    { units: ['imp', 'boss_grulk'], gap: 0.5 },
    { units: ['wolf', 'shaman'], gap: 0.25 },
  ]
  ok(game.launch())
  const arrivals = []
  for (let tick = 1; tick <= 324; tick++) {
    equal(game.phase, 'running')
    game.update(step)
    if (tick < 212) {
      equal(game.canLaunch, false)
      equal(game.bonus, 0)
    } else if (tick === 212) {
      equal(game.bonus, 18)
      const gold = game.gold
      ok(game.launch())
      equal(game.gold, gold + 18)
      equal(game.launch(), false)
    }
    for (const e of game.enemies) {
      if (e.hp <= 0) continue
      arrivals.push([tick, e.kind])
      game.hurt(e, 'spell', 99999)
    }
  }
  deepEqual(arrivals, [[62, 'imp'], [212, 'boss_grulk'], [257, 'wolf'], [324, 'shaman']])
  advance(game, 1)
  equal(game.phase, 'won')
  equal(game.kills, 4)
  equal(game.approaching.length, 0)
})

test('automatic waves march from the edge after the countdown, without payment or premature boss skills', () => {
  const game = new Battle()
  game.mission.waves = [
    { units: ['imp'], gap: 1 },
    { units: ['boss_skarg', 'wolf'], gap: 0.5 },
  ]
  advance(game, 60)
  const ready = game.time
  ok(game.launch())
  advance(game, ticks)
  equal(game.time, ready)
  advance(game, 1)
  game.hurt(game.enemies[0]!, 'spell', 99999)
  const gold = game.gold
  for (let i = 0; i < 720; i++) {
    equal(game.phase, 'running')
    equal(game.wave, 1)
    equal(game.approaching.length, 0)
    game.update(step)
  }
  equal(game.wave, 2)
  equal(game.gold, gold)
  const boss = game.approaching[0]!
  for (let i = 1; i <= marchTicks('boss_skarg'); i++) {
    equal(game.nearestGate(boss.pos, 1), null)
    equal(boss.throwIce, undefined)
    equal(boss.hammer, undefined)
    equal(game.ice, null)
    game.update(step)
  }
  deepEqual(game.enemies.map((e) => e.kind), ['wolf', 'boss_skarg'])
  equal(boss.throwIce, 1.3 - step)
  ok(distance(boss.pos, game.field.onRoad(entryProgress, boss.lane)) < 2)
})

test('successive calls preserve each stride and only pay after the last arrival', () => {
  const game = new Battle()
  ok(game.launch())
  const marching = new Map<Enemy, number>()
  const waits = [0, 17, 120, 360, 719]
  let wait = 0
  for (let tick = 0; tick < 120 / step && !game.ended; tick++) {
    if (game.canLaunch) equal(game.approaching.length, 0)
    if (game.canLaunch && wait++ === waits[game.wave - 1]) {
      const gold = game.gold
      const bonus = game.bonus
      ok(game.launch())
      equal(game.gold, gold + bonus)
      equal(game.launch(), false)
      wait = 0
    }
    game.update(step)
    for (const enemy of game.approaching) {
      const previous = marching.get(enemy)
      if (previous !== undefined) ok(Math.abs(enemy.progress - previous - foes[enemy.kind].speed * step) < 1e-8)
      else ok(enemy.pos.x < 0)
      marching.set(enemy, enemy.progress)
    }
    for (const enemy of game.enemies) {
      ok(marching.get(enemy)! >= entryProgress)
      marching.delete(enemy)
      game.hurt(enemy, 'spell', 99999)
    }
  }
  equal(game.phase, 'won')
  equal(marching.size, 0)
  equal(game.kills, game.mission.waves.flatMap((wave) => wave.units).length)
})

test('a late call pays once without jumping to the line or stopping the preceding fight', () => {
  for (const waited of [0, 17, 700, 719]) {
    const game = new Battle()
    game.mission.waves = [
      { units: ['boss_grulk'], gap: 1 },
      { units: ['imp'], gap: 1 },
    ]
    ok(game.launch())
    advance(game, marchTicks('boss_grulk') + 1 + waited)
    const boss = game.enemies[0]!
    const start = boss.progress
    const balance = game.gold + game.bonus
    ok(game.launch())
    const front = game.approaching[0]!
    ok(front.pos.x < 0)
    equal(game.launch(), false)
    equal(game.gold, balance)
    advance(game, ticks)
    equal(game.enemies.includes(front), false)
    advance(game, 1)
    ok(game.enemies.includes(front))
    ok(boss.progress > start)
    equal(game.gold, balance)
  }
})
