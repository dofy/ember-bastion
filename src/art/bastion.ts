import { Brush, ink, shade, tau } from './brush.ts'

function tower(b: Brush) {
  b.oval(9, -2, 54, 17, shade)
  b.path('M-43 -4L-36 -34 -34 -118 34 -118 37 -32 44 -8 38 0 0 8 -35 3Z', '#625B51', ink, 3.5)
  b.path('M-40 -6L-34 -37 -32 -113 2 -113 -3 4 -31 0Z', '#CFC7B8')
  b.path('M-1 4L1 -106 18 -108 18 0Z', '#978E80')
  b.path('M-38 -3L-31 -45 -31 -92 -23 -90 -22 -42 -28 -5Z', '#ffe39f')
  for (let i = 0; i < 6; i++)
    b.at(0, -18 - 16 * i, 1, () => {
      b.path('M-35 -4L-12 0 7 0 35 -5M-34 -3L-10 1 -3 1', null, '#403838b3', 2)
      b.path('M-34 -2L-6 2 -27 2Z', '#fff1c2')
      const x = i % 2 ? -20 : -7
      b.at(x, 0, 1, () => b.path('M0 0L-1 -15M27 -3L26 -18', null, '#34353d9c', 2))
    })
  b.path('M-39 -34L-41 -24 -7 -18 38 -25 37 -35 0 -30Z', '#64524a', ink, 2.4)
  b.path('M-37 -33L0 -29 34 -33 5 -25 -37 -29Z', '#ffdf99')
  b.path(
    'M-19 -54L-18 -76 -13 -81 -8 -76 -7 -54Z M16 -54L15 -76 20 -81 24 -76 24 -56Z',
    '#1f2531',
    '#40313a',
    2.5,
  )
  b.path('M-16 -58L-15 -74 -11 -76 -11 -60Z M18 -58L18 -74 20 -76 22 -60Z', '#ffab3d')
  b.path('M-39 -86L-46 -113 43 -113 39 -86 13 -81 -18 -81Z', '#603732', ink, 3.5)
  b.path('M-43 -106L39 -106 35 -101 -38 -100Z M-37 -91L-16 -87 34 -91 17 -86 -16 -85Z', '#e29b47')
  for (const x of [-30, -9, 12, 31]) b.oval(x, -95, 2.8, 3.8, '#ffbd49', '#3d2521', 1.4)
  // Tapered, overlapping courses of enamel tiles.
  for (let i = 0; i < 3; i++)
    b.at(0, -110 - 19 * i, 1 - i * 0.2, () => {
      b.path('M-54 -3Q-29 -19 -9 -64L0 -77 9 -63Q24 -22 54 -3Q15 9 -25 4Z', '#7b2932', ink, 3.5)
      b.path('M-48 -5Q-19 -29 0 -72L12 -11 27 -3 -17 2Z', '#c64026')
      b.path('M-46 -4Q-14 -32 0 -72L-13 -18 -4 -27 -9 -9 -26 -5Z', '#ee6a28')
      b.path('M-45 -4L-22 -22 -2 -65 -17 -20 -11 -23 -32 -5Z', '#ffad3c')
      b.path('M-51 -4Q-7 3 48 -4Q10 4 -20 3Z', '#ffbe56')
      b.path('M-26 -4L-13 -18 -21 -3Z M16 -3L7 -33 24 -3Z M28 -3L27 -10 37 -3Z', '#652633')
    })
  b.path('M-5 -185L0 -217 5 -185Z', '#efbb4c', ink, 2.5)
  b.oval(0, -195, 5, 5, '#ffdc70', ink, 2)
}

export function emblem(b: Brush) {
  b.path('M0 -21Q13 -10 7 0L15 -7Q20 10 0 18Q-18 11 -15 -5L-8 1Q-11 -9 0 -21Z', '#ffc450', '#6f3024', 2)
  b.path('M-6 5L0 -8 6 5 0 15Z', '#fff7b4')
  b.path('M-3 7L0 2 3 7 0 12Z', '#d65323')
}

export function fort(b: Brush, winter = false) {
  b.oval(26, 4, 169, 27, shade)
  b.path('M-106 -92L98 -92 102 0 -99 1Z', '#586272', ink, 3.5)
  b.path('M-80 -91L-8 -91 -8 0 -76 0Z', '#b29271')
  for (let i = 0; i < 5; i++)
    b.at(0, -8 - i * 17, 1, () => {
      b.path('M-85 0L86 0M-46 0L-46 -17M55 0L55 -17', null, '#343641', 2.6)
    })
  b.path('M-54 1L-54 -40Q-53 -74 0 -88Q54 -73 54 -40L54 1Z', '#dec495', ink, 3.5)
  b.path('M-40 2L-40 -39Q-39 -67 0 -77Q40 -65 40 -39L40 2Z', '#1a1e2a', ink, 3)
  b.path(
    'M-38 1L-38 -38Q-37 -60 0 -72Q36 -61 38 -38L38 1Z',
    b.gradient(-70, 72, '#171a26', '#302533', '#603831', '#b67143'),
  )
  b.path(
    'M-52 -19L-41 -20M-52 -41L-40 -39M-43 -62L-32 -57M-22 -78L-15 -70M22 -78L15 -70M44 -62L33 -56M54 -40L40 -39M54 -18L42 -19',
    null,
    '#65483c',
    2.6,
  )
  for (let x = -30; x <= 30; x += 12)
    b.at(x, -47, 1, () => {
      b.path('M-3 -11L-3 3 0 13 3 4 3 -11Z', '#46414a', '#171926', 2)
      b.path('M-2 -8L0 -7 -1 6Z', '#dfb77d')
    })
  b.path('M-33 -53Q0 -80 33 -53L33 -47 -34 -47Z', '#513226', '#191a23', 3)
  b.path('M-86 -79L-87 -106 83 -108 86 -82 40 -80 0 -91 -41 -79Z', '#633934', ink, 3.5)
  b.path('M-80 -87L-41 -86 -3 -96 42 -86 85 -88', null, '#e99947', 4)
  for (let x = -60; x <= 60; x += 30)
    b.at(x, -104, 1, () => {
      b.path('M-10 3L-11 -16 11 -16 10 3Z', '#918574', ink, 3)
      b.path('M-10 -17L-4 -21 11 -20 11 -16 -9 -14Z', '#ffe19c', ink, 2)
    })
  b.path('M-26 -117L0 -128 27 -117 22 -89 0 -73 -22 -89Z', '#a63524', ink, 3.5)
  b.path('M-24 -116L0 -125 24 -116 20 -91 0 -76 -19 -91Z', null, '#f0ba50', 3)
  b.at(0, -101, 1, () => emblem(b))
  b.at(-100, -4, 1, () => tower(b))
  b.at(100, -4, 1, () => tower(b))
  if (winter) {
    for (const x of [-100, 100])
      b.at(x, -4, 1, () => {
        b.path('M-47 -119L0 -179L47 -119L13 -116L-27 -117Z', '#344967', ink, 3)
        b.path('M-44 -122L0 -177L40 -125L22 -128L10 -137L-7 -126L-13 -137L-28 -124Z', '#effbff', '#97bcd1', 2)
        b.path(
          'M-41 -115Q-9 -107 44 -115L35 -108L31 -92L27 -109L12 -106L9 -99L6 -106L-31 -109L-34 -96Z',
          '#d6f7ff',
        )
      })
    b.path('M-58 -121L-48 -126L-32 -122L-34 -113L-58 -116ZM32 -119L57 -125L65 -118L57 -115H33Z', '#f4fcff')
  }
  for (const x of [-66, 66])
    b.at(x, 8, 1, () => {
      b.oval(5, 0, 17, 5, shade)
      b.path('M-11 0L-8 -25 -17 -36 -17 -43 17 -43 17 -36 8 -25 11 0Z', '#50362f', ink, 3.4)
      b.path(
        'M-8 -1L-5 -25 -2 -24 -3 -2Z M-16 -40L14 -40 10 -36 -13 -36Z M-9 -29L11 -29 9 -24 -8 -24Z',
        '#e89639',
      )
    })
}

export function flame(b: Brush, t: number) {
  b.c.globalCompositeOperation = 'lighter'
  b.glow(0, -14, 61 + Math.sin(t * 6) * 4, '#ff6b084e')
  b.glow(0, -7, 31, '#ff800882')
  b.c.globalCompositeOperation = 'source-over'
  const wave = Math.sin(t * 7) * 5
  b.path(
    `M-12 0Q-21 -13 -12 -26L-8 -18Q-8 -32 ${wave + 5} ${-46 + wave}Q0 -29 10 -23L14 -32Q23 -9 11 0Z`,
    '#ff6516',
    '#a64119',
    1.8,
  )
  b.path(`M-8 0Q-18 -11 -9 -18L-6 -13Q-6 -26 ${wave + 3} -34Q0 -20 9 -16L12 -21Q16 -10 8 0Z`, '#ffcf16')
  b.path('M-5 0Q-10 -8 -5 -13L-3 -10 1 -22Q10 -10 6 0Z', '#fffcc9')
  for (let i = 0; i < 9; i++) {
    const phase = (t * 0.63 + i * 0.37) % 1
    const s = (1 - phase) * 2.6
    b.oval(17 * phase + 12 * Math.sin(i * 14 + t * 4), -14 - phase * 61, s, s * 1.6, '#ffda58')
  }
}

export function pennant(b: Brush, t: number) {
  const dy = 4 * Math.sin(t * 2.7)
  b.path(
    `M0 0 Q15 -8 32 0T64 ${dy} L51 ${10 + dy} 62 ${20 + dy} Q45 ${27 + dy} 28 21T0 21Z`,
    '#c43b23',
    ink,
    3,
  )
  b.path(`M2 3Q16 -3 31 3T59 ${3 + dy}M2 18Q16 12 31 19T57 ${18 + dy}`, null, '#ffbb46', 2.4)
  b.path('M6 9L15 3 24 9 15 15Z', '#ffdf74')
}

export function pad(b: Brush) {
  b.oval(3, 4, 36, 19, shade)
  b.oval(0, 0, 34, 19, '#9b693e', '#6c562a', 2.6)
  b.oval(0, 2, 32, 16, '#D7B882')
  b.oval(0, 4, 26, 11, '#e4c48c')
  for (let i = 0; i < 13; i++) {
    const angle = (i * tau) / 13
    const x = Math.cos(angle) * 32
    const y = Math.sin(angle) * 17
    b.at(x, y, i % 3 === 2 ? 0.52 : 0.82, () => {
      b.path('M-7 2L-6 -3 2 -6 7 -3 8 3 -2 5Z', '#978E80', '#514334', 2)
      b.path('M-6 0L-4 -3 3 -5 6 -1 -1 1Z', '#e9d5a4')
    })
  }
  b.oval(1, 6, 14, 4, shade)
}

export function sign(b: Brush, raised: boolean) {
  b.at(
    0,
    raised ? -2 : 0,
    1,
    () => {
      b.path('M-4 6L-5 -32 5 -33 4 6Z', '#8E5929', ink, 2.4)
      b.path('M-20 -30L17 -32 21 -28 19 -18 22 -9 -18 -7 -21 -12 -19 -18Z', '#8E5929', ink, 3)
      b.path('M-18 -29L16 -31 19 -27 -17 -25Z', '#e7af5e')
      b.path('M-18 -12L18 -14 20 -10 -17 -9Z', '#583316')
      b.path('M-3 -28H3V-22H9V-16H3V-10H-3V-16H-9V-22H-3Z', '#FFE787', '#583316', 1.6)
      for (const x of [-14, 14]) b.oval(x, -19, 1.6, 1.6, '#362A24')
    },
    -0.06,
  )
}
