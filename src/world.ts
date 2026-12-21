export type Point = { x: number; y: number }
export const point = (x: number, y: number): Point => ({ x, y })
export const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y)

// Coordinates on the valley floor. Upright scenery is projected at its feet.
export const gate = point(1053, 271)
export const sites = [
  { id: 'ford', x: 326, y: 276, name: '渡口', detail: '风车下的桥头，扼守入谷的隘口。' },
  { id: 'antler', x: 491, y: 331, name: '鹿角坪', detail: '两段山道在这里隔坡相望。' },
  { id: 'pine', x: 706, y: 147, name: '青松坡', detail: '俯瞰松林下的第一道急弯。' },
  { id: 'bank', x: 421, y: 532, name: '碎石滩', detail: '临近溪岸，正对山道下坡。' },
  { id: 'bend', x: 689, y: 462, name: '回风丘', detail: '三面环路，谷风在此回旋。' },
  { id: 'ridge', x: 788, y: 304, name: '白蕊岗', detail: '隔着山脊，可望见两条长坡。' },
  { id: 'meadow', x: 959, y: 579, name: '暮草甸', detail: '顺着最后一道弯望向城门。' },
  { id: 'gate', x: 1001, y: 442, name: '烽门前哨', detail: '抵达城门前的最后一道岗。' },
] as const
export type Site = Point & { id: string; name: string; detail: string }

export const spawn = point(85, 413)
export const bridgeCenter = point(197, spawn.y)
const road = [
  spawn,
  point(211, 413),
  point(298, 406),
  point(384, 350),
  point(441, 224),
  point(519, 175),
  point(615, 188),
  point(667, 263),
  point(643, 343),
  point(544, 433),
  point(525, 500),
  point(570, 561),
  point(703, 595),
  point(827, 559),
  point(872, 486),
  point(870, 378),
  point(916, 319),
  point(1012, 318),
  gate,
]
const river = [
  point(111, -436),
  point(104, -72),
  point(104, 62),
  point(135, 125),
  point(208, 213),
  point(198, 315),
  point(197, 356),
  bridgeCenter,
  point(197, 489),
  point(189, 539),
  point(194, 590),
  point(223, 636),
  point(282, 673),
  point(366, 706),
  point(469, 845),
  point(483, 1235),
]

// Interpolate through each waypoint, including the exact bridge and gate.
export function sampleCurve(nodes: Point[]): Point[] {
  const result: Point[] = []
  for (let i = 0; i < nodes.length - 1; i++) {
    const a = nodes[Math.max(0, i - 1)]!
    const b = nodes[i]!
    const c = nodes[i + 1]!
    const d = nodes[Math.min(i + 2, nodes.length - 1)]!
    const steps = Math.ceil(distance(b, c) / 4)
    for (let j = 0; j < steps; j++) {
      const t = j / steps
      const at = (w: number, x: number, y: number, z: number) =>
        x + 0.5 * t * (y - w + t * (2 * w - 5 * x + 4 * y - z + t * (3 * x - 3 * y - w + z)))
      result.push(point(at(a.x, b.x, c.x, d.x), at(a.y, b.y, c.y, d.y)))
    }
  }
  result.push(nodes.at(-1)!)
  return result
}

export const route = sampleCurve(road)
// The creek narrows between the stone footings, then fans out around the bend.
export const stream = sampleCurve(river).map((p) => {
  const t = Math.min(1, Math.max(0, (Math.abs(p.y - bridgeCenter.y) - 85) / 90))
  return { ...p, widthScale: 0.76 + 0.24 * t * t * (3 - 2 * t) }
})

export function viewport(width: number, height: number, dpr: number) {
  const portrait = height > width
  const long = Math.max(width, height)
  const short = Math.min(width, height)
  // Keep enough sky above the gate for the portrait HUD.
  const scale = Math.min((portrait ? Math.max(long - 96, long * 0.7) : long) / 1280, short / 720)
  // Keep two backing stores within a bounded memory budget on dense displays.
  const density = Math.min(dpr, 4096 / long, Math.sqrt(6_000_000 / (width * height)))
  const project = ({ x, y }: Point) => (portrait ? point(y, 1280 - x) : point(x, y))
  const center = project(point(640, 360))
  const left = width / 2 - center.x * scale
  const top = height / 2 - center.y * scale
  return {
    width,
    height,
    portrait,
    scale,
    left,
    top,
    project,
    pixelsX: Math.max(1, Math.round(width * density)),
    pixelsY: Math.max(1, Math.round(height * density)),
    screen(p: Point) {
      const q = project(p)
      return point(left + q.x * scale, top + q.y * scale)
    },
    world(p: Point) {
      const x = (p.x - left) / scale
      const y = (p.y - top) / scale
      return portrait ? point(1280 - y, x) : point(x, y)
    },
  }
}

export type View = ReturnType<typeof viewport>

// Keep the wave button beside the dry approach, clear of the road and the HUD.
export function waveMarker(view: View, pads: readonly Site[] = sites) {
  const p = view.screen(point(spawn.x - 35, spawn.y))
  const offset = Math.min(35 * view.scale + 38, 142 * view.scale)
  if (!view.portrait) return point(Math.max(27, p.x), Math.min(p.y + offset, view.height - 90))
  const y = Math.min(p.y, view.height - (view.width <= 365 || view.height < 705 ? 72 : 86))
  // A short portrait viewport pushes the marker up beside the first tower.
  // Use the opposite shoulder of the approach if the two hit squares overlap.
  const obstructed = pads.some((site) => {
    const q = view.screen(site)
    return Math.max(Math.abs(q.x - (p.x - offset)), Math.abs(q.y - y)) < 48
  })
  return obstructed ? point(p.x + offset, Math.min(y, view.height - 94)) : point(p.x - offset, y)
}

export function siteAt(view: View, p: Point, pads: readonly Site[] = sites) {
  // Square hit areas keep all four corners reachable after scaling.
  let nearest = Math.max(39 * view.scale, 23)
  let index = -1
  pads.forEach((site, i) => {
    const center = view.screen(site)
    const d = Math.max(Math.abs(p.x - center.x), Math.abs(p.y - center.y))
    if (d <= nearest) {
      index = i
      nearest = d
    }
  })
  return index
}
