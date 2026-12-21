import { point, spawn, type Point } from '../world.ts'
import { Brush, ink, random, shade, tau } from './brush.ts'

export function meadow(b: Brush, width: number, height: number) {
  const c = b.c
  c.fillStyle = '#224642'
  c.fillRect(-width, -height, width * 3, height * 3)
  b.at(640, 360, 1, () => {
    c.scale(1.44, 1)
    const g = c.createRadialGradient(0, -30, 90, 0, 0, 590)
    for (const [index, color] of [
      '#a0be60',
      '#90b953',
      '#7CB04F',
      '#63943C',
      '#427949',
      '#204945',
    ].entries()) {
      g.addColorStop(index / 5, color)
    }
    c.fillStyle = g
    c.fillRect(-800, -800, 1600, 1600)
  })
  const r = random(238)
  const wash = ['#e4dc5940', '#3f873a42', '#45753738', '#eef68029', '#ffee6d24']
  for (let i = 0; i < 525; i++) {
    b.at(
      r(-120, 1560),
      r(-200, 1100),
      r(0.28, 1.32),
      () => {
        b.path(
          'M-76 6Q-54 -8 -23 -6Q-30 -13 -4 -17Q34 -21 36 -11L18 -8Q66 -12 72 4L46 3Q66 12 11 16L14 10 -32 13 -23 8Z',
          wash[i % wash.length]!,
        )
      },
      r(-1, 1),
    )
  }
  for (let i = 0; i < 2950; i++) {
    const x = r(-80, 1500)
    const y = r(-70, 970)
    const color = i % 2 ? '#32562b39' : '#fffc9945'
    b.oval(x, y, r(1, 6), r(0.5, 2.3), color, undefined, 0, r(-0.6, 0.6))
    if (i % 4 === 0)
      b.at(x, y, r(0.4, 1), () => {
        b.path('M-8 1L-13 -5 -5 -2 -4 -8 0 -1 7 -6 5 0 13 -1 2 3Z', '#33673186')
        b.path('M-6 0L-7 -6 -2 -2 0 -9 2 -2 6 -4 3 0Z', '#e0e962c2')
      })
  }
  // Extend organic washes and turf into outer full-bleed margins (notch/Home/side safe areas)
  // without perturbing the inner meadow's RNG stream.
  const outer = random(7919)
  for (let i = 0; i < 220; i++) {
    const x = outer(-420, 1840)
    const y = outer(-360, 1280)
    if (x > -80 && x < 1500 && y > -120 && y < 1020) continue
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
  for (let i = 0; i < 900; i++) {
    const x = outer(-420, 1840)
    const y = outer(-360, 1280)
    if (x > -80 && x < 1500 && y > -70 && y < 970) continue
    const color = i % 2 ? '#32562b44' : '#d6e37a38'
    b.oval(x, y, outer(1.2, 5.5), outer(0.6, 2.3), color, undefined, 0, outer(-0.6, 0.6))
    if (i % 4 === 0)
      b.at(x, y, outer(0.45, 1), () => {
        b.path('M-8 1L-13 -5 -5 -2 -4 -8 0 -1 7 -6 5 0 13 -1 2 3Z', '#33673186')
        b.path('M-6 0L-7 -6 -2 -2 0 -9 2 -2 6 -4 3 0Z', '#c9d75ac2')
      })
  }
}

function across(nodes: (Point & { widthScale?: number })[], i: number, offset: number) {
  const p = nodes[i]!
  offset *= p.widthScale ?? 1
  const prev = nodes[Math.max(i - 1, 0)]!
  const next = nodes[Math.min(i + 1, nodes.length - 1)]!
  const angle = Math.atan2(next.y - prev.y, next.x - prev.x)
  return { x: p.x - offset * Math.sin(angle), y: p.y + offset * Math.cos(angle), angle }
}

export function ribbon(nodes: Point[], radius: number, noise: number, seed: number) {
  const r = random(seed)
  const edge = new Path2D()
  for (const side of [1, -1]) {
    for (let i = 0; i < nodes.length; i++) {
      const j = side === 1 ? i : nodes.length - i - 1
      const width = radius + noise * (0.4 * Math.sin(j * 0.16) + r(-0.5, 0.5))
      const { x, y } = across(nodes, j, width * side)
      if (!i && side === 1) edge.moveTo(x, y)
      else edge.lineTo(x, y)
    }
  }
  edge.closePath()
  return edge
}

export function approachOuterX(reach: number, visibleLeft?: number) {
  return Math.min(
    spawn.x - 185 * 4,
    640 - reach / 2 - 40,
    visibleLeft !== undefined ? visibleLeft - 160 : Infinity,
  )
}

export function trail(b: Brush, path: Point[], reach: number, frost = false, visibleLeft?: number) {
  const route = [...Array.from({ length: 185 }, (_, i) => point(spawn.x - (185 - i) * 4, spawn.y)), ...path]
  // Extend only the outer end on ultrawide or asymmetric safe-area canvases,
  // preserving the seeded detail (and point indices) on the original road.
  route[0]!.x = approachOuterX(reach, visibleLeft)
  const r = random(551)
  // Transition lip, packed earth, lighter crown, then broken edge marks.
  b.path(ribbon(route, 34, 5, 55), frost ? '#636a78a6' : 'rgba(134, 142, 71, 0.65)')
  b.path(ribbon(route, 29, 4, 67), frost ? '#8f96a3' : '#D7B882')
  b.path(ribbon(route, 18, 7, 89), frost ? '#a9abb3' : '#e6ca96')
  for (let i = 1; i < route.length; i++) {
    const offset = r(-1, 1)
    const { x, y, angle } = across(route, i, 27 * offset)
    b.at(
      x,
      y,
      r(0.28, 1.15),
      () => {
        b.path(
          'M-15 2L-10 -2 1 -4 15 -2 7 1 -3 3Z',
          i % 2 ? (frost ? '#d5e4f280' : '#ffe9b170') : frost ? '#55667a55' : '#ae804048',
        )
      },
      angle,
    )
    const p = across(route, i, (i % 2 ? -1 : 1) * r(26, 36))
    b.at(p.x, p.y, r(0.23, 0.8), () => {
      if (i % 3) {
        b.path(
          'M-6 1L-4 -3 2 -4 7 -1 4 3 -3 3Z',
          frost ? '#708498' : '#A98752',
          'rgba(54, 42, 36, 0.45)',
          1.5,
        )
        b.path('M-6 0L-4 -3 2 -4 5 -2 -1 0Z', frost ? '#e9f3ff' : '#ffda82')
      } else {
        b.path(
          'M-4 2L-14 -5 -5 -4 -6 -12 0 -3 5 -11 4 -1 13 -5 7 2Z',
          frost ? '#91b9ce' : '#789334',
          frost ? '#58728b' : '#4f6925',
          1.8,
        )
        b.path('M-7 0L-9 -4 -2 -1 0 -6 2 1Z', frost ? '#ffffff' : '#dfda61')
      }
    })
    const fleck = across(route, i, r(-28, 28))
    b.oval(fleck.x, fleck.y, r(1.5, 3), r(0.75, 1.7), frost ? '#42567388' : '#89432570')
  }
  for (let i = 3; i < route.length; i += 7) {
    const p = across(route, i, i % 2 ? 29 : -29)
    b.at(p.x, p.y, 1, () => b.path('M-4 0Q0 -1 4 0', null, 'rgba(54,42,36,0.45)', 1.5), p.angle)
  }
  // Broken wagon ruts.
  for (const side of [1, -1]) {
    for (let i = 135; i < route.length - 9; i += Math.floor(r(10, 25))) {
      const rut = new Path2D()
      for (let j = 0; j <= 8; j++) {
        const p = across(route, i + j, 14 * side)
        if (!j) rut.moveTo(p.x, p.y)
        else rut.lineTo(p.x, p.y)
      }
      b.path(rut, null, frost ? '#555f7355' : '#A9875255', 2.6)
    }
  }
}

export function creek(b: Brush, stream: (Point & { widthScale: number })[]) {
  const r = random(54)
  b.path(ribbon(stream, 71, 9, 42), '#30563e99')
  b.path(ribbon(stream, 66, 6, 7), '#715338')
  b.path(ribbon(stream, 61, 5, 2), '#183f45')
  b.path(ribbon(stream, 56, 4, 1), '#62dbba')
  b.path(ribbon(stream, 48, 10, 88), '#4DA7C9')
  b.path(ribbon(stream, 34, 14, 76), '#318eac')
  b.path(ribbon(stream, 19, 17, 97), '#2c758e')
  for (let i = 1; i < stream.length; i++) {
    const p = across(stream, i, r(-54, 54))
    b.at(
      p.x,
      p.y,
      r(0.3, 1),
      () => {
        b.path('M-25 1Q-4 -4 11 -2L28 -1 9 0 7 2Z', i % 3 === 0 ? '#ccffeebb' : '#77ece285')
      },
      p.angle,
    )
    const q = across(stream, i, (i % 2 ? -1 : 1) * r(51, 65))
    b.oval(q.x, q.y, r(2, 7), r(1.5, 4), i % 3 ? '#b1fede90' : '#14374570')
  }
}

export function bridge(b: Brush) {
  const r = random(712)
  b.oval(8, 12, 110, 69, '#142a34aa')
  b.path('M-101 -50L95 -50 102 45 96 75 65 75Q62 48 0 48Q-62 48 -64 75L-97 75Z', '#625B51', ink, 3.5)
  for (const x of [-83, 83]) {
    b.at(x, 58, 1, () => {
      b.path('M-15 -7L16 -6 14 14 -16 13Z', '#978E80', '#362A24', 2.5)
      b.path('M-13 -5L14 -5 13 2 -13 1Z', '#CFC7B8')
      b.path('M-14 5L13 6M-4 -6L-4 5M5 6L4 13', null, '#362A24', 1.5)
    })
  }
  for (let i = -6; i <= 6; i++) {
    b.at(
      i * 15,
      Math.abs(i) * 0.7 - 3,
      1,
      () => {
        b.path('M-8 -50L6 -51 8 22 6 49 -7 51 -8 15 -6 9Z', i % 3 ? '#b77839' : '#cf8b42', '#452d25', 2)
        b.path('M-6 -46L3 -48 4 -22 1 -31 -2 20 -4 -7 -5 38Z', '#efb456')
        b.path('M-6 -48L-5 9 -3 -48Z M-4 11L-5 49 -2 42Z', '#ffde89')
        b.path('M5 -24L1 3 4 25 2 5Z', '#94512a')
        for (const y of [-40, 40]) b.oval(0, y, 2, 2, '#4e3126')
      },
      r(-0.016, 0.016),
    )
  }
  for (const y of [-48, 48])
    b.at(0, y, 1, () => {
      b.path('M-100 -10Q0 -22 100 -10L98 0Q0 -10 -98 0Z', '#9d5428', ink, 3.5)
      b.path('M-98 -10Q0 -22 98 -10L92 -7Q0 -16 -98 -7Z', '#fed379')
      for (const x of [-93, -35, 35, 93]) {
        b.oval(x, 3, 12, 4, shade)
        b.at(x, 3, 1, () => {
          b.path('M-8 1L-10 -23 8 -23 8 2Z', '#80422b', ink, 3)
          b.path('M-7 -20L0 -20 -2 1 -6 -1Z', '#c98442')
          b.oval(0, -23, 10, 5, '#ffce70', ink, 2.6)
          b.oval(0, -23, 5, 2, '#a96b3d')
          b.path('M-10 -15L9 -12M-9 -11L9 -9', null, '#452e26', 5)
          b.path('M-10 -15L9 -12M-9 -11L9 -9', null, '#e3b964', 2.2)
        })
      }
    })
}

export function flowerPatch(b: Brush, seed: number, gold: boolean) {
  const r = random(seed)
  for (let i = 0; i < 11; i++) {
    b.at(
      r(-29, 29),
      r(-12, 12),
      r(0.5, 1.15),
      () => {
        b.path('M-3 1L-7 -3 -1 -1 0 -8 1 -2 6 -5 3 0Z', '#497532')
        b.oval(0, -6, 3.6, 3.2, gold ? '#c65d16' : '#3e723a')
        for (let j = 0; j < 4; j++) {
          const a = (j * tau) / 4
          b.oval(Math.cos(a) * 2, -7 + Math.sin(a) * 2, 1.7, 1.5, gold ? '#ffca32' : '#fffee2')
        }
        b.oval(0, -7, 1.5, 1.5, gold ? '#fff682' : '#e69c0a')
      },
      r(-0.45, 0.45),
    )
  }
}
