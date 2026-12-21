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

export type SafeInsets = {
  top?: number
  right?: number
  bottom?: number
  left?: number
}

export type ResolvedSafeInsets = {
  top: number
  right: number
  bottom: number
  left: number
}

export type ViewportRect = {
  left: number
  top: number
  right: number
  bottom: number
  width: number
  height: number
}

export function viewport(width: number, height: number, dpr: number, insets?: SafeInsets) {
  const safeInsets: ResolvedSafeInsets = {
    top: Math.max(0, insets?.top ?? 0),
    right: Math.max(0, insets?.right ?? 0),
    bottom: Math.max(0, insets?.bottom ?? 0),
    left: Math.max(0, insets?.left ?? 0),
  }
  const safeWidth = Math.max(1, width - safeInsets.left - safeInsets.right)
  const safeHeight = Math.max(1, height - safeInsets.top - safeInsets.bottom)
  const safe: ViewportRect = {
    left: safeInsets.left,
    top: safeInsets.top,
    right: safeInsets.left + safeWidth,
    bottom: safeInsets.top + safeHeight,
    width: safeWidth,
    height: safeHeight,
  }
  const portrait = safeHeight > safeWidth
  const long = Math.max(safeWidth, safeHeight)
  const short = Math.min(safeWidth, safeHeight)
  // Keep enough sky above the gate for the portrait HUD.
  const scale = Math.min((portrait ? Math.max(long - 96, long * 0.7) : long) / 1280, short / 720)
  // Keep two backing stores within a bounded memory budget on dense displays.
  const density = Math.min(dpr, 4096 / Math.max(width, height), Math.sqrt(6_000_000 / (width * height)))
  const project = ({ x, y }: Point) => (portrait ? point(y, 1280 - x) : point(x, y))
  const center = project(point(640, 360))
  const left = safe.left + safeWidth / 2 - center.x * scale
  const top = safe.top + safeHeight / 2 - center.y * scale
  const visibleLeft = portrait ? 1280 - (height - top) / scale : -left / scale
  const visibleRight = portrait ? 1280 + top / scale : (width - left) / scale
  const visibleTop = portrait ? -left / scale : -top / scale
  const visibleBottom = portrait ? (width - left) / scale : (height - top) / scale
  const visible: ViewportRect = {
    left: visibleLeft,
    top: visibleTop,
    right: visibleRight,
    bottom: visibleBottom,
    width: visibleRight - visibleLeft,
    height: visibleBottom - visibleTop,
  }
  return {
    width,
    height,
    insets: safeInsets,
    safe,
    visible,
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

export type Rect = {
  left: number
  top: number
  right: number
  bottom: number
}

export type PillPlacement = 'below' | 'above' | 'right' | 'left'

export type WaveMarkerOptions = {
  avoidWorld?: readonly Point[]
  avoidScreen?: readonly Point[]
  obstacles?: readonly Rect[]
  stream?: readonly (Point & { widthScale: number })[]
  entry?: Point
}

export type WaveMarkerLayout = {
  x: number
  y: number
  pill: PillPlacement
  badge: Rect
  pillBox: Rect
  bounds: Rect
}

const BADGE_HALF = 23
const PILL_MAX_W = 52
const PILL_H = 20
const PILL_GAP = 2
const POWERS_CLEARANCE = 8

function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
}

function inflateRect(r: Rect, pad: number): Rect {
  return { left: r.left - pad, top: r.top - pad, right: r.right + pad, bottom: r.bottom + pad }
}

function unionRect(a: Rect, b: Rect): Rect {
  return {
    left: Math.min(a.left, b.left),
    top: Math.min(a.top, b.top),
    right: Math.max(a.right, b.right),
    bottom: Math.max(a.bottom, b.bottom),
  }
}

function pillRectFor(x: number, y: number, pill: PillPlacement): Rect {
  if (pill === 'above') {
    return {
      left: x - PILL_MAX_W / 2,
      top: y - BADGE_HALF - PILL_GAP - PILL_H,
      right: x + PILL_MAX_W / 2,
      bottom: y - BADGE_HALF - PILL_GAP,
    }
  }
  if (pill === 'right') {
    const sideGap = 4
    return {
      left: x + BADGE_HALF + sideGap,
      top: y - PILL_H / 2,
      right: x + BADGE_HALF + sideGap + PILL_MAX_W,
      bottom: y + PILL_H / 2,
    }
  }
  if (pill === 'left') {
    const sideGap = 4
    return {
      left: x - BADGE_HALF - sideGap - PILL_MAX_W,
      top: y - PILL_H / 2,
      right: x - BADGE_HALF - sideGap,
      bottom: y + PILL_H / 2,
    }
  }
  return {
    left: x - PILL_MAX_W / 2,
    top: y + BADGE_HALF + PILL_GAP,
    right: x + PILL_MAX_W / 2,
    bottom: y + BADGE_HALF + PILL_GAP + PILL_H,
  }
}

/** Deterministic HUD obstacle rects derived purely from View (aligned with src/style.css). */
export function defaultHudObstacles(view: View): { header: Rect; utility: Rect; powers: Rect } {
  const compactEdge = view.width <= 850 || view.height <= 480
  const padTop = compactEdge ? 9 : 14
  const padLeft = compactEdge ? 10 : 17
  const padRight = compactEdge ? 10 : 17
  const padBottom = compactEdge ? 10 : 16

  const header: Rect = {
    left: view.safe.left + padLeft - 3,
    top: view.safe.top + padTop - 7,
    right: view.safe.left + padLeft + (view.width > 850 ? 290 : view.width > 500 ? 236 : 196),
    bottom: view.safe.top + padTop + 47,
  }
  const utility: Rect = {
    left: view.safe.right - padRight - (view.width <= 360 ? 104 : 158),
    top: view.safe.top + padTop - 3,
    right: view.safe.right - padRight + 3,
    bottom: view.safe.top + padTop + 47,
  }

  const compactPowers =
    view.width <= 365 || view.height <= 340 || (view.portrait && view.safe.height < 705)
  const narrowPowers = view.width <= 640
  const mediumPowers = !compactPowers && (view.width <= 950 || view.height <= 480)
  const pLeft = view.safe.left + (compactPowers ? 7 : padLeft)
  const pBottom = view.safe.bottom - (compactPowers ? 4 : padBottom)
  const pWidth = compactPowers
    ? narrowPowers
      ? 140
      : 236
    : mediumPowers
      ? narrowPowers
        ? 162
        : 272
      : 306
  const pHeight = compactPowers ? 44 : mediumPowers ? 52 : 62
  const powers: Rect = {
    left: pLeft,
    top: pBottom - pHeight,
    right: pLeft + pWidth,
    bottom: pBottom,
  }

  return { header, utility, powers }
}

/**
 * Single-source deterministic solver for #incoming (46×46 skull + attached micro-pill).
 * Shared by Canvas scenery clearing (src/art/scene.ts), DOM placement (src/main.ts),
 * and unit geometry sweeps (test/viewport.test.ts).
 */
export function waveMarkerLayout(
  view: View,
  pads: readonly Site[] = sites,
  options?: WaveMarkerOptions,
): WaveMarkerLayout {
  const entry = options?.entry ?? spawn
  const creek = options?.stream ?? (pads === sites ? stream : [])
  const { header, utility, powers } = defaultHudObstacles(view)
  const forbidden: Rect[] = [
    header,
    utility,
    inflateRect(powers, POWERS_CLEARANCE),
  ]
  for (const pad of pads) {
    const p = view.screen(pad)
    forbidden.push({ left: p.x - 22, top: p.y - 22, right: p.x + 22, bottom: p.y + 22 })
  }
  for (const w of options?.avoidWorld ?? []) {
    const p = view.screen(w)
    forbidden.push({ left: p.x - 22, top: p.y - 22, right: p.x + 22, bottom: p.y + 22 })
  }
  for (const s of options?.avoidScreen ?? []) {
    forbidden.push({ left: s.x - 23, top: s.y - 23, right: s.x + 23, bottom: s.y + 23 })
  }
  for (const obs of options?.obstacles ?? []) {
    if (obs.right > obs.left && obs.bottom > obs.top) forbidden.push(obs)
  }

  // Keep #incoming + micro-pill clear of the combat line (x=74..85) and a hero stationed at approach start (85, 413).
  const entryScreen = view.screen(point(entry.x, entry.y))
  const entryHeroCenterY = entryScreen.y - 14 * view.scale
  const lineRadius = Math.max(8, 20 * view.scale)
  const fullEntryAvoid: Rect[] = [
    {
      left: entryScreen.x - 22.5,
      top: entryHeroCenterY - 22.5,
      right: entryScreen.x + 22.5,
      bottom: entryHeroCenterY + 22.5,
    },
    ...[74, 80, entry.x].map((wx) => {
      const rp = view.screen(point(wx, entry.y))
      return {
        left: rp.x - lineRadius,
        top: rp.y - lineRadius,
        right: rp.x + lineRadius,
        bottom: rp.y + lineRadius,
      }
    }),
  ]
  const tightEntryAvoid: Rect[] = [
    {
      left: entryScreen.x - 8,
      top: entryHeroCenterY - 8,
      right: entryScreen.x + 8,
      bottom: entryHeroCenterY + 8,
    },
    ...[74, 80, entry.x].map((wx) => {
      const rp = view.screen(point(wx, entry.y))
      return { left: rp.x - 6, top: rp.y - 6, right: rp.x + 6, bottom: rp.y + 6 }
    }),
  ]

  const p = view.screen(point(entry.x - 35, entry.y))
  const offset = Math.min(35 * view.scale + 38, 142 * view.scale)

  const insideSafe = (r: Rect) =>
    r.left >= view.safe.left &&
    r.top >= view.safe.top &&
    r.right <= view.safe.right &&
    r.bottom <= view.safe.bottom

  const dryOfStream = (x: number, y: number) => {
    for (const s of creek) {
      const bank = 72 * s.widthScale * view.scale
      if (distance(point(x, y), view.screen(s)) <= BADGE_HALF + bank + 1) return false
    }
    return true
  }

  const evaluate = (
    x: number,
    y: number,
    pill: PillPlacement,
    strictHull: boolean,
    extra: readonly Rect[],
  ): WaveMarkerLayout | null => {
    if (view.world(point(x, y)).x >= entry.x - 1) return null
    const badge: Rect = {
      left: x - BADGE_HALF,
      top: y - BADGE_HALF,
      right: x + BADGE_HALF,
      bottom: y + BADGE_HALF,
    }
    const pillBox = pillRectFor(x, y, pill)
    const bounds = unionRect(badge, pillBox)
    if (!insideSafe(bounds)) return null
    if (!dryOfStream(x, y)) return null
    for (const list of [forbidden, extra]) {
      for (const f of list) {
        if (strictHull) {
          if (rectsOverlap(bounds, f)) return null
        } else if (rectsOverlap(badge, f) || rectsOverlap(pillBox, f)) {
          return null
        }
      }
    }
    return { x, y, pill, badge, pillBox, bounds }
  }

  const tryPoint = (
    x: number,
    y: number,
    pills: readonly PillPlacement[],
    strictHull: boolean,
    extra: readonly Rect[],
  ) => {
    for (const pill of pills) {
      const hit = evaluate(x, y, pill, strictHull, extra)
      if (hit) return hit
    }
    return null
  }

  const solve = (strictHull: boolean, stepPx: number, extra: readonly Rect[]): WaveMarkerLayout | null => {
    if (view.portrait) {
      const lowY = Math.min(p.y, view.safe.bottom - (view.safe.width <= 365 || view.safe.height < 705 ? 72 : 86))
      const primaryX = Math.max(view.safe.left + 27, p.x - offset)
      const rightX = Math.min(view.safe.right - 27, p.x + offset)
      const portraitPills: readonly PillPlacement[] = ['below', 'above', 'right', 'left']

      for (const [cx, cy, pills] of [
        [primaryX, lowY, ['below', 'above', 'left', 'right'] as const],
        [rightX, Math.min(p.y, view.safe.bottom - 48), ['below', 'above', 'right', 'left'] as const],
        [p.x, Math.min(p.y + offset * 0.4, view.safe.bottom - 48), ['below', 'above', 'right', 'left'] as const],
      ] as const) {
        const hit = tryPoint(cx, cy, pills, strictHull, extra)
        if (hit) return hit
      }

      // Fine scan across the bottom dry approach (both right and left of road)
      const minY = Math.max(view.safe.top + BADGE_HALF, view.screen(point(entry.x - 2, entry.y)).y)
      const maxY = view.safe.bottom - BADGE_HALF
      for (let dy = 0; dy <= Math.max(maxY - minY, 120); dy += stepPx) {
        for (const y of [Math.min(maxY, Math.max(minY, p.y + dy)), Math.min(maxY, Math.max(minY, p.y - dy))]) {
          for (let dx = 0; dx <= view.safe.width; dx += stepPx) {
            for (const x of [p.x + dx, p.x - dx]) {
              if (x < view.safe.left + BADGE_HALF || x > view.safe.right - BADGE_HALF) continue
              const hit = tryPoint(x, y, portraitPills, strictHull, extra)
              if (hit) return hit
            }
          }
        }
      }
      return null
    }

    const baseX = Math.max(view.safe.left + 27, p.x)
    const upperY = Math.max(view.safe.top + 48, p.y - offset)
    const lowerY = Math.min(p.y + offset, view.safe.bottom - 90)
    const shortLowerEntry = view.safe.height <= 360 || p.y > view.safe.top + view.safe.height * 0.45

    const primaryList: readonly [number, number, readonly PillPlacement[]][] = shortLowerEntry
      ? [
          [baseX, upperY, ['above', 'right', 'below', 'left']],
          [baseX, p.y, ['above', 'right', 'below', 'left']],
          [baseX, lowerY, ['below', 'right', 'above', 'left']],
        ]
      : [
          [baseX, lowerY, ['below', 'right', 'above', 'left']],
          [baseX, upperY, ['above', 'right', 'below', 'left']],
          [baseX, p.y, ['above', 'below', 'right', 'left']],
        ]

    for (const [cx, cy, pills] of primaryList) {
      const hit = tryPoint(cx, cy, pills, strictHull, extra)
      if (hit) return hit
    }

    // Fine scan along the dry approach (prefer upper land side on short landscape, stay x_world < entry.x - 1)
    const maxApproachX = Math.min(view.safe.right - BADGE_HALF, view.screen(point(entry.x - 2, entry.y)).x)
    const minApproachX = view.safe.left + BADGE_HALF
    const anchorY = shortLowerEntry ? upperY : lowerY
    const pillsOrder: readonly PillPlacement[] = shortLowerEntry
      ? ['above', 'right', 'below', 'left']
      : ['below', 'above', 'right', 'left']

    for (let dy = 0; dy <= view.safe.height; dy += stepPx) {
      for (const y of [anchorY - dy, anchorY + dy]) {
        if (y < view.safe.top + BADGE_HALF || y > view.safe.bottom - BADGE_HALF) continue
        for (let dx = 0; dx <= maxApproachX - minApproachX + stepPx; dx += stepPx) {
          for (const x of [baseX + dx, baseX - dx]) {
            if (x < minApproachX || x > maxApproachX) continue
            const hit = tryPoint(x, y, pillsOrder, strictHull, extra)
            if (hit) return hit
          }
        }
      }
    }
    return null
  }

  const resolved =
    solve(true, 4, fullEntryAvoid) ??
    solve(false, 2, fullEntryAvoid) ??
    solve(false, 2, tightEntryAvoid) ??
    solve(false, 2, [])
  if (resolved) return resolved

  // Deterministic safe fallback (clamped strictly inside view.safe)
  const fx = Math.max(
    view.safe.left + PILL_MAX_W / 2,
    Math.min(view.safe.right - PILL_MAX_W / 2, view.portrait ? p.x + offset : Math.max(view.safe.left + 27, p.x)),
  )
  const fy = Math.max(
    view.safe.top + BADGE_HALF + PILL_GAP + PILL_H,
    Math.min(view.safe.bottom - BADGE_HALF, view.portrait ? p.y : p.y - offset),
  )
  const badge: Rect = {
    left: fx - BADGE_HALF,
    top: fy - BADGE_HALF,
    right: fx + BADGE_HALF,
    bottom: fy + BADGE_HALF,
  }
  const pill: PillPlacement = 'above'
  const pillBox = pillRectFor(fx, fy, pill)
  return { x: fx, y: fy, pill, badge, pillBox, bounds: unionRect(badge, pillBox) }
}

// Keep the wave button beside the dry approach, clear of the road, towers, and HUD.
export function waveMarker(view: View, pads: readonly Site[] = sites, options?: WaveMarkerOptions): Point {
  const layout = waveMarkerLayout(view, pads, options)
  return point(layout.x, layout.y)
}

export type ScoutLayoutMode = 'row' | 'stack' | 'compact-row' | 'compact-stack'

export type ScoutPanelOptions = WaveMarkerOptions & {
  variant?: 'ready' | 'early'
  incoming?: WaveMarkerLayout
  size?: { width: number; height: number; mode?: ScoutLayoutMode }
}

export type ScoutPanelLayout = {
  left: number
  top: number
  width: number
  height: number
  mode: ScoutLayoutMode
  bounds: Rect
}

function overlapArea(a: Rect, b: Rect): number {
  const dx = Math.min(a.right, b.right) - Math.max(a.left, b.left)
  const dy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
  return dx > 0 && dy > 0 ? dx * dy : 0
}

/**
 * Single-source deterministic placement for the expanded #scout preview panel.
 * Guarantees #scout (and its inner >= 44x44 #summon button) stays inside view.safe
 * and never overlaps any stage tower pad 44x44 hitbox, Kaelen hero 44x44 hitbox,
 * stage discovery landmark 44x44 hitbox, #incoming, #powers, or top-bar chrome.
 */
export function scoutPanelLayout(
  view: View,
  pads: readonly Site[] = sites,
  options?: ScoutPanelOptions,
): ScoutPanelLayout {
  const { header, utility, powers } = defaultHudObstacles(view)
  const mark = options?.incoming ?? waveMarkerLayout(view, pads, options)
  const compactEdge = view.width <= 850 || view.height <= 480
  const padTop = compactEdge ? 9 : 14

  const forbidden: Rect[] = [
    header,
    utility,
    powers,
    mark.badge,
    mark.pillBox,
  ]
  for (const pad of pads) {
    const p = view.screen(pad)
    forbidden.push({ left: p.x - 22.5, top: p.y - 22.5, right: p.x + 22.5, bottom: p.y + 22.5 })
  }
  for (const w of options?.avoidWorld ?? []) {
    const p = view.screen(w)
    forbidden.push({ left: p.x - 22.5, top: p.y - 22.5, right: p.x + 22.5, bottom: p.y + 22.5 })
  }
  for (const s of options?.avoidScreen ?? []) {
    forbidden.push({ left: s.x - 22.5, top: s.y - 22.5, right: s.x + 22.5, bottom: s.y + 22.5 })
  }
  for (const obs of options?.obstacles ?? []) {
    if (obs.right > obs.left && obs.bottom > obs.top) forbidden.push(obs)
  }

  const maxAvailW = Math.max(108, view.safe.width - 4)
  const early = options?.variant === 'early'
  const variants: { mode: ScoutLayoutMode; width: number; height: number }[] = options?.size
    ? [
        {
          mode: options.size.mode ?? (options.size.height > 62 ? 'stack' : 'row'),
          width: Math.min(maxAvailW, Math.ceil(options.size.width)),
          height: Math.ceil(options.size.height),
        },
      ]
    : [
        { mode: 'row', width: Math.min(maxAvailW, early ? 286 : 244), height: 48 },
        { mode: 'row', width: Math.min(maxAvailW, early ? 248 : 212), height: 48 },
        { mode: 'compact-row', width: Math.min(maxAvailW, 180), height: 48 },
        { mode: 'stack', width: Math.min(maxAvailW, early ? 174 : 156), height: 84 },
        { mode: 'compact-row', width: Math.min(maxAvailW, 156), height: 48 },
        { mode: 'compact-stack', width: Math.min(maxAvailW, 130), height: 68 },
        { mode: 'compact-row', width: Math.min(maxAvailW, 136), height: 48 },
        { mode: 'compact-stack', width: Math.min(maxAvailW, 110), height: 72 },
      ]

  const minX = view.safe.left + 2
  const maxRight = view.safe.right - 2
  const maxBottom = view.safe.bottom - 2
  const safeMidX = (view.safe.left + view.safe.right) / 2
  const prefBelowY = header.bottom + 4

  const isFree = (left: number, top: number, width: number, height: number): ScoutPanelLayout | null => {
    const right = left + width
    const bottom = top + height
    if (
      left < view.safe.left ||
      top < view.safe.top ||
      right > view.safe.right ||
      bottom > view.safe.bottom
    ) {
      return null
    }
    const bounds: Rect = { left, top, right, bottom }
    for (const f of forbidden) {
      if (rectsOverlap(bounds, f)) return null
    }
    return { left, top, width, height, mode: 'row', bounds }
  }

  const tryPlace = (
    left: number,
    top: number,
    v: { mode: ScoutLayoutMode; width: number; height: number },
  ): ScoutPanelLayout | null => {
    const hit = isFree(left, top, v.width, v.height)
    return hit ? { ...hit, mode: v.mode } : null
  }

  // Priority 1: Top-bar gap between left header+#speed and top-right utility medallions
  // Vertically centered with top bar (44–48px height) and >= 8px horizontal clearance on both sides.
  const gapLeft = header.right + 8
  const gapRight = utility.left - 8
  if (gapRight > gapLeft) {
    const gapMid = (gapLeft + gapRight) / 2
    for (const v of variants) {
      if (v.mode !== 'row' && v.mode !== 'compact-row' && !options?.size) continue
      if (v.width > gapRight - gapLeft) continue
      const barCenterY = Math.max(view.safe.top, Math.round((header.top + header.bottom - v.height) / 2))
      const yChoices = [barCenterY, view.safe.top + padTop, view.safe.top]
      for (const y of yChoices) {
        const centered = Math.max(gapLeft, Math.min(gapRight - v.width, gapMid - v.width / 2))
        const direct = tryPlace(centered, y, v)
        if (direct) return direct
        for (let dx = 4; dx <= gapRight - gapLeft; dx += 4) {
          for (const x of [centered - dx, centered + dx]) {
            if (x < gapLeft || x + v.width > gapRight) continue
            const hit = tryPlace(x, y, v)
            if (hit) return hit
          }
        }
      }
    }
  }

  // Priority 2: Below-header safe-centered (Designer's primary position when clear of towers)
  for (const v of variants) {
    const cx = Math.max(minX, Math.min(maxRight - v.width, safeMidX - v.width / 2))
    const direct = tryPlace(cx, prefBelowY, v)
    if (direct) return direct
  }

  // Priority 3: Deterministic full safe-area pocket grid scan (closest to top-center, preferring wider/row first)
  for (const v of variants) {
    let best: ScoutPanelLayout | null = null
    let bestScore = Infinity
    const maxL = maxRight - v.width
    const maxT = maxBottom - v.height
    if (maxL < view.safe.left || maxT < view.safe.top) continue
    for (const stepPx of [6, 2]) {
      for (let y = view.safe.top; y <= view.safe.bottom - v.height + 0.5; y += stepPx) {
        const cy = Math.min(y, view.safe.bottom - v.height)
        for (let x = view.safe.left; x <= view.safe.right - v.width + 0.5; x += stepPx) {
          const cx = Math.min(x, view.safe.right - v.width)
          const hit = tryPlace(cx, cy, v)
          if (!hit) continue
          const centerX = cx + v.width / 2
          const score = Math.abs(centerX - safeMidX) * 0.6 + Math.abs(cy - prefBelowY)
          if (score < bestScore) {
            bestScore = score
            best = hit
          }
        }
      }
      if (best) return best
    }
  }

  // Deterministic safe fallback (strictly inside view.safe, minimizing overlap area)
  const fallbackVariant = variants.at(-1)!
  let bestFallback: ScoutPanelLayout | null = null
  let minOverlap = Infinity
  const maxL = Math.max(view.safe.left, view.safe.right - fallbackVariant.width)
  const maxT = Math.max(view.safe.top, view.safe.bottom - fallbackVariant.height)
  for (let y = view.safe.top; y <= maxT + 0.5; y += 6) {
    const cy = Math.min(y, maxT)
    for (let x = view.safe.left; x <= maxL + 0.5; x += 6) {
      const cx = Math.min(x, maxL)
      const bounds: Rect = {
        left: cx,
        top: cy,
        right: cx + fallbackVariant.width,
        bottom: cy + fallbackVariant.height,
      }
      let area = 0
      for (const f of forbidden) area += overlapArea(bounds, f)
      if (area < minOverlap) {
        minOverlap = area
        bestFallback = {
          left: cx,
          top: cy,
          width: fallbackVariant.width,
          height: fallbackVariant.height,
          mode: fallbackVariant.mode,
          bounds,
        }
      }
    }
  }
  return (
    bestFallback ?? {
      left: view.safe.left,
      top: view.safe.top,
      width: fallbackVariant.width,
      height: fallbackVariant.height,
      mode: fallbackVariant.mode,
      bounds: {
        left: view.safe.left,
        top: view.safe.top,
        right: view.safe.left + fallbackVariant.width,
        bottom: view.safe.top + fallbackVariant.height,
      },
    }
  )
}

export type BannerLayoutMode = 'row' | 'compact-row' | 'compact-stack'

export type UpdateBannerOptions = WaveMarkerOptions & {
  incoming?: WaveMarkerLayout
  scout?: Rect
  size?: { width: number; height: number; mode?: BannerLayoutMode }
}

export type UpdateBannerLayout = {
  left: number
  top: number
  width: number
  height: number
  mode: BannerLayoutMode
  bounds: Rect
}

/**
 * Single-source deterministic placement for #pwa-update-banner during active battle.
 * Keeps the banner inside view.safe and clear of every tower pad 44x44 hitbox,
 * Kaelen hero, landmarks, #incoming, #powers, #scout, and top-bar chrome.
 */
export function updateBannerLayout(
  view: View,
  pads: readonly Site[] = sites,
  options?: UpdateBannerOptions,
): UpdateBannerLayout | null {
  const { header, utility, powers } = defaultHudObstacles(view)
  const mark = options?.incoming ?? waveMarkerLayout(view, pads, options)
  const compactEdge = view.width <= 850 || view.height <= 480
  const padTop = compactEdge ? 9 : 14

  const forbidden: Rect[] = [header, utility, powers, mark.badge, mark.pillBox]
  if (options?.scout) forbidden.push(inflateRect(options.scout, 6))
  for (const pad of pads) {
    const p = view.screen(pad)
    forbidden.push({ left: p.x - 22.5, top: p.y - 22.5, right: p.x + 22.5, bottom: p.y + 22.5 })
  }
  for (const w of options?.avoidWorld ?? []) {
    const p = view.screen(w)
    forbidden.push({ left: p.x - 22.5, top: p.y - 22.5, right: p.x + 22.5, bottom: p.y + 22.5 })
  }
  for (const s of options?.avoidScreen ?? []) {
    forbidden.push({ left: s.x - 22.5, top: s.y - 22.5, right: s.x + 22.5, bottom: s.y + 22.5 })
  }
  for (const obs of options?.obstacles ?? []) {
    if (obs.right > obs.left && obs.bottom > obs.top) forbidden.push(obs)
  }

  const maxAvailW = Math.max(136, view.safe.width - 4)
  const variants: { mode: BannerLayoutMode; width: number; height: number }[] = options?.size
    ? [
        {
          mode: options.size.mode ?? (options.size.height > 62 ? 'compact-stack' : 'compact-row'),
          width: options.scout ? Math.ceil(options.size.width) : Math.min(maxAvailW, Math.ceil(options.size.width)),
          height: Math.ceil(options.size.height),
        },
      ]
    : [
        { mode: 'row', width: Math.min(maxAvailW, 330), height: 52 },
        { mode: 'compact-row', width: Math.min(maxAvailW, 214), height: 50 },
        { mode: 'compact-stack', width: Math.min(maxAvailW, 174), height: 74 },
        { mode: 'compact-stack', width: Math.min(maxAvailW, 146), height: 74 },
        { mode: 'compact-stack', width: Math.min(maxAvailW, 120), height: 72 },
      ]

  const minX = view.safe.left + 2
  const maxRight = view.safe.right - 2
  const maxBottom = view.safe.bottom - 2
  const safeMidX = (view.safe.left + view.safe.right) / 2
  const prefBelowY = header.bottom + 4

  const tryPlace = (
    left: number,
    top: number,
    v: { mode: BannerLayoutMode; width: number; height: number },
  ): UpdateBannerLayout | null => {
    const right = left + v.width
    const bottom = top + v.height
    if (
      left < view.safe.left ||
      top < view.safe.top ||
      right > view.safe.right ||
      bottom > view.safe.bottom
    ) {
      return null
    }
    const bounds: Rect = { left, top, right, bottom }
    for (const f of forbidden) {
      if (rectsOverlap(bounds, f)) return null
    }
    return { left, top, width: v.width, height: v.height, mode: v.mode, bounds }
  }

  const gapLeft = header.right + 8
  const gapRight = utility.left - 8
  if (gapRight > gapLeft) {
    const gapMid = (gapLeft + gapRight) / 2
    for (const v of variants) {
      if (v.mode === 'compact-stack' && !options?.size) continue
      if (v.width > gapRight - gapLeft) continue
      const barCenterY = Math.max(view.safe.top, Math.round((header.top + header.bottom - v.height) / 2))
      for (const y of [barCenterY, view.safe.top + padTop, view.safe.top]) {
        const centered = Math.max(gapLeft, Math.min(gapRight - v.width, gapMid - v.width / 2))
        const direct = tryPlace(centered, y, v)
        if (direct) return direct
        for (let dx = 4; dx <= gapRight - gapLeft; dx += 4) {
          for (const x of [centered - dx, centered + dx]) {
            if (x < gapLeft || x + v.width > gapRight) continue
            const hit = tryPlace(x, y, v)
            if (hit) return hit
          }
        }
      }
    }
  }

  for (const v of variants) {
    const cx = Math.max(minX, Math.min(maxRight - v.width, safeMidX - v.width / 2))
    const direct = tryPlace(cx, prefBelowY, v)
    if (direct) return direct
  }

  if (options?.scout) {
    // Any free rectangle can slide up and left until it meets an obstacle or the safe edge.
    // Never use the least-overlap fallback while the player is choosing a wave.
    const xs = [view.safe.left + 6, ...forbidden.map((r) => r.right), view.safe.left]
    const ys = [view.safe.top, ...forbidden.map((r) => r.bottom)].sort((a, b) => a - b)
    for (const v of variants) {
      for (const y of [...ys.map((edge) => edge + 4), ...ys]) {
        for (const x of [safeMidX - v.width / 2, ...xs]) {
          const hit = tryPlace(Math.ceil(x), Math.ceil(y), v)
          if (hit) return hit
        }
      }
    }
    return null
  }

  for (const v of variants) {
    let best: UpdateBannerLayout | null = null
    let bestScore = Infinity
    const maxL = maxRight - v.width
    const maxT = maxBottom - v.height
    if (maxL < view.safe.left || maxT < view.safe.top) continue
    for (const stepPx of [6, 2]) {
      for (let y = view.safe.top; y <= view.safe.bottom - v.height + 0.5; y += stepPx) {
        const cy = Math.min(y, view.safe.bottom - v.height)
        for (let x = view.safe.left; x <= view.safe.right - v.width + 0.5; x += stepPx) {
          const cx = Math.min(x, view.safe.right - v.width)
          const hit = tryPlace(cx, cy, v)
          if (!hit) continue
          const centerX = cx + v.width / 2
          const score = Math.abs(centerX - safeMidX) * 0.6 + Math.abs(cy - prefBelowY)
          if (score < bestScore) {
            bestScore = score
            best = hit
          }
        }
      }
      if (best) return best
    }
  }

  const fallbackVariant = variants.at(-1)!
  let bestFallback: UpdateBannerLayout | null = null
  let minOverlap = Infinity
  const maxL = Math.max(view.safe.left, view.safe.right - fallbackVariant.width)
  const maxT = Math.max(view.safe.top, view.safe.bottom - fallbackVariant.height)
  for (let y = view.safe.top; y <= maxT + 0.5; y += 6) {
    const cy = Math.min(y, maxT)
    for (let x = view.safe.left; x <= maxL + 0.5; x += 6) {
      const cx = Math.min(x, maxL)
      const bounds: Rect = {
        left: cx,
        top: cy,
        right: cx + fallbackVariant.width,
        bottom: cy + fallbackVariant.height,
      }
      let area = 0
      for (const f of forbidden) area += overlapArea(bounds, f)
      if (area < minOverlap) {
        minOverlap = area
        bestFallback = {
          left: cx,
          top: cy,
          width: fallbackVariant.width,
          height: fallbackVariant.height,
          mode: fallbackVariant.mode,
          bounds,
        }
      }
    }
  }
  return (
    bestFallback ?? {
      left: view.safe.left,
      top: view.safe.top,
      width: fallbackVariant.width,
      height: fallbackVariant.height,
      mode: fallbackVariant.mode,
      bounds: {
        left: view.safe.left,
        top: view.safe.top,
        right: view.safe.left + fallbackVariant.width,
        bottom: view.safe.top + fallbackVariant.height,
      },
    }
  )
}

export type RingButtonSlot = {
  leftPct: number
  topPct: number
  hasPriceTag?: boolean
}

export type RingMenuLayoutOptions = {
  compact?: boolean
  desktopSize?: boolean
  slots?: readonly RingButtonSlot[]
  obstacles?: readonly Rect[]
}

export type RingMenuLayout = {
  x: number
  y: number
  compact: boolean
  buttonRects: Rect[]
}

/**
 * Deterministic placement for #ring (136x136) so its outer action buttons
 * (including ::before touch expansion and <small> price tags) stay within view.safe
 * and never overlap fixed HUD buttons.
 */
export function ringMenuLayout(
  view: View,
  center: Point,
  options?: RingMenuLayoutOptions,
): RingMenuLayout {
  const { safe } = view
  const compact = options?.compact ?? (safe.height < 430 || center.y > safe.bottom - 160)
  const desktopSize = options?.desktopSize ?? !(view.width <= 850 || view.height <= 480)
  const btnSize = desktopSize ? 51 : 48
  // Include 2px ::before hit expansion + 1px safety margin against 9-point subpixel hit checks.
  const hitHalf = btnSize / 2 + 3
  const ringPx = 136
  const slots: readonly RingButtonSlot[] = options?.slots?.length
    ? options.slots
    : [
        { leftPct: 11.5, topPct: 11.5, hasPriceTag: true },
        { leftPct: 88.5, topPct: 11.5, hasPriceTag: true },
        { leftPct: 11.5, topPct: 88.5, hasPriceTag: true },
        { leftPct: 88.5, topPct: 88.5, hasPriceTag: true },
      ]

  const relBoxes: Rect[] = [{ left: -24, top: -24, right: 24, bottom: 24 }]
  for (const s of slots) {
    const dx = ((s.leftPct - 50) / 100) * ringPx
    const dy = ((s.topPct - 50) / 100) * ringPx
    const bottomReach = s.hasPriceTag ? Math.max(hitHalf, btnSize / 2 + 12) : hitHalf
    relBoxes.push({
      left: dx - hitHalf,
      top: dy - hitHalf,
      right: dx + hitHalf,
      bottom: dy + bottomReach,
    })
  }

  const relMinX = Math.min(...relBoxes.map((b) => b.left))
  const relMaxX = Math.max(...relBoxes.map((b) => b.right))
  const relMinY = Math.min(...relBoxes.map((b) => b.top))
  const relMaxY = Math.max(...relBoxes.map((b) => b.bottom))

  const minRx = safe.left + 2 - relMinX
  const maxRx = safe.right - 2 - relMaxX
  const minRy = safe.top + 2 - relMinY
  const maxRy = safe.bottom - 2 - relMaxY

  const obstacles: Rect[] = options?.obstacles
    ? [...options.obstacles]
    : (() => {
        const { header, utility } = defaultHudObstacles(view)
        const compactEdge = view.width <= 850 || view.height <= 480
        const padBottom = compactEdge ? 10 : 16
        const safeMidX = (safe.left + safe.right) / 2
        const outHalfW = Math.min(180, (safe.width - 20) / 2)
        const outputBox: Rect = {
          left: safeMidX - outHalfW,
          top: safe.bottom - padBottom - 36,
          right: safeMidX + outHalfW,
          bottom: safe.bottom,
        }
        return [header, utility, outputBox]
      })()

  const boxesAt = (rx: number, ry: number): Rect[] =>
    relBoxes.map((b) => ({
      left: rx + b.left,
      top: ry + b.top,
      right: rx + b.right,
      bottom: ry + b.bottom,
    }))

  const isValid = (rx: number, ry: number): boolean => {
    if (rx < minRx - 0.1 || rx > maxRx + 0.1 || ry < minRy - 0.1 || ry > maxRy + 0.1) return false
    for (const box of boxesAt(rx, ry)) {
      for (const obs of obstacles) {
        if (rectsOverlap(box, obs)) return false
      }
    }
    return true
  }

  const clamp = (n: number, low: number, high: number) =>
    low <= high ? Math.max(low, Math.min(high, n)) : (low + high) / 2

  const prefX = clamp(center.x, Math.max(minRx, safe.left + 106), Math.min(maxRx, safe.right - 106))
  const prefY = clamp(
    center.y,
    Math.max(minRy, safe.top + Math.min(146, safe.height * 0.42)),
    Math.min(maxRy, safe.bottom - (compact ? 132 : 166)),
  )

  if (isValid(prefX, prefY)) {
    return { x: prefX, y: prefY, compact, buttonRects: boxesAt(prefX, prefY) }
  }

  let bestX = prefX
  let bestY = prefY
  let bestDist = Infinity

  if (minRx <= maxRx && minRy <= maxRy) {
    for (let y = minRy; y <= maxRy + 0.5; y += 4) {
      const cy = Math.min(y, maxRy)
      for (let x = minRx; x <= maxRx + 0.5; x += 4) {
        const cx = Math.min(x, maxRx)
        if (!isValid(cx, cy)) continue
        const d = Math.hypot(cx - center.x, cy - center.y)
        if (d < bestDist) {
          bestDist = d
          bestX = cx
          bestY = cy
        }
      }
    }
    if (Number.isFinite(bestDist)) {
      for (let y = Math.max(minRy, bestY - 4); y <= Math.min(maxRy, bestY + 4); y += 1) {
        for (let x = Math.max(minRx, bestX - 4); x <= Math.min(maxRx, bestX + 4); x += 1) {
          if (!isValid(x, y)) continue
          const d = Math.hypot(x - center.x, y - center.y)
          if (d < bestDist) {
            bestDist = d
            bestX = x
            bestY = y
          }
        }
      }
      return { x: bestX, y: bestY, compact, buttonRects: boxesAt(bestX, bestY) }
    }
  }

  let minArea = Infinity
  let fallbackDist = Infinity
  const loX = Math.min(minRx, maxRx)
  const hiX = Math.max(minRx, maxRx)
  const loY = Math.min(minRy, maxRy)
  const hiY = Math.max(minRy, maxRy)
  for (let y = loY; y <= hiY + 0.5; y += 4) {
    const cy = Math.min(y, hiY)
    for (let x = loX; x <= hiX + 0.5; x += 4) {
      const cx = Math.min(x, hiX)
      let area = 0
      for (const box of boxesAt(cx, cy)) {
        for (const obs of obstacles) area += overlapArea(box, obs)
      }
      const d = Math.hypot(cx - center.x, cy - center.y)
      if (area < minArea - 0.5 || (Math.abs(area - minArea) <= 0.5 && d < fallbackDist)) {
        minArea = area
        fallbackDist = d
        bestX = cx
        bestY = cy
      }
    }
  }
  return { x: bestX, y: bestY, compact, buttonRects: boxesAt(bestX, bestY) }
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
