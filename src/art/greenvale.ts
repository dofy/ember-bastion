import { Brush, ink, random, shade } from './brush.ts'

export function stoneSpan(b: Brush) {
  b.path('M-102 -42H102V44H-102Z', shade)
  b.path('M-95 -39H95V32H-95Z', '#9d9f84', ink, 4)
  for (let row = 0; row < 4; row++) {
    for (let i = 0; i < 8; i++) {
      b.at(-94 + i * 23.5, -33 + row * 16, 1, () => {
        b.path('M1 1H22L23 13L20 15H1Z', (i + row) % 3 ? '#d7cd9c' : '#b8b790', '#8b876b', 1.4)
        b.path('M3 3H20', null, '#fff0ba', 1.4)
      })
    }
  }
  for (const y of [-38, 36]) {
    b.at(0, y, 1, () => {
      b.path('M-104 -5H104V8H-104Z', '#286c66', ink, 3)
      b.path('M-103 -4H103L96 1H-102Z', '#9ee8ae')
      for (const x of [-93, 93])
        b.at(x, 0, 1, () => {
          b.path('M-14 -12H14V11L9 16H-12Z', '#596461', ink, 3)
          b.path('M-12 -11H12V6L6 9H-12Z', '#96b88a', ink, 2)
          b.path('M-10 -10L3 -12L12 -6L3 0L-9 -1Z', '#ddedb1')
          b.path('M-7 -5L1 -10L8 -4L0 3Z', '#0a967b', ink, 2)
        })
      for (let i = -2; i <= 2; i++) b.oval(i * 30, 0, 4, 4, '#d8b348', ink, 1.6)
    })
  }
}
export function grainField(b: Brush, x: number, y: number, w: number, h: number) {
  const r = random(Math.round(w * 71 + h))
  b.at(
    x,
    y,
    1,
    () => {
      b.oval(0, 0, w, h, '#c59a3d88')
      for (let j = -h; j < h; j += 12) {
        const end = w * Math.sqrt(1 - (j / h) ** 2)
        for (let i = -end; i < end; i += 8) {
          const up = r(9, 24)
          const a = i + r(-3, 3)
          const tip = j - up
          b.path('M' + a + ' ' + j + 'q-2 -14 4 -' + up, null, '#987127', 2)
          b.path('M' + a + ' ' + j + 'l-5 -10l6 6l6 -4Z', '#a5802c')
          b.oval(a + 4, tip, 3, 7, r() > 0.5 ? '#ffcd51' : '#f6a939', '#bb702b', 0.9, 0.32)
          b.oval(a + 3, tip - 2, 1.6, 3.6, '#fff2a4', undefined, 0, 0.4)
        }
      }
    },
    -0.13,
  )
}
export function tor(b: Brush) {
  b.path('M-40 -1L-29 -22L-34 -44L-26 -76L-10 -83L17 -78L23 -64L21 -39L30 -11L42 3Z', '#415952', ink, 3.4)
  b.path('M-28 -14L-18 -69L-4 -78L-7 -19Z', '#80b5a4')
  b.path('M-25 -72L-9 -86L20 -78L23 -64L8 -57L-29 -61Z', '#b8d986', ink, 3)
  b.path('M-17 -69L-11 -76L14 -75L6 -66Z', '#ebffaf')
  b.path('M-4 -48L4 -55L10 -45L2 -31Z', '#4dffcd', ink, 2.5)
  b.glow(4, -45, 21, '#43ffac82')
}
