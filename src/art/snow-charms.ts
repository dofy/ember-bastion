import { type Discoveries, type Key, type Landmark, beacon } from '../campaign/discoveries.ts'
import { Brush, ink, shade, tau } from './brush.ts'

export function lights(b: Brush, spots: Landmark[], age: number) {
  const p = spots[1]!.feet
  const trail = new Path2D()
  for (const spot of spots.slice(0, 3)) trail.lineTo(spot.feet.x, spot.feet.y - 35)
  b.path(trail, null, '#5c86b5', 4)
  b.path(trail, null, '#fff1a7', 2)
  b.at(p.x, p.y - 61, 1, () => {
    for (const [x, y] of [
      [-22, -20],
      [-8, -29],
      [8, -29],
      [22, -20],
      [-14, -3],
      [0, -10],
      [14, -3],
    ] as const) {
      b.glow(x, y, 15, '#ffb825')
      b.at(x, y, 1 + 0.2 * Math.sin(age * 5 + x), () =>
        b.path('M-6 0L-1 -2L0 -9L2 -1L6 0L1 2L0 8L-1 2Z', '#fff8b7', '#c3752c', 1),
      )
    }
  })
}
function brazier(b: Brush, key: Key, lit: boolean, t: number) {
  b.path('M-25 18L-19 -20H18L24 18Z', '#5b6479', ink, 3)
  b.path('M-22 15L-18 -19H0L-7 16Z', '#a1b1b9')
  b.path('M-19 5H21M-14 6V16M-17 -5H18M6 -5V4', null, '#293644', 2)
  b.path('M-25 -9L-31 -26H31L24 -9Z', '#a55e39', ink, 3)
  b.path('M-30 -21L-28 -26H31L23 -21Z', '#e5f7ff')
  b.oval(0, -26, 29, 7, '#3f3040', ink)
  if (!lit) return
  const fire = key === 'west' ? '#f27630' : key === 'middle' ? '#33cfbc' : '#b455f1'
  b.glow(0, -37, 48, fire + 'bd')
  b.at(0, -25, 1 + 0.07 * Math.sin(t * 7), () => {
    b.path('M-14 3Q-28 -9 -11 -32L-8 -17Q4 -24 6 -52Q36 -4 13 3Z', fire, ink, 2)
    b.path('M-8 0L3 -25L8 0Z', '#fffbac')
    for (let i = 0; i < 5; i++)
      b.oval(16 * Math.sin(i * 9 + t * 4), -17 - ((i * 16 + t * 50) % 55), 2, 3, fire)
  })
}
function scout(b: Brush, t: number) {
  b.oval(0, 4, 29, 18, '#daecf4', '#507693', 2.5)
  b.oval(-6, 1, 21, 14, '#fff')
  if (!t) {
    b.oval(14, 8, 14, 10, '#fff', '#a6c6de', 1)
    return
  }
  b.oval(0, -21, 18, 16, '#fff', ink)
  b.path('M-19 -30Q-10 -56 17 -37L21 -28L-23 -26ZM18 -33L34 -40', '#495369', ink, 3)
  b.path('M-10 -9L10 -9L23 -2L2 -4Z', '#c93929', ink, 2)
  for (const s of [-1, 1]) b.oval(s * 7, -22, 2.4, 2.4, ink)
  b.path('M0 -18L14 -16L0 -12Z', '#ed6f29', ink)
  b.at(
    -16,
    2,
    1,
    () => {
      b.path('M0 1L-16 -12M-16 -29V16', null, ink, 4)
      b.path('M-24 -27L-15 -50L-10 -24Z', '#ff8329', ink, 2)
    },
    Math.sin(t * 8) * 0.45,
  )
}
function drink(b: Brush, t: number, ice: boolean) {
  const y = -Math.min(1, t * 3) * 24
  b.at(0, y, 1, () => {
    if (!ice || t < 1.45)
      for (const x of [-6, 4])
        b.at(x, -18 - (t % 1) * 14, 0.7, () => b.path('M0 1Q-8 -10 0 -20T0 -34', null, '#ffffffdf', 4))
    b.oval(15, 0, 10, 9, null, ink, 5)
    b.path('M-15 -10H14L11 13H-12Z', ice ? '#f6ab27' : '#b6502e', ink, 3)
    b.oval(0, -10, 15, 5, '#fff9d8', ink, 2)
    b.path('M-9 -3V6', null, '#fffeda', 3)
    if (ice && t > 1.45) b.path('M-21 -2L-10 -28L15 -26L26 4L11 19L-18 16Z', '#78ebff9c', '#d6ffff', 3)
  })
}
function door(b: Brush, t: number, progress: number) {
  b.path('M-34 32V-12Q-32 -44 0 -48Q33 -43 34 -14V32Z', '#5c7a91', ink, 3)
  b.path('M-25 32V-11Q-25 -35 0 -39Q24 -36 25 -11V32Z', '#213354', '#c9edfe', 2)
  b.path('M-36 -11Q-34 -41 -4 -51Q16 -56 30 -30L17 -35L10 -32L3 -43L-19 -35L-27 -16Z', '#fff', '#779db3')
  b.at(
    0,
    -7,
    1,
    () => {
      b.oval(0, 0, 19, 19, '#4b7eae', '#70dbfc', 2)
      b.path('M4 -15Q-5 4 14 7Q-6 25 -15 1Q-16 -14 4 -15Z', '#f1ffff')
    },
    tau * progress,
  )
  if (t) drink(b, t, false)
}
function bowling(b: Brush, t: number) {
  const k = Math.min(1, t * 1.4)
  for (let i = 0; i < 10; i++) {
    const f = k >= 0.85 ? Math.min((t - 0.6) * 1.8, 1) : 0
    b.at(
      -36 + 8 * i + f * (i - 4) * 8,
      38 - (i % 2) * 7 - Math.sin(f * 3.14) * ((i % 3) * 16 + 16),
      1,
      () => {
        b.path('M-4 0L-3 -17L3 -19L4 1Z', '#c99250', ink, 1.6)
      },
      f * (i - 4),
    )
  }
  b.oval(0, 5 + k * 28, 16 + k * 9, 15 + k * 8, '#c7e4fa', '#4d667c', 2)
  b.oval(-4, k * 28, 12 + k * 7, 10 + k * 6, 'white')
}
function board(b: Brush, t: number) {
  b.path('M0 -19V27', null, ink, 8)
  b.path('M-34 -21L32 -24L30 -2L35 8L-31 10Z', '#986138', ink, 3)
  b.path('M-29 -16L26 -19M0 -18V5', null, '#e5a455', 2)
  for (const x of [-1, 1])
    for (let i = 0; i < 3; i++) {
      const y = -12 + 7 * i
      if (!t) b.path('M' + x * 13 + ' ' + y + 'l5 -3', null, '#fff5b4', 2)
      else if (t < 0.45 + i * 0.34) b.oval(x * 14, y, 4, 3, '#ffc252', ink, 1)
    }
  if (t)
    b.at(-32 + Math.min(t * 36, 74), 0, 1, () => {
      b.path('M-3 4Q-31 8 -28 -16Q-18 -30 -9 -13L-14 -10Z', '#c6672f', ink, 2)
      b.oval(1, 0, 9, 11, '#aa582a', ink)
      b.path('M-6 -13L-5 -26L3 -19L10 -24L13 -10L2 -5Z', '#e79550', ink, 2)
      b.oval(6, -15, 2, 2, ink)
      b.oval(9, -4, 6, 5, '#ffd780', ink)
    })
}
export function charm(b: Brush, key: Key, state: Discoveries, t: number, now: number) {
  b.oval(4, 18, 29, 7, shade)
  const progress = state.progress(key, now)
  if (beacon(key)) brazier(b, key, !!progress || !!t, t)
  if (key === 'recruit') scout(b, t)
  if (key === 'moon') door(b, t, progress)
  if (key === 'ball') bowling(b, t)
  if (key === 'tally') board(b, t)
  if (key === 'mug') {
    b.path('M-18 -18Q-28 2 -17 19L17 19Q25 3 18 -18Z', '#a26d44', ink, 3)
    b.oval(0, -18, 19, 6, '#eecc86', ink, 2)
    b.path('M-20 -10H20M-20 10H20', null, '#3e404a', 4)
    if (t) drink(b, t, true)
    else {
      b.path('M-25 17L-29 -10L-8 -30L17 -28L30 2L20 21Z', '#6bdafa99', '#5484ab', 2)
      b.path('M-24 10L-13 -16L8 -26M-13 -16L-6 3', null, '#fff', 2)
    }
  }
}
