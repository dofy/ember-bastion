import { Brush, ink, shade } from './brush.ts'

// Local +Y points down the screen. Keep the shadow in the terrain cache.
function waterShadow(b: Brush) {
  b.at(12, 13, 1, () => {
    b.c.scale(1, 1.48)
    const wash = b.c.createRadialGradient(0, 0, 34, 0, 0, 70)
    wash.addColorStop(0, '#102939b0')
    wash.addColorStop(0.68, '#10293972')
    wash.addColorStop(1, '#10293900')
    b.oval(0, 0, 70, 70, wash)
  })
}

// A slight taper and shorter courses on the far bank, without tilting the posts.
function courses(b: Brush, pitch: number, draw: (row: number) => void) {
  let y = -6.5 * pitch
  for (let i = -6; i <= 6; i++) {
    const depth = 1 + i * 0.008
    const height = pitch * depth
    b.at(0, y + height / 2, depth, () => draw(i))
    y += height
  }
}

function footing(b: Brush) {
  b.oval(4, 5, 17, 8, shade)
  b.path('M-15 -7H14V5L10 10H-12L-15 6Z', '#625b51', ink, 3)
  b.path('M-14 -7L-9 -11H10L14 -6L10 2H-12Z', '#cfc7b8', ink, 2)
  b.path('M-12 -6L-8 -9H9L-7 -6L-11 0Z', '#fff0ba')
  b.path('M-5 3V9M8 3V9', null, '#362a24')
}

function timberPost(b: Brush) {
  b.oval(1, 1, 11, 4, shade)
  b.path('M-8 0V-22H8V0Q0 5 -8 0Z', '#80422b', ink, 3)
  b.path('M-6 -20H0L-2 0L-6 -1Z', '#c98442')
  b.oval(0, -22, 10, 5, '#ffce70', ink, 2.6)
  b.oval(0, -22, 5, 2, '#a96b3d')
  b.path('M-9 -13L9 -11M-9 -9L9 -7', null, '#452e26', 5)
  b.path('M-9 -13L9 -11M-9 -9L9 -7', null, '#e3b964', 2.2)
}

export function timberCrossing(b: Brush) {
  waterShadow(b)
  b.path('M-46 -92H46L51 94H-51Z', '#643923', ink, 3)
  courses(b, 14, (i) => {
    b.path('M-48 -7H48V7H-48Z', i % 3 ? '#b77839' : '#cf8b42', ink, 2.5)
    b.path(i % 2 ? 'M-43 -5H-11L-16 -3L27 -4L21 0L-37 -1Z' : 'M-39 -4H32L16 -1L3 -3L-23 1Z', '#efb456')
    b.path('M-36 -5H-14L-30 -3Z M5 -5H34L12 -3Z', '#ffde89')
    b.path(i % 2 ? 'M-28 4L5 1L-8 4Z' : 'M-5 3L32 1L18 4Z', '#94512a')
    for (const x of [-35, 35]) b.oval(x, 0, 2, 1.8, '#4e3126')
  })
  for (const side of [-1, 1]) {
    b.at(side * 47, 0, 1, () => {
      b.c.transform(1, 0, side * 0.03, 1, 0, 0)
      b.path('M0 -81H13V94L0 88Z', '#231b2259')
      b.path('M-5 -93H5V74H-5Z', '#9d5428', ink, 3)
      b.path('M-4 -92H2V71H-4Z', '#fed379')
    })
    for (const y of [-82, -28, 28, 82]) {
      b.at(side * (47 + y * 0.03), y, 1, () => {
        if (Math.abs(y) === 82) footing(b)
        timberPost(b)
      })
    }
  }
}

function jadePost(b: Brush) {
  b.oval(4, 9, 16, 6, shade)
  b.path('M-13 -15H13V9L9 13H-11L-13 9Z', '#596461', ink, 3)
  b.path('M-12 -12H9V6L6 10H-12Z', '#96b88a')
  b.path('M-14 -12L-10 -19H10L14 -12L10 -9H-11Z', '#ddedb1', ink)
  b.path('M-10 -14L-8 -17H7L-5 -14Z', '#fffad8')
  b.path('M-8 0L0 -8L8 0L0 8Z', '#0a967b', ink)
  b.path('M-5 0L0 -5L4 -1L0 -2Z', '#9ee8ae')
}

export function jadeCrossing(b: Brush) {
  waterShadow(b)
  b.path('M-37 -96H37L40 99H-40Z', '#767863', ink, 3)
  courses(b, 14.5, (i) => {
    const seam = i % 2 ? -9 : 9
    b.path('M-37 -7H37V7H-37Z', i % 3 ? '#d7cd9c' : '#b8b790', ink, 2.3)
    b.path('M-34 -5H32L29 -3H-34Z', '#fff0ba')
    b.path('M-34 5H32V3L-17 4Z', '#8b876b')
    b.at(seam, 0, 1, () => {
      b.path('M-2 -7L0 -4V7', null, ink, 2.2)
      b.path('M2 -4V4', null, '#fff0ba', 1.5)
    })
  })
  for (const x of [-38, 38]) {
    b.at(x, 0, 1, () => {
      b.path('M0 -92H16V96H0Z', '#17332e57')
      b.path('M-6 -98H6V88H-6Z', '#286c66', ink, 3)
      b.path('M-5 -96H1V85H-5Z', '#9ee8ae')
      for (const y of [-64, -32, 0, 32, 64]) b.oval(0, y, 4, 4, '#d8b348', ink, 1.6)
    })
    for (const y of [-93, 93]) b.at(x, y, 1, () => jadePost(b))
  }
}

function snowPost(b: Brush) {
  b.oval(4, 2, 15, 7, shade)
  b.path('M-12 -20H12V6L8 9H-12Z', '#48627a', ink, 3)
  b.path('M-10 -16H-5V6H-10Z', '#7796ac')
  b.path('M-13 -11V-22H13V-11Z', '#bdced4', ink)
  b.path('M-14 -18L-11 -25L7 -27L15 -20L11 -16L0 -18L-7 -13Z', '#f8ffff', '#7c98ac')
  b.oval(0, -2, 4, 4, '#ffb949', ink)
}

export function frostCrossing(b: Brush) {
  waterShadow(b)
  b.path('M-39 -85H39L43 86H-43Z', '#584437', ink, 3.5)
  courses(b, 13, (i) => {
    b.path('M-40 -6.5H40V6.5H-40Z', i % 2 ? '#b28056' : '#d7a66a', ink, 2.3)
    b.path('M-34 -4H22L-5 -2H-32Z', '#f6d59a')
    b.path('M-35 3L-13 1M9 2H32', null, '#71442d99', 1.6)
    if (i % 3 === 0) b.path(i % 2 ? 'M-10 -6L-5 1L4 -2L9 6' : 'M5 -6L0 2L-6 -1L-8 6', null, '#62442b', 1.8)
  })
  for (const side of [-1, 1]) {
    b.at(17 * side, 0, 1, () => {
      b.path('M-3 -43H7L3 42H-7Z', '#ebbe83', '#654124', 2.4)
      b.path('M-1 -40L-5 38', null, '#ffdc9e')
      for (const y of [-29, 29]) b.oval(-y / 15, y, 2.5, 2.5, '#574436')
    })
    b.at(42 * side, 0, 1, () => {
      b.path('M0 -72H14V-18L0 -30ZM0 35L14 43V84H0Z', '#1b314759')
      b.path('M-6 -84H6V-31L2 -23L-2 -39L-6 -26ZM-6 72V31L2 20L1 39L6 29V72Z', '#43526a', ink, 3)
      b.path('M-4 -82V-50L-2 -45M-4 39V69', null, '#f4ffff', 4.5)
      for (const y of [-76, 76]) b.at(0, y, 1, () => snowPost(b))
    })
  }
}

function rotmirePost(b: Brush) {
  b.oval(5, 5, 16, 7, shade)
  // Mossy stone footing + dark weathered timber post
  b.path('M-13 10V-14H13V11H-13Z', '#475049', ink, 3)
  b.path('M-11 -10H9V8H-11Z', '#697864')
  b.path('M-10 -8Q-13 -22 -4 -26L8 -25Q14 -16 10 -6Z', '#4a3829', ink, 2.8)
  b.path('M-8 -10Q-9 -20 -3 -24H2L-2 -9Z', '#785a3f')
  // Glowing teal moss cap & lantern rune
  b.path('M-12 -13Q-6 -27 4 -26Q13 -24 12 -14Q2 -11 -12 -13Z', '#3b6d4a', ink, 2)
  b.glow(0, -18, 16, '#54e6b899')
  b.oval(0, -19, 4.5, 3.2, '#7efae0', ink, 1.4)
  b.oval(-5, -2, 3.4, 2.2, '#54e6b8')
}

/** Landscape upright 2.5D Rotmire Causeway (east-west road over north-south marsh stream). */
export function rotmireSpan(b: Brush) {
  // 135° bottom-right swamp water shadow
  b.at(13, 14, 1, () => {
    const wash = b.c.createRadialGradient(0, 0, 28, 0, 0, 122)
    wash.addColorStop(0, '#0c1f1db8')
    wash.addColorStop(0.7, '#0c1f1d6e')
    wash.addColorStop(1, '#0c1f1d00')
    b.oval(0, 0, 122, 52, wash)
  })
  // Mossy stone abutments firmly anchored on both dry banks (|x| >= 82)
  for (const side of [-1, 1]) {
    b.at(side * 96, 0, 1, () => {
      b.path('M-22 -44H22V44H-22Z', '#485247', ink, 3.4)
      b.path('M-19 -41H19V-26H-19Z M-19 26H19V41H-19Z', '#6f7e68')
      b.path('M-18 -38Q0 -47 18 -37L14 -30Q-2 -34 -18 -30Z', '#3d6d47', ink, 1.8)
    })
  }
  // Dark weathered plank deck backing
  b.path('M-102 -36H102V36H-102Z', '#3d2f23', ink, 3.5)
  for (let i = -7; i <= 7; i++) {
    b.at(13 * i, 0, 1, () => {
      b.path('M-7 -33H7V32L-5 34Z', i % 2 ? '#614a35' : '#745940', '#2e2219', 1.8)
      b.path('M-3 -27L-5 12M2 -14V-24M1 10V26', null, '#3e2d2099', 1.7)
      if (i % 3 === 0) b.oval(0, -18, 3.5, 2.2, '#49784e')
      if (i % 4 === 1) b.oval(2, 16, 2.8, 1.8, '#54e6b899')
    })
  }
  // Subtle wheel ruts matching Gloomwood dirt road
  b.path('M-94 -18H94M-94 18H94', null, '#8f77605c', 6)
  // Upper & lower rails + upright teal-moss posts
  for (const s of [-1, 1]) {
    b.at(0, 36 * s, 1, () => {
      b.path('M-94 -7H94V7H-94Z', '#4d3a2a', ink, 3)
      b.path('M-92 -6H92V-2H-92Z', '#7d6248')
      for (const x of [-96, -34, 34, 96]) {
        b.at(x, 0, 1, () => {
          if (Math.abs(x) === 96) {
            rotmirePost(b)
          } else {
            b.path('M-7 8V-13H7V9Z', '#4a3829', ink, 2.6)
            b.path('M-6 -12H6V-7H-6Z', '#3b6d4a', ink, 1.6)
            b.oval(0, -13, 3.2, 2.2, '#54e6b8', ink, 1.2)
          }
        })
      }
    })
  }
}

/** Portrait upright 2.5D Rotmire Causeway (north-south road over east-west marsh stream). */
export function rotmireCrossing(b: Brush) {
  // 135° bottom-right swamp water shadow
  b.at(13, 14, 1, () => {
    b.c.scale(1, 1.48)
    const wash = b.c.createRadialGradient(0, 0, 34, 0, 0, 74)
    wash.addColorStop(0, '#0c1f1db8')
    wash.addColorStop(0.68, '#0c1f1d72')
    wash.addColorStop(1, '#0c1f1d00')
    b.oval(0, 0, 74, 74, wash)
  })
  // Mossy stone abutments firmly anchored on both dry banks (|y| >= 82)
  for (const y of [-96, 96]) {
    b.at(0, y, 1, () => {
      b.path('M-46 -18H46V18H-46Z', '#485247', ink, 3.4)
      b.path('M-42 -14H42V-4H-42Z', '#6f7e68')
      b.path('M-38 -13Q0 -20 38 -13L30 -6Q0 -10 -30 -6Z', '#3d6d47', ink, 1.8)
    })
  }
  b.path('M-42 -96H42L46 96H-46Z', '#3d2f23', ink, 3.4)
  courses(b, 14, (i) => {
    b.path('M-43 -7H43V7H-43Z', i % 2 ? '#614a35' : '#745940', '#2e2219', 2.2)
    b.path('M-36 -4H26L-4 -2H-34Z', '#8a6d4e')
    if (i % 3 === 0) b.oval(-18, 1, 4, 2.2, '#49784e')
    if (i % 4 === 1) b.oval(20, -2, 3, 1.9, '#54e6b899')
    for (const x of [-33, 33]) b.oval(x, 0, 2, 1.8, '#2b1e15')
  })
  for (const side of [-1, 1]) {
    b.at(side * 43, 0, 1, () => {
      b.c.transform(1, 0, side * 0.03, 1, 0, 0)
      b.path('M0 -84H14V96L0 90Z', '#0e201d63')
      b.path('M-5 -96H5V82H-5Z', '#4d3a2a', ink, 3)
      b.path('M-4 -94H2V79H-4Z', '#7d6248')
    })
    for (const y of [-96, -32, 32, 96]) {
      b.at(side * (43 + y * 0.03), y, 1, () => {
        if (Math.abs(y) === 96) {
          rotmirePost(b)
        } else {
          b.path('M-7 8V-13H7V9Z', '#4a3829', ink, 2.6)
          b.path('M-6 -12H6V-7H-6Z', '#3b6d4a', ink, 1.6)
          b.oval(0, -13, 3.2, 2.2, '#54e6b8', ink, 1.2)
        }
      })
    }
  }
}
