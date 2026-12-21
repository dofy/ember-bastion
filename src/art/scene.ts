import { gate, point, route, sites, stream, type View, type Point } from '../world.ts'
import { Brush, random, type Context } from './brush.ts'
import { bridge, bridgeCenter, creek, flowerPatch, meadow, trail } from './ground.ts'
import { broadleaf, crag, pine, rock } from './woods.ts'
import { flame, fort, pad, sign, pennant } from './bastion.ts'
import { butterfly, falls, fence, marker, mill, sails } from './accents.ts'

const millFoot = (view: View) => (view.portrait ? point(102, 952) : point(332, 202))

function grove(b: Brush, view: View) {
  const r = random(19053)
  const objects: { feet: Point; size: number; draw: () => void }[] = []
  const add = (feet: Point, size: number, draw: () => void) => objects.push({ feet, size, draw })
  const road = [point(-110, 413), point(-60, 413), point(-10, 413), point(40, 413), ...route].map(
    view.project,
  )
  const water = stream.map(view.project)
  const foundations = sites.map(view.project)
  const door = view.project(gate)
  const barn = millFoot(view)
  add(barn, 0.86, () => mill(b))
  add(door, 0.89, () => fort(b))
  const clear = (p: Point, radius: number, height: number) => {
    const dx = Math.abs(door.x - p.x)
    if (dx < 153 + radius && p.y > door.y - 171 && p.y < door.y + height + 25) return false
    const d = (q: Point) => Math.hypot(p.x - q.x, Math.max(p.y - height - q.y, q.y - p.y, 0))
    return (
      d(barn) > radius + 67 &&
      d(point(barn.x, barn.y - 90)) > radius + 54 &&
      !foundations.some((q) => d(q) < radius + 40) &&
      !road.some((q) => d(q) < radius + 34) &&
      !water.some((q) => d(q) < radius + 51)
    )
  }

  // Low bands of broken rock along the crest and the inside of the hairpin.
  for (const [x, y, size] of [
    [10, 161, 1.29],
    [221, 119, 1.46],
    [363, 103, 1.2],
    [438, 80, 0.86],
    [604, 40, 1.29],
    [719, 39, 1.03],
    [806, 102, 1.38],
    [890, 139, 1.55],
    [973, 100, 1.38],
    [1099, 96, 1.81],
    [1179, 127, 1.42],
    [1243, 185, 1.33],
    [1288, 289, 1.33],
    [1218, 503, 1.29],
    [1156, 574, 1.29],
    [1242, 644, 1.72],
    [1133, 728, 1.33],
    [1104, 658, 0.99],
    [835, 755, 0.95],
    [478, 770, 0.83],
    [70, 707, 1.25],
    [16, 618, 1.16],
    [337, 511, 0.7],
    [310, 535, 0.63],
    [755, 411, 0.49],
  ] as const) {
    const p = view.project(point(x, y))
    if (!view.portrait || clear(p, size * 44, size * 86)) add(p, size, () => crag(b, x))
  }

  if (!view.portrait) {
    add(point(34, 312), 1.05, () => broadleaf(b, 70, 1))
    add(point(91, 303), 0.71, () => pine(b, 712))
    add(point(270, 559), 0.72, () => pine(b, 917))
    add(point(464, 106), 0.63, () => broadleaf(b, 777, 1))
    add(point(999, 645), 0.68, () => broadleaf(b, 394, 2))
    add(point(1136, 410), 0.92, () => broadleaf(b, 908, 1))
    add(point(1187, 402), 0.75, () => pine(b, 701))
    add(point(717, 657), 0.7, () => broadleaf(b, 122, 0, true))
  }
  const left = -view.left / view.scale
  const top = -view.top / view.scale
  const edgeX = left + view.width / view.scale
  const edgeY = top + view.height / view.scale
  // Stagger both axes. Terrain blockers test the projected tree silhouette
  // instead of only its roots so portrait mode keeps the pass unobstructed.
  const cluster = (p: Point) => {
    const x = (p.x - 640) / 600
    const y = (p.y - 350) / 342
    return x * x + y * y + 0.11 * Math.sin(0.024 * p.x + 0.006 * p.y) + 0.1 * Math.sin(0.03 * p.y)
  }
  for (let y = Math.floor(top / 46) * 46; y < edgeY + 205; y += 46) {
    for (let x = Math.floor(left / 52) * 52; x < edgeX + 75; x += 52) {
      const r = random(Math.imul(x, 3571) ^ Math.imul(y, 13679))
      const p = point(x + r(-24, 24), y + r(-20, 20))
      const ground = view.portrait ? point(1280 - p.y, p.x) : p
      const density = cluster(ground)
      if (density < 0.65 && r() > 0.095) continue
      if (density < 0.97 && r() < 0.23) continue
      const size = r(0.73, 1.28) * (density < 0.75 ? 0.71 : 1)
      if (!clear(p, 33 * size, 107 * size)) continue
      const seed = Math.round(r(1000, 99000))
      const kind = r()
      const dark = density > 1.2 || kind < 0.2
      if (kind < 0.71) add(p, size, () => pine(b, seed, dark))
      else add(p, size * 0.95, () => broadleaf(b, seed, dark ? 3 : seed % 3))
    }
  }
  for (let i = 0; i < 360; i++) {
    const p = view.project(point(r(-40, 1320), r(-20, 740)))
    const size = r(0.4, 1.11)
    if (!clear(p, 24 * size, 31 * size)) continue
    if (i % 3 === 0) add(p, size, () => broadleaf(b, i * 511, i % 5 === 0 ? 1 : 0, true))
    else if (i % 3 === 1) add(p, size, () => rock(b, i % 2 === 0))
    else add(p, size, () => flowerPatch(b, i * 41, i % 2 === 0))
  }
  for (const { feet: p, size, draw } of objects.sort((a, b) => a.feet.y - b.feet.y)) {
    b.oval(p.x + 16 * size, p.y + 3 * size, 39 * size, 10 * size, '#122c2a33', undefined, 0, -0.15)
    b.at(p.x, p.y, size, draw)
  }
}

export function landscape(c: Context, view: View) {
  const b = new Brush(c)
  c.save()
  if (view.portrait) {
    c.translate(0, 1280)
    c.rotate(-Math.PI / 2)
  }
  const reach = Math.max(view.width, view.height) / view.scale
  meadow(b, reach, reach)
  trail(b)
  creek(b)
  b.at(bridgeCenter.x, bridgeCenter.y, 0.89, () => bridge(b))
  c.restore()
  grove(b, view)
  if (!view.portrait) {
    b.at(76, 370, 0.9, () => marker(b))
    b.at(336, 218, 0.72, () => fence(b, 3), -0.1)
    b.at(562, 622, 0.73, () => fence(b, 3), 0.26)
  }
  for (const site of sites) {
    const p = view.project(site)
    b.at(p.x, p.y, 1, () => pad(b))
  }
  // Forest canopy shade, leaving the open meadow bright.
  c.save()
  c.setTransform(1, 0, 0, 1, 0, 0)
  c.scale(view.pixelsX, view.pixelsY)
  const g = c.createRadialGradient(0.5, 0.5, 0.27, 0.5, 0.5, 0.72)
  g.addColorStop(0, '#091d3100')
  g.addColorStop(0.57, '#091d3110')
  g.addColorStop(1, '#081527c7')
  c.fillStyle = g
  c.fillRect(0, 0, 1, 1)
  c.restore()
}

export function motion(c: Context, view: View, t: number, active: number, hover: number) {
  const b = new Brush(c)
  const door = view.project(gate)
  for (const side of [-1, 1]) {
    b.at(door.x + side * 59, door.y - 31, 0.89, () => flame(b, t + side + 1))
    b.at(door.x + side * 89, door.y - 176, 0.89, () => pennant(b, t + side + 1))
  }
  const barn = millFoot(view)
  b.at(barn.x, barn.y - 69, 0.86, () => sails(b, t))
  if (!view.portrait) falls(b, t)
  for (let i = 0; i < 4; i++) {
    const p = view.project(point(452 + 125 * i, 367 + Math.sin(i * 4) * 141))
    b.at(p.x + Math.sin(t * 0.7 + i) * 31, p.y + Math.cos(t * 1.5 + i) * 15, 1, () => butterfly(b, t + i))
  }
  const r = random(942)
  for (let i = 0; i < 105; i++) {
    const j = (r(0, stream.length) + t * 10) % stream.length
    const p = stream[Math.floor(j)]!
    const q = stream[Math.ceil(j)] ?? p
    const x = p.x + (q.x - p.x) * (j % 1) + r(-27, 27)
    const y = p.y + (q.y - p.y) * (j % 1) + r(-24, 24)
    const pos = view.project(point(x, y))
    const w = r(2, 8) * (1 + Math.sin(i * 1.7 + t * 3))
    if (Math.abs(y - 413) > 78) b.oval(pos.x, pos.y, w, 1.35, '#d1fff2d9')
  }
  for (let i = 0; i < 54; i++) {
    const x = r(0, 1280) + Math.sin(t * 0.55 + i) * 24
    const y = r(0, 720) + Math.sin(t * 0.7 + i * 2) * 10
    const pos = view.project(point(x, y))
    const glow = 1 + Math.sin(i * 1.5 + t * 1.7)
    b.glow(pos.x, pos.y, glow * 6 + 1, '#ffee6166')
    b.oval(pos.x, pos.y, 1.2 * glow, 1.05 * glow, '#ffffb1')
  }
  sites.forEach((site, i) => {
    const p = view.project(site)
    const lit = i === active || i === hover
    b.at(p.x, p.y, 1, () => sign(b, lit))
    if (!lit) return
    c.save()
    c.setLineDash([6, 4])
    b.oval(p.x, p.y, 42, 24, '#ffe99024', '#FFE680', 3.4)
    c.restore()
    if (i === active) {
      b.at(p.x, p.y - 43 + 3 * Math.sin(4 * t), 1, () =>
        b.path('M-12 -11L0 -7 12 -11 0 1Z', '#ffdf70', '#502f1f', 3),
      )
    }
  })
}
