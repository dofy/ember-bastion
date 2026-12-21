import { point, type Point, type View, type WaveMarkerOptions } from '../world.ts'
import type { Field } from './fields.ts'
import type { Battle } from '../battle/game.ts'
import { localFinds } from './gates.ts'

const signal = ['egg.s04.seven_beacons', 3, '白狼盖印，山路放行！'] as const
const chime = ['egg.s07.glow_chime', 4, '森林听见了你的旋律。'] as const
const marsh = ['egg.s08.marsh_lights', 3, '别盯着水里看，下面只有打呼噜的鱼。'] as const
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
  m1: chime,
  m2: chime,
  m3: chime,
  m4: chime,
  cloak: ['egg.s07.cloak_rock', 5, '别催，石头也要晾干呀！'],
  wisp1: marsh,
  wisp2: marsh,
  wisp3: marsh,
  spider: ['egg.s08.tiny_spider', 4, '今天这份外卖太硬核了！'],
  mirror: ['egg.s09.mirror_basin', 5, '镜中所见，未必尽是既定命运。'],
  basket: ['egg.s09.elven_bread', 5, '三块入库，一块收租！'],
  sign: ['egg.s10.walk_sign', 5, '新鞋试走，鞋底保熟！'],
  fisher: ['egg.s10.lava_fish', 5, '今天又只能啃硬干粮了！'],
  eagles: ['egg.s11.great_eagles', 3, '加急件，请趁热拆！'],
  anvil: ['egg.s11.anvil_sparks', 6, '好钢得趁热敲！'],
  fissure: ['egg.s12.fiery_farewell', 6, '王座歇业，花圃开张！'],
  shutter: ['egg.s12.sore_eye', 8, '灰尘太多，风箱请假！'],
  banner: ['egg.s12.horn_banner', 3, '今日并非落幕之时！'],
  drake: [localFinds['secret-01'], 6, '谁偷拿了我一枚铜板？！'],
  owl: [localFinds['secret-02'], 5, '群星铭记每一位守望者。'],
} as const
const fires = ['west', 'middle', 'east'] as const
const chimes = ['m1', 'm2', 'm3', 'm4'] as const
const wisps = ['wisp1', 'wisp2', 'wisp3'] as const
export type Key = keyof typeof clues
export function beacon(key: Key) {
  return fires.some((k) => k === key)
}
export function mushroom(key: Key) {
  return chimes.some((k) => k === key)
}
export function marshLight(key: Key) {
  return wisps.some((k) => k === key)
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
  if (theme === 'vault') return [at('drake', 1150, 582)]
  if (theme === 'isles') return [at('owl', 740, 155)]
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
  if (theme === 'ruins')
    return view.portrait
      ? [
          at('m1', 216, 622),
          at('m2', 298, 634),
          at('m3', 382, 628),
          at('m4', 466, 616),
          at('cloak', 1106, 566),
        ]
      : [
          at('m1', 186, 574),
          at('m2', 268, 622),
          at('m3', 356, 636),
          at('m4', 446, 628),
          at('cloak', 1106, 566),
        ]
  if (theme === 'causeway')
    return view.portrait
      ? [
          at('wisp1', 640, 182),
          at('wisp2', 640, 496),
          at('wisp3', 626, 618),
          at('spider', 1192, 540),
        ]
      : [
          at('wisp1', 640, 178),
          at('wisp2', 640, 488),
          at('wisp3', 622, 608),
          at('spider', 1192, 540),
        ]
  if (theme === 'grove')
    return view.portrait
      ? [at('mirror', 250, 146), at('basket', 1114, 592)]
      : [at('mirror', 210, 148), at('basket', 1128, 560)]
  if (theme === 'cinderrock')
    return view.portrait
      ? [at('sign', 1100, 134), at('fisher', 403, 660)]
      : [at('sign', 1190, 289), at('fisher', 170, 493)]
  if (theme === 'forgegate')
    return view.portrait
      ? [at('eagles', 1110, 611), at('anvil', 412, 641)]
      : [at('eagles', 1035, view.scale < 0.45 ? 224 : 166), at('anvil', 151, 496)]
  if (theme === 'throne')
    return view.portrait
      ? [at('fissure', 1149, 608), at('shutter', 1164, 313), at('banner', 1090, 157)]
      : [at('fissure', 919, view.scale < 0.45 ? 220 : 167), at('shutter', 1088, 223), at('banner', 1198, 353)]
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
  const obstacles = []
  if (field.theme === 'vault' || field.theme === 'isles') {
    const radius = Math.max(23, 39 * view.scale)
    for (const { x, y } of field.sites.map(view.screen))
      obstacles.push({ left: x - radius, right: x + radius, top: y - radius, bottom: y + radius })
  }
  return {
    obstacles,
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
  private extinguished = new Set<Key>()
  private readonly played = new Map<Key, number>()
  active: Key | null = null
  get age() {
    return this.active ? this.ageOf(this.active) : Infinity
  }
  ageOf(key: Key) {
    return this.elapsed - (this.played.get(key) ?? -Infinity)
  }
  progress(key: Key, now: number) {
    if (beacon(key)) return this.chain === 'west' && fires.slice(0, this.count).some((k) => k === key) ? 1 : 0
    if (mushroom(key)) return this.chain === 'm1' && chimes.slice(0, this.count).some((k) => k === key) ? 1 : 0
    if (marshLight(key)) return this.extinguished.has(key) ? 1 : 0
    return this.chain === key && now - this.last <= 2500 ? this.count / clues[key][1] : 0
  }
  tap(game: Battle, key: Key, now: number) {
    const [id, threshold, line] = clues[key]
    if ((key === 'drake' && game.field.theme !== 'vault') ||
        (key === 'owl' && game.field.theme !== 'isles')) return
    const isBeacon = beacon(key)
    const isChime = mushroom(key)
    const isMarsh = marshLight(key)
    const token: Key = isBeacon ? 'west' : isChime ? 'm1' : isMarsh ? 'wisp1' : key
    const previous = this.played.get(token)
    if (game.ended || (previous !== undefined && this.elapsed - previous < 8)) return
    if (key === 'eagles' && game.wave < 4) return
    if (key === 'banner' && !game.valkornEntered) return
    if (key === 'tally') {
      const kinds = new Set([...game.built.values()].map((tower) => tower.kind))
      if (!kinds.has('bow') || !kinds.has('camp') || game.patrolKills < 20) return
    }
    if (isMarsh) {
      if (this.chain !== token) {
        this.extinguished.clear()
        this.chain = token
      }
      this.extinguished.add(key)
      this.last = now
      if (this.extinguished.size < threshold) return
      this.extinguished.clear()
      this.chain = undefined
      this.active = token
      this.played.set(token, this.elapsed)
      return { id, line }
    }
    const ordered = isBeacon ? fires : isChime ? chimes : null
    if (this.chain !== token || (!ordered && now - this.last > 2500)) this.count = 0
    if (ordered && key !== ordered[this.count]) {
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
