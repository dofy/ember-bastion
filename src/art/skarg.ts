import { type Enemy, type Battle } from '../battle/game.ts'
import type { View } from '../world.ts'
import { Brush, ink, shade, tau } from './brush.ts'

function hammer(b: Brush) {
  b.path('M-32 1L32 -2', null, ink, 10)
  b.path('M-32 0L32 -3', null, '#c97c3c', 5)
  b.path('M19 -22L34 -26L49 -19L48 15L36 23L19 18Z', '#435774', ink, 3)
  b.path('M21 -20L33 -23L45 -18L43 -12L24 -11ZM22 12L45 10L45 15L36 20L21 17Z', '#b8dae3')
  b.glow(34, -1, 29, '#65eafcb5')
  b.path('M23 -1L34 -15L45 -2L36 11Z', '#6ce0f5', '#2e6083', 2)
  b.path('M23 -1L34 -15L36 -4L35 4Z', '#fff')
}
export function skarg(b: Brush, e: Enemy, t: number, flip: boolean) {
  b.oval(1, 0, 44, 11, shade)
  for (let i = 0; i < 8; i++) {
    const f = (i * 0.27 + t * 0.69) % 1
    b.glow((i - 4) * 11 + f * 7, -13 * f, 8 + f * 14, '#d4fcffbf')
  }
  const stride = Math.sin(e.progress * 0.067)
  b.at(0, -Math.abs(stride) * 2, 1, () => {
    if (flip) b.c.scale(-1, 1)
    for (const s of [-1, 1])
      b.at(16 * s, stride * s * 3, 1, () => {
        b.path('M-10 -22H10L14 -6L13 0H-11L-14 -8Z', '#39445c', ink, 3)
        b.path('M-9 -9L7 -11L11 -5H-12Z', '#91b0c4')
      })
    b.path('M-36 -60L-17 -72H21L35 -56L22 -15L-21 -14Z', b.gradient(-65, 48, '#657ea0', '#25374c'), ink, 3)
    b.path('M-19 -43L0 -26L18 -47M-23 -25L24 -23', null, '#d6924a', 5)
    for (const s of [-1, 1])
      b.at(s * 26, -55, 1, () => {
        b.c.scale(s, 1)
        b.path('M-9 -5L-2 -27L7 -18L19 -25L17 -9L27 3L8 13L-10 9Z', '#397da4', ink, 3)
        b.path('M-5 -5L-2 -24L6 -12L16 -20L9 -6L20 0L-4 2Z', '#74deef')
        b.path('M-7 -6L-2 -22L0 -9L7 -4Z', '#fff')
      })
    b.path(
      'M-24 -46L-30 -70L-21 -68L-23 -85L-7 -80L0 -92L10 -82L23 -85L21 -73L30 -69L18 -42L9 -48L0 -35L-10 -48L-15 -39Z',
      '#c9e7f4',
      ink,
      3,
    )
    b.path('M-21 -77L-5 -75L0 -89L9 -79L21 -82L15 -70H-16Z', 'white')
    b.path('M-15 -66L1 -75L18 -64L13 -48L-10 -46Z', '#36728c', ink, 2.5)
    b.path('M-14 -65L1 -61L15 -67L10 -57L-10 -56Z', ink)
    b.path('M-10 -62L-3 -60M5 -61L11 -63', null, '#ffb82c', 3)
    b.path('M-12 -50L-15 -60L-6 -53H7L16 -62L12 -49L1 -46Z', '#fff7df', ink, 2)
    const windup = Math.max(0, 1 - (e.hammer ?? 2) / 0.64)
    const swing = (e.hammer ?? 0) > 5.6 ? ((e.hammer ?? 0) - 5.6) / 0.4 : 0
    b.at(
      5,
      -31,
      1,
      () => {
        hammer(b)
        for (const x of [-19, 9]) {
          b.oval(x, 0, 9, 9, '#508b9e', ink, 2.5)
          b.path('M' + (x - 6) + ' -3l8 -2', null, '#a1e0ec', 3)
        }
      },
      -0.17 - windup * 1.1 + swing * 0.85,
    )
  })
}
export function frostRing(b: Brush, radius: number, age: number) {
  b.at(0, 0, 0.1 + 0.9 * Math.sqrt(age), () => {
    b.oval(0, 0, radius, radius * 0.78, '#4ecaff42', '#56c9fa', 3)
    b.c.scale(1, 0.78)
    for (let i = 0; i < 6; i++) {
      b.c.rotate(tau / 6)
      b.at(0, 0, radius / 100, () => {
        b.path('M0 -100L87 -50M0 0L8 -35L-7 -50L0 -100M-7 -50L-28 -62L-38 -80', null, '#27577d', 4)
        b.path('M0 -100L87 -50M0 0L8 -35L-7 -50L0 -100M-7 -50L-28 -62L-38 -80', null, '#baffff', 2.3)
      })
    }
  })
}
export function shell(b: Brush) {
  b.oval(0, 0, 43, 14, '#9ff2ffbf', '#4c84ae', 3)
  b.path('M-39 2L-43 -41L-23 -80L-6 -73L7 -96L33 -68L43 -9L19 8Z', '#55daff91', '#2b5377', 3)
  b.path('M-39 -41L-24 -74L-20 -29L-33 -12ZM-12 -51L7 -91L21 -51L-2 -27Z', '#d8ffff9c')
  b.path('M-26 0L-20 -30L-1 -43L8 -86M-1 -43L23 -51L34 -32', null, 'white', 2.5)
  b.path('M-15 -21L1 -33L16 -21L2 -9Z', '#34779b', ink, 2)
  b.path('M6 -30L-5 -21L3 -21L-3 -12', null, '#fffbd0', 3)
}
export function boulder(b: Brush, game: Battle, v: View) {
  if (!game.ice) return
  const { target, remaining, from } = game.ice
  const start = v.project(from),
    end = v.project(target.site)
  const f = 1 - remaining / 0.55
  b.at(
    start.x + (end.x - start.x) * f,
    start.y + (end.y - start.y) * f - 47 - 68 * Math.sin(f * Math.PI),
    1,
    () => {
      b.path('M-12 5L-10 -9L2 -14L14 -4L10 9L-4 14Z', '#52b5da', ink, 2.5)
      b.path('M-9 -8L1 -12L10 -5L-3 1Z', '#d8ffff')
    },
    f * tau,
  )
}
