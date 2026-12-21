import { test } from 'node:test'
import { deepEqual, equal, ok } from 'node:assert/strict'
import { Battle, refund, type Enemy } from '../src/battle/game.ts'
import { fire, impact, afflict } from '../src/battle/arsenal.ts'
import { updatePowers } from '../src/battle/abilities.ts'
import { forms, type Branch } from '../src/battle/growth.ts'
import { heroId, powers, respawnSeconds, Warden } from '../src/battle/hero.ts'
import { towerKinds, type TowerKind } from '../src/battle/roster.ts'
import type { BattleEvent } from '../src/battle/events.ts'
import { nearestRoad, onRoad } from '../src/battle/path.ts'
import { distance, point, sites, type Point } from '../src/world.ts'
import { waitForContact } from './entry-steps.ts'
import { step } from '../src/clock.ts'

function soldier(pos: Point, id = 1): Enemy {
  return { pos, id, kind: 'knight', progress: 400 + id, lane: 0, attack: 1, heal: 0, hp: 150, hit: 0 }
}
function specialist(kind: TowerKind, branch: Branch) {
  const b = new Battle()
  b.gold = 500
  ok(b.build('ford', kind))
  ok(b.upgrade('ford'))
  ok(b.upgrade('ford'))
  ok(b.upgrade('ford', branch))
  const tower = b.built.get('ford')!
  const target = soldier(tower.rally)
  b.enemies = [target]
  return { b, tower, target }
}
test('all twenty forms are reachable, branches are final and refund uses total spend', () => {
  const names = new Set<string>()
  for (const kind of towerKinds)
    for (const choice of ['a', 'b'] as const) {
      const events: BattleEvent[] = []
      const b = new Battle((e) => events.push(e))
      b.gold = 500
      ok(b.build('ford', kind))
      const tower = b.built.get('ford')!
      names.add(tower.form.name)
      equal(b.upgrade('ford', choice), false)
      for (const action of ['upgrade', 'upgrade', choice] as const) {
        const before = b.gold
        if (action === choice) equal(b.upgrade('ford'), false)
        ok(b.upgrade('ford', action))
        equal(before - b.gold, tower.form.cost)
        equal(tower.spent, 500 - b.gold)
        names.add(tower.form.name)
      }
      equal(tower.form, forms[kind][choice === 'a' ? 3 : 4])
      equal(b.upgrade('ford', 'a'), false)
      equal(b.upgrade('ford', 'b'), false)
      deepEqual(
        events.filter((e) => e.type === 'tower.upgrade').map((e) => e.level),
        [2, 3, 4],
      )
      const remaining = b.gold
      equal(refund(tower), Math.floor((tower.spent * 7) / 10))
      ok(b.sell('ford'))
      equal(b.sell('ford'), false)
      equal(b.gold, remaining + refund(tower))
    }
  equal(names.size, 20)
})

test('an arrow in flight retains its damage and failed upgrades never charge or emit', () => {
  const events: BattleEvent[] = []
  const b = new Battle((e) => events.push(e))
  ok(b.build('ford', 'bow'))
  const tower = b.built.get('ford')!
  const e = soldier(tower.rally)
  e.kind = 'imp'
  b.enemies = [e]
  ok(fire(b, tower, step))
  ok(b.upgrade('ford'))
  ok(b.upgrade('ford'))
  equal(b.upgrade('ford', 'a'), false)
  equal(b.gold, 50)
  equal(events.filter((e) => e.type === 'tower.upgrade').length, 2)
  impact(b, b.shots[0]!)
  equal(e.hp, 137)
  b.phase = 'lost'
  b.gold = 300
  equal(b.upgrade('ford', 'a'), false)
  equal(b.gold, 300)
})

test('silverleaf poison ticks through armor, the repeater staggers three armor piercing bolts', () => {
  const a = specialist('bow', 'a')
  ok(fire(a.b, a.tower, step))
  impact(a.b, a.b.shots[0]!)
  equal(a.target.poison, 3)
  const hp = a.target.hp
  afflict(a.b, a.target, 0.5)
  equal(a.target.hp, hp - 6)
  const b = specialist('bow', 'b')
  ok(fire(b.b, b.tower, step))
  equal(b.b.shots.length, 3)
  ok(b.b.shots[0]!.age > b.b.shots[1]!.age)
  for (const shot of b.b.shots) impact(b.b, shot)
  equal(b.target.hp, 150 - 3 * Math.round(23 * 0.64))
})

test('holy guards heal without resurrecting casualties, axes cleave secondary enemies', () => {
  const a = specialist('camp', 'a')
  const [wounded, dead] = a.tower.guards
  wounded!.hp = 61
  dead!.hp = 0
  dead!.respawn = 4
  a.b.skirmish(a.tower, step, new Set())
  equal(wounded!.hp, 93)
  equal(dead!.hp, 0)
  const b = specialist('camp', 'b')
  const other = soldier(b.tower.rally, 2)
  b.b.enemies.push(other)
  b.tower.guards[0]!.pos = b.tower.rally
  b.b.skirmish(b.tower, step, new Set())
  ok(b.target.hp < 150 && other.hp < 150)
})

test('star beam rewinds on the third shot, duskhex lowers armor and summons one golem', () => {
  const a = specialist('magic', 'a')
  for (let i = 1; i <= 3; i++) {
    a.tower.cool = 0
    ok(fire(a.b, a.tower, step))
    equal(a.target.progress, i === 3 ? 303 : 401)
  }
  equal(a.b.shots.length, 2)
  const b = specialist('magic', 'b')
  equal(b.tower.guards.length, 1)
  ok(fire(b.b, b.tower, step))
  impact(b.b, b.b.shots[0]!)
  equal(b.target.hex, 4)
  const hp = b.target.hp
  b.b.hurt(b.target, 'bow', 30)
  equal(hp - b.target.hp, 24)
  afflict(b.b, b.target, 4)
  equal(b.target.hex, 0)
})

test('lava keeps damaging the impact site for four seconds, chain lightning hits four unique targets instantly', () => {
  const a = specialist('mortar', 'a')
  ok(fire(a.b, a.tower, step))
  impact(a.b, a.b.shots[0]!)
  equal(a.b.lava[0]!.remaining, 4)
  const hp = a.target.hp
  for (let i = 0; i < 31; i++) updatePowers(a.b, step, new Set())
  equal(a.target.hp, hp - 13)
  for (let i = 0; i < 211; i++) updatePowers(a.b, step, new Set())
  equal(a.b.lava.length, 0)
  const b = specialist('mortar', 'b')
  for (let i = 2; i <= 5; i++) b.b.enemies.push(soldier(b.tower.rally, i))
  ok(fire(b.b, b.tower, step))
  equal(b.b.shots.length, 0)
  equal(b.b.enemies.filter((e) => e.hp < 150).length, 4)
  equal(b.b.effects.filter((e) => e.kind === 'bolt').length, 4)
})

test('road orders reject invalid points and emit one success per move or rally', () => {
  const events: BattleEvent[] = []
  const b = new Battle((e) => events.push(e))
  ok(b.build('ford', 'camp'))
  const road = nearestRoad(sites[0]!)
  const start = b.hero.pos
  for (const p of [point(0, 0), point(NaN, NaN), point(-1, 413)]) {
    equal(b.cast('move', p), false)
    equal(b.moveRally('ford', p), false)
  }
  equal(b.hero.destination, start)
  ok(b.moveRally('ford', road))
  ok(b.cast('move', road))
  b.update(step)
  ok(distance(start, b.hero.pos) > 0 && distance(start, b.hero.pos) < 4)
  for (let i = 0; i < 500; i++) b.update(step)
  equal(distance(b.hero.pos, road), 0)
  deepEqual(events.slice(1), [
    { type: 'tower.rally', towerKind: 'camp', siteId: 'ford' },
    { type: 'hero.move', heroId },
  ])
})

test('the final cap remains level 10 and earned XP carries to higher caps', () => {
  const h = new Warden(20, 10)
  equal(h.level, 3)
  for (let i = 0; i < 50; i++) h.earn(true)
  equal(h.level, 10)
  equal(h.xp, 90)
  equal(h.hp, 253)
})

test('solo and shared kills award XP once, obey the stage cap and revive without a reset', () => {
  const b = new Battle()
  const h = b.hero
  for (let i = 0; i < 50; i++) {
    const e = soldier(h.pos, i)
    b.hurt(e, 'hero', 1000)
    b.hurt(e, 'spell', 1000)
  }
  equal(b.kills, 50)
  equal(h.level, 3)
  equal(h.xp, 20)
  equal(h.hp, 169)
  h.hurt(350)
  ok(b.launch())
  equal(b.cast('move', h.pos), false)
  equal(b.cast('slash', h.pos), false)
  equal(b.cast('rain', h.pos), false)
  waitForContact(b)
  ok(b.cast('rain', h.pos))
  h.tick(respawnSeconds - 0.1)
  equal(h.hp, 0)
  h.tick(0.2)
  equal(h.hp, h.maxHp)
  equal(h.level, 3)
  const retry = new Battle()
  equal(retry.hero.level, 1)
  equal(retry.hero.cooldown.rain, 0)
  equal(retry.meteors.length, 0)
})

test('hero uses melee to block one enemy and bow to cover distant foes', () => {
  for (const range of [15, 85]) {
    const b = new Battle()
    const h = b.hero
    const e = soldier(point(h.pos.x + range, h.pos.y))
    e.attack = 0
    b.enemies = [e]
    const blocked = new Set<Enemy>()
    updatePowers(b, step, blocked)
    ok(e.hp < 150)
    equal(blocked.has(e), range === 15)
    equal(h.ranged, range === 85)
    equal(h.hp < h.maxHp, range === 15)
  }
})

test('slash respects the facing cone, horn only buffs allies in range', () => {
  const b = new Battle()
  ok(b.build('ford', 'camp'))
  ok(b.build('gate', 'bow'))
  ok(b.launch())
  waitForContact(b)
  const p = (b.hero.pos = nearestRoad(sites[0]!))
  const front = soldier(point(p.x + 80, p.y))
  const behind = soldier(point(p.x - 50, p.y), 2)
  const side = soldier(point(p.x + 5, p.y + 65), 3)
  b.enemies = [front, behind, side]
  ok(b.cast('slash', front.pos))
  ok(front.hp < 150)
  equal(behind.hp, 150)
  equal(side.hp, 150)
  ok(b.cast('horn', p))
  equal(b.hero.buff, 7)
  equal(b.built.get('ford')!.guards[0]!.buff, 7)
  equal(b.built.get('gate')!.buff, 0)
})

test('powers disallow prep and cooldown duplicates, meteors track, militia expire, events fire once', () => {
  const events: BattleEvent[] = []
  const b = new Battle((e) => events.push(e))
  const p = onRoad(280)
  const e = soldier(p)
  equal(b.cast('rain', p), false)
  ok(b.launch())
  waitForContact(b)
  b.enemies = [e]
  equal(b.cast('aid', point(1, 1)), false)
  equal(b.hero.cooldown.aid, 0)
  for (const key of ['aid', 'rain', 'slash', 'horn'] as const) {
    ok(b.cast(key, p))
    equal(b.cast(key, p), false)
    equal(b.hero.cooldown[key], powers[key].cd)
  }
  equal(b.aid[0]!.guards.length, 2)
  equal(b.meteors.length, 4)
  e.pos = onRoad(390)
  updatePowers(b, step, new Set())
  equal(b.meteors[0]!.pos, e.pos)
  for (let i = 0; i < 730; i++) updatePowers(b, step, new Set())
  equal(b.aid.length, 0)
  equal(b.meteors.length, 0)
  equal(b.kills, 1)
  equal(b.hero.xp, 1)
  deepEqual(
    events.filter((e) => e.type === 'spell.cast').map((e) => e.spellId),
    ['aid', 'rain'],
  )
  deepEqual(
    events.filter((e) => e.type === 'hero.skill').map((e) => e.skillId),
    ['slash', 'horn'],
  )
  deepEqual(
    events.filter((e) => e.type === 'enemy.death').map((e) => e.sourceKind),
    ['spell'],
  )
})
