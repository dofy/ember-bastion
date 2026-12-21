import { Brush, ink, random, shade } from './brush.ts'

// Water spills from the high shelf into a shallow plunge pool.
export function falls(b: Brush, t: number, part = 0) {
  b.at(118, 160, 0.96, () => {
    b.c.save()
    if (part > 0) {
      const gap = part * 29
      const clip = new Path2D()
      clip.rect(-80, -140, 80 - gap, 156)
      clip.rect(gap, -140, 80 - gap, 156)
      b.c.clip(clip)
    }
    b.path(
      'M-60 -110Q-61 -46 -57 -8Q-15 17 69 3Q32 -56 43 -110Z',
      b.gradient(-110, 124, '#1c728500', '#60d9da', '#b1f1e7', '#f7ffed'),
    )
    const r = random(748)
    for (let i = 0; i < 31; i++) {
      const x = r(-52, 42)
      const y = ((r(0, 135) + t * 124) % 135) - 125
      const dy = r(15, 40)
      b.at(x, y, 1, () => b.path(`M0 0Q2 19 1 ${dy}L-3 ${dy * 0.45}Z`, i % 2 ? '#d7fcf5c9' : '#1098bc5d'))
    }
    b.c.restore()
    b.oval(5, 7, 84, 20, '#7ae1d9bc')
    b.oval(8, 8, 76, 14, '#4abcca')
    for (let i = 0; i < 21; i++) {
      const s = 10 + Math.sin(i * 1.5 + t * 4) * 2
      b.oval(-59 + i * 6.3, 6 + Math.sin(i * 2) * 5, s + 4, s + 1, '#95e6e5')
      b.oval(-59 + i * 6.3, 1 + Math.sin(i * 2) * 5, s + 2, s, '#effff6')
    }
    for (let i = 0; i < 21; i++) {
      const p = (t * 1.2 + i * 0.47) % 1
      b.oval(-58 + i * 6, -3 - Math.sin(p * 3.14) * r(10, 26), 2, 2, '#ffffffc4')
    }
    b.path('M-69 13Q-36 29 23 25L-18 29Q-53 27 -69 13Z M27 22Q64 19 89 9Q78 23 27 22Z', '#e8fffb')
  })
}

export function fence(b: Brush, pieces: number) {
  b.oval(pieces * 14 + 6, 3, pieces * 16 + 8, 7, shade)
  for (let i = 0; i < pieces; i++)
    b.at(i * 28, 0, 1, () => {
      b.path('M-3 -10L-2 -19 32 -17 32 -9Z', '#a36832', '#4b3528', 2.5)
      b.path('M-1 -18L28 -17 21 -14 -1 -15Z', '#f0bb67')
    })
  for (let i = 0; i <= pieces; i++)
    b.at(
      i * 28,
      0,
      1,
      () => {
        b.path('M-4 1L-5 -24 -2 -28 5 -26 4 1Z', '#86502e', ink, 2.5)
        b.path('M-4 -24L-1 -27 4 -25 0 -23 -1 -4 -3 -6Z', '#ffcb77')
        b.oval(0, -14, 1.5, 1.5, '#412b27')
      },
      Math.sin(i * 2.3) * 0.1,
    )
}

export function marker(b: Brush) {
  b.oval(7, 1, 21, 6, shade)
  b.path('M-7 1L-9 -64 5 -66 7 -1Z', '#87472c', ink, 3.5)
  b.path('M-6 -62L-4 -8 0 -27 -1 -64Z', '#e7a35a')
  b.path('M-30 -52L18 -55 36 -43 20 -28 -30 -27 -25 -37Z', '#87422a', '#28272a', 3.5)
  b.path('M-27 -50L18 -53 33 -43 18 -33 -25 -31 -22 -38Z', '#bf5b2e')
  b.path('M-27 -50L18 -53 24 -48 -16 -47 -19 -45Z', '#ffb74e')
  b.path('M-14 -43L6 -44 4 -50 21 -42 6 -34 7 -39 -14 -37Z', '#ffde7d', '#74412b', 1.5)
  b.oval(-21, -41, 2, 2, '#4d2b23')
}

export function butterfly(b: Brush, t: number) {
  const flap = 0.64 + Math.cos(t * 16) * 0.36
  b.oval(4, 19, 5, 2, '#25393835')
  b.c.scale(flap, 1)
  b.path('M0 0Q-14 -15 -6 -1Q-10 6 0 1Q11 5 6 -2Q12 -16 0 0Z', '#ffe88c', '#5b4528', 1.6)
  b.path('M-2 -1L-6 -4 -4 -1Z M2 -1L6 -4 4 -1Z', '#ed6015')
}

export function mill(b: Brush) {
  b.oval(13, 2, 57, 13, shade)
  b.path('M-39 -2L-25 -89 26 -89 39 0 15 7 -25 5Z', '#978E80', ink, 3.4)
  b.path('M-37 -4L-24 -88 8 -84 14 3 -20 4Z', '#f5d9a4')
  b.path('M-33 -3L-23 -82 -11 -85 -21 3Z', '#fff2c9')
  b.path('M-36 -12L-34 -22 11 -17 33 -21 36 -8 18 -5 -16 -5Z', '#8E5929', '#362A24', 2)
  b.path('M-32 -19L10 -15 32 -19 14 -12 -30 -16Z', '#eeb768')
  b.path('M-23 4L-22 -20Q-12 -35 -1 -21L1 6Z', '#583316', ink, 2.5)
  b.path('M-19 -18V2M-14 -23V3M-9 -22V3', '#8E5929', '#C78B46', 2)
  b.path('M14 -30L12 -48Q16 -57 23 -51L26 -34Z', '#5c4040', ink, 2)
  b.path('M15 -32L14 -48 20 -50 21 -35Z', '#FFE787')
  b.path('M-34 -49L-37 -59 35 -57 34 -49 15 -44 -8 -44Z', '#7b4131', ink, 2.5)
  b.path('M-33 -55L33 -53 11 -50 -33 -52Z', '#dc9150')
  b.path('M-44 -84Q-30 -102 -10 -122L0 -134 13 -114 43 -82 13 -76 -22 -76Z', '#762f2a', ink, 3.5)
  b.path('M-42 -85Q-19 -105 0 -129L14 -81 -19 -80Z', '#ba4120')
  b.path('M-40 -86L-16 -108 -2 -125 -16 -94 -12 -97 -17 -86Z', '#f3822a')
  b.path('M-40 -84L-5 -81 36 -84 5 -78 -29 -81Z', '#ffd56d')
  b.path('M-28 -73L-28 -83 29 -83 29 -73Z', '#78452e', ink, 2)
}

export function sails(b: Brush, t: number) {
  b.c.rotate(t * 0.41 + 0.61)
  for (let i = 0; i < 4; i++) {
    b.c.rotate(Math.PI / 2)
    b.path('M-1 -21L-2 -76 17 -81 15 -20Z', '#e7c58c', ink, 2.8)
    b.path('M2 -22L2 -75 16 -78 9 -41 13 -26Z', '#fff6cd')
    b.path('M-2 -64L15 -67M-2 -50L15 -52M-2 -36L15 -37', null, '#9b6639', 1.8)
    b.path('M-2 -3L-6 -79 -1 -82 3 -3Z', '#C78B46', ink, 2.2)
  }
  b.oval(0, 0, 11, 11, '#8E5929', ink, 3)
  b.oval(-1, -1, 6, 6, '#E5A93B', '#583316', 2)
  b.oval(-3, -3, 2.8, 2.8, '#FFE787')
}
