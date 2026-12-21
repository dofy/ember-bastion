import { Brush, ink, random, shade, tau } from './brush.ts'
import { fort } from './bastion.ts'
import { trail, ribbon } from './ground.ts'
import { point, waveMarker, type Point, type View } from '../world.ts'
import { landmarks, markerAvoidance } from '../campaign/discoveries.ts'
import type { Field } from '../campaign/fields.ts'

export const winter = (field: Field) => ['beacons', 'span', 'citadel'].includes(field.theme)

function lake(b: Brush) {
  b.path('M-76 12Q-94 -28 -55 -40L-22 -49Q11 -62 55 -39Q91 -18 75 20L46 45Q17 55 -18 47L-54 38Z', '#94b3c6')
  b.path(
    'M-74 11Q-81 -28 -50 -33L-18 -43Q14 -51 53 -33Q86 -16 69 19L43 38Q8 51 -25 39L-52 33Z',
    b.gradient(-44, 92, '#215878', '#43b7d1', '#b5f7ff'),
    '#f8ffff',
    5,
  )
  b.path('M-69 6L22 -40L41 -33L-57 23ZM31 37L68 8L64 19L45 36Z', '#d6ffff77')
  b.path(
    'M-55 31L-16 2L-35 -5L-52 -4M-16 2L8 -8L21 5L61 9M21 5L33 -11L57 -20M10 43L6 19L-16 2',
    null,
    '#d2faff',
    2,
  )
}

// The four abutments start at ±82. The widest bank is under 60 units.
export function iceSpan(b: Brush) {
  b.oval(1, 12, 116, 47, shade)
  b.path('M-104 -37H104V37H-104Z', '#584437', ink, 3.5)
  for (let i = -7; i <= 7; i++)
    b.at(13 * i, 0, 1, () => {
      b.path('M-7 -33H7V31L-5 34Z', i % 2 ? '#b28056' : '#d7a66a', '#4c392f', 1.7)
      b.path('M-3 -27L-5 14M1 -14V-24M1 10V26', null, '#71442d99', 1.8)
      if (i % 3 === 1) b.path('M-6 -7L2 -11L-2 3L6 8', null, '#62442b', 1.5)
    })
  for (const s of [-1, 1]) {
    b.at(0, 36 * s, 1, () => {
      b.path('M-92 -7H-34L-26 -3L-42 3L-28 7H-94ZM91 -7H37L21 2L32 3L27 8H91Z', '#43526a', ink, 3)
      b.path('M-94 -7H-61L-49 -4M46 -6H92', null, '#f4ffff', 5)
      for (const x of [-96, 96])
        b.at(x, 0, 1, () => {
          b.path('M-14 11V-12H14V13H-14Z', '#48627a', ink, 3)
          b.path('M-14 -4V-19H14V-4Z', '#bdced4', ink, 2)
          b.path('M-15 -15L-13 -22L8 -24L17 -17L12 -13L-2 -15L-8 -9Z', '#f8ffff', '#7c98ac')
          b.oval(0, 3, 4, 4, '#ffb949', ink)
        })
    })
  }
  b.path('M-42 -28L47 -20L50 -12L-43 -17ZM-40 7L34 15L32 24L-41 17Z', '#ebbe83', '#654124', 2)
  for (const x of [-29, 24]) for (const y of [-20, 16]) b.oval(x, y, 2.4, 2.4, '#574436')
}

export function snowfield(b: Brush, field: Field, reach: number, visibleLeft?: number) {
  const { c } = b
  const r = random(4206)
  const light = c.createRadialGradient(617, 370, 110, 615, 347, 795)
  light.addColorStop(0, '#edf4f8')
  light.addColorStop(0.56, field.theme === 'citadel' ? '#b7cfdf' : '#cddfe8')
  light.addColorStop(1, '#7390ad')
  c.fillStyle = light
  c.fillRect(-reach, -reach, 3 * reach, 3 * reach)
  for (let i = 0; i < 730; i++) {
    b.at(
      r(-140, 1450),
      r(-220, 970),
      r(0.3, 1.65),
      () => {
        b.path(
          'M-57 2Q-34 -12 -11 -7Q-1 -15 26 -6L53 -3L32 0L58 3L12 7L-17 4L-38 9Z',
          i % 3 ? '#ffffff40' : '#7796b634',
        )
      },
      r(-0.56, 0.32),
    )
  }
  for (let i = 0; i < 1120; i++)
    b.oval(r(0, 1280), r(0, 720), r(1, 5), r(0.4, 2), i % 3 ? '#f9ffffae' : '#7092af65')
  if (field.theme === 'beacons') b.at(603, 370, 0.52, () => lake(b))
  trail(b, field.route, reach, true, visibleLeft)
  if (field.bridge) {
    for (const [w, color] of [
      [70, '#769eb6'],
      [65, '#ffffff'],
      [60, '#29455e'],
      [52, '#3c88a3'],
      [43, '#4dc0d5'],
      [26, '#207398'],
    ] as const)
      b.path(ribbon(field.stream, w, 4, w), color)
    for (let i = 0; i < 130; i++) {
      const p = field.stream[Math.floor(r(0, field.stream.length))]!
      if (Math.abs(p.y - field.bridge.y) < 61) continue
      b.at(
        p.x + r(-22, 22),
        p.y,
        r(0.36, 1.02),
        () => {
          b.path('M-9 -12L-1 -15L12 -6L7 14L-8 8Z', '#bcf5fa', '#6ac9df')
          b.path('M-9 -12L-1 -15L12 -6L-4 -2Z', '#f9ffff')
        },
        r(-0.75, 0.75),
      )
    }
  }
}

function spruce(b: Brush, seed: number) {
  const r = random(seed)
  b.path('M-11 2L-8 -37H9L12 3Z', '#925e41', ink, 3)
  for (let i = 0; i < 3; i++)
    b.at(r(-4, 4), -10 - 24 * i, 1 - 0.162 * i, () => {
      b.path(
        'M-43 -1L-25 -28L-31 -25L-8 -52L1 -73L17 -36L26 -30L21 -27L42 -7L27 -9L32 -1L10 -5L3 3L-17 -3L-27 1Z',
        b.gradient(-60, 68, '#49786c', '#2b544a', '#13363b'),
        ink,
        3.5,
      )
      b.path(
        'M-39 -8L-16 -38L-7 -53L1 -70L16 -36L35 -12L13 -18L19 -9L-2 -15L-14 -7L-15 -16Z',
        '#9cc3d1',
        '#274654',
        2,
      )
      b.path('M-37 -9L-16 -38L-7 -52L1 -69L4 -45L-3 -33L9 -26L20 -18L4 -22L-11 -13L-7 -24Z', '#f7ffff')
      b.path('M-17 -12L-5 -18L-7 -13L-14 -9Z', '#b5edf4')
    })
}

function ridge(b: Brush) {
  b.path('M-54 -7L-46 -43L-24 -72L15 -85L37 -65L52 -20L32 3L-17 8Z', '#405875', ink, 3.4)
  b.path('M-51 -8L-43 -43L-23 -71L9 -67L-13 -28L-15 3Z', '#8f9fae')
  b.path('M-30 -49L0 -65L-10 -43L-4 -42L-13 -34L-18 -13L-44 -18Z', '#627793')
  b.path('M-4 -5L12 -65L24 -56L16 -36L31 -45L11 -3Z', '#637896')
  b.path(
    'M-52 -36L-40 -63L-25 -81L12 -90L37 -72L43 -50L26 -58L20 -49L16 -57L-1 -54L-10 -47L-35 -46Z',
    '#b5c7d9',
    '#304863',
    2.5,
  )
  b.path('M-47 -40L-38 -62L-24 -79L10 -88L31 -73L4 -75L11 -68L-12 -56L-34 -56Z', '#f8ffff')
  b.path('M-55 -4L-42 -14L-21 -8L-15 -4L-3 -6L27 6L-35 7Z', '#dfedf5')
}

function ice(b: Brush) {
  for (const i of [-1, 1, 0])
    b.at(
      11 * i,
      0,
      i === 0 ? 1 : 0.66,
      () => {
        b.path('M-9 -3L-12 -38L0 -56L11 -40L8 -3L0 0Z', '#26748a', ink, 2.5)
        b.path('M-7 -4L-10 -37L0 -54L2 -31L-2 -4Z', '#6ce0f5')
        b.path('M-8 -36L0 -54L9 -39L2 -31Z', '#f4ffff')
        b.path('M3 -27L8 -35L5 -8Z', '#45bad4')
      },
      i * 0.48,
    )
  b.oval(0, 1, 24, 4, '#f9ffff')
}

// Reserve the complete upright tower profile in both projections, including its roof.
export function frostGrove(b: Brush, view: View, field: Field) {
  const anchor = view.project(field.gate)
  const terrain = field.route.map(view.project)
  const water = field.stream.map(view.project)
  const crossing = field.bridge && view.project(field.bridge)
  const pads = field.sites.map(view.project)
  const spots = landmarks(view, field.theme)
  const approach = view.project(view.world(waveMarker(view, field.sites, markerAvoidance(view, field))))
  const objects: { p: Point; size: number; draw: () => void }[] = [
    { p: anchor, size: 0.89, draw: () => fort(b, true) },
  ]
  const r = random(field.theme === 'beacons' ? 483 : field.theme === 'span' ? 811 : 911)
  const startX = -view.left / view.scale,
    startY = -view.top / view.scale
  for (let y = startY - 10; y < startY + view.height / view.scale + 170; y += 44)
    for (let x = startX - 30; x < startX + view.width / view.scale + 75; x += 47) {
      const p = point(x + r(-19, 19), y + r(-19, 19))
      const g = view.portrait ? point(1280 - p.y, p.x) : p
      const edge = Math.hypot((g.x - 640) / 590, (g.y - 350) / 328)
      if (edge < 0.78 && r() > 0.21) continue
      const rock = field.theme === 'citadel' ? r() < 0.65 : r() < 0.31
      const crystal = edge < 1.05 && r() < 0.33
      const size = r(0.76, 1.29) * (edge < 0.88 ? 0.66 : 1)
      const radius = (crystal ? 33 : rock ? 59 : 49) * size
      const height = (crystal ? 58 : rock ? 92 : 113) * size
      const near = (q: Point, w: number, h = w, below = w) =>
        Math.abs(p.x - q.x) < radius + w && p.y > q.y - h - size * 9 && p.y - height < q.y + below
      if (
        near(anchor, 153, 207, 35) ||
        near(approach, 27 / view.scale) ||
        pads.some((q) => near(q, 51, 111, 28)) ||
        spots.some((s) => near(s.feet, 42, 54, 38)) ||
        (crossing && near(crossing, view.portrait ? 54 : 115, view.portrait ? 115 : 54)) ||
        (field.theme === 'beacons' && near(view.project(point(603, 370)), 72)) ||
        (g.x < 100 && Math.abs(g.y - 413) < 120) ||
        terrain.some((q) => near(q, 37)) ||
        water.some((q) => near(q, 54))
      )
        continue
      const seed = Math.floor(r(1, 9999))
      objects.push({ p, size, draw: () => (crystal ? ice(b) : rock ? ridge(b) : spruce(b, seed)) })
    }
  for (const { p, size, draw } of objects.sort((a, z) => a.p.y - z.p.y)) {
    b.oval(p.x + 8 * size, p.y + 2, 42 * size, 10 * size, '#203e6160', undefined, 0, -0.1)
    b.at(p.x, p.y, size, draw)
  }
}

export function snow(b: Brush, view: View, t: number) {
  const r = random(4701)
  const w = view.width / view.scale,
    h = view.height / view.scale
  for (let i = 0; i < 140; i++) {
    const drift = r(15, 42) * t
    const x = ((r(0, w) + drift * 0.43) % w) - view.left / view.scale + Math.sin(t + i) * 7
    const y = ((r(0, h) + drift) % h) - view.top / view.scale
    const size = r(0.64, 2.5)
    b.oval(x, y, size, size * 1.16, '#ffffffd0')
    if (i % 14 === 0)
      b.at(x, y, size * 0.67, () => {
        for (let k = 0; k < 3; k++) {
          b.c.rotate(tau / 6)
          b.path('M0 -4V4', null, '#f8ffffad', 1.3)
        }
      })
  }
}
