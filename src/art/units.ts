import { skarg } from './skarg.ts'
import type { Form } from '../battle/growth.ts'
import { swordMark } from './warden.ts'
import { Brush, ink, shade } from './brush.ts'
import type { Enemy, Guard } from '../battle/game.ts'
import { foes } from '../battle/roster.ts'

function health(b: Brush, y: number, fraction: number, enemy = true) {
  if (fraction >= 1) return
  b.oval(0, y, 15, 2.7, ink)
  b.c.fillStyle = ink
  b.c.fillRect(-14, y - 2.5, 28, 5)
  b.c.fillStyle = enemy ? '#ff5942' : '#55ee78'
  b.c.fillRect(-13, y - 1.5, 26 * fraction, 3)
}

function feet(b: Brush, step: number) {
  b.oval(-4 + step, -2, 4, 3, '#674232', ink, 1.8)
  b.oval(5 - step, -2, 4, 3, '#674232', ink, 1.8)
}

function goblin(b: Brush) {
  b.path('M-8 -6L-5 -17 5 -19 9 -6Z', '#a33321', ink, 2.2)
  b.path('M-6 -12L-14 -22 -5 -20Q0 -27 7 -22L14 -23 10 -17 10 -11 5 -8 -4 -9Z', '#6B8058', ink, 2.3)
  b.path('M-8 -20L-2 -22 6 -21 0 -18 -5 -16Z', '#a8be6f')
  b.path('M-2 -16L9 -16 6 -12 1 -12Z', ink)
  b.oval(2, -14, 1.3, 1.4, '#ff512e')
  b.oval(7, -14, 1.1, 1.2, '#ff512e')
  b.path('M10 -5L11 -12 16 -16 14 -6Z', '#dedcc5', ink, 1.8)
}

function brute(b: Brush) {
  b.path('M-11 -5L-14 -19 -10 -24 6 -26 13 -18 10 -6Z', '#75643f', ink, 2.4)
  b.path('M-9 -6L6 -25 10 -22 -4 -5Z', '#523836', ink, 1.5)
  b.path('M-7 -21L-8 -32 1 -34 10 -31 12 -22 7 -16 -3 -16Z', '#84944d', ink, 2.4)
  b.path('M-6 -30L0 -33 7 -31 -3 -27Z', '#c1bd6b')
  b.path('M-2 -26L11 -26 7 -22 1 -22Z', ink)
  b.oval(4, -24, 2, 1.5, '#ff4927')
  b.path('M-1 -16L-4 -22 2 -18 9 -19 12 -23 10 -16Z', '#ffe4a3', ink, 1.2)
  b.path('M-14 -12L-18 -25 -13 -23 -11 -32 -3 -22 -2 -15Z', '#585362', ink, 2.1)
  b.path('M12 -7L14 -21 20 -30 20 -15 16 -6Z', '#dbd7c1', ink, 2)
}

function armored(b: Brush) {
  b.path('M-13 -5L-12 -24 10 -23 14 -6Z', '#4b4a54', ink, 2.6)
  b.path('M-9 -18L-10 -33 1 -38 10 -32 10 -19 4 -14Z', '#3A373E', ink, 2.8)
  b.path('M-9 -30L0 -36 8 -32 -2 -31 -5 -23Z', '#9aa6b4')
  b.path('M-6 -26L10 -28 10 -22 -6 -20Z', ink)
  b.path('M-3 -25L8 -26 6 -23 0 -23Z', '#ff502c')
  b.path('M-1 -30L3 -31 5 -16 1 -14Z', '#87878e', ink, 1.3)
  b.path('M-10 -17L-18 -26 -15 -13 -20 -15 -14 -7Z', '#91929f', ink, 2)
  b.path('M-6 -17L6 -22 18 -17 16 -4 5 2 -6 -3Z', '#555362', ink, 2.4)
  b.path('M-4 -14L6 -18 15 -15 14 -12 6 -14 -3 -10Z', '#dbe0e3')
  b.path('M1 -9L6 -14 11 -9 6 -3Z', '#d34125', ink, 1.8)
}

function wolf(b: Brush, step: number) {
  b.at(-4, -8, 0.89, () => goblin(b))
  b.path('M-7 -14L-23 -24 -24 -18 -16 -8 -7 -6Z', '#6b6665', ink, 2.4)
  b.path('M-12 -4L-16 -13 -7 -17 4 -15 11 -24 15 -18 23 -15 25 -9 13 -7 9 -2Z', '#494554', ink, 2.6)
  b.path('M9 -18L13 -13 21 -13 11 -10 3 -5 4 -12 -4 -10Z', '#9a8b76')
  b.oval(15, -14, 2, 1.4, '#ff4e18', ink, 1)
  for (const d of [-1, 1]) b.oval(d * (11 - step), -3, 5, 2.7, '#615562', ink, 2)
  b.path('M1 -19L19 -34 24 -34 22 -29Z', '#f0e3bb', ink, 1.6)
}

function shaman(b: Brush) {
  b.path('M-15 -4L-7 -25 7 -22 12 -6 3 -7 -2 -2 -5 -6Z', '#64337d', ink, 2.5)
  b.path('M-8 -18L-14 -33 -9 -30 -7 -40 -3 -28 6 -27 11 -37 11 -30 16 -32 9 -20Z', '#dfc6a1', ink, 2)
  b.path('M-7 -25L0 -30 10 -26 8 -19 4 -13 -1 -13Z', '#fff2c9', ink, 2.2)
  b.oval(0, -22, 2.2, 2.6, ink)
  b.oval(6, -22, 2, 2.6, ink)
  b.path('M14 -3L16 -29', null, ink, 4)
  b.path('M14 -3L16 -29', null, '#bd8659', 2)
  b.path('M12 -25L13 -37 16 -34 19 -42 22 -31 19 -25Z', '#f87a33', ink, 1.6)
  b.oval(17, -30, 2, 4, '#ffed62')
}

function grulk(b: Brush, e: Enemy, t: number) {
  const shout = (e.roar ?? 0) > 6
  b.oval(0, 0, 34, 9, shade)
  if (shout) {
    const f = 7 - e.roar!
    b.oval(0, 0, 30 + f * 162, 12 + f * 80, '#ff51111c', '#ff4314aa', 5 * (1 - f))
  }
  b.path('M-22 -60L21 -57Q28 -39 35 -5L18 -12L12 -1L0 -14L-11 -2L-19 -9L-38 -4Z', '#9c1925', ink, 3)
  for (const side of [-1, 1]) {
    b.at(14 * side, -3 - Math.max(0, Math.sin(e.progress * 0.09) * side) * 6, 1, () => {
      b.path('M-7 -22L8 -20L13 -3L10 2H-11Z', '#453734', ink, 3)
      b.path('M-8 -14H8L10 -8H-10Z', '#bf8649', ink, 2)
    })
  }
  b.path('M-27 -54Q-15 -72 21 -59L26 -35L16 -14H-16L-28 -36Z', '#663722', ink, 4)
  b.path('M-14 -55L12 -56L17 -35L0 -20L-16 -32Z', '#d15b35', ink, 3)
  b.path('M-18 -33L16 -28L14 -20L-19 -25Z', '#4c3030', ink, 2)
  b.path('M-1 -34L8 -27L-1 -19L-9 -28Z', '#ffa623', ink, 3)
  for (const side of [-1, 1])
    b.at(22 * side, -47, 1, () => {
      b.c.scale(side, 1)
      b.path('M-10 -9L-6 -20L8 -11L16 -15L13 -1L6 6L-10 1Z', '#524858', ink, 3)
      b.path('M-9 -8L-6 -16L7 -6L-5 -6Z', '#bdb3a2')
      for (let i = 0; i < 3; i++) b.oval(2 - i * 2, 1 + i * 5, 3, 4, '#77747a', ink, 1.5)
      b.path('M-11 11L-7 7H0L5 12L2 17L-3 21L-8 17Z', '#ffdda0', ink, 2)
      b.path('M-7 13H-6M0 13H1', null, ink, 3)
      b.at(
        8,
        17,
        1,
        () => {
          b.path('M0 9L7 -33', null, ink, 8)
          b.path('M0 9L7 -33', null, '#c5803e', 3)
          b.path('M-5 -22L9 -36L10 -30L23 -34L18 -26L24 -26L13 -15L17 -13L3 -8L4 -18Z', '#555362', ink, 3)
          b.path('M20 -31L16 -24L21 -25L9 -14L13 -14L4 -10L7 -16Z', '#e1d4b1')
          b.oval(0, -2, 7, 7, '#aa4c2b', ink, 2)
        },
        shout ? -0.5 : 0.23 + 0.3 * Math.sin(t * 5 + side),
      )
    })
  b.path(
    'M-15 -68L-24 -76L-10 -75L-5 -85L0 -78L9 -86L13 -74L23 -78L16 -62L12 -46L-9 -43L-17 -52Z',
    '#b94826',
    ink,
    3,
  )
  b.path('M-14 -70L-3 -77L10 -71L-2 -67Z', '#ff9960')
  b.path('M-11 -64L2 -60L15 -64L10 -55H-8Z', ink)
  for (const x of [-5, 8]) b.oval(x, -59, 3, 1.7, '#ffea5b')
  b.path('M-11 -49L-16 -60L-6 -52H7L13 -56L11 -47L2 -44Z', '#ffedb5', ink, 2)
}

export function drawEnemy(b: Brush, e: Enemy, t: number, flip: boolean) {
  if (e.kind === 'boss_grulk' || e.kind === 'boss_skarg') {
    if (e.kind === 'boss_skarg') skarg(b, e, t, flip)
    else grulk(b, e, t)
    b.at(0, e.kind === 'boss_skarg' ? -101 : -93, 1.6, () =>
      health(b, 0, e.hp / (e.maxHp ?? foes[e.kind].hp)),
    )
    return
  }
  if (e.haste) b.path('M-11 -55L-12 -65L-4 -60L0 -69L4 -60L11 -65L10 -55Z', '#ff6929', ink, 2)
  const stride = Math.sin(e.progress * 0.16 + e.id)
  const large = e.kind !== 'imp'
  b.oval(1, 0, large ? 16 : 11, 5, shade)
  b.at(0, -Math.abs(stride) * 2, 1, () => {
    if (flip) b.c.scale(-1, 1)
    if (e.kind !== 'wolf') feet(b, stride * 2.3)
    switch (e.kind) {
      case 'imp':
        goblin(b)
        break
      case 'brute':
        brute(b)
        break
      case 'knight':
        armored(b)
        break
      case 'wolf':
        wolf(b, stride * 4)
        break
      case 'shaman':
        shaman(b)
        b.glow(17, -30, 12 + Math.sin(t * 6) * 2, '#ff8b3866')
        break
    }
    if (e.hit > 0) b.glow(1, -15, 25, '#fffbeccc')
  })
  if (e.poison || e.hex) b.oval(0, 1, 14, 5, null, e.hex ? '#bf61f5' : '#9fff45', 3)
  if (e.hex)
    b.at(16, large ? -44 : -30, 0.7, () => {
      b.path('M-10 -8L0 -12L10 -8L9 3L0 12L-9 3Z', '#a485bc', ink, 2)
      b.path('M-2 -11L4 -3L-3 1L3 11', null, ink, 3)
    })
  health(b, large ? -48 : -32, e.hp / (e.maxHp ?? foes[e.kind].hp))
}

export function drawGuard(b: Brush, g: Guard, t: number, form?: Form) {
  if (g.chill) b.oval(0, 0, 18, 7, '#75d4ffaf', '#ecffff', 2)
  b.oval(1, 0, 10, 4, shade)
  feet(b, g.target ? 0 : Math.sin(t * 3))
  b.path('M-8 -5L-7 -16 6 -15 9 -4Z', '#3869B0', ink, 2)
  b.oval(0, -17, 7, 7, '#f7b570', ink, 2)
  b.path('M-9 -17Q-8 -29 0 -27Q9 -27 9 -17L3 -19 2 -14 -1 -14 -2 -19Z', '#a4c4e2', ink, 2.3)
  b.path('M-7 -21L7 -21 5 -24 -5 -24Z', '#2776cd')
  b.path('M-10 -11L-3 -14 3 -11 2 -3 -3 0 -10 -4Z', '#3774c3', ink, 2)
  b.path('M-6 -8H0M-3 -11V-4', null, '#ffdb78', 1.5)
  b.at(8, -6, 1, () => b.path('M-2 3L-2 -13 0 -17 3 -13 2 3Z', '#e7f3ff', ink, 1.8), g.cool > 0.7 ? 1.1 : 0.3)
  if (form?.kind === 'magic') {
    b.path('M-14 -4L-12 -24L0 -29L13 -22L15 -3L3 1Z', '#76758a', ink, 3)
    b.path('M-9 -18L-2 -16M3 -16L9 -19', null, '#61ffa3', 3)
  } else if (form && form.level >= 2) {
    const color = form.branch === 'a' ? '#f6ca64' : form.branch === 'b' ? '#f15731' : '#91a8bd'
    b.path('M-12 -11L-6 -15L1 -12V-4L-5 2L-11 -3Z', color, ink, 2)
    if (form.level >= 3) b.path('M-8 -24Q0 -36 9 -24L2 -23L0 -15L-2 -23Z', color, ink, 1.8)
  }
  if (form?.kind === 'camp' && form.branch === 'b') {
    b.path('M-5 -19L3 -15', null, '#fc502b', 2)
    for (const side of [-1, 1])
      b.at(
        side * 10,
        -7,
        1,
        () => {
          b.path('M0 2V-16', null, ink, 3)
          b.path('M-6 -20Q0 -17 6 -20V-12Q0 -15 -6 -12Z', '#e9f5ff', ink, 1.6)
        },
        side * (0.32 + g.cool),
      )
  }
  if (g.buff) swordMark(b, -38)
  health(b, -32, g.hp / g.maxHp, false)
}
