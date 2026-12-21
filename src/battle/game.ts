import { distance, point, type Point, type Site, type View } from '../world.ts'
import { afflict, fire, impact, upgradeGuards } from './arsenal.ts'
import { forms, nextForm, saleValue, type Upgrade, type Form } from './growth.ts'
import { Warden, approach, type Power } from './hero.ts'
import { applyPower, guards, updatePowers, type Lava, type Meteor, type Reinforcements } from './abilities.ts'
import { erupt, hurtGuard, updateAshfalls, valkorn, type Ashfall } from './obsidian.ts'
import type { BattleEvent, BattleEventListener, DamageSource } from './events.ts'
import { foes, isBoss, towers, type FoeKind, type TowerKind } from './roster.ts'
import { entrance, entryProgress, unitHoverOffset } from './path.ts'
import { canTargetFoe, type AttackChannel } from './targeting.ts'

const guardChannel: AttackChannel = { type: 'guard' }

import { first, isSecret, prepare, restricted, type Mission, type Orders, type Progress } from '../campaign/rules.ts'
import { bonus, readTalents, type Talents } from '../campaign/talents.ts'

export type Enemy = {
  maxHp?: number
  roar?: number
  hammer?: number
  throwIce?: number
  breath?: number
  ash?: number
  escorted?: boolean
  haste?: number
  id: number
  kind: FoeKind
  hp: number
  progress: number
  pos: Point
  lane: number
  attack: number
  heal: number
  hit: number
  poison?: number
  poisonTick?: number
  hex?: number
  root?: number
  stun?: number
}
export type Guard = {
  maxHp: number
  chill?: number
  buff: number
  pos: Point
  hp: number
  target: Enemy | null
  cool: number
  respawn: number
}
export type Tower = {
  site: Site
  form: Form
  spent: number
  frozen: number
  mist: number
  hold?: { id: number; progress: number; until: number } | undefined
  volleys: number
  buff: number
  ward: number
  kind: TowerKind
  cool: number
  age: number
  target: Enemy | null
  rally: Point
  guards: Guard[]
}
export type Shot = {
  form: Form
  damage: number
  from: Point
  to: Point
  target: Enemy
  kind: TowerKind
  age: number
  duration: number
}
export type Effect = {
  pos: Point
  kind:
    | 'frost'
    | 'thaw'
    | 'mist'
    | 'escort'
    | 'eruption'
    | 'shatter'
    | 'ashImpact'
    | 'gold'
    | 'burst'
    | 'heal'
    | 'build'
    | 'hit'
    | 'leak'
    | 'move'
    | 'slash'
    | 'horn'
    | 'starfall'
    | 'roots'
    | 'quake'
    | 'bulwark'
    | 'level'
    | 'beam'
    | 'bolt'
    | 'warp'
    | 'vine'
    | 'spin'
  from?: Point
  hover?: number
  fromHover?: number
  age: number
  value: number
}
type Phase = 'ready' | 'running' | 'won' | 'lost'
export const refund = (tower: Tower) => saleValue(tower.spent)

function damageAfterArmor(kind: DamageSource, foe: FoeKind, damage: number, penetration = 0, hex = false) {
  const stats = foes[foe]
  const protection =
    kind === 'spell' ? 0 : kind === 'magic' ? stats.resist : stats.armor * (hex ? 0.3 : 1) * (1 - penetration)
  return Math.round(damage * (1 - protection))
}

export function attackDamage(kind: TowerKind, foe: FoeKind) {
  return damageAfterArmor(kind, foe, towers[kind].damage)
}

export class Battle {
  readonly hero: Warden
  readonly mission: Mission
  readonly talents: Readonly<Talents>
  aid: Reinforcements[] = []
  meteors: Meteor[] = []
  ashfalls: Ashfall[] = []
  lava: Lava[] = []
  phase: Phase = 'ready'
  time = 0
  lives: number
  gold: number
  wave = 0
  untilWave = 0
  kills = 0
  patrolKills = 0
  valkornEntered = false
  ice: { from: Point; target: Tower; remaining: number } | null = null
  readonly built = new Map<Site['id'], Tower>()
  // Only enemies past the line participate in combat, even in area queries.
  private start: ReturnType<typeof entrance>
  entryElapsed = 0
  awaitingFirstEnemy = false
  approaching: Enemy[] = []
  enemies: Enemy[] = []
  private readonly seenFoes = new Set<FoeKind>()
  private pending: Enemy[] = []
  shots: Shot[] = []
  effects: Effect[] = []
  private sequence = 0
  private spawned = 0
  lastDelivery = -Infinity
  private untilSpawn = 0
  private readonly onEvent: BattleEventListener | undefined

  constructor(
    onEvent?: BattleEventListener,
    order: Orders = first,
    progress: Progress = { campaignStars: {}, heroXp: 0 },
  ) {
    this.onEvent = onEvent
    this.mission = prepare(order, progress)
    this.start = entrance(undefined, isSecret(order.stage) ? 64 : 0)
    const levels = readTalents(progress.talents, progress.campaignStars)
    for (const kind of Object.keys(levels) as (keyof Talents)[]) {
      if (kind === 'rain' || kind === 'aid') {
        if (restricted(order.mode, kind)) delete levels[kind]
      } else if (!this.mission.towers.includes(kind)) delete levels[kind]
    }
    this.talents = Object.freeze(levels)
    this.lives = this.mission.lives
    this.gold = this.mission.gold
    this.hero = new Warden(
      this.mission.heroXp,
      this.mission.levelCap,
      this.field.onRoad(this.field.routeLength * this.field.startFraction),
      this.mission.hero,
    )
  }

  private emit(event: BattleEvent) {
    this.onEvent?.(event)
  }

  get field() {
    return this.mission.field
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

  setView(view: View) {
    this.start = entrance(view, isSecret(this.mission.stage) ? 64 : 0)
  }

  // Always start from an unmodified tier, including previews and both Lv4 branches.
  towerForm(base: Form): Form {
    const stat = base.kind === 'bow' ? base.range : base.kind === 'camp' ? base.hp : base.damage
    const amount = bonus(this.talents, base.kind, stat)
    if (!amount) return base
    if (base.kind === 'bow') return { ...base, range: base.range + amount }
    if (base.kind === 'camp') {
      const hp = base.hp + amount
      return { ...base, hp, detail: base.detail.replace('生命 ' + base.hp, '生命 ' + hp) }
    }
    return { ...base, damage: base.damage + amount }
  }

  build(id: Site['id'], kind: TowerKind) {
    if (!this.mission.towers.includes(kind)) return false
    const spec = this.towerForm(forms[kind][0]!)
    const site = this.field.sites.find((s) => s.id === id)
    if (!site || this.ended || this.built.has(id) || this.gold < spec.cost) return false
    const rally = this.field.nearestRoad(site)
    this.built.set(id, {
      site,
      kind,
      form: spec,
      spent: spec.cost,
      age: 0,
      cool: 0,
      volleys: 0,
      frozen: 0,
      mist: 0,
      buff: 0,
      ward: 0,
      target: null,
      rally,
      guards: guards(site, spec.hp, kind === 'camp' ? 3 : 0),
    })
    this.gold -= spec.cost
    this.effect(site, 'build')
    this.emit({ type: 'tower.build', towerKind: kind, siteId: id })
    return true
  }

  upgradeOffer(tower: Tower, action: Upgrade) {
    if (!this.mission.towers.includes(tower.kind) || tower.form.level >= this.mission.maxTowerLevel) return
    const next = nextForm(tower.form, action)
    return next && this.towerForm(next)
  }

  upgrade(id: Site['id'], action: Upgrade = 'upgrade') {
    const tower = this.built.get(id)
    if (!tower || this.ended) return false
    const form = this.upgradeOffer(tower, action)
    if (!form || form.cost > this.gold) return false
    this.gold -= form.cost
    tower.spent += form.cost
    tower.form = form
    tower.volleys = 0
    tower.age = 0
    if (form.kind === 'camp') upgradeGuards(tower, form)
    if (form.kind === 'magic' && form.branch === 'b') tower.guards = guards(tower.site, form.hp, 1)
    this.effect(tower.site, 'build')
    this.emit({ type: 'tower.upgrade', towerKind: tower.kind, level: form.level, siteId: id })
    return true
  }

  cast(power: Power, pos: Point) {
    if (!applyPower(this, power, pos)) return false
    const heroId = this.mission.hero
    if (power === 'move') this.emit({ type: 'hero.move', heroId })
    else if (power === 'rain' || power === 'aid') this.emit({ type: 'spell.cast', spellId: power })
    else this.emit({ type: 'hero.skill', heroId, skillId: power })
    return true
  }

  sell(id: Site['id']) {
    const tower = this.built.get(id)
    if (!tower || this.ended) return false
    const amount = refund(tower)
    this.gold += amount
    this.built.delete(id)
    this.effect(tower.site, 'gold', amount)
    this.emit({ type: 'tower.sell', towerKind: tower.kind, siteId: id, refund: amount })
    return true
  }

  moveRally(id: Site['id'], p: Point) {
    const tower = this.built.get(id)
    const goal = this.field.nearestRoad(p)
    const offset = distance(p, goal)
    if (
      this.ended ||
      tower?.kind !== 'camp' ||
      !(offset <= 40) ||
      distance(tower.site, goal) > tower.form.range
    )
      return false
    tower.rally = goal
    for (const soldier of tower.guards) soldier.target = null
    this.emit({ type: 'tower.rally', towerKind: 'camp', siteId: id })
    return true
  }

  launch(early = true) {
    if (!this.canLaunch || this.wave >= this.mission.waves.length) return false
    if (early) this.gold += this.bonus
    this.untilWave = 0
    this.phase = 'running'
    this.wave++
    const wave = this.mission.waves[this.wave - 1]!
    if (wave.cargo) {
      this.gold += wave.cargo
      this.lastDelivery = this.time
      this.effect({ x: 206, y: 553 }, 'gold', wave.cargo)
    }
    this.awaitingFirstEnemy = this.wave === 1
    this.spawned = 1
    this.untilSpawn = wave.gap
    this.approaching.push(this.prepareEnemy(wave.units[0]!))
    const boss = wave.units.some(isBoss)
    this.emit({ type: 'wave.start', wave: this.wave, ...(early && this.wave > 1 ? { early } : {}), ...(boss ? { isBoss: true } : {}) })
    return true
  }

  effect(pos: Point, kind: Effect['kind'], value = 0, from?: Point, hover?: number, fromHover?: number) {
    this.effects.push({
      pos,
      kind,
      age: 0,
      value,
      ...(from ? { from } : {}),
      ...(hover ? { hover } : {}),
      ...(fromHover !== undefined ? { fromHover } : {}),
    })
  }

  private prepareEnemy(kind: FoeKind, progress = this.start(kind), offsetLane?: number): Enemy {
    const id = ++this.sequence
    const lane = offsetLane ?? [0, 10, -10, 5, -5][id % 5]!
    const maxHp = Math.round(foes[kind].hp * this.mission.hpScale)
    return {
      kind,
      id,
      lane,
      pos: this.field.onRoad(progress, lane),
      progress,
      hp: maxHp,
      maxHp,
      attack: 0,
      heal: 1.75,
      hit: 0,
    }
  }

  private queuePair(parent: Enemy, kind: 'gargoyle' | 'shard', gap: number) {
    const limit = Math.max(entryProgress, this.field.routeLength - 40)
    for (const side of [-1, 1]) {
      const progress = Math.max(entryProgress, Math.min(limit, parent.progress + side * gap))
      this.pending.push(this.prepareEnemy(kind, progress, side * 8))
    }
  }

  private marchIn(dt: number) {
    const wave = this.mission.waves[this.wave - 1]
    if (!wave) return
    for (const enemy of this.approaching) {
      enemy.progress += dt * foes[enemy.kind].speed
      enemy.pos = this.field.onRoad(enemy.progress, enemy.lane)
    }
    if (this.spawned < wave.units.length && (this.untilSpawn -= dt) <= 0) {
      this.approaching.push(this.prepareEnemy(wave.units[this.spawned++]!))
      this.untilSpawn += wave.gap
    }
  }

  nearestGate(pos: Point, radius: number, blocked?: Set<Enemy>, channel?: AttackChannel) {
    let target: Enemy | null = null
    for (const e of this.enemies) {
      if (
        e.hp > 0 &&
        (!channel || canTargetFoe(channel, e.kind)) &&
        (!target || e.progress > target.progress) &&
        !blocked?.has(e) &&
        distance(pos, e.pos) <= radius
      )
        target = e
    }
    return target
  }

  hurt(e: Enemy, kind: DamageSource, damage: number, penetration = 0, spellId?: 'rain' | 'aid') {
    if (e.hp <= 0 || e.progress < entryProgress || e.progress >= this.field.routeLength) return
    const channel = kind === 'hero' && this.hero.id === 'hero_elara' ? 'magic' : kind
    e.hp -= damageAfterArmor(channel, e.kind, damage, penetration, !!e.hex)
    e.hit = 0.07
    this.emit({ type: 'enemy.hit', sourceKind: kind, enemyId: e.id })
    if (e.hp <= 0) {
      this.gold += foes[e.kind].gold
      this.kills++
      if (kind === 'camp' || kind === 'bow') this.patrolKills++
      if (this.hero.earn(kind === 'hero')) this.effect(this.hero.pos, 'level', this.hero.level)
      if (e.kind === 'beetle') erupt(this, e.pos)
      if (e.kind === 'golem') {
        this.effect(e.pos, 'shatter')
        this.queuePair(e, 'shard', 16)
      }
      this.effect(e.pos, 'gold', foes[e.kind].gold, undefined, unitHoverOffset(e.kind))
      this.emit({
        type: 'enemy.death',
        enemyId: e.id,
        sourceKind: kind,
        ...(spellId ? { spellId } : {}),
        ...(isBoss(e.kind) ? { bossId: e.kind } : {}),
        foeKind: e.kind,
        flying: foes[e.kind].flying,
      })
    }
  }

  private projectiles(dt: number) {
    this.shots = this.shots.filter((s) => {
      s.age += dt
      if (s.target.hp > 0) s.to = s.target.pos
      if (s.age < s.duration) return true
      impact(this, s)
      return false
    })
  }

  skirmish(tower: Tower | Reinforcements, dt: number, blocked: Set<Enemy>, coolDt = dt) {
    const form = 'form' in tower ? tower.form : null
    if ('ward' in tower && form?.kind === 'camp' && form.branch === 'a' && (tower.ward -= coolDt) <= 0) {
      tower.ward = 3
      for (const g of tower.guards)
        if (g.hp > 0 && g.hp < g.maxHp) {
          g.hp = Math.min(g.maxHp, g.hp + 32)
          this.effect(g.pos, 'heal')
        }
    }
    tower.guards.forEach((g, i) => {
      g.buff = Math.max(0, g.buff - dt)
      if (g.hp <= 0) {
        if (!('site' in tower)) return
        g.respawn -= coolDt
        if (g.respawn > 0) return
        g.hp = g.maxHp
        g.pos = tower.site
      }
      if (g.chill) g.chill = Math.max(0, g.chill - dt)
      const pace = g.chill ? 0.4 : 1
      g.cool = Math.max(0, g.cool - coolDt * pace)
      if (
        !g.target ||
        g.target.hp <= 0 ||
        !canTargetFoe(guardChannel, g.target.kind) ||
        distance(g.target.pos, tower.rally) > 53 ||
        blocked.has(g.target)
      ) {
        g.target = this.nearestGate(tower.rally, 42, blocked, guardChannel)
      }
      const enemy = g.target
      const goal = enemy
        ? point(enemy.pos.x + 10, enemy.pos.y + 5)
        : point(tower.rally.x + 16 * (i - (tower.guards.length - 1) / 2), tower.rally.y + (i % 2 ? 13 : -5))
      g.pos = approach(g.pos, goal, dt * 122 * pace)
      if (!enemy || distance(enemy.pos, g.pos) > 21) return
      blocked.add(enemy)
      if (g.cool <= 0) {
        if ('site' in tower) this.emit({ type: 'tower.fire', towerKind: tower.kind, siteId: tower.site.id })
        const damage = Math.round((form?.kind === 'magic' ? 15 : (form?.damage ?? 10)) * (g.buff ? 1.45 : 1))
        if (form?.kind === 'camp' && form.branch === 'b') {
          this.effect(g.pos, 'spin')
          for (const foe of this.enemies)
            if (canTargetFoe(guardChannel, foe.kind) && distance(g.pos, foe.pos) <= 51)
              this.hurt(foe, 'camp', damage)
        } else if (form) this.hurt(enemy, form.kind, damage)
        else this.hurt(enemy, 'spell', damage, 0, 'aid')
        g.cool = form?.interval ?? 0.85
      }
      if (g.hp > 0 && enemy.hp > 0 && enemy.attack <= 0 && !enemy.stun) {
        enemy.attack = 1
        hurtGuard(this, g, foes[enemy.kind].damage)
      }
    })
  }

  thaw(id: string) {
    const tower = this.built.get(id)
    if (this.ended || !tower?.frozen) return false
    tower.frozen = 0
    this.effect(tower.site, 'thaw')
    this.emit({ type: 'ui.click' })
    return true
  }

  private skarg(e: Enemy, dt: number) {
    e.hammer = (e.hammer ?? 2.5) - dt
    e.throwIce = (e.throwIce ?? 1.3) - dt
    if (e.hammer <= 0) {
      e.hammer = 6
      this.effect(e.pos, 'frost', 156)
      for (const squad of [...this.built.values(), ...this.aid])
        for (const soldier of squad.guards)
          if (soldier.hp > 0 && distance(soldier.pos, e.pos) <= 156) soldier.chill = 3
    }
    if (e.throwIce <= 0) {
      e.throwIce = 5
      let nearest: Tower | undefined
      for (const tower of this.built.values())
        if (!nearest || distance(e.pos, tower.site) < distance(e.pos, nearest.site)) nearest = tower
      if (nearest) this.ice = { from: e.pos, target: nearest, remaining: 0.55 }
    }
  }

  private velsara(e: Enemy, dt: number) {
    e.breath = (e.breath ?? 2.2) - dt
    if (e.breath <= 0) {
      e.breath = 6.5
      const targets = [...this.built.values()]
        .sort((a, b) => distance(e.pos, a.site) - distance(e.pos, b.site))
        .slice(0, 2)
      for (const tower of targets) {
        tower.mist = 3.5
        this.effect(tower.site, 'mist', 0, e.pos, 0, unitHoverOffset('boss_velsara'))
      }
    }
    const maxHp = e.maxHp ?? foes[e.kind].hp
    if (!e.escorted && e.hp <= maxHp * 0.5) {
      e.escorted = true
      this.effect(e.pos, 'escort', 96, undefined, unitHoverOffset('boss_velsara'))
      this.queuePair(e, 'gargoyle', 36)
    }
  }

  private march(dt: number, blocked: Set<Enemy>) {
    for (const e of this.enemies) {
      if (e.hp <= 0) continue
      e.hit = Math.max(0, e.hit - dt)
      e.attack -= dt
      if (e.haste) e.haste = Math.max(0, e.haste - dt)
      if (e.kind === 'boss_skarg') this.skarg(e, dt)
      if (e.kind === 'boss_velsara') this.velsara(e, dt)
      if (e.kind === 'boss_valkorn') valkorn(this, e, dt)
      if (e.kind === 'boss_grulk') {
        e.roar = (e.roar ?? 2.6) - dt
        if (e.roar <= 0) {
          e.roar = 7
          for (const friend of this.enemies) {
            if (friend !== e && friend.hp > 0 && distance(friend.pos, e.pos) < 192) friend.haste = 4
          }
        }
      }
      if (e.kind === 'shaman' && (e.heal -= dt) <= 0) {
        e.heal = 3
        for (const ally of this.enemies) {
          const maxHp = ally.maxHp ?? foes[ally.kind].hp
          if (ally.hp > 0 && ally.hp < maxHp && distance(ally.pos, e.pos) <= 95) {
            ally.hp = Math.min(maxHp, ally.hp + 18)
            this.effect(ally.pos, 'heal', 0, undefined, unitHoverOffset(ally.kind))
          }
        }
      }
      if (e.root || e.stun) {
        if (e.root) e.root = Math.max(0, e.root - dt)
        if (e.stun) e.stun = Math.max(0, e.stun - dt)
        continue
      }
      if (blocked.has(e)) continue
      e.progress += dt * foes[e.kind].speed * (e.haste ? 1.45 : 1) * (e.poison ? 0.65 : 1)
      e.pos = this.field.onRoad(e.progress, e.lane)
      if (e.progress >= this.field.routeLength) {
        this.lives = Math.max(0, this.lives - foes[e.kind].loss)
        this.effect(e.pos, 'leak', foes[e.kind].loss, undefined, unitHoverOffset(e.kind))
        this.emit({ type: 'enemy.leak', enemyId: e.id, loss: foes[e.kind].loss })
        e.hp = 0
      }
    }
    this.enemies = this.enemies.filter((e) => e.hp > 0)
  }

  private enter(enemy: Enemy) {
    this.enemies.push(enemy)
    const foeKind = enemy.kind
    if (foeKind === 'shard' || this.seenFoes.has(foeKind)) return
    this.seenFoes.add(foeKind)
    this.emit({ type: 'enemy.enter', foeKind })
  }

  update(dt: number) {
    if (this.ended) return
    // Enter combat at the beginning of the tick after reaching the line.
    // Retain any fraction of a stride beyond it, then march exactly once.
    this.approaching = this.approaching.filter((enemy) => {
      if (enemy.progress < entryProgress) return true
      this.enter(enemy)
      if (enemy.kind === 'boss_valkorn') this.valkornEntered = true
      this.awaitingFirstEnemy = false
      return false
    })
    // The first march is presentation time only. Never advance cooldowns,
    // wave rewards, allied movement or the combat clock during this lead.
    if (this.awaitingFirstEnemy) {
      this.entryElapsed += dt
      this.marchIn(dt)
      return
    }
    this.time += dt
    this.effects = this.effects.filter((e) => (e.age += dt) < 0.65)
    if (this.untilWave > 0) {
      if (this.untilWave <= dt) {
        this.launch(false)
      } else this.untilWave -= dt
    }
    const wave = this.mission.waves[this.wave - 1]
    if (wave && !this.untilWave && this.spawned === wave.units.length &&
        !this.approaching.length && this.wave < this.mission.waves.length)
      this.untilWave = 12
    for (const e of this.enemies) afflict(this, e, dt)
    this.projectiles(dt)
    if (this.ice && (this.ice.remaining -= dt) <= 0) {
      // A replacement at the same foundation is a different tower.
      const { target } = this.ice
      if (this.built.get(target.site.id) === target) target.frozen = 3
      this.ice = null
    }
    const blocked = new Set<Enemy>()
    for (const tower of this.built.values()) {
      tower.age += dt
      tower.buff = Math.max(0, tower.buff - dt)
      const misted = tower.mist > 0
      if (misted) tower.mist = Math.max(0, tower.mist - dt)
      if (tower.frozen) {
        tower.frozen = Math.max(0, tower.frozen - dt)
        if (!tower.frozen) this.effect(tower.site, 'thaw')
        continue
      }
      const coolDt = misted ? dt * 0.5 : dt
      if (tower.guards.length) this.skirmish(tower, dt, blocked, coolDt)
      if (tower.kind !== 'camp' && fire(this, tower, dt, coolDt))
        this.emit({ type: 'tower.fire', towerKind: tower.kind, siteId: tower.site.id })
    }
    updatePowers(this, dt, blocked)
    if (this.ashfalls.length) updateAshfalls(this, dt)
    this.march(dt, blocked)
    this.marchIn(dt)
    // Summons join after all area damage and movement, but before the victory check.
    if (this.pending.length) {
      for (const enemy of this.pending) this.enter(enemy)
      this.pending.length = 0
    }
    if (this.lives === 0) {
      this.phase = 'lost'
      this.emit({ type: 'battle.lose', wave: this.wave })
    } else if (
      wave &&
      this.wave === this.mission.waves.length &&
      this.spawned === wave.units.length &&
      !this.approaching.length &&
      !this.enemies.length
    ) {
      this.phase = 'won'
      this.emit({ type: 'battle.win', wave: this.wave })
    }
  }
}
