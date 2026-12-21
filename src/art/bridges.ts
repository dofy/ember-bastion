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
