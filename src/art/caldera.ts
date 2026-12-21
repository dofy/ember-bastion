import type { Field } from '../campaign/fields.ts'
import { landmarks } from '../campaign/discoveries.ts'
import { defaultHudObstacles, distance, point, spawn, type Point, type View } from '../world.ts'
import { Brush, ink, random, shade } from './brush.ts'
import { approachOuterX, ribbon } from './ground.ts'

export const caldera = (f: Field) => ['cinderrock', 'forgegate', 'throne'].includes(f.theme)
const seed = (field: Field) => field.theme === 'cinderrock' ? 1061 : field.theme === 'forgegate' ? 1153 : 1297

function fault(b: Brush, x: number, y: number, scale: number, angle: number) {
  b.at(x, y, scale, () => {
    const crack = 'M-206 2L-116 -10 -80 -4 -36 -23 9 -12 52 -18 97 -4 153 -7 210 2 121 1 76 15 49 9 1 28 -69 9 -114 12Z'
    b.path(crack, '#982e19', '#281d20', 15)
    b.path(crack, '#f25a18', '#ce4120', 5)
    b.path('M-147 0L-82 -2 -51 -10 -34 -8 -64 2 -95 5ZM-26 -8L8 -6 52 -11 92 1 53 -2 3 14Z', '#ffad32')
    b.path('M-61 6L-23 7 2 20 29 11 50 12M81 9L112 0 127 -1', null, '#ffdd66', 3)
    b.path('M-36 -3L-4 -9 18 1 -18 5ZM34 -7L48 -10 63 -5 38 -2Z', '#72302b', ink, 1.5)
    b.glow(-20, 0, 95, '#fa501842')
  }, angle)
}

export function calderaFloor(b: Brush, f: Field, reach: number, v: View) {
  const r = random(seed(f))
  b.c.fillStyle = '#443c40'
  b.c.fillRect(-reach, -reach, reach * 3, reach * 3)
  for (let i = 0; i < 1400; i++) {
    const x = r(-720, 2000), y = r(-500, 1220)
    b.at(x, y, r(0.4, 2.5), () => {
      b.path('M-44 2L-29 -10 0 -18 38 -10 50 6 11 18 -23 14Z', i % 2 ? '#342d343d' : '#5f4c4c35')
      b.path('M-44 2L-23 14 11 18 22 31M11 18L50 6', null, '#2e272b80', 1.1)
      b.path('M-24 11L11 16 29 11', null, '#80676962', 1)
    }, r(-0.8, 0.8))
  }
  for (let i = 0; i < 120; i++) {
    const x = r(-600, 1880), y = r(-420, 1140)
    if ((x < 125 && Math.abs(y - spawn.y) < 115) || (x > -40 && x < 1310 && y > -70 && y < 790)) continue
    fault(b, x, y, r(0.4, 1.2), r(-0.45, 0.45))
  }
  if (f.theme === 'cinderrock') {
    fault(b, 186, 536, 0.77, 0.2)
    fault(b, 557, 76, 1.48, -0.17)
    fault(b, 1095, 690, 1.22, -0.19)
  } else if (f.theme === 'forgegate') {
    for (const x of [140, 625, 1160]) fault(b, x, 80, 0.95, 0)
    fault(b, 413, 706, 1.72, 0)
    fault(b, 1167, 604, 0.85, -0.45)
  } else {
    fault(b, 143, 94, 1, -0.32)
    fault(b, 911, 105, 0.89, 0.41)
    fault(b, 1114, 650, 1.35, -0.36)
    fault(b, 220, 649, 1.3, 0.38)
    fault(b, 604, 728, 1.4, -0.14)
  }
  const route = [...Array.from({ length: 185 }, (_, i) => point(spawn.x - (185 - i) * 4, spawn.y)), ...f.route]
  route[0]!.x = approachOuterX(reach, v.visible.left)
  if (v.portrait && (f.theme === 'cinderrock' || f.theme === 'forgegate')) {
    // In portrait +X projects up. Ease the painted layers under the arch, preserving the approach tangent.
    for (let i = route.length - 1; i >= 0; i--) {
      const p = route[i]!, u = 1 - distance(p, f.gate) / 84
      if (u <= 0) break
      route[i] = point(p.x + 34 * u ** 3, p.y)
    }
  }
  b.path(ribbon(route, 34, 4, 107), '#453938', '#2e272b', 4)
  b.path(ribbon(route, 29, 3, 117), '#6b5d5b')
  b.path(ribbon(route, 18, 6, 127), '#87746b')
  for (let i = 2; i < route.length; i++) {
    const p = route[i]!, q = route[i - 1]!
    const angle = Math.atan2(p.y - q.y, p.x - q.x)
    b.at(p.x, p.y, 1, () => {
      b.oval(0, r(-26, 26), r(1, 6), r(0.7, 2), i % 2 ? '#b69c815f' : '#4e37355f')
      if (i % 3) return
      b.at(0, (i % 2 ? 1 : -1) * r(29, 34), r(0.6, 1.1), () => {
        b.path('M-6 1L-3 -4 4 -3 7 2 3 5 -5 4Z', '#59474a', '#2e272b', 1.3)
        b.path('M-6 1L-3 -4 4 -3 2 0Z', '#aa8972')
      })
    }, angle)
  }
}

function column(b: Brush, height: number, lit: boolean) {
  b.oval(5, 0, 24, 9, shade)
  b.at(0, -height, 1, () => {
    b.path(`M-18 0L-16 ${height}l17 6 16 -7L18 0Z`, '#312b36', ink, 2.6)
    b.path(`M-15 2L-14 ${height - 2}l10 4L-5 4Z`, '#61535b')
    b.path('M-18 0L-7 -8 11 -6 18 0 3 7 -12 5Z', '#796870', ink, 2.4)
    b.path('M-16 0L-7 -6 8 -5 -6 -3Z', '#bda398')
    if (lit) b.path('M5 7L3 12 9 15 5 22 6 30', null, '#fe7131', 2)
  })
}

const fortScale = 0.91, stackX = 68, rimY = -167

function stronghold(b: Brush, field: Field) {
  const forge = field.theme === 'forgegate', royal = field.theme === 'throne'
  b.oval(11, 2, 124, 23, shade)
  b.path('M-101 -16L-80 -29 77 -29 108 -8 90 8 -82 8Z', '#403039', ink, 3)
  b.path('M-45 0H46L59 12H-53Z', '#947461', ink, 2.6)
  b.path('M-45 5H46M-49 10H52', null, '#4c3936', 2)
  for (const side of [-1, 1]) b.at(0, 0, 1, () => {
    b.c.scale(side, 1)
    if (forge) {
      b.path('M43 -75H97V-33H73M23 -89V-131H65', null, ink, 18)
      b.path('M43 -75H97V-33H73M23 -89V-131H65', null, '#aa5f3b', 12)
      b.path('M45 -80H97M29 -134H64M92 -72V-37', null, '#fbb357', 3)
      for (const y of [-66, -47]) b.path(`M89 ${y}h17v7H89Z`, '#8a7772', ink)
    } else if (royal) {
      b.path('M57 -94L124 -59V-7H57Z', '#513b42', ink, 4)
      b.path('M62 -82L120 -51M69 -29H120M103 -51V-29M90 -29V-11', null, '#30252b', 3)
      b.path('M81 -67L107 -53V-22L95 -29 82 -24Z', '#b7412c', '#f6ac46', 2)
      b.path('M89 -49L94 -54 100 -44 94 -37Z', '#ffcd66')
    } else {
      b.path('M79 -2L86 -80 97 -91 99 -6Z', '#784d36', ink, 3)
      b.path('M82 -10L100 -51 111 -57 102 -7Z', '#563839', ink, 3)
      b.path('M81 -39L98 -36M84 -27L102 -23', null, '#c6935e', 4)
    }
  })
  for (const s of [-1, 1]) b.at(stackX * s, 0, 1, () => {
    column(b, forge ? 147 : royal ? 136 : 114, true)
    if (forge) {
      b.path('M-22 -145L-20 -167 19 -167 22 -145Z', '#8e5237', ink, 3)
      b.oval(0, rimY, 20, 6, '#ff852e', ink, 3)
      b.glow(0, -170, 33, '#ff8c355f')
    } else {
      b.path('M-20 -105L-8 -149 7 -132 19 -103Z', '#40323c', ink, 3)
      b.path('M-16 -108L-8 -142 -3 -115Z', '#887176')
    }
    for (const y of [-93, -46]) b.path(`M-20 ${y}h40v10h-40Z`, '#a37348', ink, 2)
  })
  b.path('M-56 0V-86L0 -119 56 -86V0Z', '#654e50', ink, 4)
  b.path('M-46 0V-61L0 -94 46 -61V0Z', '#2e2330', '#ce9758', 5)
  b.path('M-35 0V-53L0 -78 35 -53V0Z', b.gradient(-74, 82, ink, '#3e252a', '#ac4624'), ink, 3)
  for (let i = -2; i <= 2; i++) b.at(i * 13, Math.abs(i) * 9, 1, () => {
    b.path('M-4 -75H4V-51L0 -40 -4 -51Z', '#51434a', ink)
  })
  if (royal) {
    b.path('M-48 -96L-57 -147 -26 -127 0 -177 26 -127 57 -147 48 -96 0 -82Z', '#9a5732', ink, 4)
    b.path('M-46 -110L-50 -136 -24 -116 0 -162 24 -116 50 -136 46 -110 0 -94Z', '#ffc550', ink)
  }
  b.path('M0 -118L12 -98 0 -84 -12 -98Z', '#f35119', ink, 3)
  b.path('M0 -111L4 -99 0 -92 -5 -99Z', '#ffdd66')
}

export function calderaRim(b: Brush, v: View, f: Field) {
  const r = random(seed(f)), gate = v.project(f.gate)
  const clear = [...f.sites.map(v.project), ...landmarks(v, f.theme).map((s) => s.feet)]
  const basalt = []
  for (let i = 0; i < 550; i++) {
    const p = point(r(-620, 1920), r(-400, 1120))
    if (p.x < 110 && Math.abs(p.y - spawn.y) < 105) continue
    const q = v.project(p)
    if (distance(q, gate) < 168 || clear.some((s) => distance(q, s) < 88)) continue
    const size = r(0.44, 1.22), h = r(22, 69)
    const top = point(p.x + (v.portrait ? size * h : 0), p.y - (v.portrait ? 0 : size * h))
    if ([p, top].some((s) => distance(s, f.nearestRoad(s)) < 75)) continue
    basalt.push({ q, size, h, lit: r() < 0.24 })
  }
  for (const { q, size, h, lit } of basalt.sort((a, z) => a.q.y - z.q.y))
    b.at(q.x, q.y, size, () => {
      if (h > 40) column(b, h, lit)
      else b.path('M-22 0L-6 -17 10 -13 24 4 5 10Z', '#4e414c', ink)
      b.path('M-30 3L-23 -14 -12 -17 -5 -5 2 -12 18 -6 24 6 -2 11Z', '#352c37', ink)
      b.path('M-30 3L-23 -14 -12 -17 -19 1ZM-4 -2L2 -12 18 -6 5 -3Z', '#887177')
      if (f.theme === 'throne' && lit) {
        b.path('M-10 -8L-22 -52 -8 -37 -2 -11Z', '#b5432c', ink)
        b.path('M-18 -46L-9 -33 -6 -19Z', '#ffac3d')
      }
    })
  b.at(gate.x, gate.y, fortScale, () => stronghold(b, f))
}

export function forgeSmoke(b: Brush, v: View, gate: Point, t: number) {
  const { header, utility } = defaultHudObstacles(v)
  const scale = fortScale * v.scale
  const y = gate.y + rimY * fortScale
  // HUD bounds include a 3px shadow; the narrow resource bar has no 44px speed button.
  const headerEdge = header.bottom - (v.width <= 500 ? 11 : 3)
  for (const side of [-1, 1]) {
    const x = gate.x + side * stackX * fortScale
    const center = v.left + x * v.scale
    const limit = center + 26 * scale >= utility.left ? utility.bottom - 3
      : center - 26 * scale <= header.right ? headerEdge : v.safe.top
    // Keep the base attached behind the controls even if they already cover the rim.
    const height = Math.max(16, Math.min(72, (v.top + y * v.scale - limit) / scale))
    b.at(x, y, fortScale, () => {
      b.c.scale(Math.min(1, 0.45 + height / 100), height / 72)
      const phase = 1.9 * t + side
      const curl = 6 * Math.sin(phase), drift = 10 * Math.sin(phase - 1.6)
      b.path(`M-10 1C-8 -15 ${curl - 20} -18 ${curl - 13} -34
        S${drift - 23} -57 ${drift - 14} -72H${drift + 16}
        C${drift + 6} -55 ${curl + 24} -50 ${curl + 14} -32S12 -11 10 1Z`,
        b.gradient(0, -72, '#ffc48f85', '#c9b4a879', '#988a903d', '#8a818b00'))
      b.path(`M-5 0Q-8 -13 ${curl - 4} -26T${drift} -59Q${curl + 12} -38 5 0Z`,
        b.gradient(0, -59, '#fff0bd9c', '#edd7c255', '#c5b6b300'))
    })
  }
}

export function sparks(b: Brush, v: View, f: Field, t: number) {
  const r = random(seed(f))
  for (let i = 0; i < 67; i++) {
    const p = v.project(point(r(-310, 1590), r(-215, 935)))
    const y = p.y - (r(0, 64) + t * r(5, 13)) % 64
    b.oval(p.x + 6 * Math.sin(i + t), y, 1.3, 2.4, i % 3 ? '#ffad4b90' : '#ffdd66b0')
  }
}
