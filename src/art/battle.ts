import { gate, sites, type View, type Point } from '../world.ts'
import type { Battle, Effect, Shot } from '../battle/game.ts'
import { towers, type TowerKind } from '../battle/roster.ts'
import { onRoad, routeLength } from '../battle/path.ts'
import { Brush, ink, type Context } from './brush.ts'
import { sign } from './bastion.ts'
import { drawTower } from './towers.ts'
import { drawGuard, drawEnemy } from './units.ts'

function projectile(b: Brush, view: View, s: Shot) {
  const a = view.project(s.from)
  const end = view.project(s.to)
  const p = s.age / s.duration
  const arc = s.kind === 'mortar' ? 84 : 12
  const dx = end.x - a.x
  const dy = end.y - a.y + 32
  const x = a.x + dx * p
  const y = a.y - 46 + dy * p - arc * 4 * p * (1 - p)
  if (s.kind === 'bow') {
    b.at(
      x,
      y,
      1,
      () => {
        b.path('M-9 0H8M-11 -3L-6 0 -11 3', null, ink, 3)
        b.path('M-8 0H7', null, '#f8de85', 1.6)
        b.path('M5 -4L13 0 5 4Z', '#f0fff3', ink, 1.4)
      },
      Math.atan2(dy - arc * 4 * (1 - 2 * p), dx),
    )
  } else if (s.kind === 'mortar') {
    b.oval(x, y, 6, 6, '#48454e', ink, 2)
    b.oval(x - 2, y - 2, 2, 2, '#dfd5ce')
    b.glow(x - 5, y - 5, 10, '#ff680cda')
  } else {
    b.glow(x, y, 20, '#9740ff')
    b.oval(x, y, 6, 6, '#79eeff', '#5a1cb7', 2)
    b.oval(x, y, 3, 3, '#f9f8ff')
  }
}

function effect(b: Brush, e: Effect, scale: number) {
  const f = e.age / 0.65
  b.c.globalAlpha = 1 - f * f
  if (e.kind === 'gold' || e.kind === 'leak') {
    const text = e.kind === 'gold' ? '+' + e.value : '−' + e.value
    b.c.font = 'bold ' + Math.max(17, 12 / scale) + 'px system-ui'
    b.c.lineWidth = 4
    b.c.strokeStyle = ink
    b.c.fillStyle = e.kind === 'gold' ? '#FFE787' : '#ff6953'
    b.c.textAlign = 'center'
    b.c.strokeText(text, 0, -28 - f * 28)
    b.c.fillText(text, 0, -28 - f * 28)
  } else if (e.kind === 'heal') {
    b.glow(0, -20, 34, '#55ffb990')
    b.c.translate(0, -f * 40)
    b.path('M-5 -16H5M0 -21V-11', null, ink, 6)
    b.path('M-5 -16H5M0 -21V-11', null, '#62f988', 3.5)
  } else if (e.kind === 'burst') {
    b.glow(0, -7, 66, '#ff7a16eb')
    b.oval(0, 0, 64 * Math.sqrt(f), 40 * Math.sqrt(f), '#ff9c1f39', '#ffdf58', 3)
    for (let i = 0; i < 9; i++)
      b.oval(
        Math.cos(i * 4) * f * 49,
        -Math.sin(i * 4) * f * 36 - 14,
        14 * (1 - f),
        10 * (1 - f),
        i % 2 ? '#ff832c' : '#ffe688',
      )
  } else {
    for (let i = 0; i < 9; i++)
      b.oval(
        Math.cos(i * 4) * f * 40,
        -Math.sin(i * 4) * f * 16 - 34 * f * (1 - f),
        7 * (1 - f),
        5 * (1 - f),
        '#ffe7b2ac',
      )
  }
}

function range(b: Brush, center: Point, radius: number) {
  b.c.save()
  b.c.setLineDash([6, 4])
  b.oval(center.x, center.y, radius, radius, 'rgba(100,215,255,.16)', '#8EEBFF', 2.6)
  b.c.restore()
}

export function combat(
  c: Context,
  view: View,
  game: Battle,
  t: number,
  selected: number,
  hover: number,
  preview: TowerKind | null,
  reduced: boolean,
) {
  const b = new Brush(c)
  if (game.enemies.some((enemy) => enemy.progress >= routeLength * 0.85)) {
    const p = view.project(gate)
    b.at(p.x, p.y, 0.89, () => {
      b.c.globalAlpha = 0.74 + Math.sin(t * 6) * 0.23
      b.path('M-41 0V-38Q-40 -68 0 -77Q40 -68 41 -38V0', null, '#ff4435', 5)
    })
  }
  const entities: { pos: Point; size: number; draw: () => void }[] = []
  const unitSize = Math.max(1, Math.min(1.44, 0.73 / view.scale))
  const current = sites[selected]
  if (current) {
    const tower = game.built.get(current.id)
    const kind = tower?.kind ?? preview
    const p = view.project(current)
    if (kind) range(b, p, towers[kind].range)
    if (tower?.kind === 'camp') {
      const flag = view.project(tower.rally)
      c.save()
      c.setLineDash([5, 4])
      b.path(`M${p.x} ${p.y} Q${p.x} ${flag.y - 25} ${flag.x} ${flag.y}`, null, '#ddffff', 2)
      c.restore()
      b.at(flag.x, flag.y, 0.72, () => {
        b.path('M0 0V-58', null, ink, 5)
        b.path('M0 0V-58', null, '#e5af47', 2.5)
        b.path('M0 -58L32 -49 0 -37Z', '#4786ee', ink, 2)
      })
    }
  }
  sites.forEach((site, i) => {
    const pos = view.project(site)
    const lit = i === selected || i === hover
    if (lit) {
      c.save()
      c.setLineDash([6, 4])
      b.oval(pos.x, pos.y, 42, 24, '#ffe99024', '#FFE680', 3.4)
      c.restore()
    }
    const tower = game.built.get(site.id)
    if (tower) {
      const flip = tower.target !== null && view.project(tower.target.pos).x < pos.x
      entities.push({ pos, size: 1, draw: () => drawTower(b, tower, t, reduced, flip) })
      for (const g of tower.guards) {
        if (g.hp > 0)
          entities.push({ pos: view.project(g.pos), size: unitSize, draw: () => drawGuard(b, g, t) })
      }
    } else b.at(pos.x, pos.y, 1, () => sign(b, lit))
  })
  for (const enemy of game.enemies) {
    const pos = view.project(enemy.pos)
    const ahead = view.project(onRoad(enemy.progress + 5, enemy.lane))
    entities.push({ pos, size: unitSize, draw: () => drawEnemy(b, enemy, t, ahead.x < pos.x) })
  }
  entities.sort((a, b) => a.pos.y - b.pos.y)
  for (const obj of entities) b.at(obj.pos.x, obj.pos.y, obj.size, obj.draw)
  for (const s of game.shots) projectile(b, view, s)
  for (const e of game.effects) {
    if (reduced && e.kind === 'build') continue
    const p = view.project(e.pos)
    b.at(p.x, p.y, 1, () => effect(b, e, view.scale))
  }
}
