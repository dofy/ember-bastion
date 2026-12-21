import { measureRoad, windmillRoad } from '../battle/path.ts'
import {
  point,
  gate,
  sites,
  spawn,
  bridgeCenter,
  stream,
  sampleCurve,
  type Site,
  type Point,
} from '../world.ts'

export type Field = ReturnType<typeof measureRoad> & {
  sites: readonly Site[]
  startFraction: number
  gate: Point
  stream: typeof stream
  bridge: Point | null
  theme: 'windmill' | 'jade' | 'wheat' | 'beacons' | 'span' | 'citadel' | 'ruins' | 'causeway' | 'grove'
    | 'cinderrock' | 'forgegate' | 'throne' | 'vault' | 'isles'
}
export const millField: Field = {
  theme: 'windmill',
  startFraction: 0.7,
  sites,
  gate,
  stream,
  bridge: bridgeCenter,
  ...windmillRoad,
}
function pad(id: string, name: string, x: number, y: number): Site {
  return { id, name, x, y, detail: name }
}
const eastGate = point(1080, 248)
const crossing = point(636, 358)
export const jadeField: Field = {
  theme: 'jade',
  startFraction: 0.75,
  gate: eastGate,
  bridge: crossing,
  stream: sampleCurve([
    point(766, -1200),
    point(731, -38),
    point(681, 58),
    point(600, 150),
    point(635, 250),
    point(636, 286),
    crossing,
    point(636, 449),
    point(676, 550),
    point(649, 625),
    point(552, 745),
    point(540, 1650),
  ]).map((p) => ({
    ...p,
    widthScale: 0.82 + 0.18 * Math.min(1, Math.max(0, (Math.abs(p.y - crossing.y) - 80) / 90)),
  })),
  ...measureRoad(
    sampleCurve([
      spawn,
      point(195, 413),
      point(267, 376),
      point(258, 227),
      point(332, 160),
      point(431, 184),
      point(469, 301),
      point(531, 355),
      crossing,
      point(742, 359),
      point(814, 409),
      point(823, 533),
      point(899, 586),
      point(1023, 551),
      point(1060, 444),
      point(1005, 354),
      eastGate,
    ]),
  ),
  sites: [
    pad('willow', '柳坡', 174, 292),
    pad('shoal', '浅滩', 363, 300),
    pad('post', '巡关亭', 354, 466),
    pad('cliff', '断崖', 494, 479),
    pad('fern', '蕨林', 774, 240),
    pad('delta', '三角洲', 928, 433),
    pad('quay', '西埠', 791, 606),
    pad('palisade', '东垒', 918, 251),
  ],
}
const wheatGate = point(1080, 293)
export const wheatField: Field = {
  theme: 'wheat',
  startFraction: 0.865,
  gate: wheatGate,
  stream: [],
  bridge: null,
  ...measureRoad(
    sampleCurve([
      spawn,
      point(206, 413),
      point(332, 311),
      point(262, 200),
      point(364, 155),
      point(500, 218),
      point(501, 381),
      point(441, 508),
      point(553, 589),
      point(697, 553),
      point(758, 411),
      point(686, 235),
      point(786, 164),
      point(886, 221),
      point(918, 400),
      point(990, 480),
      point(1070, 437),
      wheatGate,
    ]),
  ),
  sites: [
    pad('elm', '榆树坡', 180, 267),
    pad('orchard', '果园', 405, 251),
    pad('harvest', '晒谷场', 342, 457),
    pad('grain', '谷仓', 587, 452),
    pad('lane', '麦垄', 589, 224),
    pad('cross', '岔道', 793, 278),
    pad('sun', '向阳坡', 846, 562),
    pad('watch', '石岗', 987, 587),
  ],
}
