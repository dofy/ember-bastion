import { upgraded } from './upgrades.ts'
import { Brush, ink, shade } from './brush.ts'
import type { Tower } from '../battle/game.ts'
import { towers } from '../battle/roster.ts'

function scout(b: Brush) {
  for (const side of [-1, 1]) {
    b.at(0, 0, 1, () => {
      b.c.scale(side, 1)
      b.path('M-24 3L-21 -29 -13 -30 -16 1Z M-5 -2L-1 -31 5 -30 4 -1Z', '#935225', ink, 2.7)
      b.path('M-21 -1L-19 -27 -16 -27 -19 0Z', '#f0bf6d')
      b.path('M-18 -6L19 -28 20 -23 -16 -3Z', '#aa7436', '#362A24', 2)
    })
  }
  b.path('M5 6L8 -20M16 5L18 -20M6 -5L17 -6M7 -13L18 -14', null, ink, 5)
  b.path('M5 6L8 -20M16 5L18 -20M6 -5L17 -6M7 -13L18 -14', null, '#d69448', 2)
  b.path('M-28 -35L25 -35 26 -23 3 -19 -25 -23Z', '#8E5929', ink, 3)
  b.path('M-26 -34L23 -34 20 -31 0 -28 -22 -30Z', '#ffce73')
  b.path('M-25 -23L-22 -28 1 -25 24 -28 23 -24 0 -21Z', '#583316')
  for (const x of [-21, -10, 1, 12, 22]) b.path('M' + x + ' -33v8', null, '#583316', 1.5)
  b.path('M-17 -32L-10 -45 -10 -58 1 -66 12 -53 11 -37 16 -31Z', '#2B592D', ink, 2.8)
  b.path('M-10 -46L-7 -56 1 -62 9 -53 -4 -51Z', '#7CC468')
  b.oval(3, -44, 8, 7, '#fbd089', ink, 1.8)
  b.oval(6, -45, 1.4, 2, ink)
  b.path('M-21 -41L-32 -51 -23 -51 -29 -59 -17 -51 -14 -35Z', '#9cd77b', ink, 2)
  b.path('M13 -50Q27 -42 13 -31L13 -50', null, ink, 3)
  b.path('M13 -50Q27 -42 13 -31', null, '#ffcf69', 1.6)
  b.path('M-29 -36L-24 -39 -3 -36 22 -39 29 -35 21 -30 0 -28 -24 -31Z', '#4A8A45', ink, 2.5)
  b.path('M-26 -36L0 -34 24 -37 16 -34 -3 -32Z', '#b3e36b')
}

function barracks(b: Brush) {
  b.path('M-30 -5L-4 -45 13 -49 31 -4 12 5 -19 5Z', '#203F73', ink, 3.2)
  b.path('M-28 -5L-4 -44 12 -47 -9 1 -18 3Z', '#3869B0')
  b.path('M-26 -5L-3 -42 2 -43 -17 -4Z', '#83bef6')
  b.path('M-13 0L12 -46 29 -5 19 0 11 -27 -3 4Z', '#679CE0', ink, 2.6)
  b.path('M-13 3L11 -45 8 -19 -5 3Z', '#f5e9bd', ink, 2.4)
  b.path('M-2 3L9 -22 20 3Z', '#271f23', ink, 2)
  b.path('M-3 -43L-5 -64M10 -44L14 -53', null, ink, 3)
  b.path('M-4 -64Q-17 -68 -26 -58L-14 -58 -4 -53Z', '#D6453A', ink, 2.4)
  b.path('M-33 -2L-10 2M-29 -11V3M-18 -9V4M21 4L34 0M23 -9V5M32 -11V2', null, ink, 5)
  b.path('M-33 -2L-10 2M-29 -11V3M-18 -9V4M21 4L34 0M23 -9V5M32 -11V2', null, '#cf8445', 2.5)
  b.path('M-6 -30L6 -36 15 -31 14 -21 6 -14 -5 -20Z', '#3869B0', ink, 2.6)
  b.path('M5 -32V-18M-2 -27H11', null, '#ffe68b', 3)
}

function spire(b: Brush, t: number) {
  b.path('M-22 1L-16 -35 15 -35 23 1 7 6 -11 5Z', '#59506a', ink, 3.1)
  b.path('M-20 0L-14 -32 1 -30 5 3 -7 3Z', '#b8a6a2')
  b.path('M-19 0L-13 -31 -8 -31 -13 1Z', '#ead4c3')
  b.path('M-13 -4L-11 -17 -7 -20 -3 -18 -4 -3ZM7 -5L6 -17 10 -19 13 -15 14 -5Z', '#4CE8E0', ink, 2.4)
  b.path('M-30 -28Q-15 -42 -13 -54L-1 -68 16 -65 5 -58Q13 -42 30 -31L13 -25 -10 -23Z', '#492682', ink, 3)
  b.path('M-27 -29L-9 -51 -1 -66 12 -64 1 -61 -1 -46 9 -31 -8 -27Z', '#7A46C2')
  b.path('M-24 -29L-10 -52 -3 -61 -9 -39 -7 -37 -17 -31Z', '#b891ff')
  b.path('M-19 -39Q-3 -34 15 -40L19 -35Q-3 -29 -24 -34Z', '#FFE07A', ink, 2)
  b.at(0, -42 + Math.sin(t * 3) * 2, 1, () => {
    b.glow(0, 0, 25, '#4CE8E07f')
    b.path('M0 -13L9 0 0 13 -9 0Z', '#4CE8E0', ink, 2.4)
    b.path('M0 -10L-6 0 0 3 4 -2Z', '#f4fffb')
  })
}

function cannon(b: Brush, recoil: number) {
  b.oval(0, -4, 31, 13, '#625B51', ink, 3.1)
  b.oval(0, -10, 30, 12, '#b1a292', ink, 2.2)
  b.oval(0, -11, 23, 8, '#31343D', ink, 2)
  b.at(0, -10 + recoil * 4, 1, () => {
    b.path('M-16 -11L-9 -39 22 -32 12 -4Q-10 7 -16 -11Z', '#31343D', ink, 3.2)
    b.path('M-13 -11L-9 -32 6 -30 -3 -2Z', '#7E838F')
    b.path('M-16 -19L17 -13 15 -8 -18 -13Z', '#F56623', ink, 2.4)
    b.oval(6, -34, 19, 10, '#7E838F', ink, 3, 0.25)
    b.oval(6, -34, 13, 6, '#211d24', ink, 2, 0.25)
    b.oval(5, -32, 9, 2, '#da4f1f', undefined, 0, 0.22)
    if (recoil > 0) b.glow(9, -39, 24, '#ffb729c2')
  })
  for (const x of [-24, -12, 0, 12, 24]) {
    b.at(x, -Math.abs(x) * 0.2, 1, () => {
      b.path('M-6 4L-6 -7 5 -7 7 3Z', '#978E80', ink, 1.9)
      b.path('M-5 -6L4 -6 1 -3 -5 -3Z', '#ffdda1')
    })
  }
  for (const [x, y] of [
    [-26, 4],
    [-15, 6],
    [-20, -4],
  ] as const) {
    b.oval(x, y, 6, 6, '#414450', ink, 2)
    b.oval(x - 2, y - 2, 2, 2, '#acadba')
  }
}

export function drawTower(b: Brush, tower: Tower, t: number, reduced: boolean, flip: boolean) {
  b.oval(3, 3, 35, 13, shade)
  const pop = reduced ? 0 : Math.max(0, 1 - tower.age * 5)
  b.c.scale(1 + pop * 0.04, 1 - pop * 0.18)
  if (flip && tower.kind !== 'camp') b.c.scale(-1, 1)
  if (tower.form.level > 1) {
    upgraded(b, tower, reduced ? 0 : t)
    return
  }
  b.c.scale(0.94, tower.kind === 'mortar' ? 0.85 : 0.75)
  switch (tower.kind) {
    case 'bow':
      scout(b)
      break
    case 'camp':
      barracks(b)
      break
    case 'magic':
      spire(b, t)
      break
    case 'mortar':
      cannon(b, reduced ? 0 : Math.max(0, 1 - (towers.mortar.interval - tower.cool) * 5))
      break
  }
}
