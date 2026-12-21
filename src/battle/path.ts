import { distance, point, route, spawn, type Point } from '../world.ts'

// The first waypoint stays at the bridge. Combat starts just inside the
// map, independent of letterboxing, orientation and pixel ratio.
export const entryX = 60
export const entryProgress = entryX - spawn.x
export const approachSeconds = 0.7
export const approachLength = 440

// Match the unit's normal marching speed at the join (remaining = 0).
export function approachProgress(remaining: number, speed: number) {
  const fraction = remaining / approachSeconds
  return entryProgress - speed * remaining - (approachLength - speed * approachSeconds) * fraction ** 2
}

// Measure in world units once. Canvas size and orientation never enter combat.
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
