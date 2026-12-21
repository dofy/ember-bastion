import { marchTicks } from './entry-steps.ts'
import { test } from 'node:test'
import { deepEqual, equal, ok } from 'node:assert/strict'
import { Battle, attackDamage, type Enemy } from '../src/battle/game.ts'
import { foes, towers, waves, type FoeKind, type TowerKind } from '../src/battle/roster.ts'
import { onRoad, routeLength, nearestRoad } from '../src/battle/path.ts'
import { sites, siteAt, distance, gate, spawn, viewport, type Site } from '../src/world.ts'
import { step } from '../src/clock.ts'

function advance(b: Battle, seconds: number) {
  for (let t = 0; t < Math.round(seconds / step); t++) b.update(step)
}

function enemy(kind: FoeKind, progress: number, id = 1): Enemy {
  return { id, kind, progress, lane: 0, attack: 0, heal: 1, hp: foes[kind].hp, pos: onRoad(progress), hit: 0 }
}

test('one payment per site, 70% sale, no credit or double refund', () => {
  const b = new Battle()
  ok(b.build('ford', 'bow'))
  equal(b.gold, 180)
  equal(b.build('ford', 'magic'), false)
  ok(b.sell('ford'))
  equal(b.gold, 229)
  equal(b.sell('ford'), false)
  ok(b.build('pine', 'mortar'))
  equal(b.build('antler', 'mortar'), false)
  equal(b.gold, 104)
})

test('a wave can only be called once and a manual early call rewards the remaining time', () => {
  const b = new Battle()
  ok(b.launch())
  equal(b.launch(), false)
  advance(b, 5.8)
  equal(b.canLaunch, false)
  equal(b.bonus, 0)
  advance(b, 1.2 + marchTicks('imp') * step)
  ok(Math.abs(b.time - 7) < 1e-9)
  ok(b.canLaunch)
  const gold = b.gold
  const bonus = b.bonus
  ok(bonus > 0)
  ok(b.launch())
  equal(b.gold, gold + bonus)
  equal(b.launch(), false)
  equal(b.wave, 2)
})

test('world distance is arc length, independent of display transform and lane', () => {
  deepEqual(onRoad(0), spawn)
  deepEqual(onRoad(routeLength), gate)
  for (let s = 5; s < routeLength; s += 5) {
    ok(Math.abs(distance(onRoad(s - 5), onRoad(s)) - 5) < 0.1)
    ok(Math.abs(distance(onRoad(s), onRoad(s, 10)) - 10) < 1e-6)
  }
})

test('a shot in flight, tower identity and progress survive a round trip between orientations', () => {
  const game = new Battle()
  game.build('ford', 'bow')
  game.launch()
  for (let i = 0; i < 600 && !game.shots.length; i++) game.update(step)
  const target = game.shots[0]!.target
  const before = structuredClone({
    built: game.built,
    foes: game.enemies,
    shots: game.shots,
    gold: game.gold,
    lives: game.lives,
    wave: game.wave,
  })
  for (const [w, h] of [
    [1280, 720],
    [390, 844],
    [320, 568],
    [1280, 720],
  ] as const) {
    const view = viewport(w, h, 2)
    for (const tower of game.built.values()) {
      equal(sites[siteAt(view, view.screen(tower.site))]?.id, tower.site.id)
      equal(tower.target, target)
      ok(
        Math.abs(
          distance(view.screen(target.pos), view.screen(tower.site)) / view.scale -
            distance(target.pos, tower.site),
        ) < 1e-6,
      )
    }
  }
  deepEqual(
    {
      built: game.built,
      foes: game.enemies,
      shots: game.shots,
      gold: game.gold,
      lives: game.lives,
      wave: game.wave,
    },
    before,
  )
  advance(game, 0.4)
  ok(target.hp < foes.imp.hp)
})

test('magic penetrates plate, shamans resist it and restore injured allies in range', () => {
  equal(attackDamage('magic', 'knight'), towers.magic.damage)
  ok(attackDamage('bow', 'knight') < attackDamage('bow', 'imp'))
  ok(attackDamage('magic', 'shaman') < attackDamage('magic', 'imp'))
  const b = new Battle()
  const ally = enemy('brute', 220)
  const far = enemy('brute', 520, 2)
  ally.hp = far.hp = 47
  b.enemies = [ally, far, enemy('shaman', 210, 3)]
  advance(b, 1.1)
  equal(ally.hp, 65)
  equal(far.hp, 47)
})

test('mortar splash kills a pack once and never pays for a leak', () => {
  const b = new Battle()
  b.build('ford', 'mortar')
  b.enemies = [enemy('imp', 228), enemy('imp', 232, 2), enemy('imp', routeLength - 1, 3)]
  advance(b, 0.8)
  equal(b.kills, 2)
  equal(b.gold, 125 + 2 * foes.imp.gold)
  equal(b.lives, 19)
})

test('three militia block and respawn, invalid rally points are rejected', () => {
  const b = new Battle()
  b.build('ford', 'camp')
  const camp = b.built.get('ford')!
  equal(camp.guards.length, 3)
  equal(b.moveRally('ford', gate), false)
  ok(b.moveRally('ford', nearestRoad(camp.site)))
  advance(b, 2)
  const e = enemy('knight', 0)
  e.pos = camp.rally
  b.enemies = [e]
  advance(b, 0.5)
  equal(e.progress, 0)
  advance(b, 3)
  ok(camp.guards.some((g) => g.hp <= 0))
  b.enemies = []
  advance(b, 7)
  ok(camp.guards.every((g) => g.hp > 0))
})

test('six waves have five archetypes, mixed defenses win, empty field loses and results freeze', () => {
  equal(new Set(waves.flatMap((w) => w.units)).size, 5)
  const plan: [Site['id'], TowerKind][] = [
    ['antler', 'bow'],
    ['bend', 'magic'],
    ['ford', 'camp'],
    ['ridge', 'mortar'],
    ['pine', 'magic'],
    ['bank', 'bow'],
    ['gate', 'bow'],
    ['meadow', 'magic'],
  ]
  for (const defend of [true, false]) {
    const b = new Battle()
    b.launch()
    let next = 0
    for (let i = 0; i < 60 * 240 && !b.ended; i++) {
      const order = plan[next]
      if (defend && order && b.build(...order)) next++
      b.update(step)
    }
    equal(b.phase, defend ? 'won' : 'lost')
    if (defend) {
      equal(b.wave, 6)
      ok(b.lives > 0)
      equal(b.enemies.length, 0)
    } else equal(b.lives, 0)
    const end = b.time
    advance(b, 2)
    equal(b.time, end)
    equal(b.launch(), false)
    equal(b.sell('antler'), false)
    equal(b.build('ford', 'bow'), false)
  }
})
