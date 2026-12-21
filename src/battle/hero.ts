import { distance, point, type Point } from '../world.ts'
import { onRoad, routeLength } from './path.ts'

export const heroIds = ['hero_kaelen', 'hero_elara', 'hero_borrik'] as const
export type HeroId = typeof heroIds[number]
export const heroId = heroIds[0]
export function heroUnlocked(id: unknown): id is HeroId {
  return heroIds.some((hero) => hero === id)
}

export function experience(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) ? Math.max(0, Math.min(90, value)) : 0
}

export function heroXpFor(id: HeroId, data: { heroXp: number; heroXpById?: Partial<Record<HeroId, number>> }) {
  const xp = experience(data.heroXpById?.[id])
  return id === heroId ? Math.max(xp, experience(data.heroXp)) : xp
}

export const powers = {
  move: { name: '英雄', hint: '点道路移动，自动迎敌', cd: 0, radius: 142 },
  slash: { name: '余烬斩击', hint: '点选挥剑方向，扇形斩击', cd: 12, radius: 117 },
  horn: { name: '王者号角', hint: '点战场吹响，周围友军增伤 7 秒', cd: 23, radius: 205 },
  starfall: { name: '星陨阵', hint: '点敌群，星光轰击地空敌军', cd: 15, radius: 110 },
  roots: { name: '月光缠绕', hint: '点地面敌军，定身 4 秒，首领免疫', cd: 20, radius: 105 },
  quake: { name: '裂地重击', hint: '点战场，重击身边地敌，眩晕 2 秒', cd: 13, radius: 115 },
  bulwark: { name: '炉火铁壁', hint: '点战场，自身减伤 60% 持续 6 秒', cd: 22, radius: 36 },
  rain: { name: '余烬天火', hint: '点选区域，四枚陨星追击', cd: 45, radius: 105 },
  aid: { name: '召唤民兵', hint: '点选道路，两人驻守 12 秒', cd: 15, radius: 42 },
} as const
export type Power = keyof typeof powers
export type Targeting = Power | 'rally'
export const heroes = {
  hero_kaelen: {
    name: '凯兰', title: '圣火游侠', role: '近战拦截 · 长弓对空',
    hp: 145, growth: 12, range: powers.move.radius, skills: ['slash', 'horn'],
  },
  hero_elara: {
    name: '艾拉莉雅', title: '银树魔导师', role: '远程魔法 · 对空控场',
    hp: 100, growth: 9, range: 195, skills: ['starfall', 'roots'],
  },
  hero_borrik: {
    name: '博瑞克', title: '铁须战锤', role: '重甲近战 · 仅对地',
    hp: 215, growth: 18, range: 34, skills: ['quake', 'bulwark'],
  },
} as const
export const selfCentered = (key: Targeting) => key === 'horn' || key === 'quake' || key === 'bulwark'
export const powersOrder = ['move', 'rain', 'aid', ...heroes[heroId].skills] as const
export const respawnSeconds = 10

export function approach(p: Point, q: Point, step: number) {
  const t = Math.min(1, step / Math.max(0.001, distance(p, q)))
  return point(p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t)
}

export class Warden {
  pos = onRoad(routeLength * 0.7)
  destination = this.pos
  look = point(this.pos.x - 30, this.pos.y)
  hp: number
  xp: number
  readonly id: HeroId
  readonly order: readonly Power[]
  readonly levelCap: number
  constructor(xp = 0, levelCap = 10, start?: Point, id: HeroId = heroId) {
    this.id = id
    this.order = id === heroId ? powersOrder : ['move', 'rain', 'aid', ...this.spec.skills]
    for (const key of this.spec.skills) this.cooldown[key] = 0
    if (start) {
      this.pos = this.destination = start
      this.look = point(start.x - 30, start.y)
    }
    this.levelCap = Math.max(1, Math.min(10, levelCap))
    this.xp = Math.max(0, Math.min(this.maxXp, xp))
    this.hp = this.maxHp
  }
  get maxXp() {
    return (this.levelCap - 1) * 10
  }
  revive = 0
  cool = 0
  swing = 0
  ranged = false
  lookHover = 0
  buff = 0
  shield = 0
  // Keep the original five keys and their order for deterministic Kaelen replays.
  cooldown: Partial<Record<Power, number>> & Record<'move' | 'slash' | 'horn' | 'rain' | 'aid', number> =
    { move: 0, slash: 0, horn: 0, rain: 0, aid: 0 }
  remaining(key: Power) {
    return this.cooldown[key] ?? 0
  }
  get spec() {
    return heroes[this.id]
  }
  get level() {
    return Math.min(this.levelCap, 1 + Math.floor(this.xp / 10))
  }
  get maxHp() {
    return this.spec.hp + (this.level - 1) * this.spec.growth
  }
  get moving() {
    return distance(this.destination, this.pos) > 0.01
  }
  earn(personal: boolean) {
    const was = this.maxHp
    this.xp = Math.min(this.maxXp, this.xp + (personal ? 2 : 1))
    if (this.hp > 0) this.hp += this.maxHp - was
    return was < this.maxHp
  }
  hurt(damage: number) {
    this.hp = Math.max(0, this.hp - (this.shield ? Math.round(damage * 0.4) : damage))
    if (!this.hp) {
      this.revive = respawnSeconds
      this.shield = 0
    }
  }
  tick(dt: number) {
    for (const key of this.order) this.cooldown[key] = Math.max(0, this.remaining(key) - dt)
    this.shield = Math.max(0, this.shield - dt)
    this.cool = Math.max(0, this.cool - dt)
    this.swing = Math.max(0, this.swing - dt)
    this.buff = Math.max(0, this.buff - dt)
    if (this.hp <= 0) {
      this.revive = Math.max(0, this.revive - dt)
      if (this.revive === 0) this.hp = this.maxHp
    } else if (this.moving) {
      this.look = this.destination
      this.pos = approach(this.pos, this.destination, dt * 180)
    }
  }
}
