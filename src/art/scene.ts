import { point, spawn, waveMarker, type View, type Point } from '../world.ts'
import type { Field } from '../campaign/fields.ts'
import { landmarks, markerAvoidance, millFoot } from '../campaign/discoveries.ts'
import { stoneSpan, grainField, tor } from './greenvale.ts'
import { winter, frostGrove, iceSpan, snow, snowfield } from './frost.ts'
import { gloomwood, gloomwoodFloor, gloomwoodGrove, fireflies } from './gloomwood.ts'
import { caldera, calderaFloor, calderaRim, forgeSmoke, sparks } from './caldera.ts'
import { expedition, expeditionFloor, expeditionRim, expeditionMotion } from './expeditions.ts'
import { Brush, random, type Context } from './brush.ts'
import { bridge, creek, flowerPatch, meadow, trail } from './ground.ts'
import { frostCrossing, jadeCrossing, rotmireCrossing, rotmireSpan, timberCrossing } from './bridges.ts'
import { broadleaf, crag, pine, rock } from './woods.ts'
import { flame, fort, pad, pennant } from './bastion.ts'
import { butterfly, fence, marker, mill } from './accents.ts'

function grove(b: Brush, view: View, field: Field) {
  const { route, sites, gate, stream, theme } = field
  const spots = landmarks(view, theme)
  const r = random(19053)
  const objects: { feet: Point; size: number; draw: () => void }[] = []
  const add = (feet: Point, size: number, draw: () => void) => objects.push({ feet, size, draw })
  const road = route.map(view.project)
  const entry = view.project(spawn)
  const water = stream.map(view.project)
  const foundations = sites.map(view.project)
  const approach = view.project(view.world(waveMarker(view, sites, markerAvoidance(view, field))))
  const crossing = field.bridge && view.project(field.bridge)
  const door = view.project(gate)
  const barn = millFoot(view)
  if (theme === 'windmill') add(barn, 0.86, () => mill(b))
  add(door, 0.89, () => fort(b))
  const clear = (p: Point, radius: number, height: number, crown: number) => {
    const dx = Math.abs(door.x - p.x)
    if (dx < 153 + radius && p.y > door.y - 171 && p.y < door.y + height + 25) return false
    const d = (q: Point) => Math.hypot(p.x - q.x, Math.max(p.y - height - q.y, q.y - p.y, 0))
    // Reserve the straight approach all the way to the visible edge.
    const shoulder = view.portrait
      ? point(entry.x, Math.max(entry.y, p.y))
      : point(Math.min(entry.x, p.x), entry.y)
    return (
      (theme !== 'windmill' || (d(barn) > radius + 67 && d(point(barn.x, barn.y - 90)) > radius + 54)) &&
      (theme !== 'wheat' || d(view.project(point(638, 339))) > crown + 46) &&
      spots.every((spot) => d(spot.feet) > crown + 30) &&
      d(approach) > crown + 26 / view.scale &&
      (!crossing || d(crossing) > crown + 122) &&
      !foundations.some((q) => d(q) < crown + 46 || d(point(q.x, q.y - 46)) < crown + 41) &&
      d(shoulder) >= radius + 34 &&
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
    [840, 88, 1.38],
    [890, 139, 1.55],
    [973, 100, 1.38],
    [1099, 96, 1.81],
    [1179, 127, 1.42],
    [1243, 185, 1.33],
    [1288, 289, 1.33],
    [1272, 510, 1.19],
    [1192, 628, 1.07],
    [1290, 664, 1.52],
    [1133, 728, 1.33],
    [1104, 658, 0.99],
    [835, 755, 0.95],
    [478, 770, 0.83],
    [70, 733, 1.08],
    [-23, 707, 0.95],
    [340, 525, 0.44],
    [319, 568, 0.63],
    [765, 411, 0.49],
  ] as const) {
    const p = view.project(point(x, y))
    if ((!view.portrait && theme === 'windmill') || clear(p, size * 44, size * 86, size * 68))
      add(p, size, () => crag(b, x))
  }

  if (theme === 'jade')
    for (const p of [point(449, 600), point(550, 160), point(780, 135), point(385, 660), point(935, 140)]) {
      const q = view.project(p)
      if (clear(q, 27, 59, 35)) add(q, 0.73, () => tor(b))
    }
  if (!view.portrait && theme === 'windmill') {
    add(point(34, 312), 1.05, () => broadleaf(b, 70, 1))
    add(point(91, 303), 0.71, () => pine(b, 712))
    add(point(299, 594), 0.67, () => pine(b, 917))
    add(point(464, 106), 0.63, () => broadleaf(b, 777, 1))
    add(point(563, 309), 0.57, () => pine(b, 712))
    add(point(842, 201), 0.62, () => broadleaf(b, 704, 2))
    add(point(1034, 675), 0.68, () => broadleaf(b, 394, 2))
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
    for (let x = Math.floor((left - 60) / 52) * 52; x < edgeX + 75; x += 52) {
      const r = random(Math.imul(x, 3571) ^ Math.imul(y, 13679))
      const p = point(x + r(-24, 24), y + r(-20, 20))
      const ground = view.portrait ? point(1280 - p.y, p.x) : p
      const density = cluster(ground)
      if (density < 0.65 && r() > 0.095) continue
      if (density < 0.97 && r() < 0.23) continue
      const size = r(0.73, 1.28) * (density < 0.75 ? 0.71 : 1)
      const seed = Math.round(r(1000, 99000))
      const kind = r()
      if (!clear(p, 33 * size, 107 * size, (kind < 0.71 ? 48 : 60) * size)) continue
      const dark = density > 1.2 || kind < 0.2
      if (kind < 0.71) add(p, size, () => pine(b, seed, dark))
      else add(p, size * 0.95, () => broadleaf(b, seed, dark ? 3 : seed % 3))
    }
  }
  for (let i = 0; i < 360; i++) {
    const p = view.project(point(r(-40, 1320), r(-20, 740)))
    const size = r(0.4, 1.11)
    if (!clear(p, 24 * size, 31 * size, (i % 3 === 0 ? 45 : 28) * size)) continue
    if (i % 3 === 0) add(p, size, () => broadleaf(b, i * 511, i % 5 === 0 ? 1 : 0, true))
    else if (i % 3 === 1) add(p, size, () => rock(b, i % 2 === 0))
    else add(p, size, () => flowerPatch(b, i * 41, i % 2 === 0))
  }
  for (const { feet: p, size, draw } of objects.sort((a, b) => a.feet.y - b.feet.y)) {
    b.oval(p.x + 16 * size, p.y + 3 * size, 39 * size, 10 * size, '#122c2a33', undefined, 0, -0.15)
    b.at(p.x, p.y, size, draw)
  }
}

export function landscape(c: Context, view: View, field: Field) {
  const { sites, theme, bridge: crossing } = field
  const b = new Brush(c)
  c.save()
  if (view.portrait) {
    c.translate(0, 1280)
    c.rotate(-Math.PI / 2)
  }
  const reach = Math.max(view.width, view.height) / view.scale + 320
  if (winter(field)) snowfield(b, field, reach, view.visible.left)
  else if (gloomwood(field)) gloomwoodFloor(b, field, reach, view.visible.left)
  else if (caldera(field)) calderaFloor(b, field, reach, view)
  else if (expedition(field)) expeditionFloor(b, field, reach, view)
  else {
    meadow(b, reach, reach)
    if (theme !== 'windmill') {
      c.fillStyle = theme === 'jade' ? '#22877938' : '#eca82850'
      c.fillRect(-reach, -reach, reach * 3, reach * 3)
    }
    if (theme === 'wheat') {
      const fieldAt = (x: number, y: number, w: number, h: number) => {
        b.at(
          x,
          y,
          1,
          () => grainField(b, 0, 0, view.portrait ? h : w, view.portrait ? w : h),
          view.portrait ? Math.PI / 2 : 0,
        )
      }

      fieldAt(213, 553, 121, 53)
      fieldAt(350, 618, 93, 47)
      fieldAt(123, 168, 90, 44)
      fieldAt(579, 96, 145, 58)
      fieldAt(952, 691, 150, 35)
      fieldAt(1110, 603, 50, 86)
      fieldAt(637, 664, 168, 60)
      fieldAt(1183, 494, 87, 96)
      fieldAt(638, 339, 50, 43)
    }
    trail(b, field.route, reach, false, view.visible.left)
    if (crossing) creek(b, field.stream)
  }
  c.restore()
  // Only the river rotates with the terrain. Bridge posts share the trees' vertical.
  if (crossing) {
    const p = view.project(crossing)
    b.at(p.x, p.y, 1, () => {
      if (theme === 'causeway') return view.portrait ? rotmireCrossing(b) : rotmireSpan(b)
      if (theme === 'isles') return view.portrait ? jadeCrossing(b) : stoneSpan(b)
      if (theme === 'span') return view.portrait ? frostCrossing(b) : iceSpan(b)
      if (theme === 'jade') return view.portrait ? jadeCrossing(b) : stoneSpan(b)
      return view.portrait ? timberCrossing(b) : bridge(b)
    })
  }
  if (winter(field)) frostGrove(b, view, field)
  else if (gloomwood(field)) gloomwoodGrove(b, view, field)
  else if (caldera(field)) calderaRim(b, view, field)
  else if (expedition(field)) expeditionRim(b, view, field)
  else grove(b, view, field)
  if (!view.portrait && theme === 'windmill') {
    b.at(54, 370, 0.9, () => marker(b))
    if (millFoot(view).y < 180) b.at(378, 190, 0.72, () => fence(b, 2), -0.1)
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

export function motion(c: Context, view: View, t: number, field: Field, deliveryAge = Infinity) {
  const { gate, stream, bridge: bridgeCenter } = field
  const b = new Brush(c)
  const door = view.project(gate)
  if (expedition(field)) return expeditionMotion(b, view, field, t, deliveryAge)
  if (caldera(field)) {
    if (field.theme === 'forgegate') forgeSmoke(b, view, door, t)
    for (const s of [-1, 1]) b.at(door.x + s * 61, door.y - 41, 0.78, () => flame(b, t + s + 1))
    return sparks(b, view, field, t)
  }
  for (const side of [-1, 1]) {
    b.at(door.x + side * 59, door.y - 31, 0.89, () => flame(b, t + side + 1))
    b.at(door.x + side * 89, door.y - 176, 0.89, () => pennant(b, t + side + 1))
  }
  if (winter(field)) return snow(b, view, t)
  if (gloomwood(field)) {
    const r = random(942)
    if (bridgeCenter)
      for (let i = 0; i < 90; i++) {
        const j = (r(0, stream.length) + t * 8) % stream.length
        const p = stream[Math.floor(j)]!
        const q = stream[Math.ceil(j)] ?? p
        const x = p.x + (q.x - p.x) * (j % 1) + r(-25, 25)
        const y = p.y + (q.y - p.y) * (j % 1) + r(-22, 22)
        const pos = view.project(point(x, y))
        const w = r(2, 7) * (1 + Math.sin(i * 1.7 + t * 2.5))
        if (Math.abs(y - bridgeCenter.y) > 78 + (view.portrait ? w : 1.35))
          b.oval(pos.x, pos.y, w, 1.35, '#7de6c9b8')
      }
    return fireflies(b, view, field, t)
  }
  for (let i = 0; i < 4; i++) {
    const p = view.project(point(452 + 125 * i, 367 + Math.sin(i * 4) * 141))
    b.at(p.x + Math.sin(t * 0.7 + i) * 31, p.y + Math.cos(t * 1.5 + i) * 15, 1, () => butterfly(b, t + i))
  }
  const r = random(942)
  if (bridgeCenter)
    for (let i = 0; i < 105; i++) {
      const j = (r(0, stream.length) + t * 10) % stream.length
      const p = stream[Math.floor(j)]!
      const q = stream[Math.ceil(j)] ?? p
      const x = p.x + (q.x - p.x) * (j % 1) + r(-27, 27)
      const y = p.y + (q.y - p.y) * (j % 1) + r(-24, 24)
      const pos = view.project(point(x, y))
      const w = r(2, 8) * (1 + Math.sin(i * 1.7 + t * 3))
      // In portrait the long axis of each glint points along the current.
      if (Math.abs(y - bridgeCenter.y) > 78 + (view.portrait ? w : 1.35))
        b.oval(pos.x, pos.y, w, 1.35, '#d1fff2d9')
    }
  for (let i = 0; i < 54; i++) {
    const x = r(0, 1280) + Math.sin(t * 0.55 + i) * 24
    const y = r(0, 720) + Math.sin(t * 0.7 + i * 2) * 10
    if (bridgeCenter && Math.abs(x - bridgeCenter.x) < 116 && Math.abs(y - bridgeCenter.y) < 89) continue
    const pos = view.project(point(x, y))
    const glow = 1 + Math.sin(i * 1.5 + t * 1.7)
    b.glow(pos.x, pos.y, glow * 6 + 1, '#ffee6166')
    b.oval(pos.x, pos.y, 1.2 * glow, 1.05 * glow, '#ffffb1')
  }
}
