import { landmarks, markerAvoidance } from '../campaign/discoveries.ts'
import type { Field } from '../campaign/fields.ts'
import { point, spawn, waveMarker, type Point, type View } from '../world.ts'
import { flame } from './bastion.ts'
import { Brush, ink, random, shade } from './brush.ts'
import { approachOuterX, trail } from './ground.ts'

export function expedition(field: Field) {
  return field.theme === 'vault' || field.theme === 'isles'
}

export function expeditionFloor(b: Brush, field: Field, reach: number, view: View) {
  const r = random(8732)
  const sky = field.theme === 'isles'
  const outer = approachOuterX(reach, view.visible.left)
  b.c.fillStyle = sky
    ? b.gradient(-360, 1420, '#251e52', '#524988', '#889dd2', '#473875')
    : b.gradient(-180, 1080, '#271e32', '#795347', '#523841', '#241d29')
  b.c.fillRect(-reach, -reach, reach * 3, reach * 3)
  if (sky) {
    for (let i = 0; i < 1400; i++)
      b.oval(r(-950, 2300), r(-750, 1520), r(0.6, 2.5), 1.2, '#efffff96')
    for (let i = 0; i < 85; i++) {
      const x = r(-820, 2180), y = r(-660, 1320)
      b.glow(x, y, r(50, 160), '#b9f2ff42')
      for (let j = 0; j < 5; j++)
        b.oval(x + r(-84, 84), y + r(-23, 23), r(27, 87), r(10, 26), '#effaff1a')
    }
    // A continuous shelf carries the approach, including the extra-wide margins.
    const banks = [
      `M${outer} 328H-64L28 165 136 114 293 68 471 85 574 137 583 275V451L556 560 449 651 290 647 159 547 8 496H${outer}Z`,
      'M687 269L711 90 845 55 1038 98 1160 212 1252 396 1235 575 1005 670 792 659 692 558 687 443Z',
    ]
    for (const path of banks) {
      const cliff = (y: number, color: string) =>
        b.at(view.portrait ? -y : 0, view.portrait ? 0 : y, 1, () => b.path(path, color))
      cliff(42, '#352d54')
      cliff(28, '#595782')
      cliff(10, '#b4ced2')
      b.path(path, b.gradient(70, 570, '#b1ccb2', '#7faca0', '#739399'), '#c8ecd9', 4)
    }
  } else {
    for (let y = -200; y < 910; y += 54)
      for (let x = -380 + (y % 108); x < 1570; x += 105)
        b.at(x, y, 1, () => {
          b.path('M-49 -24H37L49 -13V20L-40 24L-51 15Z', r() > 0.5 ? '#c99c6b21' : '#34203332')
          b.path('M-48 3V-23H6L-40 -18Z', '#efbb8026')
        })
    for (const y of [545, 563]) {
      b.path(`M${outer} ${y}H245`, null, '#301e23', 8)
      b.path(`M${outer} ${y - 2}H245`, null, '#ac8870', 3)
    }
    for (let x = -230; x <= 246; x += 23)
      b.path(`M${x} 541v28`, null, '#53363a', 5)
  }
  for (let i = 0; i < 1050; i++) {
    const x = r(8, 1240), y = r(110, 615)
    if (sky && Math.abs(x - 635) < 66) continue
    b.oval(x, y, r(1, 8), r(0.5, 2.6), i % 3 ? '#24143226' : '#fff7c03b', undefined, 0, r(-1, 1))
  }
  trail(b, field.route, reach, sky, view.visible.left)
}

function crystal(b: Brush, sky: boolean) {
  b.oval(4, 1, 32, 10, shade)
  for (const side of [-1, 1, 0]) {
    b.at(side * 13, 0, side ? 0.65 : 1, () => {
      b.path('M-10 -4L-14 -42L-3 -63L13 -45L10 -7L0 0Z', sky ? '#574b90' : '#914b38', ink, 2.6)
      b.path('M-9 -6L-12 -42L-3 -60L3 -39L0 -2Z', sky ? '#85b7ea' : '#dd873b')
      b.path('M-11 -42L-3 -60L10 -45L3 -39Z', sky ? '#f6fdff' : '#ffdc85')
      b.path('M-9 -40L-6 -37L-4 -12Z', '#fff9d6')
    }, side * 0.45)
  }
}

function arch(b: Brush, sky: boolean) {
  b.oval(5, 5, 79, 17, shade)
  b.path('M-64 1V-57Q0 -139 64 -57V1H34V-38Q0 -88 -34 -38V1Z', '#615365', ink, 3)
  b.path('M-62 -56Q0 -136 62 -56L41 -43Q0 -95 -41 -43Z', sky ? '#c6d8f5' : '#d4a364', ink, 3)
  b.path('M-34 1V-39Q0 -87 34 -39V1Z', '#302235', ink, 3)
  for (const s of [-1, 1]) {
    b.at(53 * s, 4, 1, () => {
      for (let y = -4; y > -66; y -= 16) {
        b.path(`M-16 ${y}h32v-16h-32Z`, sky ? '#8486ab' : '#987159', ink, 2.5)
        b.path(`M-14 ${y - 2}v-12h27`, null, '#ffedbd', 2)
      }
      b.path('M-21 -51H21L15 -38H-15Z', '#d39a4b', ink, 3)
    })
  }
  b.path('M0 -105L17 -84L0 -61L-17 -84Z', '#e4a84b', ink, 3)
  b.path('M0 -97L10 -84L0 -71L-10 -84Z', '#96fff8', ink)
}

export function expeditionRim(b: Brush, view: View, field: Field) {
  const sky = field.theme === 'isles'
  const marker = view.project(view.world(waveMarker(view, field.sites, markerAvoidance(view, field))))
  const spots = landmarks(view, field.theme)
  const pads = field.sites.map(view.project)
  const road = field.route.map(view.project)
  const gate = view.project(field.gate)
  const r = random(4043)
  const rocks: (Point & { size: number })[] = []
  for (let i = 0; i < 240; i++) {
    const x = r(-210, 1440), y = r(-80, 840)
    const p = view.project(point(x, y))
    const size = r(0.52, 1.28)
    const near = (q: typeof p, margin: number) =>
      Math.abs(p.x - q.x) < 36 * size + margin &&
      p.y > q.y - margin - 12 && p.y < q.y + margin + 64 * size
    if (sky && (x < 130 || x > 1120 || y < 145 || y > 555 || Math.abs(x - 635) < 115)) continue
    if (!sky && x < 295 && y > 475 && y < 635) continue
    if (x < spawn.x && Math.abs(y - spawn.y) < 134) continue
    if (near(marker, 50 / view.scale) || near(gate, 103) ||
        pads.some((q) => near(q, 85)) || spots.some((spot) => near(spot.feet, 100)) ||
        road.some((q) => near(q, 45)) || rocks.some((q) => near(q, 18))) continue
    rocks.push({ ...p, size })
  }
  for (const p of rocks.sort((a, z) => a.y - z.y)) {
    b.glow(p.x, p.y - 28, 76 * p.size, sky ? '#69faff57' : '#ff9e375b')
    b.at(p.x, p.y, p.size, () => crystal(b, sky))
  }
  b.at(gate.x, gate.y, 1, () => arch(b, sky))
}

export function expeditionMotion(b: Brush, view: View, field: Field, t: number, deliveryAge: number) {
  const gate = view.project(field.gate)
  for (const s of [-1, 1])
    b.at(gate.x + 53 * s, gate.y - 49, 0.78, () => flame(b, t + 1 + s))
  if (field.theme === 'vault') {
    const cart = view.project(point(206 - 80 * Math.min(1, deliveryAge / 2), 554))
    b.at(cart.x, cart.y, 1, () => {
      b.oval(3, 4, 42, 10, shade)
      b.path('M-31 -27L-21 -39L-9 -36L-1 -44L23 -39L33 -25Z', '#ffce52', ink, 3)
      b.path('M-36 -30H36L29 -5H-29Z', '#764639', ink, 3)
      b.path('M-34 -29H34M-30 -19H30', null, '#d6934b', 4)
      for (const x of [-21, 21]) {
        b.oval(x, -4, 9, 9, '#545364', ink, 3)
        b.oval(x, -5, 3, 3, '#ffe086')
      }
      if (deliveryAge < 2) b.glow(0, -35, 55, '#ffe3739a')
    })
  }
  const r = random(1841)
  for (let i = 0; i < 38; i++) {
    const q = view.project(point(r(5, 1270), r(2, 720)))
    const y = q.y - ((t * 9 + i * 21) % 60)
    const light = 1 + Math.sin(t * 2 + i)
    b.glow(q.x, y, 2 + 5 * light, field.theme === 'vault' ? '#ff9b4290' : '#b5ffff85')
    b.oval(q.x, y, light, light, '#fff5bc')
  }
}
