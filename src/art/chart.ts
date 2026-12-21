import { Brush, ink, random, shade, tau } from './brush.ts'
import { mill, sails } from './accents.ts'
import { fort } from './bastion.ts'
import { iceSpan } from './frost.ts'
import { stoneSpan } from './greenvale.ts'
import { point, type Point } from '../world.ts'

export type ChartTheme = 'greenvale' | 'frostspine' | 'gloomwood' | 'obsidian'

export function resolveChartTheme(theme: ChartTheme | boolean | number = 'greenvale'): ChartTheme {
  if (theme === true || theme === 1 || theme === 'frostspine') return 'frostspine'
  if (theme === 2 || theme === 'gloomwood') return 'gloomwood'
  if (theme === 3 || theme === 'obsidian') return 'obsidian'
  return 'greenvale'
}

export const chartPalette: Record<
  ChartTheme,
  {
    paper: readonly [string, string, string]
    river: string
    route: string
    coast: readonly [string, string, string]
    landmarks: readonly [string, string, string]
  }
> = {
  greenvale: {
    paper: ['#f7e6ba', '#ebd9b2', '#b59460'],
    river: '#7bb2a3',
    route: '#873923',
    coast: ['#bdd6b3', '#7eb5a6', '#478e87'],
    landmarks: ['风车哨所', '碧石古桥', '金穗堡垒'],
  },
  frostspine: {
    paper: ['#f3f6e8', '#c1d7de', '#7690ac'],
    river: '#6fb8d4',
    route: '#395e86',
    coast: ['#bdd6b3', '#7eb5a6', '#478e87'],
    landmarks: ['白狼烽火台', '冰穹断桥', '寒铁雪堡'],
  },
  gloomwood: {
    paper: ['#dce4cc', '#b3bfa1', '#687664'],
    river: '#4d8279',
    route: '#355f58',
    coast: ['#93b29e', '#588278', '#2f5856'],
    landmarks: ['星树残柱', '腐沼栈桥', '暮影古树要塞'],
  },
  obsidian: {
    paper: ['#f2d2a4', '#ce9b77', '#754848'],
    river: '#f25a18',
    route: '#713238',
    coast: ['#ffb345', '#de5226', '#732f36'],
    landmarks: ['焦岩前哨', '熔炉关隘', '余烬王座'],
  },
}

const edge = '#69421f'
function compass(b: Brush) {
  b.oval(0, 0, 39, 39, '#f2d28b', edge, 2)
  b.oval(0, 0, 34, 34, '#f1deb6', edge, 1)
  for (let i = 0; i < 32; i++) b.at(0, 0, 1, () => b.path('M0 -34V-30', null, edge, 1), (i * tau) / 32)
  for (let i = 0; i < 8; i++)
    b.at(
      0,
      0,
      i % 2 ? 0.57 : 1,
      () => {
        b.path('M0 -48L9 -7L0 0L-9 -7Z', i === 0 ? '#b63e20' : '#305452', edge, 1.6)
        b.path('M0 -45L7 -8L0 -2Z', '#ffedbf')
      },
      (i * tau) / 8,
    )
  b.oval(0, 0, 6, 6, '#ffbd4a', edge, 2)
}
function peak(b: Brush) {
  b.path('M-42 3L-25 -19L-16 -23L-4 -48L11 -28L21 -21L27 -9L39 3L14 -1L-14 5Z', '#aa8154', edge, 1.7)
  b.path('M-40 2L-24 -17L-16 -21L-4 -46L-3 -23L-10 -13L-3 -15L-12 1Z', '#e3c99a')
  b.path('M-18 -23L-4 -46L11 -27L4 -28L4 -21L-4 -28L-11 -19L-10 -27Z', '#fff2d0')
  b.path('M4 -16L13 -5M7 -20L18 -7M14 -18L23 -8', null, edge, 1.1)
}
function fir(b: Brush, gloom = false) {
  b.path('M0 0V-8', null, edge, 3)
  b.path(
    'M-12 -4L-7 -13L-10 -13L-4 -21L-6 -21L0 -34L7 -21L5 -21L11 -13L8 -13L13 -4Z',
    gloom ? '#385746' : '#607653',
    gloom ? '#1f2e28' : '#373d28',
    1.6,
  )
  b.path('M-9 -6L-3 -15L-6 -15L-1 -23L-1 -27L1 -20L-2 -15L1 -15L-1 -6Z', gloom ? '#6c9c82' : '#b9bc70')
}

/** Chapter 3 Landmark 1: 星树残柱 (Starbough Ruins) */
function starboughPillars(b: Brush) {
  b.oval(4, 6, 86, 22, shade)
  b.path('M-76 6Q0 -10 78 6Q44 20 -44 20Z', '#5e7057', ink, 3)
  for (const [x, h, broken] of [
    [-54, 110, false],
    [54, 102, true],
    [-16, 134, false],
    [18, 126, true],
  ] as const) {
    b.at(x, 2, 1, () => {
      b.path(
        broken
          ? `M-14 4L-11 ${-h}L4 ${-h + 14}L12 ${-h + 6}L15 4Z`
          : `M-14 4L-11 ${-h}H11L15 4Z`,
        '#c2c4b4',
        ink,
        3.2,
      )
      b.path(`M-11 2L-8 ${-h + 6}H0L-2 2Z`, '#ecebd8')
      // Moss tendrils & teal star runes
      b.path(`M-10 ${-h + 26}Q0 ${-h + 36} 10 ${-h + 24}L7 ${-h + 40}Q-3 ${-h + 44} -11 ${-h + 34}Z`, '#46704c', ink, 1.8)
      b.path(`M0 ${-h * 0.62}V${-h * 0.34}`, null, '#54e6b8', 3.5)
    })
  }
  // Broken lintel arch & floating starlight sigil
  b.path('M-34 -128Q0 -158 34 -126L26 -115Q0 -138 -26 -116Z', '#a4ac99', ink, 3.2)
  b.glow(0, -104, 34, '#54e6b899')
  b.path('M0 -122L10 -104L0 -86L-10 -104Z', '#7ef7d6', ink, 2.2)
  // Glowing forest mushrooms around base
  for (const [mx, my, s] of [
    [-68, 8, 1],
    [66, 10, 0.85],
    [0, 12, 0.9],
  ] as const) {
    b.at(mx, my, s, () => {
      b.path('M-3 2V-12H3V2Z', '#d8d6c2', ink, 2)
      b.path('M-13 -11Q0 -25 13 -11Z', '#54e6b8', ink, 2.2)
    })
  }
}

/** Chapter 3 Landmark 2: 腐沼栈桥 (Rotmire Causeway) */
function rotmireCauseway(b: Brush) {
  b.oval(2, 12, 114, 44, shade)
  // Stilts & dark marsh planking
  b.path('M-104 -32H104V32H-104Z', '#4d3a2c', ink, 3.5)
  for (let i = -7; i <= 7; i++) {
    b.at(13 * i, 0, 1, () => {
      b.path('M-7 -30H7V30L-5 32Z', i % 2 ? '#7c5d41' : '#967252', '#3a2a1e', 1.8)
      if (i % 3 === 0) b.oval(0, -16, 4, 2.6, '#4c7b4c')
    })
  }
  // Guard rails & eerie teal marsh lanterns on corner posts
  for (const sy of [-33, 33]) {
    b.path(`M-100 ${sy - 4}H100V${sy + 4}H-100Z`, '#5c4532', ink, 2.8)
    for (const sx of [-94, 0, 94]) {
      b.at(sx, sy, 1, () => {
        b.path('M-9 10V-14H9V10Z', '#564133', ink, 2.8)
        b.glow(0, -14, 18, '#54e6b8aa')
        b.oval(0, -14, 5.5, 5.5, '#7efae0', ink, 2)
      })
    }
  }
}

/** Chapter 3 Landmark 3: 暮影古树要塞 (Duskshade Grove Keep) */
function duskshadeKeep(b: Brush) {
  b.oval(12, 10, 152, 28, shade)
  // Massive gnarled ancient trunk & root buttresses
  b.path(
    'M-116 8Q-94 -26 -72 -68L-64 -136H64L74 -66Q98 -24 118 8L68 4Q46 -12 36 6H-38Q-48 -14 -72 4Z',
    '#433a33',
    ink,
    3.6,
  )
  b.path('M-94 4Q-74 -32 -54 -126H0L-14 2Z', '#68594c')
  // Moon-pale stone sanctuary archway embedded in trunk
  b.path('M-52 4V-48Q-50 -86 0 -98Q50 -86 52 -48V4Z', '#b8bfae', ink, 3.4)
  b.path('M-36 4V-44Q-35 -70 0 -80Q35 -70 36 -44V4Z', '#1f1c2e', ink, 3)
  b.glow(0, -40, 32, '#8b5ce688')
  b.path('M0 -68L10 -46L0 -26L-10 -46Z', '#69f2d0', ink, 2.2)
  // Crown canopy of dusk-emerald & violet spirit boughs
  for (const [cx, cy, rx, ry, col] of [
    [-68, -146, 56, 36, '#263d34'],
    [68, -146, 56, 36, '#263d34'],
    [0, -172, 76, 46, '#305042'],
    [-26, -182, 42, 26, '#4c7860'],
  ] as const) {
    b.oval(cx, cy, rx, ry, col, ink, 3.2)
  }
  // Twin glowing spirit-fire braziers flanking roots
  for (const bx of [-74, 74]) {
    b.at(bx, 6, 1, () => {
      b.path('M-11 0L-8 -32H8L11 0Z', '#514d59', ink, 3)
      b.glow(0, -42, 26, '#9c66ff99')
      b.path('M-10 -32Q0 -62 10 -32Z', '#67f2cf', ink, 2)
    })
  }
}

function caldera(b: Brush) {
  b.oval(1, 3, 40, 7, '#7042424d')
  b.path('M-7 -37Q-18 -49 -11 -57Q-14 -68 -2 -65Q-3 -77 9 -72Q15 -84 24 -74Q44 -80 45 -64Q36 -69 26 -59Q5 -60 7 -51Q14 -43 2 -36Z', '#62434b77')
  b.path('M-5 -44Q-11 -55 2 -57M1 -62Q6 -71 19 -66', null, '#70404299', 1.6)
  b.path('M-42 3L-24 -14L-12 -38L9 -38L21 -17L39 3L15 0L2 5L-16 1Z', '#815858', '#603836', 1.8)
  b.path('M-39 2L-22 -13L-11 -36L0 -33L-6 -20L-3 -16L-16 -2Z', '#c18465')
  b.path('M-11 -35L-5 -24L-12 -19L-9 -14L-20 -4M6 -35L13 -21L9 -18L16 -9', null, '#ff8026', 2.4)
  b.oval(-2, -37, 11, 4, '#ffdd66', '#86362b', 1.6)
  b.glow(-2, -37, 24, '#ff762696')
  b.path('M-10 -8L-5 -13M-6 -6L-2 -10M16 -16L27 -5', null, '#623836', 1.2)
}

function basalt(b: Brush) {
  b.path('M-10 0L-7 -25L0 -32L6 -28L11 -3L3 1Z', '#54434b', '#412938', 1.6)
  b.path('M-8 -1L-6 -24L0 -30L-1 -7Z', '#977267')
  b.path('M-6 -25L0 -31L5 -28L0 -23Z', '#d5a378')
  b.path('M2 -4L1 -12L5 -15', null, '#f25a18', 1.4)
}

function ashRanges(b: Brush, w: number, h: number, unit: number, stops: Point[], river: Path2D) {
  const r = random(8173)
  const c = b.c
  c.save()
  c.setLineDash([14 * unit, 7 * unit, 4 * unit, 21 * unit])
  b.path(river, null, '#ffb326b0', unit * 9)
  c.setLineDash([])
  b.path(river, null, '#ffdd66', unit * 2.5)
  // Leave the molten channel and future flag anchors unobstructed.
  const density = c.canvas.width / w
  c.lineWidth = 56 * unit
  const clear = (x: number, y: number) =>
    !c.isPointInStroke(river, x * density, y * density) &&
    stops.every((p) => Math.hypot((x - p.x) * 0.65, y - p.y) > unit * 88)
  for (const [u, v] of [[0.15, 0.19], [0.83, 0.21], [0.1, 0.69], [0.86, 0.72]] as const) {
    const x = w * u, y = h * v
    for (let i = -5; i <= 5; i++) {
      const sx = x + unit * i * 17, sy = y + unit * (12 * Math.sin(i) + r(-7, 7))
      if (clear(sx, sy)) b.at(sx, sy, unit * r(0.65, 1.18), () => basalt(b))
    }
    if (clear(x, y)) b.at(x, y + unit * 8, unit * r(1.1, 1.55), () => caldera(b))
  }
  for (let i = 0; i < 30; i++) {
    const x = r(0.04, 0.96) * w, y = r(0.14, 0.8) * h
    if (!clear(x, y)) continue
    b.at(x, y, unit * r(0.6, 1.1), () => {
      b.path('M-28 5L-7 1L8 5L25 2M-16 9L-3 7', null, '#81463b99', 1.4)
      if (i % 2) {
        b.at(-6, 1, 0.85, () => basalt(b))
        b.at(7, 4, 0.6, () => basalt(b))
      }
    })
  }
  c.restore()
}

function cinderOutpost(b: Brush) {
  b.oval(0, 8, 86, 18, shade)
  for (const x of [-56, 49, 61]) b.at(x, 4, 1.7, () => basalt(b))
  b.path('M-43 4L-32 -85H32L44 4Z', '#443c40', ink, 4)
  b.path('M-39 2L-29 -82H0L-7 3Z', '#84706d')
  b.path('M-48 -89H48L36 -65H-36Z', '#9c6450', ink, 4)
  b.path('M-38 -84H34M-36 -32H39', null, '#f8ba63', 5)
  b.path('M-10 4V-12L0 -24L10 -12V4Z', ink)
  b.path('M-18 -40V-53M14 -40V-53', null, '#ffdd66', 7)
  b.path('M-36 -88V-160', null, ink, 6)
  b.path('M-35 -157L-83 -147L-68 -139L-88 -124L-35 -130Z', '#a53e2e', ink, 4)
  b.path('M-14 -91Q-30 -107 -11 -124L-7 -113L8 -150Q36 -112 19 -91Z', '#f25a18', ink, 4)
  b.path('M-7 -92L7 -125L12 -92Z', '#ffdd66')
}

function forgeGate(b: Brush) {
  b.oval(1, 9, 117, 29, shade)
  b.path('M-102 -26H102V20H-102Z', '#69474a', ink, 4)
  for (let x = -90; x <= 90; x += 18) b.path(`M${x} -24V17`, null, '#c3845c', 3)
  b.path('M-60 21V-44Q0 -120 60 -44V21H36V-33Q0 -80 -36 -33V21Z', '#6b5d5b', ink, 4)
  b.path('M-42 18V-35Q0 -91 42 -35V18', null, '#ff9d3e', 5)
  for (const x of [-65, 65])
    b.at(x, 15, 1, () => {
      b.path('M-23 5L-14 -102H14L24 5Z', '#443c40', ink, 4)
      b.path('M-19 1L-11 -97H-3L-6 0Z', '#978179')
      b.path('M-18 -79H19M-21 -30H21', null, '#d0924b', 5)
      b.oval(0, -100, 16, 5, '#ffdd66', ink, 3)
      b.glow(0, -101, 30, '#ff7226bf')
      b.path('M0 -65V-43', null, '#ff762a', 6)
    })
}

function emberThrone(b: Brush) {
  b.oval(0, 8, 115, 24, shade)
  for (const x of [-73, 73, -40, 40, 0])
    b.at(x, 0, 1, () => {
      const h = 192 - Math.abs(x)
      b.path(`M-30 0L-19 ${36 - h}L0 ${-h}L20 ${36 - h}L30 0Z`, '#443c40', ink, 4)
      b.path(`M-26 -6L-16 ${38 - h}L0 ${6 - h}L-6 -5Z`, '#83625d')
      b.path(`M0 ${33 - h}v34`, null, '#ff9239', 6)
    })
  b.glow(0, -82, 68, '#ff591aae')
  b.path('M-40 -43L-53 -111L-21 -82L0 -133L21 -82L53 -111L40 -43Z', '#d58c37', ink, 5)
  b.path('M-29 -46L-36 -86L-16 -70L0 -108L16 -70L36 -86L29 -46Z', '#852d28')
  b.path('M0 -94L12 -71L0 -54L-12 -71Z', '#ffdd66', ink, 3)
  for (let i = 0; i < 3; i++)
    b.at(0, -32 + 16 * i, 1 + i * 0.2, () => b.path('M-47 -12H47L56 3H-56Z', '#82665e', ink, 3.6))
}

export function drawChart(
  w: number,
  h: number,
  pins: Point[],
  themeOrWinter: ChartTheme | boolean | number = 'greenvale',
) {
  const theme = resolveChartTheme(themeOrWinter)
  const winter = theme === 'frostspine'
  const gloom = theme === 'gloomwood'
  const ash = theme === 'obsidian'
  const palette = chartPalette[theme]
  const canvas = document.createElement('canvas')
  const density = Math.min(devicePixelRatio, Math.sqrt(6000000 / (w * h)))
  canvas.width = Math.round(w * density)
  canvas.height = Math.round(h * density)
  const c = canvas.getContext('2d')!
  c.scale(canvas.width / w, canvas.height / h)
  const b = new Brush(c),
    r = random(ash ? 17649 : gloom ? 17573 : winter ? 17497 : 17421)
  const unit = Math.min(w, h) / 560
  const pos = (x: number, y: number) => point(x * w, y * h)
  const stops = pins.map((p) => pos(p.x, p.y))
  const coastal = new Path2D()
  coastal.moveTo(-1, h + 1)
  for (let i = 0; i <= 50; i++) {
    const x = i / 50
    coastal.lineTo(w * x, h * (0.88 + Math.sin(x * 13) * 0.059 + Math.sin(x * 23) * 0.027 + r(-0.019, 0.019)))
  }
  coastal.lineTo(w + 1, h + 1)
  const paper = c.createRadialGradient(w * 0.51, h * 0.49, 0, w * 0.5, h * 0.5, Math.hypot(w, h) * 0.5)
  paper.addColorStop(0, palette.paper[0])
  paper.addColorStop(0.72, palette.paper[1])
  paper.addColorStop(1, palette.paper[2])
  c.fillStyle = paper
  c.fillRect(0, 0, w, h)
  for (let i = 0; i < 330; i++)
    b.glow(
      r(0, w),
      r(0, h),
      r(32, 78) * unit,
      ash ? '#712d3628'
        : gloom ? (r() > 0.45 ? '#4b6e5c36' : '#7d6b4730')
          : r() > 0.43 ? '#bf924b32' : '#75904c3a',
    )
  for (let i = 0; i < 5; i++) {
    const x = (w * i) / 5
    b.path('M' + x + ' 0v' + h, null, '#8257241a', 1.5)
  }
  b.path(coastal, b.gradient(0.76 * h, 0.25 * h, ...palette.coast), edge, 3)
  c.save()
  c.clip(coastal)
  for (let i = 0; i < 80; i++)
    b.at(r(0, w), r(0.81 * h, h), unit * r(0.5, 1), () =>
      b.path('M-16 0Q-8 6 0 0Q8 6 16 0', null, ash ? '#ffdd6699' : '#315c5577', 1.4),
    )
  c.restore()
  const river = new Path2D()
  const mid = stops[1]!
  river.moveTo(mid.x - w * 0.13, -1)
  river.bezierCurveTo(mid.x + w * 0.21, h * 0.21, mid.x - w * 0.26, mid.y - h * 0.09, mid.x, mid.y)
  river.bezierCurveTo(mid.x + w * 0.21, mid.y + h * 0.11, w * 0.3, h * 0.67, w * 0.47, h * 1.03)
  b.path(river, null, ash ? '#453938' : gloom ? '#69624c' : '#a6844a', unit * 23)
  b.path(river, null, palette.river, unit * 19)
  if (ash) {
    ashRanges(b, w, h, unit, stops, river)
  } else {
    b.path(river, null, gloom ? '#9be8d0' : '#c9e1bd', unit * 3)
    for (const [x, y] of [
      [0.1, 0.19],
      [0.25, 0.28],
      [0.82, 0.22],
      [0.78, 0.32],
      [0.05, 0.54],
      [0.6, 0.79],
      [0.94, 0.76],
    ] as const) {
      for (let i = 0; i < 7; i++)
        b.at(x * w + (i - 3) * unit * 24, y * h + Math.cos(i) * unit * 13, unit * r(0.62, 1.14), () => peak(b))
    }
    for (const [x, y] of [
      [0.25, 0.45],
      [0.67, 0.28],
      [0.6, 0.67],
      [0.95, 0.49],
      [0.11, 0.78],
      [0.35, 0.71],
      [0.07, 0.3],
    ] as const) {
      const count = 19
      for (let i = 0; i < count; i++)
        b.at(x * w + r(-64, 64) * unit, y * h + (i - 9) * unit * 3.2, unit * r(0.5, 1.05), () => fir(b, gloom))
    }
  }
  if (gloom || ash) {
    for (let i = 0; i < 36; i++) {
      const gx = r(w * 0.08, w * 0.92)
      const gy = r(h * 0.14, h * 0.82)
      b.glow(gx, gy, r(5, 11) * unit, ash ? '#ff591aaa' : '#54e6b855')
      b.oval(gx, gy, 1.6 * unit, 1.6 * unit, ash ? '#ffdd66' : '#9afbe0')
    }
  }
  const way = new Path2D()
  way.moveTo(stops[0]!.x, stops[0]!.y)
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1]!,
      z = stops[i]!
    way.bezierCurveTo((a.x + z.x) * 0.5, a.y + 40 * unit, (a.x + z.x) * 0.5, z.y - 45 * unit, z.x, z.y)
  }
  b.path(way, null, gloom ? '#e2efd0' : '#fff0b9', unit * 12)
  c.setLineDash([7 * unit, 10 * unit])
  b.path(way, null, palette.route, unit * 5)
  c.setLineDash([])
  const scale = Math.max(0.59, Math.min(unit, 1.38))
  for (const [i, p] of stops.entries()) {
    const x = p.x + (i === 2 ? -1 : 1) * Math.min(w * 0.147, 108 * scale)
    if (i === 1) {
      const u = 0.77
      const x = mid.x + w * (3 * (1 - u) ** 2 * u * 0.21 - 3 * (1 - u) * u * u * 0.26)
      const y = 3 * (1 - u) ** 2 * u * h * 0.21 + 3 * (1 - u) * u * u * (mid.y - h * 0.09) + u ** 3 * mid.y
      b.at(
        x,
        y,
        0.37 * scale,
        () => (ash ? forgeGate(b) : gloom ? rotmireCauseway(b) : winter ? iceSpan(b) : stoneSpan(b)),
        -0.07,
      )
      continue
    }
    b.at(x, p.y - 12 * scale, 0.38 * scale, () => {
      if (ash) return i === 0 ? cinderOutpost(b) : emberThrone(b)
      if (i === 0 && gloom) {
        starboughPillars(b)
      } else if (i === 0 && winter) {
        for (const k of [-1, 1, 0])
          b.at(k * 55, k === 0 ? 0 : 15, k === 0 ? 1 : 0.77, () => {
            b.path('M-26 6L-20 -65H20L26 6Z', '#6c7d94', edge, 4)
            b.path('M-25 4L-19 -64H3L-1 4Z', '#dccdb5')
            b.path('M-24 -64L-32 -84H32L24 -64Z', '#733820', edge, 3)
            b.path('M-16 -84Q-40 -109 0 -146L-4 -119L17 -132Q37 -102 16 -84Z', '#f8702c', edge, 3)
            b.path('M-9 -86L1 -114L10 -86Z', '#fff5aa')
          })
      } else if (i === 0) {
        mill(b)
        b.at(0, -80, 1, () => sails(b, 0))
      }
      if (i === 2) {
        if (gloom) duskshadeKeep(b)
        else fort(b, winter)
      }
    })
  }
  for (let i = 0; i < 4200; i++) b.oval(r(0, w), r(0, h), r(0.25, 1.3), r(0.25, 1), '#7147101f')
  b.at(w * 0.115, h * 0.861, 0.8 * unit, () => compass(b))
  for (const side of [0, w - 1]) {
    const band = c.createLinearGradient(side, 0, side + (side === 0 ? 1 : -1) * Math.max(8, unit * 14), 0)
    band.addColorStop(0, '#653318')
    band.addColorStop(0.37, '#f1d191')
    band.addColorStop(0.78, '#d7af75')
    band.addColorStop(1, '#8c512f')
    c.fillStyle = band
    c.fillRect(side, 0, (side === 0 ? 1 : -1) * Math.max(8, unit * 14), h)
  }
  return canvas.toDataURL()
}
