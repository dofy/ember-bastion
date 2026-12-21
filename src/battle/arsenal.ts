import { distance, type Point } from '../world.ts'
import type { Battle, Tower, Enemy, Shot } from './game.ts'
import { forms, type Form } from './growth.ts'
import { foes, isBoss } from './roster.ts'
import { entryProgress, unitHoverOffset } from './path.ts'
import { canTargetFoe, type AttackChannel } from './targeting.ts'

export function fire(game: Battle, tower: Tower, dt: number, coolDt = dt) {
  const spec = tower.form
  const channel: AttackChannel = { type: 'tower', form: spec }
  tower.cool = Math.max(0, tower.cool - coolDt)
  const trained = spec.kind === 'bow' && game.talents.bow
  const core = trained
    ? forms.bow.find((f) => f.level === spec.level && f.branch === spec.branch)!.range
    : spec.range
  const close = game.nearestGate(tower.site, core, undefined, channel)
  const target = (tower.target =
    close ?? (trained ? game.nearestGate(tower.site, spec.range, undefined, channel) : null))
  if (!target || tower.cool > 0) return false
  if (trained && !close) {
    // Hold only while the same enemy is approaching, for at most one firing interval.
    const speed = foes[target.kind].speed * (target.haste ? 1.45 : 1) * (target.poison ? 0.65 : 1)
    const next = target.progress + speed * spec.interval
    const enters = distance(tower.site, game.field.onRoad(next, target.lane)) <= core
    const last = tower.hold
    const same = last && last.id === target.id
    const advancing = !same || target.progress > last.progress
    const until = same ? last.until : game.time + spec.interval
    const closing = distance(tower.site, game.field.onRoad(target.progress + speed * dt, target.lane)) <
      distance(tower.site, target.pos)
    if (enters && next < game.field.routeLength && closing && advancing && game.time < until) {
      tower.hold = { id: target.id, progress: target.progress, until }
      return false
    }
  }
  if (trained) tower.hold = undefined
  tower.cool = spec.interval
  tower.volleys++
  const boost = tower.buff > 0 ? 1.45 : 1
  const damage = Math.round(spec.damage * boost)
  if (spec.kind === 'mortar' && spec.branch === 'b') {
    let origin: Point = tower.site
    let originHover: number | undefined
    const hit = new Set<Enemy>()
    let next: Enemy | null = target
    while (next && hit.size < 4) {
      hit.add(next)
      const hover = unitHoverOffset(next.kind)
      game.effect(next.pos, 'bolt', 0, origin, hover, originHover)
      game.hurt(next, 'mortar', damage, 0.65)
      origin = next.pos
      originHover = hover
      next = game.nearestGate(origin, 112, hit, channel)
    }
  } else if (spec.kind === 'magic' && spec.branch === 'a' && tower.volleys % 3 === 0) {
    const hover = unitHoverOffset(target.kind)
    game.effect(target.pos, 'beam', 0, tower.site, hover)
    game.hurt(target, 'magic', damage)
    if (target.hp > 0 && !isBoss(target.kind)) {
      target.progress = Math.max(entryProgress, target.progress - 98)
      target.pos = game.field.onRoad(target.progress, target.lane)
      game.effect(target.pos, 'warp', 0, undefined, hover)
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
    const channel: AttackChannel = { type: 'tower', form }
    game.effect(s.to, 'burst', form.splash)
    for (const e of game.enemies)
      if (canTargetFoe(channel, e.kind) && distance(e.pos, s.to) <= form.splash)
        game.hurt(e, kind, s.damage)
    if (form.branch === 'a') game.lava.push({ pos: s.to, remaining: 4, tick: 0.5 })
    return
  }
  if (target.hp <= 0) return
  game.hurt(target, kind, s.damage, kind === 'bow' && form.branch === 'b' ? 0.5 : 0)
  if (target.hp <= 0) return
  if (kind === 'bow' && form.branch === 'a') {
    target.poison = 3
    target.poisonTick ??= 0.5
    game.effect(target.pos, 'vine', 0, undefined, unitHoverOffset(target.kind))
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
