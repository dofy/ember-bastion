import { test } from 'node:test'
import { deepEqual, equal, ok } from 'node:assert/strict'
import { Battle, type Enemy } from '../src/battle/game.ts'
import { fire, impact } from '../src/battle/arsenal.ts'
import { updatePowers } from '../src/battle/abilities.ts'
import { approachProgress, approachSeconds, entryProgress } from '../src/battle/path.ts'
import { foes, type FoeKind } from '../src/battle/roster.ts'
import { first, stages } from '../src/campaign/rules.ts'
import { approachPosition, combatView, unitScale } from '../src/art/battle.ts'
import { distance, point, spawn, viewport } from '../src/world.ts'
import { step } from '../src/clock.ts'

const ticks = approachSeconds / step
function advance(game: Battle, count: number) {
  for (let i = 0; i < count; i++) game.update(step)
}

test('all roads reserve the whole boss beyond both edges, joining the same lane in either projection', () => {
  const views = [
    [390, 844], [844, 390], [768, 1024], [1280, 720], [320, 568], [568, 320],
    [320, 2400], [2400, 320], [3840, 2160], [600, 601],
  ] as const
  for (const { field } of Object.values(stages)) {
    const { onRoad, nearestRoad } = field
    deepEqual(onRoad(0), spawn)
    deepEqual(nearestRoad(onRoad(-100)), spawn)
    for (const lane of [-10, 10]) {
      for (const [width, height] of views) {
        const view = viewport(width, height, 2)
        const entry = onRoad(entryProgress, lane)
        const projection = combatView(view)
        deepEqual(projection.screen(spawn), view.screen(spawn))
        for (const pos of [entry, onRoad(-10, lane), spawn, onRoad(20)]) {
          ok(distance(projection.world(projection.screen(pos)), pos) < 1e-8)
        }
        for (const { speed } of Object.values(foes)) {
          let previous = -Infinity
          for (let i = 0; i <= ticks; i++) {
            const remaining = (ticks - i) * step
            const pos = onRoad(approachProgress(remaining, speed), lane)
            const projected = approachPosition(view, pos, remaining)
            const inward = view.portrait
              ? view.height - view.top - projected.y * view.scale
              : view.left + projected.x * view.scale
            if (i <= 18) {
              ok(pos.x < -80)
              ok(inward + 120 * unitScale(view) * view.scale <= -80)
            }
            ok(inward > previous)
            previous = inward
          }
          ok(previous > 12 && previous < 24)
          const line = projection.screen(entry)
          const active = view.portrait ? view.height - line.y : line.x
          ok(active > 12 && active < 24)
        }
      }
    }
  }
})

function encounter(...units: FoeKind[]) {
  const game = new Battle(undefined, { ...first, stage: 'stage-02' }, {
    campaignStars: { 'stage-01': 3 }, heroXp: 0,
  })
  game.mission.waves = [{ units, gap: 0.25 }]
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
      ok(game.approaching.every(({ enemy }) => enemy.hp === enemy.maxHp))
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
    const game = encounter(kind)
    ok(game.build('willow', 'bow'))
    const tower = game.built.get('willow')!
    game.hero.pos = game.hero.destination = spawn
    ok(game.cast('aid', spawn))
    advance(game, ticks - 1)
    const enemy = game.approaching[0]!.enemy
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
    advance(game, 1)
    equal(game.enemies[0], enemy)
    equal(enemy.progress, entryProgress)
    equal(game.nearestGate(line, 12), enemy)
    equal(tower.target, enemy)
    equal(tower.volleys, 1)
    ok(game.hero.swing > 0)
    // A boss can kill the blocker in this same tick, clearing its target.
    ok(game.aid[0]!.guards.some((g) => g.target === enemy || g.hp <= 0))
    equal(enemy.progress, entryProgress)
    if (kind === 'boss_skarg') equal(enemy.throwIce, 1.3 - step)
    if (kind === 'boss_grulk') equal(enemy.roar, 2.6 - step)
    if (kind === 'shaman') equal(enemy.heal, 1.75 - step)
  }
})

test('chain, splash, lava, slash and meteor hits stop at the line even at point blank range', () => {
  for (const branch of ['a', 'b'] as const) {
    const game = encounter('boss_skarg', 'imp')
    game.gold = 500
    ok(game.build('willow', 'mortar'))
    for (const action of ['upgrade', 'upgrade', branch] as const) ok(game.upgrade('willow', action))
    const tower = game.built.get('willow')!
    tower.cool = step * 10.5
    advance(game, ticks + 10)
    const front = game.enemies[0]!
    const rear = game.approaching[0]!.enemy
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
    const game = encounter(kind, 'brute', 'brute')
    advance(game, ticks + 16)
    const [caster, ally] = game.enemies
    const rear = game.approaching[0]!.enemy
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
  for (let tick = 1; tick <= ticks * 2 + 47; tick++) {
    equal(game.phase, 'running')
    game.update(step)
    if (tick < ticks + 31) {
      equal(game.canLaunch, false)
      equal(game.bonus, 0)
    } else if (tick === ticks + 31) {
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
  deepEqual(arrivals, [[43, 'imp'], [73, 'boss_grulk'], [116, 'wolf'], [131, 'shaman']])
  advance(game, 1)
  equal(game.phase, 'won')
  equal(game.kills, 4)
  equal(game.approaching.length, 0)
})

test('waiting for an automatic wave holds the same boss outside combat without earning a bonus', () => {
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
  const [front] = game.approaching
  ok(front && front.enemy.progress < entryProgress)
  const pos = front.enemy.pos
  ok(pos.x < -80)
  for (let i = 0; i < 720; i++) {
    equal(game.phase, 'running')
    equal(game.wave, 1)
    equal(game.approaching[0]!.enemy, front.enemy)
    if (i < 720 - ticks) ok(distance(front.enemy.pos, pos) < 1e-8)
    if (i === 719) {
      const rear = game.approaching[1]!
      ok(rear.enemy.progress < front.enemy.progress)
      ok(distance(front.enemy.pos, game.field.onRoad(entryProgress, front.enemy.lane)) < 2)
    }
    equal(game.nearestGate(front.enemy.pos, 100), null)
    equal(front.enemy.throwIce, undefined)
    equal(front.enemy.hammer, undefined)
    equal(game.ice, null)
    game.update(step)
  }
  equal(game.wave, 2)
  equal(game.gold, gold)
  equal(game.enemies[0], front.enemy)
  equal(front.enemy.throwIce, 1.3 - step)
  ok(distance(front.enemy.pos, game.field.onRoad(entryProgress, front.enemy.lane)) < 2)
})

test('successive calls never skip a step of the next formation or create a new enemy at the line', () => {
  const game = new Battle()
  ok(game.launch())
  const marching = new Map<Enemy, number>()
  const waits = [0, 17, 120, 360, 719]
  let wait = 0
  for (let tick = 0; tick < 120 / step && !game.ended; tick++) {
    if (game.canLaunch && wait++ === waits[game.wave - 1]) {
      const gold = game.gold
      const bonus = game.bonus
      ok(game.launch())
      equal(game.gold, gold + bonus)
      wait = 0
    }
    game.update(step)
    for (const { enemy, remaining } of game.approaching) {
      const previous = marching.get(enemy) ?? approachSeconds
      ok(remaining > 0 && remaining <= previous + 1e-9)
      ok(previous - remaining <= step + 1e-9)
      marching.set(enemy, remaining)
    }
    for (const enemy of game.enemies) {
      ok(marching.get(enemy)! <= step + 1e-9)
      marching.delete(enemy)
      game.hurt(enemy, 'spell', 99999)
    }
  }
  equal(game.phase, 'won')
  equal(marching.size, 0)
  equal(game.kills, game.mission.waves.flatMap((wave) => wave.units).length)
})

test('a late call pays once without rewinding the incoming wave or stopping the preceding fight', () => {
  for (const waited of [0, 17, 700, 719]) {
    const game = new Battle()
    game.mission.waves = [
      { units: ['boss_grulk'], gap: 1 },
      { units: ['imp'], gap: 1 },
    ]
    ok(game.launch())
    advance(game, ticks + 1 + waited)
    const front = game.approaching[0]!.enemy
    const boss = game.enemies[0]!
    const start = boss.progress
    const pos = front.pos
    const balance = game.gold + game.bonus
    ok(game.launch())
    equal(game.launch(), false)
    equal(game.gold, balance)
    deepEqual(front.pos, pos)
    const delay = Math.min(ticks + 1, 720 - waited)
    advance(game, delay - 1)
    equal(game.enemies.includes(front), false)
    advance(game, 1)
    ok(game.enemies.includes(front))
    ok(boss.progress > start)
    equal(game.gold, balance)
  }
})
