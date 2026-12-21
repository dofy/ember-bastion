import { distance, point, type Point } from '../world.ts'
import { onRoad, routeLength } from './path.ts'

export const powers = {
  move: { name: '凯兰', hint: '点道路移动，自动迎敌', cd: 0, radius: 142 },
  slash: { name: '余烬斩击', hint: '点选挥剑方向，扇形斩击', cd: 12, radius: 117 },
  horn: { name: '王者号角', hint: '点战场吹响，周围友军增伤 7 秒', cd: 23, radius: 205 },
  rain: { name: '余烬天火', hint: '点选区域，四枚陨星追击', cd: 45, radius: 105 },
  aid: { name: '召唤民兵', hint: '点选道路，两人驻守 12 秒', cd: 15, radius: 42 },
} as const
export type Power = keyof typeof powers
export type Targeting = Power | 'rally'
export const powersOrder: Power[] = ['move', 'rain', 'aid', 'slash', 'horn']
export const respawnSeconds = 10
export const heroId = 'hero_kaelen'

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
  readonly levelCap: number
  constructor(xp = 0, levelCap = 10, start?: Point) {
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
  cooldown: Record<Power, number> = { move: 0, slash: 0, horn: 0, rain: 0, aid: 0 }
  get level() {
    return Math.min(this.levelCap, 1 + Math.floor(this.xp / 10))
  }
  get maxHp() {
    return 145 + (this.level - 1) * 12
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
    this.hp = Math.max(0, this.hp - damage)
    if (!this.hp) this.revive = respawnSeconds
  }
  tick(dt: number) {
    for (const key of powersOrder) this.cooldown[key] = Math.max(0, this.cooldown[key] - dt)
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
