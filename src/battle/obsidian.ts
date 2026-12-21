import { distance, type Point } from '../world.ts'
import type { Battle, Enemy, Guard } from './game.ts'

export const ashRadius = 64
export const warningSeconds = 1.5
export const scorchSeconds = 3
export type Ashfall = { pos: Point; age: number; hits: number }

export function hurtGuard(game: Battle, guard: Guard, damage: number) {
  if (guard.hp <= 0) return
  guard.hp -= damage
  game.effect(guard.pos, 'hit')
  if (guard.hp <= 0) {
    guard.respawn = 6
    guard.target = null
  }
}

function strike(game: Battle, pos: Point, radius: number, damage: number) {
  for (const squad of [...game.built.values(), ...game.aid])
    for (const guard of squad.guards)
      if (distance(guard.pos, pos) <= radius) hurtGuard(game, guard, damage)
  const { hero } = game
  if (hero.hp > 0 && distance(hero.pos, pos) <= radius) {
    hero.hurt(damage)
    game.effect(hero.pos, 'hit')
  }
}

export function erupt(game: Battle, pos: Point) {
  const radius = 58
  game.effect(pos, 'eruption', radius)
  strike(game, pos, radius, 54)
}

export function valkorn(game: Battle, boss: Enemy, dt: number) {
  boss.ash = (boss.ash ?? 2.5) - dt
  if (boss.ash > 0) return
  boss.ash = 8
  // Stable ties: hero, then squad order. Snapshot the point, never the unit.
  const targets = game.hero.hp > 0 ? [game.hero.pos] : []
  for (const squad of [...game.built.values(), ...game.aid])
    for (const guard of squad.guards) if (guard.hp > 0) targets.push(guard.pos)
  let target: Point | undefined
  let most = 0
  for (const p of targets) {
    const count = targets.filter((q) => distance(p, q) <= ashRadius).length
    if (count > most) {
      most = count
      target = p
    }
  }
  target ??= game.built.values().next().value?.site
  if (target) game.ashfalls.push({ pos: { x: target.x, y: target.y }, age: 0, hits: 0 })
}

export function updateAshfalls(game: Battle, dt: number) {
  game.ashfalls = game.ashfalls.filter((fall) => {
    fall.age += dt
    // One impact, then six half-second ticks. Tolerate accumulated 60 Hz rounding.
    const elapsed = fall.age - warningSeconds + 1e-9
    while (fall.hits * 0.5 <= Math.min(elapsed, scorchSeconds)) {
      if (!fall.hits) game.effect(fall.pos, 'ashImpact', ashRadius)
      strike(game, fall.pos, ashRadius, fall.hits ? 11 : 104)
      fall.hits++
    }
    return elapsed < scorchSeconds
  })
}
