import { Brush, ink, random, shade, tau } from './brush.ts'

export function rock(b: Brush, moss = false) {
  b.oval(6, 1, 32, 8, shade)
  b.path('M-26 -6L-20 -23 -5 -31 14 -28 26 -15 25 -4 9 2 -18 1Z', '#475555', ink, 3)
  b.path('M-24 -6L-19 -22 -1 -22 3 -15 -3 -1 -18 0Z', '#89938a')
  b.path('M-23 -10L-19 -22 -6 -30 12 -27 7 -19 -9 -16 -14 -19Z', '#c5c2a1')
  b.path('M-20 -21L-6 -29 4 -28 -12 -23Z', '#f7e3ae')
  b.path('M-5 -1L2 -15 10 -19 8 -9 20 -11 11 -6 10 -1Z', '#62716a')
  b.path('M11 -26L7 -19 -4 -16 5 -17 2 -7 6 -11 10 -18 18 -20 14 -21Z', '#343f3b')
  if (moss) {
    b.path(
      'M-23 -17Q-26 -24 -15 -26Q-14 -34 0 -32Q14 -34 18 -26L9 -25Q5 -19 -6 -21L-7 -16 -11 -19Q-18 -22 -23 -17Z',
      '#648349',
      '#324e37',
      1.6,
    )
    b.path('M-20 -23Q-14 -32 -4 -31L8 -30 0 -27 -4 -28 -9 -24 -14 -25Z', '#c1ce64')
  }
}

export function pine(b: Brush, seed: number, dark = false) {
  const r = random(seed)
  const border = dark ? '#142b30' : '#183735'
  b.oval(8, -1, 30, 9, shade)
  b.path('M-7 0L-6 -44 6 -44 10 1 3 -2 -2 -5Z', '#634432', ink, 3)
  b.path('M-5 -5L-5 -26 0 -27 -2 -7Z', '#bd8147')
  const green = dark
    ? ['#173337', '#1b4946', '#235e52', '#377767', '#599265']
    : ['#19413b', '#205949', '#327555', '#659745', '#adbf54']
  const lean = r(-6, 6)
  for (let layer = 0; layer < 4; layer++) {
    const x = (layer * lean) / 3
    b.at(
      x,
      -18 - layer * 23,
      1 - layer * 0.145,
      () => {
        const h = layer === 3 ? -85 : -64
        const lip = r(0, 5)
        const branches =
          'Q-14 -40 -31 -26L-26 -27Q-33 -12 -46 -6L-30 -7 -35 -1 -17 -4 -22 3 -7 0 -4 7 9 1 19 4 17 -4 35 1 31 -5 45 -3Q33 -15 28 -27L33 -24Q14 -43 5 '
        b.path('M0 ' + h + branches + h + 'Z', green[0]!, border, 3.4)
        b.path(
          'M0 ' +
            h +
            'Q-13 -40 -27 -29L-21 -32Q-27 -16 -40 -9L-23 -13 -29 -5 -11 -10 -13 -3 -2 -8 0 0 10 -8 24 -6 21 -13 36 -10Q18 -30 5 ' +
            h +
            'Z',
          green[1 + Number(layer > 1)]!,
        )
        b.path(
          'M0 ' +
            h +
            'Q-12 -43 -26 -29L-20 -33Q-26 -18 -37 -12L-18 -20 -20 -14 -8 -19 -7 -11 1 -19 7 -15 5 -26 14 -21 5 ' +
            h +
            'Z',
          green[layer > 0 ? 3 : 2]!,
        )
        b.path('M0 ' + h + 'Q-9 -45 -25 -30L-15 -35 -17 -29 -6 -39 -5 -32Z', green[4]!)
        b.path('M-25 -23L-35 -12 -20 -21 -22 -18 -13 -26 -22 -23Z', green[4]!)
        b.path('M-5 -6L-2 -1 4 -6 2 ' + lip + ' -4 5Z', border)
      },
      r(-0.08, 0.08),
    )
  }
}

const foliage = [
  ['#245039', '#43753d', '#82a443', '#cee263'],
  ['#713a28', '#b05324', '#e28524', '#ffd454'],
  ['#4b342a', '#943927', '#d14a1e', '#ff9840'],
  ['#173e3c', '#245b49', '#448256', '#92b956'],
]

function crown(b: Brush, seed: number, palette: number) {
  const colors = foliage[palette]!
  const r = random(seed)
  const body = new Path2D()
  const lobes = Array.from({ length: 12 }, (_, i) => {
    const a = (tau * i) / 12
    const x = Math.cos(a) * 21
    const y = Math.sin(a) * 16
    const s = r(9, 15)
    body.moveTo(x + s, y)
    body.arc(x, y, s, 0, tau)
    return { x, y, s }
  })
  b.path(body, null, ink, 5)
  b.oval(0, 0, 24, 21, colors[0]!)
  b.path(body, colors[0]!)
  b.oval(-2, -4, 25, 20, colors[1]!)
  for (const { x, y, s } of lobes) {
    b.oval(x - 1, y - 2, s - 2, s - 3, colors[1]!)
    if (x + y < 17) b.oval(x - 2, y - 4, s - 3, s - 5, colors[2]!)
  }
  b.oval(-7, -8, 20, 14, colors[2]!)
  for (let i = 0; i < 22; i++) {
    const x = r(-22, 18)
    const y = r(-18, 11)
    b.oval(x, y, r(2, 5), r(1, 3), colors[x + y < -12 ? 3 : 1]! + 'b0', undefined, 0, r(-1, 0.5))
  }
  b.path('M-25 -14Q-28 -23 -14 -22Q-10 -30 1 -25L-7 -22 -6 -19 -13 -21 -15 -17 -19 -19Z', colors[3]!)
}

export function broadleaf(b: Brush, seed: number, palette: number, bush = false) {
  b.oval(5, 0, 37, 10, shade)
  if (bush) {
    b.at(0, -18, 0.87, () => crown(b, seed, palette))
    b.at(-24, -10, 0.54, () => crown(b, seed + 31, palette))
    return
  }
  b.path(
    'M-17 3Q-4 -7 -10 -34L-33 -57 -13 -50 -7 -69 1 -36 29 -62 24 -41 6 -26Q6 -5 19 3L6 1 -3 -3Z',
    '#724631',
    ink,
    3.5,
  )
  b.path('M-10 0L-5 -12 -8 -35 -18 -47 -4 -38 -1 -17 -4 -4Z', '#c78541')
  b.at(2, -57, 1.15, () => crown(b, seed, palette))
  b.at(29, -68, 0.83, () => crown(b, seed + 1, palette))
  b.at(-27, -65, 0.92, () => crown(b, seed + 2, palette))
  b.at(-5, -94, 1.2, () => crown(b, seed + 3, palette))
}

export function crag(b: Brush, seed: number) {
  const r = random(seed * 7657 + 133)
  const lip = r(-0.12, 0.12)
  const squat = r(0.62, 1.08)
  b.oval(5, 2, 60, 12, shade)
  b.at(
    0,
    0,
    1,
    () => {
      b.c.scale(r(0.87, 1.12), squat)
      b.path(
        'M-56 -6L-54 -37 -45 -46 -42 -90 -23 -103 20 -101 43 -88 46 -57 54 -49 59 -8 34 2 4 -2 -16 6Z',
        '#374759',
        '#1c3237',
        4,
      )
      b.path('M-54 -9L-52 -36 -43 -49 -41 -89 -26 -79 -17 -62 -20 -40 -11 -36 -15 2Z', '#798686')
      b.path('M-16 3L-13 -40 -20 -46 -14 -78 24 -84 20 -61 25 -57 17 -29 20 -8 0 -5Z', '#56646e')
      b.path('M-45 -51L-40 -87 -20 -79 -26 -60 -23 -55 -30 -37 -36 -44 -51 -31Z', '#a2a596')
      b.path('M-15 -73L17 -78 3 -72 1 -60 -10 -53 -14 -29Z', '#85928a')
      b.path(
        'M-29 -11L-26 -47 -32 -42 -29 -54 -19 -62 -20 -53 -23 -50 -20 -23Z M21 -79L28 -85 22 -64 29 -57 11 -18 18 -45 15 -49 21 -59 17 -63Z M-51 -32L-35 -35 -48 -30Z',
        '#2b3d46',
      )
      b.path('M-43 -90L-23 -105 17 -106 43 -89 21 -80 -14 -76 -32 -80Z', '#a4a594', ink, 2.5)
      b.path(
        'M-47 -88L-43 -100 -18 -114 21 -112 47 -99 43 -91 22 -92 14 -86 4 -89 -11 -81 -32 -84Z',
        '#476a46',
        ink,
        2.5,
      )
      b.path('M-45 -93L-19 -112 17 -111 39 -100 24 -102 9 -94 -8 -95 -14 -89 -30 -91Z', '#88a64a')
      b.path('M-44 -91L-32 -102 -26 -99 -19 -106 -14 -99 7 -100 -12 -95 -30 -97Z', '#d2ca69')
      for (let i = 0; i < 11; i++) {
        const x = r(-38, 40)
        const y = r(-58, -7)
        b.at(x, y, r(0.2, 0.75), () => {
          b.path('M-9 3L-5 -1 6 -3 2 1Z', i % 2 ? '#d5d3b345' : '#1c38475e')
        })
      }
      b.path(
        'M-40 -87L-23 -80 -5 -80 4 -89 21 -90 46 -87 48 -72 36 -75 25 -64 16 -70 8 -65 -15 -64 -26 -71 -39 -69Z',
        '#1425365e',
      )
      b.at(r(-27, 24), -87, r(0.38, 0.75), () => broadleaf(b, seed * 41, 3, true))
      if (seed % 3) b.at(r(-32, 35), -89, r(0.2, 0.39), () => pine(b, seed + 167))
    },
    lip,
  )
  b.at(r(21, 40), 2, r(0.66, 1.05), () => rock(b, seed % 3 === 0))
  b.at(r(-48, -22), r(-2, 7), r(0.4, 0.7), () => rock(b, true))
  if (seed % 2 === 0) b.at(-17, 4, r(0.28, 0.63), () => broadleaf(b, seed * 657, 3, true))
}
