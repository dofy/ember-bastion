import type { Tower } from '../battle/game.ts'
import { Brush, ink, tau } from './brush.ts'

function masonry(b: Brush, height: number, pale = false) {
  const h = -height
  b.path('M-28 3L-23 ' + h + 'H23L28 3Q0 14 -28 3Z', pale ? '#ffeac1' : '#9d9785', ink, 3)
  b.path('M7 6L9 ' + h + 'H22L26 2Z', pale ? '#bb9e75' : '#605955')
  for (let y = -6; y > h + 3; y -= 9) {
    b.path('M-24 ' + y + 'q24 9 48 0m-32 3v-7m20 7v-7', null, '#3c292a99', 1.6)
  }
  b.oval(0, h, 26, 9, '#c7bca0', ink, 2.5)
  b.path('M-28 1Q0 11 28 1V7Q0 17 -28 7Z', '#786453', ink, 2.2)
  b.path('M-26 2Q0 11 26 2', null, '#ead7ac', 2)
}
function jewel(b: Brush, x: number, y: number, size: number, color: string) {
  b.at(x, y, size, () => {
    b.glow(0, 0, 18, color + '90')
    b.path('M0 -12L9 0 0 12 -9 0Z', color, ink, 2.2)
    b.path('M0 -9L-1 1 -6 0Z', '#fffeeb')
    b.path('M0 8L1 0 6 0Z', '#371e6073')
  })
}
function gear(b: Brush, x: number, y: number, t: number) {
  b.at(
    x,
    y,
    1,
    () => {
      b.oval(0, 0, 8, 8, '#d88d3f', ink, 3)
      for (let j = 0; j < 8; j++) {
        b.c.rotate(tau / 8)
        b.path('M-2 -7L-2 -11H2V-7', '#ffc866', ink, 1.6)
      }
      b.oval(0, 0, 3, 3, '#6f3a26', ink, 1.7)
    },
    t,
  )
}
function archers(b: Brush, tower: Tower, t: number) {
  const { branch, level } = tower.form
  const high = level >= 3
  const y = high ? -39 : -30
  masonry(b, high ? 33 : 22, branch === 'a')
  if (branch === 'a') {
    for (const side of [-1, 1])
      b.at(0, 0, 1, () => {
        b.c.scale(side, 1)
        b.path('M19 -3Q35 -21 23 -35Q36 -57 1 -74Q27 -56 15 -36Q33 -20 12 0Z', '#f4ecd5', ink, 2.5)
        b.path('M15 0Q34 -15 17 -32L24 -50', null, '#296b42', 4)
        for (let j = 0; j < 3; j++) b.oval(21 + j * 3, -9 - j * 10, 6, 3, '#b9ed62', ink, 1.2, -0.6)
      })
    jewel(b, 0, -68 + Math.sin(t * 3) * 2, 0.9, '#49ffa9')
    for (let i = 0; i < 3; i++)
      b.oval(Math.sin(t * 4 + i) * 28, -66 + ((t * 15 + 17 * i) % 48), 4, 1.6, '#bbff8b', undefined, 0, t + i)
  }
  if (level === 2) {
    b.path('M-24 -25V-8M21 -26V-9M-25 -18L21 -9M-23 -8L20 -20', null, ink, 6)
    b.path('M-24 -25V-8M21 -26V-9M-25 -18L21 -9M-23 -8L20 -20', null, '#c58246', 3)
    b.path('M20 -25V-61', null, ink, 3)
    b.path('M21 -59L37 ' + (-54 + Math.sin(4 * t) * 2) + 'L21 -48Z', '#55ca64', ink, 2)
  }
  for (const x of [-12, 12])
    b.at(x, y, 1, () => {
      b.path(
        'M-12 4L-9 -17Q0 -34 10 -15L12 3Z',
        branch === 'a' ? '#f1ffda' : branch === 'b' ? '#a95b30' : '#368951',
        ink,
        2.4,
      )
      b.oval(1, -11, 7, 5, '#f5b880', ink, 1.6)
      b.path('M-3 -12H0M3 -12H6', null, ink, branch === 'b' ? 5 : 2.4)
      b.path('M8 -19Q17 -9 8 0Z', null, '#ffe190', 2)
    })
  b.path('M-33 ' + y + 'l13 -5 42 1 11 4 -4 12 -26 6 -33 -7Z', high ? '#27543a' : '#b7733b', ink, 3)
  b.path('M-31 ' + y + 'q30 12 62 0', null, '#f1ca62', 2.5)
  if (branch === 'b') {
    b.path('M-32 -71L-11 -65 0 -34 10 -65 32 -71 20 -48 0 -26 -22 -48Z', '#995632', ink, 3)
    b.path('M-27 -65L22 -51M27 -65L-22 -51', null, '#ffdc83', 3.5)
    b.path('M-32 -71L-11 -65M10 -65L32 -71', null, '#fff5d690', 1.5)
    for (const x of [-14, 14]) gear(b, x, -37, t * 0.7 + tower.volleys)
  } else if (high) {
    b.path('M-11 -25L0 -28L11 -25L8 -11L0 -6L-9 -12Z', '#e8ac36', ink, 2.5)
    jewel(b, 0, -18, 0.65, '#33c16d')
  }
}
function keep(b: Brush, tower: Tower, t: number) {
  const { level, branch } = tower.form
  const gold = branch === 'a',
    red = branch === 'b'
  masonry(b, 32, gold)
  if (gold) {
    b.path('M-28 -34Q-27 -63 0 -69Q27 -63 28 -34Q0 -24 -28 -34Z', '#d78422', ink, 3)
    b.path('M-24 -36Q-19 -61 0 -65Q-9 -54 -6 -34Z', '#ffea88')
    b.path('M0 -77V-56M-9 -68H9', null, ink, 5)
    b.path('M0 -77V-56M-9 -68H9', null, '#ffde57', 3)
    b.glow(0, -66, 17, '#ffdd7388')
  } else if (level === 3) {
    for (const side of [-1, 1])
      b.at(side * 20, -20, 1, () => {
        b.path('M-10 8V-30L-13 -33V-45H-6V-38H-3V-45H4V-38H7V-45H13V-32L10 -30V8Z', '#b7b3a5', ink, 2)
        b.path('M-7 -28H7V1L0 9L-7 1Z', '#1b539b', ink, 2)
        b.path('M-3 -23H3V-15L0 -11L-3 -15Z', '#ffd26e')
      })
  } else {
    b.path('M-34 -28L-8 -57H11L34 -28L0 -21Z', red ? '#af3626' : '#3369c3', ink, 3)
    b.path('M-26 -31L-6 -54H1L-9 -30Z', red ? '#f89242' : '#79cbff')
    b.path('M-30 -28Q0 -21 30 -28', null, '#ffc563', 2)
    if (red)
      for (const s of [-1, 1])
        b.at(0, 0, 1, () => {
          b.c.scale(s, 1)
          b.path('M-12 -39Q32 -49 26 -77Q12 -53 -13 -51Z', '#fff3cb', ink, 2.6)
        })
  }
  b.path('M-11 6V-12Q0 -30 11 -12V6Z', '#48281e', ink, 2.5)
  b.path('M-6 5V-12M1 5V-15M7 5V-12', null, '#a37548', 2)
  jewel(b, 0, -28, 0.66, '#ffd443')
  for (const x of [-23, 23]) {
    if (gold) {
      b.at(x, 0, 1, () => b.path('M-5 -12H5V4H-5Z', '#956036', ink, 2))
      b.glow(x, -21, 16, '#ff9900c9')
      b.oval(x, -20, 5, 10 + Math.sin(t * 8 + x) * 3, '#ffb52e', '#90311b', 2)
      b.oval(x, -17, 3, 6, '#fff79c')
    } else if (red) b.oval(x, -12, 9, 10, '#c84429', '#ffcd77', 2)
  }
}
function astral(b: Brush, tower: Tower, t: number) {
  const { level, branch } = tower.form
  const y = Math.sin(t * 2.6) * 2
  masonry(b, 19, branch === 'a')
  if (branch === 'b') {
    b.path('M-19 -10L-14 -58L0 -78L14 -58L19 -10L0 -4Z', '#2f2340', ink, 3)
    b.path('M-11 -56L0 -72V-8L-15 -13Z', '#624198')
    b.path('M-14 -58L0 -78L14 -58', null, '#fff5d690', 1.5)
    for (const x of [-1, 1]) {
      b.path('M0 -58Q' + x * 15 + ' -41 ' + x * 26 + ' -31', null, ink, 4)
      jewel(b, x * (24 + 3 * Math.sin(t)), -31 + y, 0.94, '#82ff96')
    }
    jewel(b, 0, -45, 0.8, '#cc8cff')
    return
  }
  b.path('M-18 -12L-11 -36L0 -43L13 -36L19 -12L0 -6Z', '#7052a6', ink, 2.5)
  b.path('M-12 -15L-8 -34L-2 -37L-3 -15Z', '#cca8f5')
  b.path('M-16 -21Q0 -12 16 -21', null, '#ffcf54', 3)
  b.glow(0, -39, 20, '#66fffbb9')
  b.oval(0, -38, 4, 13, '#a6ffff')
  b.at(0, level === 2 ? -36 : -45 + y, 1, () => {
    b.path('M-26 -11L-15 -3L0 -11L15 -3L26 -11L20 4L0 9L-20 4Z', branch ? '#fcf3d5' : '#8a56d1', ink, 3)
    if (level === 2) b.oval(0, -13, 11, 12, '#ac66fa', ink, 2)
    else
      for (let k = 0; k < (branch ? 3 : 1); k++)
        b.oval(
          0,
          -13,
          branch ? 22 : 23,
          8,
          null,
          '#ffdc78',
          2.5,
          branch ? t * 0.9 + k * 1.05 : 0.28 * Math.sin(t),
        )
    jewel(b, 0, -13, branch ? 1.26 : 0.86, branch ? '#fffba6' : '#61fffc')
  })
}
function engine(b: Brush, tower: Tower, t: number) {
  const { level, branch } = tower.form
  masonry(b, 18)
  if (branch === 'b') {
    b.path('M-10 -17L-5 -66L7 -66L10 -17Z', '#737d88', ink, 3)
    for (let i = 0; i < 4; i++) b.oval(0, -24 - i * 9, 21 - i * 1.5, 6, '#db8349', ink, 3)
    b.glow(0, -64, 20, '#7defffde')
    b.oval(0, -65, 12, 13, '#68cfe6', ink, 2.7)
    b.path('M1 -77L-7 -64H1L-3 -55L8 -68H1Z', '#edffff')
    if (t % 0.8 < 0.34)
      b.path('M-3 -68L-27 -58L-21 -48L-35 -42M7 -69L26 -52L23 -39L31 -34', null, '#96ffff', 2)
    return
  }
  const recoil = Math.max(0, 1 - (tower.form.interval - tower.cool) * 5)
  const top = level === 2 ? -44 : branch ? -61 : -53
  b.at(0, 5 * recoil, 1, () => {
    b.path('M-20 -16L-17 ' + top + 'h37L20 -16Q0 -1 -20 -16Z', branch ? '#763b2d' : '#575466', ink, 3)
    b.oval(2, top, 20, 11, '#d28c50', ink, 3, 0.14)
    b.oval(2, top, 14, 7, level === 2 ? '#32222b' : '#ff7837', ink, 2, 0.14)
    b.oval(2, top, 9, 4, branch ? '#fff177' : '#382526')
    if (branch) {
      b.glow(1, top, 21 + Math.sin(t * 5) * 6, '#fe831a99')
      for (const side of [-1, 1])
        b.at(0, 0, 1, () => {
          b.c.scale(side, 1)
          b.path('M14 -22L6 -39L19 -50L30 -76L33 -50L22 -27Z', '#c54b24', ink, 3)
          b.path('M13 -41L19 -46L19 -38Z', '#ffe696')
          b.path('M19 -50L30 -76L33 -50', null, '#fff5d690', 1.5)
          for (let j = 0; j < 4; j++) b.oval(24, -27 + j * 5, 2.6, 3.2, null, ink, 1.8, j * 0.9)
        })
    }
  })
  for (const x of [-23, 23]) {
    if (level >= 3) gear(b, x, -21, tower.volleys * 0.8)
    else b.oval(x, -21, 6, 11, '#d2773d', ink, 2)
  }
  if (level === 2) {
    b.path('M-30 -21V-42H-20V-21Z', '#686675', ink, 2)
    b.oval(-25, -43 - (t % 2.5) * 7, 5 + (t % 2.5), 4, '#eee9d6a0')
  }
}
export function upgraded(b: Brush, tower: Tower, t: number) {
  switch (tower.kind) {
    case 'bow':
      archers(b, tower, t)
      break
    case 'camp':
      keep(b, tower, t)
      break
    case 'magic':
      astral(b, tower, t)
      break
    case 'mortar':
      engine(b, tower, t)
      break
  }
}
