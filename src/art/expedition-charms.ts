import { Brush, ink, shade, tau } from './brush.ts'

export function drake(b: Brush, t: number, time: number, progress: number) {
  b.oval(4, 22, 55, 15, shade)
  for (let i = 0; i < 23; i++) {
    const x = 44 * Math.sin(i * 14), y = 8 + i * 0.67
    b.oval(x, y, 10, 5, '#e7a033', '#7a4224', 2)
    b.oval(x - 2, y - 2, 6, 2, '#ffe780')
  }
  const sneeze = t && t < 0.8 ? Math.sin(t * Math.PI / 0.8) : 0
  b.at(0, -2 * Math.sin(time * 3) - sneeze * 9, 1, () => {
    b.path('M10 13Q51 16 43 -20Q65 7 30 18L16 23Z', '#aa4932', ink, 3)
    b.oval(11, 0, 26, 20, '#cf5934', ink, 3)
    b.path('M3 4Q-4 -28 27 -34L20 -17L33 -18Q30 -1 3 4Z', '#872e3c', ink, 2.6)
    b.path('M5 0Q7 -15 20 -27L15 -12L25 -14Z', '#ee9760')
    b.path('M-20 -11L-12 -32L-6 -14M-4 -13L8 -29L6 -8', '#fff3ac', ink, 3)
    b.oval(-13, -4, 19, 17, '#df683e', ink, 3)
    b.oval(-26, 4, 15, 9 + sneeze * 5, '#ffb668', ink, 2.6)
    b.oval(-34, 2, 2, 2, ink)
    if (t && t < 1.5) b.oval(-16, -9, 4, 5, '#ffe76b', ink)
    else b.path('M-21 -8Q-16 -2 -11 -8', null, ink, 2.5)
    b.oval(-4, 17, 10, 9, '#ffcf47', ink, 2.5)
    b.oval(5 - 7 * progress, 15, 8, 6, '#e87541', ink, 2.5)
  })
  if (t) {
    for (let i = 0; i < 3; i++) {
      const f = (t - i * 0.19) / 1.75
      if (f < 0 || f > 1) continue
      b.at(-35 - f * 59, -6 - f * 72, 0.4 + f, () => {
        b.c.globalAlpha = 1 - f
        b.oval(0, 0, 9, 17, null, '#ffcf50', 5, -0.6)
        b.oval(0, 0, 9, 17, null, '#fff6bf', 2, -0.6)
      })
    }
  } else b.oval(-36, -8, 3 + Math.sin(time * 3), 4, '#fffbd494')
}

export function owl(b: Brush, t: number, progress: number) {
  b.oval(4, 60, 33, 10, shade)
  b.path('M-24 60L-16 49V22L-25 12H25L16 22V49L24 60Z', '#6b688a', ink, 3)
  b.path('M-15 49V23H3L-4 49Z', '#abc2d5')
  b.oval(0, 12, 26, 8, '#f2e6c8', ink, 3)
  const rise = t ? Math.sin(Math.PI * t / 2.6) : 0
  b.at(46 * rise, -62 * rise, 1, () => {
    b.oval(0, 0, 15, 16, '#c3dce5', ink, 3)
    for (const side of [-1, 1]) {
      b.at(12 * side, -5, 1, () => {
        b.c.scale(side, 1)
        b.path('M-4 0Q11 -4 8 20L0 14Z', '#879bc0', ink, 2.5)
        b.path('M-2 2L5 4L7 14Z', '#e3fbff')
      }, -side * (progress * 0.6 + rise * (1.5 + Math.sin(t * 15))))
    }
    b.path('M-18 -29L0 -21L18 -29Q26 -1 0 2Q-26 -1 -18 -29Z', '#e4f1fc', ink, 3)
    for (const s of [-1, 1]) {
      b.oval(s * 8, -12, 7, 8, '#ffda72', ink)
      b.oval(s * 8, -12, 3, 5, ink)
    }
    b.path('M-4 -6L0 0L4 -6Z', '#da9146', ink)
  })
  if (t) {
    b.at(0, -67, 1, () => {
      b.glow(0, 0, 55, '#93fffc80')
      b.path('M0 -28L26 -16L20 12L0 27L-20 12L-26 -16Z', '#543f9561', '#ffeaa0', 2.5)
      b.path('M4 -18Q-1 -6 -9 -7Q-17 7 0 14Q18 4 4 -18Z', '#ffe781')
      for (let i = 0; i < 6; i++) {
        const a = i * tau / 6
        b.oval(28 * Math.sin(a), -27 * Math.cos(a), 3, 3, '#fffdda')
        b.oval(31 * Math.cos(i * 8), (t * 44 + i * 17) % 86, 1.8, 1.8, '#fff4af')
      }
    })
  }
}
