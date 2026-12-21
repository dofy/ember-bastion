import { distance, point, route, spawn, viewport, type Point, type View } from '../world.ts'
import type { FoeKind } from './roster.ts'

export const entryX = 74
export const entryProgress = entryX - spawn.x

/**
 * Upright screen -Y hover offset (in logical px, before unitScale) for elevated enemies.
 * Ground contact shadow and boss rune ring remain anchored at (0, 0) on the road.
 */
export function unitHoverOffset(kind: FoeKind): number {
  switch (kind) {
    case 'gargoyle':
      return -26
    case 'boss_velsara':
      return -34
    case 'wraith':
      return -6
    default:
      return 0
  }
}

// Forward reach of the upright artwork (right, top), including hover elevation,
// wings, crest, weapons, shadow and glow. Portrait rotates the road, never the sprites.
const reach: Record<FoeKind, [number, number]> = {
  imp: [17, 28],
  brute: [21, 38],
  knight: [20, 42],
  wolf: [27, 37],
  shaman: [31, 46],
  ogre: [34, 60],
  gargoyle: [32, 68],
  wraith: [24, 52],
  beetle: [48, 48],
  golem: [48, 68],
  shard: [48, 48],
  boss_grulk: [69, 88],
  boss_skarg: [68, 96],
  boss_velsara: [73, 122],
  boss_valkorn: [76, 136],
}

export const unitScale = (view: View) => Math.max(1, Math.min(1.44, 0.73 / view.scale))

export function entrance(view = viewport(1280, 720, 1), clearance = 0) {
  const edge = view.world(point(0, view.height)).x
  return (kind: FoeKind) => {
    const extent = reach[kind][view.portrait ? 1 : 0]
    return edge - spawn.x - Math.max(clearance, extent * unitScale(view)) - 1 / view.scale
  }
}

export function measureRoad(route: Point[]) {
  const lengths = [0]
  for (let i = 1; i < route.length; i++) {
    lengths.push(lengths[i - 1]! + distance(route[i - 1]!, route[i]!))
  }
  const routeLength = lengths.at(-1)!

  function onRoad(progress: number, lane = 0): Point {
    let lo = 0
    let hi = route.length - 1
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (lengths[mid]! <= progress) lo = mid
      else hi = mid
    }
    const a = route[lo]!
    const b = route[hi]!
    const length = lengths[hi]! - lengths[lo]!
    const t = Math.max(0, Math.min(1, (progress - lengths[lo]!) / length))
    // Lanes on the straight extension cross at exactly the same x. Blend
    // back into the original road normal by the first authored waypoint.
    const lateral = progress < 0 ? lane * Math.max(0, 1 - progress / entryProgress) : lane
    return point(
      a.x + (b.x - a.x) * t - ((b.y - a.y) * lateral) / length + Math.min(0, progress),
      a.y + (b.y - a.y) * t + ((b.x - a.x) * lane) / length,
    )
  }

  function nearestRoad(p: Point) {
    let best = 0
    for (let i = 1; i < route.length; i++) {
      if (distance(p, route[i]!) < distance(p, route[best]!)) best = i
    }
    return route[best]!
  }

  return { route, routeLength, onRoad, nearestRoad }
}
export const windmillRoad = measureRoad(route)
export const { routeLength, onRoad, nearestRoad } = windmillRoad
