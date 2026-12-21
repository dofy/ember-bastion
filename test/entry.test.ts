import { test } from 'node:test'
import { deepEqual, equal, ok } from 'node:assert/strict'
import { Battle } from '../src/battle/game.ts'
import { fire, impact } from '../src/battle/arsenal.ts'
import { updatePowers } from '../src/battle/abilities.ts'
import { approachProgress, approachSeconds } from '../src/battle/path.ts'
import { foes, type FoeKind } from '../src/battle/roster.ts'
import { first, stages } from '../src/campaign/rules.ts'
import { approachPosition, unitScale } from '../src/art/battle.ts'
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
        const entry = onRoad(0, lane)
        deepEqual(approachPosition(view, entry, 0), view.project(entry))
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
          ok(previous > 0)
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

test('guards, tower, hero, rain and boss clocks all wait for the same line', () => {
  for (const kind of ['boss_skarg', 'boss_grulk', 'shaman'] as const) {
    const game = encounter(kind)
    ok(game.build('willow', 'bow'))
    const tower = game.built.get('willow')!
    game.hero.pos = game.hero.destination = spawn
    ok(game.cast('aid', spawn))
    advance(game, ticks - 1)
    const enemy = game.approaching[0]!.enemy
    ok(distance(enemy.pos, spawn) < 12)
    equal(game.phase, 'running')
    equal(game.nearestGate(spawn, 500), null)
    equal(tower.target, null)
    equal(tower.volleys, 0)
    equal(game.hero.swing, 0)
    ok(game.aid[0]!.guards.every((g) => !g.target))
    equal(enemy.throwIce ?? enemy.roar ?? enemy.hammer, undefined)
    equal(game.ice, null)
    equal(enemy.heal, 1.75)
    ok(game.cast('rain', spawn))
    ok(game.meteors.every((m) => !m.target))
    game.hurt(enemy, 'spell', 99999)
    equal(enemy.hp, enemy.maxHp)
    advance(game, 1)
    equal(game.enemies[0], enemy)
    equal(enemy.progress, 0)
    equal(game.nearestGate(spawn, 12), enemy)
    advance(game, 1)
    equal(tower.target, enemy)
    equal(tower.volleys, 1)
    ok(game.hero.swing > 0)
    // A boss can kill the blocker in this same tick, clearing its target.
    ok(game.aid[0]!.guards.some((g) => g.target === enemy || g.hp <= 0))
    equal(enemy.progress, 0)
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
    advance(game, ticks)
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
    advance(game, ticks + 15)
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
  advance(game, 31)
  equal(game.bonus, 18)
  const gold = game.gold
  ok(game.launch())
  equal(game.gold, gold + 18)
  equal(game.launch(), false)
  const arrivals = []
  for (let tick = 32; tick <= ticks + 46; tick++) {
    equal(game.phase, 'running')
    game.update(step)
    for (const e of game.enemies) {
      if (e.hp <= 0) continue
      arrivals.push([tick, e.kind])
      game.hurt(e, 'spell', 99999)
    }
  }
  deepEqual(arrivals, [[180, 'imp'], [210, 'boss_grulk'], [211, 'wolf'], [226, 'shaman']])
  advance(game, 1)
  equal(game.phase, 'won')
  equal(game.kills, 4)
  equal(game.approaching.length, 0)
})
