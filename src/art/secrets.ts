import { charm, lights } from './snow-charms.ts'
import { gloomCharm } from './gloomwood-charms.ts'
import { calderaCharm } from './caldera-charms.ts'
import { drake, owl } from './expedition-charms.ts'
import { beacon, marshLight, mushroom } from '../campaign/discoveries.ts'
import type { Discoveries, Landmark } from '../campaign/discoveries.ts'
import { Brush, ink, shade, tau, type Context } from './brush.ts'
import { falls, fence, sails } from './accents.ts'
import { broadleaf } from './woods.ts'

function eyes(b: Brush, y: number) {
  for (const s of [-1, 1]) {
    b.oval(6 * s, y, 2.7, 3.5, ink)
    b.oval(6 * s - 1, y - 1, 1, 1, 'white')
  }
}
function scatter(b: Brush, n: number, t: number, color: string) {
  for (let i = 0; i < n; i++) {
    const f = (t * 0.67 + i * 0.37) % 1
    const x = (i - n / 2) * f * 13
    const y = 4 - Math.sin(f * Math.PI) * (34 + (i % 4) * 13)
    b.oval(x, y, 6, 4, color, '#6b4a3299', 1.4, t * 5 + i)
    b.oval(x - 1, y - 2, 2, 1, 'white')
  }
}
function miller(b: Brush, t: number) {
  b.at(0, 58, 1, () => {
    b.path('M-16 11V-7Q-11 -33 10 -19L16 11Z', ink)
    b.oval(0, 1, 12, 12, '#2273a0', ink)
    b.oval(0, -13, 12, 11, '#ffc797', ink)
    eyes(b, -14)
    b.path('M-12 -21Q-18 -36 0 -31Q18 -34 13 -21Z', '#fff6cf', ink)
    scatter(b, 13, t, '#ffffed')
    for (let i = 0; i < 3; i++) {
      const z = (i * 0.33 + t * 0.64) % 1
      b.at(
        9 + 62 * z,
        14 + 18 * z - 7 * Math.abs(Math.sin(z * 11)),
        1,
        () => {
          b.oval(0, 0, 11, 7, '#d77a21', ink)
          b.path('M-6 -2L-3 -5M1 -1L4 -5', null, '#ffec9d', 3)
        },
        z * 10,
      )
    }
  })
}
function otter(b: Brush, t: number) {
  b.oval(0, 0, 27, 31, '#135160')
  b.oval(0, 7, 15, 20, '#814222', ink)
  b.path('M-13 3Q3 8 26 -3L25 4L14 7Q-14 18 -13 3', '#78c46e', ink)
  for (const s of [-1, 1]) b.oval(13 * s, -17, 5, 5, '#cc8042', ink)
  b.oval(0, -8, 17, 14, '#a65d30', ink)
  b.oval(0, -4, 12, 7, '#ffdaa5')
  b.oval(0, -6, 4, 3, ink)
  eyes(b, -12)
  b.path('M3 17Q-2 3 7 4Q18 2 23 15Q15 34 3 17Z', '#f1b986', ink)
  b.glow(13, 8, 18, '#ffdf5ae0')
  b.oval(13, Math.min(13, t * 15 - 3), 6, 6, '#ed9e31', ink)
  scatter(b, 10, t, '#ffda50')
}
function flock(b: Brush, t: number, progress: number) {
  b.at(-42, 12, 0.77, () => fence(b, 3))
  b.at(t ? Math.min(t * 41, 84) : 0, t ? -9 * Math.abs(Math.sin(8 * t)) : 0, 1 + progress * 0.43, () => {
    b.oval(4, 16, 25, 6, shade)
    b.path('M-9 3V14M8 4V13', null, ink, 5)
    b.oval(0, 0, 17, 12, '#f1b38e', ink)
    if (!t)
      for (let i = 0; i < 8; i++)
        b.oval(Math.cos((i * tau) / 8) * 11, Math.sin((i * tau) / 8) * 7, 10, 10, '#fff6cf', '#b1a585', 1)
    b.oval(11, -1, 12, 12, '#714837', ink)
    b.oval(20, -7, 6, 4, '#bd8451', ink)
    b.at(11, -2, 0.9, () => eyes(b, 0))
    if (t) b.oval(18, 3, 4, 2, '#ff8181')
  })
  if (t) scatter(b, 17, t, '#fffdf0')
}
function spouts(b: Brush, t: number, vertical: boolean) {
  b.oval(0, 0, 13, 13, '#238e7b', ink)
  b.at(
    0,
    0,
    1,
    () => {
      for (let i = 0; i < 6; i++) {
        b.c.rotate(tau / 6)
        b.path('M-3 -6L-3 -11H3L3 -6', '#f4ca68', ink, 1)
      }
      b.oval(0, 0, 7, 7, '#d1a659', ink)
      b.oval(0, 0, 3, 3, '#316963')
    },
    t * 7,
  )
  if (t)
    for (let i = 0; i < 5; i++) {
      const x = vertical ? 0 : i * 42
      const y = vertical ? -i * 42 : 0
      b.at(x, y, 0.9, () => {
        const h = 35 + 16 * Math.sin(t * 7 + i)
        b.path('M0 0Q-9 -' + h + ' 12 -' + h, null, '#3ddfec', 7)
        b.oval(16, -h, 6, 4, '#e5fffa')
        b.path('M1 -3Q-5 -' + h + ' 10 -' + h, null, 'white')
      })
    }
}
function skillet(b: Brush, t: number, now: number) {
  b.glow(0, 0, 35, '#fffdaf94')
  b.at(0, 0, 1 + 0.2 * Math.sin(now * 3), () =>
    b.path('M0 -15L4 -4L14 0L4 3L0 14L-3 4L-16 0L-3 -3Z', '#fffdd6'),
  )
  if (!t) return
  b.at(Math.max(-40, t * 32 - 36), 6 * Math.sin(t * 5), 1, () => {
    b.path('M0 -4L50 -12', null, ink, 7)
    b.path('M-29 -6H29Q23 26 -23 11Z', '#475566', ink, 3)
    b.oval(0, -5, 29, 8, '#20252b', '#dfd5aa')
    for (const sign of [-1, 1]) {
      b.at(11 * sign, -11, 1, () => {
        b.path('M-8 -1Q-7 -20 12 -20M-4 0Q-6 -12 -13 -18', null, '#983f26')
        b.oval(0, 0, 11, 10, '#ff8746', ink)
        eyes(b, -2)
        b.at(
          sign * 9,
          1,
          1,
          () => {
            b.path('M0 0V26', null, '#8e461f', 4)
            b.oval(0, 23, 4, 7, '#c9854e', ink)
          },
          sign * (-0.9 + 0.36 * Math.sin(10 * t)),
        )
      })
    }
  })
}
function tree(b: Brush, t: number) {
  b.at(0, 19, 0.92, () => broadleaf(b, 597, 1))
  b.path('M-24 20Q-13 -3 -22 -31L18 -33Q12 5 28 21L3 15L-3 22L-8 16Z', '#7b4624', ink, 3)
  b.path('M-14 6L-13 -18L-6 -22L-11 4M13 14L8 -10L7 6Z', '#c7843c')
  if (t) {
    for (const s of [-1, 1]) b.oval(9 * s, -10, 5, 6, '#ffbf36', ink)
    eyes(b, -10)
    b.oval(0, 4, 6, 1 + 8 * Math.abs(Math.sin((t * Math.PI) / 2)), ink)
    scatter(b, 9, t, '#ffcd4d')
  }
}
function harvest(b: Brush, t: number) {
  b.path('M0 -8V34M-27 -4L28 -11', null, '#5f3820', 6)
  b.path('M-13 -12L-3 -7L11 -14L18 15L-17 20Z', '#c85128', ink)
  b.oval(0, -21, 13, 12, '#dfae5a', ink)
  eyes(b, -21)
  b.at(
    0,
    -29 - (t ? 38 * Math.abs(Math.sin(t * 3)) : 0),
    1,
    () => {
      b.path('M-23 2L-13 -2L-6 -13L7 -11L11 -4L24 -1Q9 8 -23 2Z', '#ffce48', ink)
    },
    t * 5,
  )
  if (!t) return
  for (const i of [-1, 0, 1])
    b.at(
      i * t * 38,
      -39 - 38 * t,
      1,
      () => {
        b.path('M0 5L-17 -8Q-3 -6 0 -1Q7 -11 17 -7Z', ink)
      },
      Math.sin(12 * t + i) * 0.4,
    )
  b.path('M-15 29L-12 6L-5 13H5L15 4L16 27Q4 39 -15 29Z', '#ed8e29', ink)
  b.path('M-9 22L-4 23M4 23L9 21M0 15V18', null, ink)
}
export function scenery(
  c: Context,
  spots: Landmark[],
  state: Discoveries,
  age: number,
  time: number,
  reduced: boolean,
  vertical: boolean,
  wave: number,
) {
  const b = new Brush(c)
  const now = performance.now()
  const lit = state.active === 'west' && age < 2.6
  if (lit) lights(b, spots, reduced ? 1 : age)
  const marshDone = state.active === 'wisp1' && age < 2.6
  const chimeDone = state.active === 'm1' && age < 2.6
  for (const { key, feet } of spots) {
    const t =
      (state.active === key ||
        (lit && beacon(key)) ||
        (chimeDone && mushroom(key)) ||
        (marshDone && marshLight(key))) &&
      age < 2.6
        ? reduced
          ? 1
          : Math.max(0.001, age)
        : 0
    b.at(feet.x, feet.y, 1, () => {
      switch (key) {
        case 'drake':
          drake(b, t, time, state.progress(key, now))
          break
        case 'owl':
          owl(b, t, state.progress(key, now))
          break
        case 'sign':
        case 'fisher':
        case 'eagles':
        case 'anvil':
        case 'fissure':
        case 'shutter':
        case 'banner': {
          const since = state.ageOf(key)
          const active = since < (key === 'shutter' ? 3 : 2.6)
          calderaCharm(b, key, active ? (reduced ? 1 : Math.max(0.001, since)) : 0, state.progress(key, now), wave)
          break
        }
        case 'm1':
        case 'm2':
        case 'm3':
        case 'm4':
        case 'cloak':
        case 'wisp1':
        case 'wisp2':
        case 'wisp3':
        case 'spider':
        case 'mirror':
        case 'basket':
          gloomCharm(b, spots, key, state, age, t, now)
          break
        default:
          charm(b, key, state, t, now)
          break
        case 'mill':
          b.at(0, 0, 0.86, () => sails(b, time + (!reduced && t < 2 ? (t * tau) / 0.41 : 0)))
          if (t) miller(b, t)
          break
        case 'waterfall':
          b.at(-118, -140, 1, () =>
            falls(b, time, t && t < 1.8 ? Math.min(1, Math.sin((t * Math.PI) / 1.8) * 4) : 0),
          )
          if (t && t < 1.8) otter(b, t)
          break
        case 'sheep':
          flock(b, t, state.progress(key, now))
          break
        case 'warden':
          spouts(b, t, vertical)
          break
        case 'sparkle':
          skillet(b, t, time)
          break
        case 'oak':
          tree(b, t)
          break
        case 'straw':
          harvest(b, t)
          break
      }
    })
  }
}
