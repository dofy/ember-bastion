import { distance, point, type Point } from '../world.ts'
import { foes, isBoss } from './roster.ts'
import { restricted } from '../campaign/rules.ts'
import { bonus, powerBase } from '../campaign/talents.ts'
import { entryProgress, nearestRoad, unitHoverOffset } from './path.ts'
import { powers, type Power } from './hero.ts'
import { canTargetFoe, type AttackChannel } from './targeting.ts'
import type { Battle, Enemy, Guard } from './game.ts'

const heroSlashChannel: AttackChannel = { type: 'hero', mode: 'slash' }
const heroMeleeChannel: AttackChannel = { type: 'hero', mode: 'melee' }
const heroRangedChannel: AttackChannel = { type: 'hero', mode: 'ranged' }
const rainChannel: AttackChannel = { type: 'spell', spell: 'rain' }
const lavaChannel: AttackChannel = { type: 'lava' }

export type Reinforcements = { rally: Point; guards: Guard[]; time: number }
export type Meteor = { target: Enemy | null; pos: Point; remaining: number }
export type Lava = { pos: Point; remaining: number; tick: number }

export function guards(pos: Point, hp: number, count: number): Guard[] {
  return Array.from({ length: count }, () => ({
    pos,
    hp,
    maxHp: hp,
    target: null,
    cool: 0,
    respawn: 0,
    buff: 0,
  }))
}

export function canAim(game: Battle, power: Power) {
  const h = game.hero
  if (game.ended || !h.order.includes(power) || restricted(game.mission.mode, power) || h.remaining(power) > 0)
    return false
  if (power !== 'move' && game.phase !== 'running') return false
  return power === 'rain' || power === 'aid' || h.hp > 0
}

export function waitingForEnemy(game: Battle, power: Power) {
  return game.awaitingFirstEnemy && power !== 'move' && power !== 'aid' && power !== 'horn'
}

export function aimPoint(power: Power, p: Point, closest = nearestRoad): Point | null {
  if (!(p.x >= 0 && p.y >= 0 && p.x <= 1280 && p.y <= 720)) return null
  if (power === 'move' || power === 'aid') {
    const q = closest(p)
    return distance(p, q) <= 54 ? q : null
  }
  return p
}

export function applyPower(game: Battle, power: Power, p: Point) {
  const h = game.hero
  const goal = aimPoint(power, p, game.field.nearestRoad)
  if (!goal || !canAim(game, power) || waitingForEnemy(game, power)) return false
  const { cd, radius } = powers[power]
  switch (power) {
    case 'move':
      h.destination = goal
      game.effect(goal, 'move')
      break
    case 'slash': {
      const a = Math.atan2(goal.y - h.pos.y, goal.x - h.pos.x)
      h.look = goal
      h.lookHover = 0
      for (const e of game.enemies) {
        if (!canTargetFoe(heroSlashChannel, e.kind)) continue
        const diff = Math.atan2(e.pos.y - h.pos.y, e.pos.x - h.pos.x) - a
        if (distance(h.pos, e.pos) <= radius && Math.cos(diff) >= 0.5)
          game.hurt(e, 'hero', 56 + 6 * h.level, 0.5)
      }
      game.effect(h.pos, 'slash', a)
      break
    }
    case 'horn': {
      h.buff = 7
      for (const tower of game.built.values()) {
        if (distance(h.pos, tower.site) <= radius) tower.buff = 7
        for (const g of tower.guards) if (g.hp > 0 && distance(h.pos, g.pos) <= radius) g.buff = 7
      }
      for (const squad of game.aid)
        for (const g of squad.guards) if (g.hp > 0 && distance(h.pos, g.pos) <= radius) g.buff = 7
      game.effect(h.pos, 'horn', radius)
      break
    }
    case 'starfall':
    case 'roots':
    case 'quake': {
      const center = power === 'quake' ? h.pos : goal
      const channel = power === 'starfall' ? heroRangedChannel : heroMeleeChannel
      const targets = game.enemies.filter((e) =>
        e.hp > 0 && e.progress >= entryProgress && e.progress < game.field.routeLength &&
        canTargetFoe(channel, e.kind) && (power !== 'roots' || !isBoss(e.kind)) &&
        distance(center, e.pos) <= radius)
      if (!targets.length) return false
      const level = h.level
      for (const e of targets) {
        if (power === 'roots') e.root = 4
        else if (power === 'starfall') game.hurt(e, 'hero', 62 + 7 * level)
        else {
          game.hurt(e, 'hero', 45 + 5 * level)
          if (e.hp > 0 && !isBoss(e.kind)) e.stun = 2
        }
      }
      game.effect(center, power, radius)
      break
    }
    case 'bulwark':
      h.shield = 6
      game.effect(h.pos, power, radius)
      break
    case 'rain': {
      const targets = game.enemies
        .filter((e) => e.hp > 0 && canTargetFoe(rainChannel, e.kind) && distance(goal, e.pos) <= radius)
        .sort((a, b) => b.progress - a.progress)
      for (let i = 0; i < 4; i++) {
        const target = targets.length ? targets[i % targets.length]! : null
        game.meteors.push({
          target,
          pos: target?.pos ?? point(goal.x + Math.cos(i * 1.6) * 30, goal.y + Math.sin(i * 1.6) * 30),
          remaining: 0.52 + i * 0.23,
        })
      }
      break
    }
    case 'aid':
      game.aid.push({ guards: guards(goal, powerBase.aid + bonus(game.talents, 'aid', powerBase.aid), 2), rally: goal, time: 12 })
      game.effect(goal, 'move')
      break
  }
  h.cooldown[power] = cd
  return true
}

export function updatePowers(game: Battle, dt: number, blocked: Set<Enemy>) {
  const h = game.hero
  const down = h.hp <= 0
  h.tick(dt)
  if (down && h.hp > 0) {
    // Return toward the gate when the old post is overrun. If the whole
    // approach is occupied, use the point with the greatest clearance.
    const clearance = (p: Point) =>
      game.enemies.reduce((d, e) => (e.hp > 0 ? Math.min(d, distance(e.pos, p)) : d), Infinity)
    if (clearance(h.pos) < 100) {
      let gap = -1
      for (const fraction of [0.88, 0.95, 0.78, 0.68, 0.58]) {
        const p = game.field.onRoad(game.field.routeLength * fraction)
        const free = clearance(p)
        if (free > gap) {
          gap = free
          h.pos = p
        }
        if (free >= 100) break
      }
    }
    h.destination = h.pos
    h.look = point(h.pos.x - 30, h.pos.y)
    game.effect(h.pos, 'heal')
  }
  if (game.meteors.length)
    game.meteors = game.meteors.filter((m) => {
      if (m.target && m.target.hp > 0) m.pos = m.target.pos
      if ((m.remaining -= dt) > 0) return true
      const damage = powerBase.rain + bonus(game.talents, 'rain', powerBase.rain)
      for (const e of game.enemies)
        if (canTargetFoe(rainChannel, e.kind) && distance(e.pos, m.pos) <= 62)
          game.hurt(e, 'spell', damage, 0, 'rain')
      game.effect(m.pos, 'burst')
      return false
    })
  if (game.lava.length)
    game.lava = game.lava.filter((pool) => {
      pool.remaining -= dt
      if ((pool.tick -= dt) <= 0) {
        pool.tick += 0.5
        for (const e of game.enemies)
          if (canTargetFoe(lavaChannel, e.kind) && distance(pool.pos, e.pos) <= 68)
            game.hurt(e, 'mortar', 13, 1)
      }
      return pool.remaining > 0
    })
  for (const squad of game.aid) {
    squad.time -= dt
    if (squad.time > 0) game.skirmish(squad, dt, blocked)
  }
  if (game.aid.length) game.aid = game.aid.filter((s) => s.time > 0 && s.guards.some((g) => g.hp > 0))
  if (h.hp <= 0 || h.moving) return
  const meleeFoe = game.nearestGate(h.pos, 34, blocked, heroMeleeChannel)
  const foe = meleeFoe ?? (h.id === 'hero_borrik' ? null :
    game.nearestGate(h.pos, h.spec.range, undefined, heroRangedChannel))
  if (!foe) {
    h.hp = Math.min(h.maxHp, h.hp + dt * 5)
    return
  }
  const melee = Boolean(meleeFoe)
  if (melee) blocked.add(foe)
  if (h.cool <= 0) {
    h.swing = 0.26
    h.ranged = !melee || h.id === 'hero_elara'
    h.look = foe.pos
    h.lookHover = melee ? 0 : unitHoverOffset(foe.kind)
    if (h.id === 'hero_elara') {
      h.cool = 1.18
      game.hurt(foe, 'hero', 18 + h.level * 2)
    } else if (h.id === 'hero_borrik') {
      h.cool = 0.94
      game.hurt(foe, 'hero', 22 + h.level * 3)
    } else {
      h.cool = melee ? 0.72 : 1.12
      game.hurt(foe, 'hero', Math.round((melee ? 16 + h.level * 2 : 10 + h.level) * (h.buff ? 1.45 : 1)))
    }
  }
  if (melee && foe.hp > 0 && foe.attack <= 0 && !foe.stun) {
    h.hurt(foes[foe.kind].damage)
    foe.attack = 1
    game.effect(h.pos, 'hit')
  }
}
