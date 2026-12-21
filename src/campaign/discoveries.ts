import { point, type Point, type View, type WaveMarkerOptions } from '../world.ts'
import type { Field } from './fields.ts'
import type { Battle } from '../battle/game.ts'

const signal = ['egg.s04.seven_beacons', 3, '白狼盖印，山路放行！'] as const
const clues = {
  mill: ['egg.s01.windmill_meal', 5, '当心，今天的面包跑得比风快！'],
  waterfall: ['egg.s01.waterfall_vault', 6, '洗亮一颗，抵十条鱼！'],
  sheep: ['egg.s01.fluffy_sheep', 7, '再戳就要剪秃啦！'],
  warden: ['egg.s02.bridge_warden', 4, '今日洗桥，雨伞自备！'],
  sparkle: ['egg.s02.river_skillet', 5, '今日不下锅，改下水！'],
  oak: ['egg.s03.sleepy_oak', 6, '急……什么……我们……刚说完……早安……'],
  west: signal,
  middle: signal,
  east: signal,
  recruit: ['egg.s04.snow_recruit', 5, '报告长官，冰雪步兵已就位！'],
  moon: ['egg.s05.moon_door', 4, '寒夜特供，杯子请还！'],
  ball: ['egg.s05.snow_bowling', 4, '十瓶全中！'],
  tally: ['egg.s06.tally_board', 1, '本场胜者，松果仓库！'],
  mug: ['egg.s06.frozen_mug', 5, '矮人麦酒，冰镇过头了！'],
  straw: ['egg.s03.hay_scarecrow', 5, '别吵，今天麦田归我守！'],
} as const
const fires = ['west', 'middle', 'east'] as const
export type Key = keyof typeof clues
export function beacon(key: Key) {
  return fires.some((k) => k === key)
}
export type Landmark = { key: Key; feet: Point; screen: Point }
export const millFoot = (v: View) =>
  v.portrait
    ? point(102, 952)
    : point(v.scale < 0.48 ? 363 : 332, Math.max(166, (70 + v.insets.top - v.top) / v.scale + 69))

// Project upright scenery only once. Input uses CSS pixels, independent of DPR.
export function landmarks(view: View, theme: Field['theme']) {
  const spot = (key: Key, feet: Point): Landmark => ({
    key,
    feet,
    screen: point(view.left + feet.x * view.scale, view.top + feet.y * view.scale),
  })
  const at = (key: Key, x: number, y: number) => spot(key, view.project(point(x, y)))
  if (theme === 'beacons') {
    const ridge = view.portrait
      ? [at('west', 745, 92), at('middle', 350, 179), at('east', 548, 628)]
      : [at('west', 132, 213), at('middle', 639, 183), at('east', 762, 155)]
    return [...ridge, at('recruit', 645, 341)]
  }
  if (theme === 'span')
    return view.portrait
      ? [at('moon', 514, 96), at('ball', 1100, 614)]
      : [at('moon', 98, 288), at('ball', 774, 111)]
  if (theme === 'citadel')
    return [at('tally', 574, 322), view.portrait ? at('mug', 1106, 597) : at('mug', 1146, 444)]
  const barn = millFoot(view)
  if (theme === 'windmill')
    return [
      spot('mill', point(barn.x, barn.y - 69)),
      spot(
        'waterfall',
        view.portrait ? point(161, 1095) : point(118, Math.max(140, (78 + view.insets.top - view.top) / view.scale)),
      ),
      spot('sheep', view.project(point(1154, 510))),
    ]
  if (theme === 'jade')
    return [spot('warden', view.project(point(543, 320))), spot('sparkle', view.project(point(651, 498)))]
  return [spot('oak', view.project(point(935, 174))), spot('straw', view.project(point(194, 510)))]
}
export function markerAvoidance(view: View, field: Field): WaveMarkerOptions {
  const heroFoot = field.onRoad(field.routeLength * field.startFraction)
  const heroScreen = view.screen(heroFoot)
  const heroHitCenter = point(heroScreen.x, heroScreen.y - 14 * view.scale)
  return {
    avoidWorld: [heroFoot],
    avoidScreen: [heroHitCenter, ...landmarks(view, field.theme).map((spot) => spot.screen)],
    stream: field.stream,
  }
}

export function landmarkAt(spots: Landmark[], p: Point) {
  return spots.find(({ screen }) => Math.max(Math.abs(screen.x - p.x), Math.abs(screen.y - p.y)) <= 22.5)
}

export class Discoveries {
  elapsed = 0
  private last = -Infinity
  private chain: Key | undefined
  private count = 0
  private readonly played = new Map<Key, number>()
  active: Key | null = null
  get age() {
    return this.active ? this.elapsed - this.played.get(this.active)! : Infinity
  }
  progress(key: Key, now: number) {
    if (beacon(key)) return this.chain === 'west' && fires.slice(0, this.count).some((k) => k === key) ? 1 : 0
    return this.chain === key && now - this.last <= 2500 ? this.count / clues[key][1] : 0
  }
  tap(game: Battle, key: Key, now: number) {
    const [id, threshold, line] = clues[key]
    const token = beacon(key) ? 'west' : key
    const previous = this.played.get(token)
    if (game.ended || (previous !== undefined && this.elapsed - previous < 8)) return
    if (key === 'tally') {
      const kinds = new Set([...game.built.values()].map((tower) => tower.kind))
      if (!kinds.has('bow') || !kinds.has('camp') || game.patrolKills < 20) return
    }
    if (this.chain !== token || (!beacon(key) && now - this.last > 2500)) this.count = 0
    if (beacon(key) && key !== fires[this.count]) {
      this.count = 0
      this.chain = undefined
      return
    }
    this.chain = token
    this.last = now
    if (++this.count < threshold) return
    this.count = 0
    this.active = token
    this.played.set(token, this.elapsed)
    if (key === 'waterfall' && game.mission.mode === 'campaign' && previous === undefined) game.gold += 10
    return { id, line }
  }
}
