import { Brush, random, tau } from './brush.ts'
import { mill, sails } from './accents.ts'
import { fort } from './bastion.ts'
import { iceSpan } from './frost.ts'
import { stoneSpan } from './greenvale.ts'
import { point, type Point } from '../world.ts'

const edge = '#69421f'
function compass(b: Brush) {
  b.oval(0, 0, 39, 39, '#f2d28b', edge, 2)
  b.oval(0, 0, 34, 34, '#f1deb6', edge, 1)
  for (let i = 0; i < 32; i++) b.at(0, 0, 1, () => b.path('M0 -34V-30', null, edge, 1), (i * tau) / 32)
  for (let i = 0; i < 8; i++)
    b.at(
      0,
      0,
      i % 2 ? 0.57 : 1,
      () => {
        b.path('M0 -48L9 -7L0 0L-9 -7Z', i === 0 ? '#b63e20' : '#305452', edge, 1.6)
        b.path('M0 -45L7 -8L0 -2Z', '#ffedbf')
      },
      (i * tau) / 8,
    )
  b.oval(0, 0, 6, 6, '#ffbd4a', edge, 2)
}
function peak(b: Brush) {
  b.path('M-42 3L-25 -19L-16 -23L-4 -48L11 -28L21 -21L27 -9L39 3L14 -1L-14 5Z', '#aa8154', edge, 1.7)
  b.path('M-40 2L-24 -17L-16 -21L-4 -46L-3 -23L-10 -13L-3 -15L-12 1Z', '#e3c99a')
  b.path('M-18 -23L-4 -46L11 -27L4 -28L4 -21L-4 -28L-11 -19L-10 -27Z', '#fff2d0')
  b.path('M4 -16L13 -5M7 -20L18 -7M14 -18L23 -8', null, edge, 1.1)
}
function fir(b: Brush) {
  b.path('M0 0V-8', null, edge, 3)
  b.path(
    'M-12 -4L-7 -13L-10 -13L-4 -21L-6 -21L0 -34L7 -21L5 -21L11 -13L8 -13L13 -4Z',
    '#607653',
    '#373d28',
    1.6,
  )
  b.path('M-9 -6L-3 -15L-6 -15L-1 -23L-1 -27L1 -20L-2 -15L1 -15L-1 -6Z', '#b9bc70')
}

export function drawChart(w: number, h: number, pins: Point[], winter = false) {
  const canvas = document.createElement('canvas')
  const density = Math.min(devicePixelRatio, Math.sqrt(6000000 / (w * h)))
  canvas.width = Math.round(w * density)
  canvas.height = Math.round(h * density)
  const c = canvas.getContext('2d')!
  c.scale(canvas.width / w, canvas.height / h)
  const b = new Brush(c),
    r = random(winter ? 17497 : 17421)
  const unit = Math.min(w, h) / 560
  const pos = (x: number, y: number) => point(x * w, y * h)
  const stops = pins.map((p) => pos(p.x, p.y))
  const coastal = new Path2D()
  coastal.moveTo(-1, h + 1)
  for (let i = 0; i <= 50; i++) {
    const x = i / 50
    coastal.lineTo(w * x, h * (0.88 + Math.sin(x * 13) * 0.059 + Math.sin(x * 23) * 0.027 + r(-0.019, 0.019)))
  }
  coastal.lineTo(w + 1, h + 1)
  const paper = c.createRadialGradient(w * 0.51, h * 0.49, 0, w * 0.5, h * 0.5, Math.hypot(w, h) * 0.5)
  paper.addColorStop(0, winter ? '#f3f6e8' : '#f7e6ba')
  paper.addColorStop(0.72, winter ? '#c1d7de' : '#ebd9b2')
  paper.addColorStop(1, winter ? '#7690ac' : '#b59460')
  c.fillStyle = paper
  c.fillRect(0, 0, w, h)
  for (let i = 0; i < 330; i++)
    b.glow(r(0, w), r(0, h), r(32, 78) * unit, r() > 0.43 ? '#bf924b32' : '#75904c3a')
  for (let i = 0; i < 5; i++) {
    const x = (w * i) / 5
    b.path('M' + x + ' 0v' + h, null, '#8257241a', 1.5)
  }
  b.path(coastal, b.gradient(0.76 * h, 0.25 * h, '#bdd6b3', '#7eb5a6', '#478e87'), edge, 3)
  c.save()
  c.clip(coastal)
  for (let i = 0; i < 80; i++)
    b.at(r(0, w), r(0.81 * h, h), unit * r(0.5, 1), () =>
      b.path('M-16 0Q-8 6 0 0Q8 6 16 0', null, '#315c5577', 1.4),
    )
  c.restore()
  const river = new Path2D()
  const mid = stops[1]!
  river.moveTo(mid.x - w * 0.13, -1)
  river.bezierCurveTo(mid.x + w * 0.21, h * 0.21, mid.x - w * 0.26, mid.y - h * 0.09, mid.x, mid.y)
  river.bezierCurveTo(mid.x + w * 0.21, mid.y + h * 0.11, w * 0.3, h * 0.67, w * 0.47, h * 1.03)
  b.path(river, null, '#a6844a', unit * 23)
  b.path(river, null, winter ? '#6fb8d4' : '#7bb2a3', unit * 19)
  b.path(river, null, '#c9e1bd', unit * 3)
  for (const [x, y] of [
    [0.1, 0.19],
    [0.25, 0.28],
    [0.82, 0.22],
    [0.78, 0.32],
    [0.05, 0.54],
    [0.6, 0.79],
    [0.94, 0.76],
  ] as const) {
    for (let i = 0; i < 7; i++)
      b.at(x * w + (i - 3) * unit * 24, y * h + Math.cos(i) * unit * 13, unit * r(0.62, 1.14), () => peak(b))
  }
  for (const [x, y] of [
    [0.25, 0.45],
    [0.67, 0.28],
    [0.6, 0.67],
    [0.95, 0.49],
    [0.11, 0.78],
    [0.35, 0.71],
    [0.07, 0.3],
  ] as const) {
    const count = 19
    for (let i = 0; i < count; i++)
      b.at(x * w + r(-64, 64) * unit, y * h + (i - 9) * unit * 3.2, unit * r(0.5, 1.05), () => fir(b))
  }
  const way = new Path2D()
  way.moveTo(stops[0]!.x, stops[0]!.y)
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1]!,
      z = stops[i]!
    way.bezierCurveTo((a.x + z.x) * 0.5, a.y + 40 * unit, (a.x + z.x) * 0.5, z.y - 45 * unit, z.x, z.y)
  }
  b.path(way, null, '#fff0b9', unit * 12)
  c.setLineDash([7 * unit, 10 * unit])
  b.path(way, null, winter ? '#395e86' : '#873923', unit * 5)
  c.setLineDash([])
  const scale = Math.max(0.59, Math.min(unit, 1.38))
  for (const [i, p] of stops.entries()) {
    const x = p.x + (i === 2 ? -1 : 1) * Math.min(w * 0.147, 108 * scale)
    if (i === 1) {
      const u = 0.77
      const x = mid.x + w * (3 * (1 - u) ** 2 * u * 0.21 - 3 * (1 - u) * u * u * 0.26)
      const y = 3 * (1 - u) ** 2 * u * h * 0.21 + 3 * (1 - u) * u * u * (mid.y - h * 0.09) + u ** 3 * mid.y
      b.at(x, y, 0.37 * scale, () => (winter ? iceSpan(b) : stoneSpan(b)), -0.07)
      continue
    }
    b.at(x, p.y - 12 * scale, 0.38 * scale, () => {
      if (i === 0 && winter) {
        for (const k of [-1, 1, 0])
          b.at(k * 55, k === 0 ? 0 : 15, k === 0 ? 1 : 0.77, () => {
            b.path('M-26 6L-20 -65H20L26 6Z', '#6c7d94', edge, 4)
            b.path('M-25 4L-19 -64H3L-1 4Z', '#dccdb5')
            b.path('M-24 -64L-32 -84H32L24 -64Z', '#733820', edge, 3)
            b.path('M-16 -84Q-40 -109 0 -146L-4 -119L17 -132Q37 -102 16 -84Z', '#f8702c', edge, 3)
            b.path('M-9 -86L1 -114L10 -86Z', '#fff5aa')
          })
      } else if (i === 0) {
        mill(b)
        b.at(0, -80, 1, () => sails(b, 0))
      }
      if (i === 2) fort(b, winter)
    })
  }
  for (let i = 0; i < 4200; i++) b.oval(r(0, w), r(0, h), r(0.25, 1.3), r(0.25, 1), '#7147101f')
  b.at(w * 0.115, h * 0.861, 0.8 * unit, () => compass(b))
  for (const side of [0, w - 1]) {
    const band = c.createLinearGradient(side, 0, side + (side === 0 ? 1 : -1) * Math.max(8, unit * 14), 0)
    band.addColorStop(0, '#653318')
    band.addColorStop(0.37, '#f1d191')
    band.addColorStop(0.78, '#d7af75')
    band.addColorStop(1, '#8c512f')
    c.fillStyle = band
    c.fillRect(side, 0, (side === 0 ? 1 : -1) * Math.max(8, unit * 14), h)
  }
  return canvas.toDataURL()
}
