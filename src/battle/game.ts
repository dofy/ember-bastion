import { distance, point, sites, type Point, type Site } from '../world.ts'
import type { BattleEvent, BattleEventListener } from './events.ts'
import { nearestRoad, onRoad, routeLength } from './path.ts'
import { foes, towers, waves, type FoeKind, type TowerKind } from './roster.ts'

export type Enemy = {
  id: number
  kind: FoeKind
  hp: number
  progress: number
  pos: Point
  lane: number
  attack: number
  heal: number
  hit: number
}
export type Guard = { pos: Point; hp: number; target: Enemy | null; cool: number; respawn: number }
export type Tower = {
  site: Site
  kind: TowerKind
  cool: number
  age: number
  target: Enemy | null
  rally: Point
  guards: Guard[]
}
export type Shot = { from: Point; to: Point; target: Enemy; kind: TowerKind; age: number; duration: number }
export type Effect = {
  pos: Point
  kind: 'gold' | 'burst' | 'heal' | 'build' | 'hit' | 'leak'
  age: number
  value: number
}
type Phase = 'ready' | 'running' | 'won' | 'lost'
export const refund = (kind: TowerKind) => Math.floor(towers[kind].cost * 0.7)
export const guardHp = 64

export function attackDamage(kind: TowerKind, foe: FoeKind) {
  const target = foes[foe]
  return Math.round(towers[kind].damage * (1 - (kind === 'magic' ? target.resist : target.armor)))
}

function approach(p: Point, q: Point, step: number) {
  const t = Math.min(1, step / Math.max(0.001, distance(p, q)))
  return point(p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t)
}

export class Battle {
  phase: Phase = 'ready'
  time = 0
  lives = 20
  gold = 250
  wave = 0
  untilWave = 0
  kills = 0
  readonly built = new Map<Site['id'], Tower>()
  enemies: Enemy[] = []
  shots: Shot[] = []
  effects: Effect[] = []
  private sequence = 0
  private spawned = 0
  private untilSpawn = 0
  private readonly onEvent: BattleEventListener | undefined

  constructor(onEvent?: BattleEventListener) {
    this.onEvent = onEvent
  }

  private emit(event: BattleEvent) {
    this.onEvent?.(event)
  }

  get ended() {
    return this.phase === 'lost' || this.phase === 'won'
  }
  get canLaunch() {
    return !this.ended && (this.phase === 'ready' || this.untilWave > 0)
  }
  get bonus() {
    return Math.ceil(this.untilWave * 1.5)
  }

  build(id: Site['id'], kind: TowerKind) {
    const spec = towers[kind]
    const site = sites.find((s) => s.id === id)
    if (!site || this.ended || this.built.has(id) || this.gold < spec.cost) return false
    const rally = nearestRoad(site)
    const guards: Guard[] =
      kind === 'camp'
        ? Array.from({ length: 3 }, () => ({ pos: site, hp: guardHp, target: null, cool: 0, respawn: 0 }))
        : []
    this.built.set(id, { site, kind, age: 0, cool: 0, target: null, rally, guards })
    this.gold -= spec.cost
    this.effect(site, 'build')
    this.emit({ type: 'tower.build', towerKind: kind, siteId: id })
    return true
  }

  sell(id: Site['id']) {
    const tower = this.built.get(id)
    if (!tower || this.ended) return false
    const amount = refund(tower.kind)
    this.gold += amount
    this.built.delete(id)
    this.effect(tower.site, 'gold', amount)
    this.emit({ type: 'tower.sell', towerKind: tower.kind, siteId: id, refund: amount })
    return true
  }

  moveRally(id: Site['id'], p: Point) {
    const tower = this.built.get(id)
    const goal = nearestRoad(p)
    if (
      this.ended ||
      tower?.kind !== 'camp' ||
      distance(p, goal) > 40 ||
      distance(tower.site, goal) > towers.camp.range
    )
      return false
    tower.rally = goal
    for (const soldier of tower.guards) soldier.target = null
    this.emit({ type: 'tower.rally', towerKind: 'camp', siteId: id })
    return true
  }

  launch(early = true) {
    if (!this.canLaunch || this.wave >= waves.length) return false
    if (early) this.gold += this.bonus
    this.untilWave = 0
    this.phase = 'running'
    this.wave++
    this.spawned = 0
    this.untilSpawn = 0
    this.emit({ type: 'wave.start', wave: this.wave })
    return true
  }

  private effect(pos: Point, kind: Effect['kind'], value = 0) {
    this.effects.push({ pos, kind, age: 0, value })
  }

  private spawn(kind: FoeKind) {
    const id = ++this.sequence
    const lane = [0, 10, -10, 5, -5][id % 5]!
    this.enemies.push({
      kind,
      id,
      lane,
      pos: onRoad(0, lane),
      progress: 0,
      hp: foes[kind].hp,
      attack: 0,
      heal: 1.75,
      hit: 0,
    })
  }

  private nearestGate(pos: Point, radius: number, blocked?: Set<Enemy>) {
    let target: Enemy | null = null
    for (const e of this.enemies) {
      if (
        e.hp > 0 &&
        (!target || e.progress > target.progress) &&
        !blocked?.has(e) &&
        distance(pos, e.pos) <= radius
      )
        target = e
    }
    return target
  }

  private hurt(e: Enemy, kind: TowerKind) {
    if (e.hp <= 0) return
    e.hp -= attackDamage(kind, e.kind)
    e.hit = 0.07
    this.emit({ type: 'enemy.hit', sourceKind: kind, enemyId: e.id })
    if (e.hp <= 0) {
      this.gold += foes[e.kind].gold
      this.kills++
      this.effect(e.pos, 'gold', foes[e.kind].gold)
      this.emit({ type: 'enemy.death', enemyId: e.id, sourceKind: kind })
    }
  }

  private fire(tower: Tower, dt: number) {
    const spec = towers[tower.kind]
    tower.cool = Math.max(0, tower.cool - dt)
    tower.target = this.nearestGate(tower.site, spec.range)
    const target = tower.target
    if (!target || tower.cool > 0) return
    const duration =
      tower.kind === 'mortar' ? 0.46 : distance(tower.site, target.pos) / (tower.kind === 'bow' ? 620 : 380)
    this.shots.push({ kind: tower.kind, from: tower.site, to: target.pos, target, age: 0, duration })
    tower.cool = spec.interval
    this.emit({ type: 'tower.fire', towerKind: tower.kind, siteId: tower.site.id })
  }

  private projectiles(dt: number) {
    this.shots = this.shots.filter((s) => {
      s.age += dt
      if (s.target.hp > 0) s.to = s.target.pos
      if (s.age < s.duration) return true
      if (s.kind === 'mortar') {
        this.effect(s.to, 'burst')
        for (const e of this.enemies) if (distance(e.pos, s.to) <= 68) this.hurt(e, s.kind)
      } else this.hurt(s.target, s.kind)
      return false
    })
  }

  private skirmish(tower: Tower, dt: number, blocked: Set<Enemy>) {
    tower.guards.forEach((g, i) => {
      if (g.hp <= 0) {
        g.respawn -= dt
        if (g.respawn > 0) return
        g.hp = guardHp
        g.pos = tower.site
      }
      g.cool = Math.max(0, g.cool - dt)
      if (
        !g.target ||
        g.target.hp <= 0 ||
        distance(g.target.pos, tower.rally) > 53 ||
        blocked.has(g.target)
      ) {
        g.target = this.nearestGate(tower.rally, 42, blocked)
      }
      const enemy = g.target
      const goal = enemy
        ? point(enemy.pos.x + 10, enemy.pos.y + 5)
        : point(tower.rally.x + 16 * (i - 1), tower.rally.y + (i % 2 ? 13 : -5))
      g.pos = approach(g.pos, goal, dt * 122)
      if (!enemy || distance(enemy.pos, g.pos) > 21) return
      blocked.add(enemy)
      if (g.cool <= 0) {
        this.emit({ type: 'tower.fire', towerKind: 'camp', siteId: tower.site.id })
        this.hurt(enemy, 'camp')
        g.cool = towers.camp.interval
      }
      if (enemy.hp > 0 && enemy.attack <= 0) {
        g.hp -= foes[enemy.kind].damage
        enemy.attack = 1
        this.effect(g.pos, 'hit')
        if (g.hp <= 0) {
          g.respawn = 6
          g.target = null
        }
      }
    })
  }

  private march(dt: number, blocked: Set<Enemy>) {
    for (const e of this.enemies) {
      if (e.hp <= 0) continue
      e.hit = Math.max(0, e.hit - dt)
      e.attack -= dt
      if (e.kind === 'shaman' && (e.heal -= dt) <= 0) {
        e.heal = 3
        for (const ally of this.enemies) {
          if (ally.hp > 0 && ally.hp < foes[ally.kind].hp && distance(ally.pos, e.pos) <= 95) {
            ally.hp = Math.min(foes[ally.kind].hp, ally.hp + 18)
            this.effect(ally.pos, 'heal')
          }
        }
      }
      if (blocked.has(e)) continue
      e.progress += dt * foes[e.kind].speed
      e.pos = onRoad(e.progress, e.lane)
      if (e.progress >= routeLength) {
        this.lives = Math.max(0, this.lives - foes[e.kind].loss)
        this.effect(e.pos, 'leak', foes[e.kind].loss)
        this.emit({ type: 'enemy.leak', enemyId: e.id, loss: foes[e.kind].loss })
        e.hp = 0
      }
    }
    this.enemies = this.enemies.filter((e) => e.hp > 0)
  }

  update(dt: number) {
    if (this.ended) return
    this.time += dt
    this.effects = this.effects.filter((e) => (e.age += dt) < 0.65)
    if (this.untilWave > 0) {
      if (this.untilWave <= dt) {
        this.launch(false)
      } else this.untilWave -= dt
    }
    const wave = waves[this.wave - 1]
    if (wave && this.spawned < wave.units.length && (this.untilSpawn -= dt) <= 0) {
      this.spawn(wave.units[this.spawned++]!)
      this.untilSpawn += wave.gap
      if (this.spawned === wave.units.length && this.wave < waves.length) this.untilWave = 12
    }
    this.projectiles(dt)
    const blocked = new Set<Enemy>()
    for (const tower of this.built.values()) {
      tower.age += dt
      if (tower.kind === 'camp') this.skirmish(tower, dt, blocked)
      else this.fire(tower, dt)
    }
    this.march(dt, blocked)
    if (this.lives === 0) {
      this.phase = 'lost'
      this.emit({ type: 'battle.lose', wave: this.wave })
    } else if (wave && this.wave === waves.length && this.spawned === wave.units.length && !this.enemies.length) {
      this.phase = 'won'
      this.emit({ type: 'battle.win', wave: this.wave })
    }
  }
}
