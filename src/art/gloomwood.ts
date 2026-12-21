import { Brush, ink, random, shade } from './brush.ts'
import { fort } from './bastion.ts'
import { approachOuterX, ribbon } from './ground.ts'
import { point, spawn, waveMarker, type Point, type View } from '../world.ts'
import { landmarks, markerAvoidance } from '../campaign/discoveries.ts'
import type { Field } from '../campaign/fields.ts'

export const gloomwood = (field: Field) => ['ruins', 'causeway', 'grove'].includes(field.theme)

function across(nodes: (Point & { widthScale?: number })[], i: number, offset: number) {
  const p = nodes[i]!
  offset *= p.widthScale ?? 1
  const prev = nodes[Math.max(i - 1, 0)]!
  const next = nodes[Math.min(i + 1, nodes.length - 1)]!
  const angle = Math.atan2(next.y - prev.y, next.x - prev.x)
  return { x: p.x - offset * Math.sin(angle), y: p.y + offset * Math.cos(angle), angle }
}

/**
 * Designer-approved Gloomwood dirt trail:
 * - Outer lip: #544334
 * - Packed dirt: #7E6852
 * - Center crown/rut: ~+10% brighter warm grayish brown (#8F7760 / #9B836B)
 */
export function gloomwoodTrail(b: Brush, path: Point[], reach: number, visibleLeft?: number) {
  const route = [...Array.from({ length: 185 }, (_, i) => point(spawn.x - (185 - i) * 4, spawn.y)), ...path]
  route[0]!.x = approachOuterX(reach, visibleLeft)
  const r = random(883)
  b.path(ribbon(route, 35, 5, 61), '#3a4a33aa')
  b.path(ribbon(route, 31, 4, 73), '#544334')
  b.path(ribbon(route, 27, 4, 79), '#7E6852')
  b.path(ribbon(route, 17, 6, 97), '#8F7760')
  for (let i = 1; i < route.length; i++) {
    const offset = r(-1, 1)
    const { x, y, angle } = across(route, i, 25 * offset)
    b.at(
      x,
      y,
      r(0.28, 1.05),
      () => {
        b.path('M-15 2L-10 -2 1 -4 15 -2 7 1 -3 3Z', i % 2 ? '#a68f7858' : '#4a3a2b52')
      },
      angle,
    )
    const p = across(route, i, (i % 2 ? -1 : 1) * r(27, 36))
    b.at(p.x, p.y, r(0.24, 0.78), () => {
      if (i % 3) {
        b.path('M-6 1L-4 -3 2 -4 7 -1 4 3 -3 3Z', '#5e554a', '#2b241d99', 1.5)
        b.path('M-5 0L-4 -3 2 -4 5 -2 -1 0Z', '#9b8d7a')
      } else {
        b.path('M-4 2L-12 -5 -5 -4 -6 -11 0 -3 5 -10 4 -1 12 -4 7 2Z', '#416341', '#253b27', 1.7)
        b.path('M-6 0L-8 -4 -2 -1 0 -5 2 1Z', '#6f9c5d')
      }
    })
    const fleck = across(route, i, r(-26, 26))
    b.oval(fleck.x, fleck.y, r(1.4, 2.8), r(0.7, 1.6), '#43352878')
  }
  // Brightened central wagon ruts (+10% warm grayish brown over #7E6852).
  for (const side of [1, -1]) {
    for (let i = 135; i < route.length - 9; i += Math.floor(r(10, 23))) {
      const rut = new Path2D()
      for (let j = 0; j <= 8; j++) {
        const p = across(route, i + j, 11 * side)
        if (!j) rut.moveTo(p.x, p.y)
        else rut.lineTo(p.x, p.y)
      }
      b.path(rut, null, '#9e866e80', 3.2)
    }
  }
}

export function gloomwoodStream(b: Brush, stream: (Point & { widthScale: number })[]) {
  const r = random(119)
  b.path(ribbon(stream, 73, 9, 43), '#243c32b3')
  b.path(ribbon(stream, 67, 6, 13), '#4a3d2f')
  b.path(ribbon(stream, 61, 5, 5), '#172e2d')
  b.path(ribbon(stream, 55, 4, 2), '#3c7a6e')
  b.path(ribbon(stream, 46, 10, 81), '#2f6158')
  b.path(ribbon(stream, 31, 13, 69), '#214842')
  b.path(ribbon(stream, 18, 15, 91), '#183633')
  for (let i = 1; i < stream.length; i++) {
    const p = across(stream, i, r(-50, 50))
    b.at(
      p.x,
      p.y,
      r(0.28, 0.9),
      () => {
        b.path('M-22 1Q-4 -4 10 -2L24 -1 8 0 6 2Z', i % 4 === 0 ? '#54e6b888' : '#7ac2ad66')
      },
      p.angle,
    )
    const q = across(stream, i, (i % 2 ? -1 : 1) * r(49, 64))
    b.oval(q.x, q.y, r(2.2, 6.5), r(1.5, 3.8), i % 4 ? '#4c806480' : '#54e6b855')
  }
}

export function gloomwoodFloor(b: Brush, field: Field, reach: number, visibleLeft?: number) {
  const { c } = b
  c.fillStyle = '#263a28'
  c.fillRect(-reach, -reach, reach * 3, reach * 3)
  b.at(640, 360, 1, () => {
    c.scale(1.42, 1)
    const g = c.createRadialGradient(0, -24, 90, 0, 0, 620)
    const stops =
      field.theme === 'grove'
        ? ['#567252', '#4D6B47', '#3f5a3b', '#364F34', '#2a412c', '#1e3124']
        : ['#597651', '#4D6B47', '#425e3e', '#364F34', '#2c432d', '#1f3224']
    for (const [idx, color] of stops.entries()) g.addColorStop(idx / (stops.length - 1), color)
    c.fillStyle = g
    c.fillRect(-820, -820, 1640, 1640)
  })
  const r = random(field.theme === 'ruins' ? 307 : field.theme === 'causeway' ? 509 : 733)
  const wash =
    field.theme === 'grove'
      ? ['#54e6b818', '#3c4a6b28', '#2a452d44', '#6d8a5526']
      : ['#54e6b816', '#334d3448', '#6882502a', '#263d2842']
  for (let i = 0; i < 480; i++) {
    b.at(
      r(-140, 1520),
      r(-200, 1080),
      r(0.32, 1.38),
      () => {
        b.path(
          'M-76 6Q-54 -8 -23 -6Q-30 -13 -4 -17Q34 -21 36 -11L18 -8Q66 -12 72 4L46 3Q66 12 11 16L14 10 -32 13 -23 8Z',
          wash[i % wash.length]!,
        )
      },
      r(-1, 1),
    )
  }
  for (let i = 0; i < 2100; i++) {
    const x = r(-90, 1460)
    const y = r(-70, 960)
    const color = i % 2 ? '#23362448' : '#7ea66434'
    b.oval(x, y, r(1.1, 5.2), r(0.5, 2.2), color, undefined, 0, r(-0.6, 0.6))
  }
  // Full-bleed outer margin turf & moss washes (notch / Home / side safe areas).
  const outer = random(9029)
  for (let i = 0; i < 220; i++) {
    const x = outer(-440, 1880)
    const y = outer(-380, 1300)
    if (x > -90 && x < 1460 && y > -120 && y < 1000) continue
    b.at(
      x,
      y,
      outer(0.45, 1.35),
      () => {
        b.path(
          'M-76 6Q-54 -8 -23 -6Q-30 -13 -4 -17Q34 -21 36 -11L18 -8Q66 -12 72 4L46 3Q66 12 11 16L14 10 -32 13 -23 8Z',
          wash[i % wash.length]!,
        )
      },
      outer(-1, 1),
    )
  }
  for (let i = 0; i < 820; i++) {
    const x = outer(-440, 1880)
    const y = outer(-380, 1300)
    if (x > -90 && x < 1460 && y > -70 && y < 960) continue
    b.oval(x, y, outer(1.2, 5.2), outer(0.6, 2.2), i % 2 ? '#23362450' : '#70985c30', undefined, 0, outer(-0.6, 0.6))
  }
  gloomwoodTrail(b, field.route, reach, visibleLeft)
  if (field.bridge) gloomwoodStream(b, field.stream)
}

function darkPine(b: Brush, seed: number) {
  const r = random(seed)
  b.path('M-11 2L-8 -36H9L12 3Z', '#4d3a2c', ink, 3)
  for (let i = 0; i < 3; i++) {
    b.at(r(-3, 3), -10 - 24 * i, 1 - 0.16 * i, () => {
      b.path(
        'M-43 -1L-25 -28L-31 -25L-8 -52L1 -73L17 -36L26 -30L21 -27L42 -7L27 -9L32 -1L10 -5L3 3L-17 -3L-27 1Z',
        b.gradient(-60, 68, '#385842', '#263b2c', '#18281f'),
        ink,
        3.4,
      )
      b.path('M-34 -8L-14 -37L-7 -50L1 -66L13 -37L-1 -20L-16 -12Z', '#4d7a56')
    })
  }
}

function gloomOak(b: Brush, seed: number, groveTheme: boolean) {
  const r = random(seed)
  b.path('M-12 3Q-9 -20 -13 -38H12Q8 -18 13 3Z', '#433329', ink, 3)
  for (const [ox, oy, rx, ry, col] of [
    [-22, -46, 28, 22, groveTheme ? '#283e36' : '#263b2c'],
    [22, -44, 27, 21, '#1e3226'],
    [0, -64, 34, 26, groveTheme ? '#36584b' : '#335238'],
    [-8, -72, 22, 16, groveTheme ? '#507d67' : '#4d7448'],
  ] as const) {
    b.oval(ox + r(-3, 3), oy + r(-3, 3), rx, ry, col, ink, 3)
  }
  if (groveTheme) b.oval(8, -58, 7, 4, '#6d5ea844')
}

function mossStone(b: Brush, glow: boolean) {
  b.path('M-24 2L-20 -16L-4 -24L18 -14L24 3L6 8Z', '#515a50', ink, 2.8)
  b.path('M-20 -12L-4 -22L14 -13L2 -8Z', '#7d8a78')
  b.path('M-16 -10Q-4 -18 10 -11L4 -5Q-8 -6 -16 -10Z', '#3b6a42')
  if (glow) {
    for (const [mx, my, s] of [
      [-10, 2, 0.9],
      [9, 4, 0.72],
    ] as const) {
      b.at(mx, my, s, () => {
        b.path('M-2 2V-8H2V2Z', '#d6d4be', ink, 1.8)
        b.glow(0, -10, 12, '#54e6b877')
        b.path('M-9 -7Q0 -18 9 -7Z', '#54e6b8', ink, 1.9)
      })
    }
  }
}

function starPillar(b: Brush) {
  b.path('M-17 4L-14 -54L2 -44L13 -50L16 4Z', '#8e9684', ink, 3)
  b.path('M-14 2L-11 -48H0L-3 2Z', '#bfc4b4')
  b.path('M-12 -36Q2 -26 12 -34L10 -22Q-2 -18 -12 -24Z', '#3d6d45', ink, 1.6)
  b.glow(0, -24, 16, '#54e6b866')
  b.path('M0 -33V-14', null, '#54e6b8', 2.8)
}

function glowCluster(b: Brush, seed: number) {
  const r = random(seed)
  for (let i = 0; i < 3; i++) {
    const mx = (i - 1) * 10 + r(-2, 2)
    const s = i === 1 ? 1.05 : r(0.65, 0.85)
    b.at(mx, r(-2, 3), s, () => {
      b.path('M-2.5 2V-10H2.5V2Z', '#d4d3c2', ink, 1.6)
      b.glow(0, -11, 13, '#54e6b86e')
      b.path('M-9 -9Q0 -20 9 -9Z', '#54e6b8', ink, 1.8)
      b.oval(-2, -12, 2, 1.3, '#d7fff4')
    })
  }
}

function groveSanctuaryStone(b: Brush) {
  b.path('M-20 4L-15 -42Q0 -54 15 -42L20 4Z', '#7d837c', ink, 3)
  b.path('M-12 2L-9 -36Q0 -44 9 -36L12 2Z', '#a8afa4')
  b.glow(0, -20, 18, '#8d64e866')
  b.path('M0 -31L6 -20L0 -9L-6 -20Z', '#54e6b8', ink, 1.8)
}

export function gloomwoodGrove(b: Brush, view: View, field: Field) {
  const anchor = view.project(field.gate)
  const terrain = field.route.map(view.project)
  const water = field.stream.map(view.project)
  const crossing = field.bridge && view.project(field.bridge)
  const pads = field.sites.map(view.project)
  const spots = landmarks(view, field.theme)
  const approach = view.project(view.world(waveMarker(view, field.sites, markerAvoidance(view, field))))
  const objects: { p: Point; size: number; draw: () => void }[] = [
    { p: anchor, size: 0.89, draw: () => fort(b) },
  ]
  const r = random(field.theme === 'ruins' ? 701 : field.theme === 'causeway' ? 853 : 991)
  const startX = -view.left / view.scale
  const startY = -view.top / view.scale
  const clear = (p: Point, radius: number, height: number, crown: number) => {
    const near = (q: Point, w: number, h = w, below = w) =>
      Math.abs(p.x - q.x) < radius + w && p.y > q.y - h - 8 && p.y - height < q.y + below
    const g = view.portrait ? point(1280 - p.y, p.x) : p
    return !(
      near(anchor, 153, 207, 35) ||
      near(approach, 27 / view.scale) ||
      pads.some((q) => Math.hypot(p.x - q.x, Math.max(p.y - height - q.y, q.y - p.y, 0)) < crown + 48) ||
      spots.some((s) => near(s.feet, 38, 46, 36)) ||
      (crossing && near(crossing, view.portrait ? 58 : 118, view.portrait ? 118 : 58)) ||
      (g.x < 102 && Math.abs(g.y - 413) < 120) ||
      terrain.some((q) => near(q, 38)) ||
      water.some((q) => near(q, 54))
    )
  }

  // Stage-distinct environmental landmarks on clear edges (never on main road or pads).
  if (field.theme === 'ruins') {
    for (const [x, y, s] of [
      [182, 198, 1.0],
      [602, 108, 0.92],
      [968, 636, 0.88],
      [1156, 548, 0.95],
      [340, 146, 0.86],
    ] as const) {
      const p = view.project(point(x, y))
      if (clear(p, 26 * s, 56 * s, 32 * s)) objects.push({ p, size: s, draw: () => starPillar(b) })
    }
  } else if (field.theme === 'grove') {
    for (const [x, y, s] of [
      [418, 92, 0.95],
      [964, 118, 0.95],
      [1158, 480, 0.92],
      [626, 650, 0.9],
    ] as const) {
      const p = view.project(point(x, y))
      if (clear(p, 28 * s, 54 * s, 34 * s)) objects.push({ p, size: s, draw: () => groveSanctuaryStone(b) })
    }
  }

  for (let y = startY - 10; y < startY + view.height / view.scale + 170; y += 46) {
    for (let x = startX - 30; x < startX + view.width / view.scale + 75; x += 50) {
      const p = point(x + r(-20, 20), y + r(-20, 20))
      const g = view.portrait ? point(1280 - p.y, p.x) : p
      const edge = Math.hypot((g.x - 640) / 595, (g.y - 350) / 332)
      if (edge < 0.75 && r() > 0.16) continue
      const isStone = r() < 0.22
      const size = r(0.75, 1.24) * (edge < 0.86 ? 0.68 : 1)
      const radius = (isStone ? 32 : 44) * size
      const height = (isStone ? 32 : 106) * size
      const crown = (isStone ? 30 : 52) * size
      if (!clear(p, radius, height, crown)) continue
      const seed = Math.floor(r(1, 9999))
      const isOak = !isStone && r() < 0.42
      const withGlow = isStone && r() < 0.58
      objects.push({
        p,
        size,
        draw: () =>
          isStone ? mossStone(b, withGlow) : isOak ? gloomOak(b, seed, field.theme === 'grove') : darkPine(b, seed),
      })
    }
  }

  // Edge glowing mushrooms (#54E6B8) strictly clear of roads and tower pads.
  for (let i = 0; i < 110; i++) {
    const p = view.project(point(r(30, 1250), r(24, 696)))
    const size = r(0.55, 0.92)
    if (!clear(p, 22 * size, 24 * size, 26 * size)) continue
    objects.push({ p, size, draw: () => glowCluster(b, i * 313 + 7) })
  }

  for (const { p, size, draw } of objects.sort((a, z) => a.p.y - z.p.y)) {
    b.oval(p.x + 12 * size, p.y + 3 * size, 38 * size, 9 * size, shade, undefined, 0, -0.1)
    b.at(p.x, p.y, size, draw)
  }
}

export function fireflies(b: Brush, view: View, field: Field, t: number) {
  const r = random(1877)
  const route = field.route
  const sites = field.sites
  for (let i = 0; i < 42; i++) {
    const x = r(24, 1256)
    const y = r(24, 696)
    // Strictly keep glowing fireflies off the main road and tower foundation pads.
    if (route.some((q) => Math.hypot(x - q.x, y - q.y) < 52)) continue
    if (sites.some((s) => Math.hypot(x - s.x, y - s.y) < 58)) continue
    if (field.bridge && Math.abs(x - field.bridge.x) < 116 && Math.abs(y - field.bridge.y) < 88) continue
    const pos = view.project(point(x + Math.sin(t * 0.6 + i) * 14, y + Math.cos(t * 0.75 + i * 1.3) * 9))
    const pulse = 0.9 + 0.55 * Math.sin(i * 1.7 + t * 2.1)
    b.glow(pos.x, pos.y, pulse * 7.5 + 1.5, i % 3 === 0 ? '#54e6b877' : '#a8ffe255')
    b.oval(pos.x, pos.y, 1.35 * pulse, 1.2 * pulse, '#d4fff2')
  }
}
