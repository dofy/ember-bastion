import { distance, type Point } from '../world.ts'
import type { Battle, Tower, Enemy, Shot } from './game.ts'
import { isBoss } from './roster.ts'
import { entryProgress } from './path.ts'
import type { Form } from './growth.ts'

export function fire(game: Battle, tower: Tower, dt: number) {
  const spec = tower.form
  tower.cool = Math.max(0, tower.cool - dt)
  const target = (tower.target = game.nearestGate(tower.site, spec.range))
  if (!target || tower.cool > 0) return false
  tower.cool = spec.interval
  tower.volleys++
  const boost = tower.buff > 0 ? 1.45 : 1
  const damage = Math.round(spec.damage * boost)
  if (spec.kind === 'mortar' && spec.branch === 'b') {
    let origin: Point = tower.site
    const hit = new Set<Enemy>()
    let next: Enemy | null = target
    while (next && hit.size < 4) {
      hit.add(next)
      game.effect(next.pos, 'bolt', 0, origin)
      game.hurt(next, 'mortar', damage, 0.65)
      origin = next.pos
      next = game.nearestGate(origin, 112, hit)
    }
  } else if (spec.kind === 'magic' && spec.branch === 'a' && tower.volleys % 3 === 0) {
    game.effect(target.pos, 'beam', 0, tower.site)
    game.hurt(target, 'magic', damage)
    if (target.hp > 0 && !isBoss(target.kind)) {
      target.progress = Math.max(entryProgress, target.progress - 98)
      target.pos = game.field.onRoad(target.progress, target.lane)
      game.effect(target.pos, 'warp')
    }
  } else {
    const duration =
      spec.kind === 'mortar'
        ? 0.46
        : distance(tower.site, target.pos) / (spec.kind === 'bow' ? 550 + spec.level * 70 : 380)
    const count = spec.kind === 'bow' && spec.branch === 'b' ? 3 : 1
    for (let i = 0; i < count; i++)
      game.shots.push({
        kind: spec.kind,
        form: spec,
        damage,
        from: tower.site,
        to: target.pos,
        target,
        age: -i * 0.105,
        duration,
      })
  }
  return true
}

export function impact(game: Battle, s: Shot) {
  const { form, kind, target } = s
  if (kind === 'mortar') {
    game.effect(s.to, 'burst', form.splash)
    for (const e of game.enemies) if (distance(e.pos, s.to) <= form.splash) game.hurt(e, kind, s.damage)
    if (form.branch === 'a') game.lava.push({ pos: s.to, remaining: 4, tick: 0.5 })
    return
  }
  if (target.hp <= 0) return
  game.hurt(target, kind, s.damage, kind === 'bow' && form.branch === 'b' ? 0.5 : 0)
  if (target.hp <= 0) return
  if (kind === 'bow' && form.branch === 'a') {
    target.poison = 3
    target.poisonTick ??= 0.5
    game.effect(target.pos, 'vine')
  }
  if (kind === 'magic' && form.branch === 'b') target.hex = 4
}

export function afflict(game: Battle, e: Enemy, dt: number) {
  if (e.hex) e.hex = Math.max(0, e.hex - dt)
  if (e.poison) {
    e.poison = Math.max(0, e.poison - dt)
    e.poisonTick = (e.poisonTick ?? 0.5) - dt
    if (e.poisonTick <= 0.00001) {
      e.poisonTick = 0.5
      game.hurt(e, 'bow', 6, 1)
    }
  }
}

export function upgradeGuards(tower: Tower, form: Form) {
  for (const g of tower.guards) {
    if (g.hp > 0) g.hp += form.hp - g.maxHp
    g.maxHp = form.hp
    g.target = null
  }
}
