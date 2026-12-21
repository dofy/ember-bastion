import { point, type Point, type View } from '../world.ts'
import type { Field } from './fields.ts'
import type { Battle } from '../battle/game.ts'

const clues = {
  mill: ['egg.s01.windmill_meal', 5, '当心，今天的面包跑得比风快！'],
  waterfall: ['egg.s01.waterfall_vault', 6, '洗亮一颗，抵十条鱼！'],
  sheep: ['egg.s01.fluffy_sheep', 7, '再戳就要剪秃啦！'],
  warden: ['egg.s02.bridge_warden', 4, '今日洗桥，雨伞自备！'],
  sparkle: ['egg.s02.river_skillet', 5, '今日不下锅，改下水！'],
  oak: ['egg.s03.sleepy_oak', 6, '急……什么……我们……刚说完……早安……'],
  straw: ['egg.s03.hay_scarecrow', 5, '别吵，今天麦田归我守！'],
} as const
type Key = keyof typeof clues
export type Landmark = { key: Key; feet: Point; screen: Point }
export const millFoot = (v: View) =>
  v.portrait ? point(102, 952) : point(v.scale < 0.48 ? 363 : 332, Math.max(166, (70 - v.top) / v.scale + 69))

// Project upright scenery only once. Input uses CSS pixels, independent of DPR.
export function landmarks(view: View, theme: Field['theme']) {
  const spot = (key: Key, feet: Point): Landmark => ({
    key,
    feet,
    screen: point(view.left + feet.x * view.scale, view.top + feet.y * view.scale),
  })
  const barn = millFoot(view)
  if (theme === 'windmill')
    return [
      spot('mill', point(barn.x, barn.y - 69)),
      spot(
        'waterfall',
        view.portrait ? point(161, 1095) : point(118, Math.max(140, (78 - view.top) / view.scale)),
      ),
      spot('sheep', view.project(point(1154, 510))),
    ]
  if (theme === 'jade')
    return [spot('warden', view.project(point(543, 320))), spot('sparkle', view.project(point(651, 498)))]
  return [spot('oak', view.project(point(935, 174))), spot('straw', view.project(point(194, 510)))]
}
export function landmarkAt(spots: Landmark[], p: Point) {
  return spots.find(({ screen }) => Math.max(Math.abs(screen.x - p.x), Math.abs(screen.y - p.y)) <= 22.5)
}

export class Discoveries {
  elapsed = 0
  private last = -Infinity
  private chain?: Key
  private count = 0
  private readonly played = new Map<Key, number>()
  active: Key | null = null
  get age() {
    return this.active ? this.elapsed - this.played.get(this.active)! : Infinity
  }
  progress(key: Key, now: number) {
    return this.chain === key && now - this.last <= 2500 ? this.count / clues[key][1] : 0
  }
  tap(game: Battle, key: Key, now: number) {
    const [id, threshold, line] = clues[key]
    const previous = this.played.get(key)
    if (game.ended || (previous !== undefined && this.elapsed - previous < 8)) return
    if (this.chain !== key || now - this.last > 2500) this.count = 0
    this.chain = key
    this.last = now
    if (++this.count < threshold) return
    this.count = 0
    this.active = key
    this.played.set(key, this.elapsed)
    if (key === 'waterfall' && game.mission.mode === 'campaign' && previous === undefined) game.gold += 10
    return { id, line }
  }
}
