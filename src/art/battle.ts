import { shell, frostRing, boulder } from './skarg.ts'
import { point, spawn, type View, type Point } from '../world.ts'
import { approachLength, approachSeconds, entryX } from '../battle/path.ts'
import type { Battle, Effect, Shot } from '../battle/game.ts'
import type { Form } from '../battle/growth.ts'
import type { Targeting } from '../battle/hero.ts'
import { groundEffects, specialEffect, swordMark, warden } from './warden.ts'
import { Brush, ink, type Context } from './brush.ts'
import { sign } from './bastion.ts'
import { drawTower } from './towers.ts'
import { drawGuard, drawEnemy } from './units.ts'

export const unitScale = (view: View) => Math.max(1, Math.min(1.44, 0.73 / view.scale))

// Only the extended road changes length on rotation. Keep the combat line
// just inside the canvas and the original waypoint, bridge and pads fixed.
// Use the same mapping for projectiles, effects and inverse spell aiming.
function entrance(view: View) {
  const edge = view.world(point(0, view.height)).x
  const line = edge + Math.min(16 / view.scale, (spawn.x - edge) / 2)
  return { edge, line }
}

export function combatView(view: View): View {
  const { edge, line } = entrance(view)
  const outside = (line - edge) / entryX
  const inside = (spawn.x - line) / (spawn.x - entryX)
  const project = (p: Point) => p.x >= spawn.x ? p : point(
    p.x < entryX ? edge + p.x * outside : line + (p.x - entryX) * inside, p.y,
  )
  return {
    ...view,
    project: (p) => view.project(project(p)),
    screen: (p) => view.screen(project(p)),
    world(p) {
      const q = view.world(p)
      if (q.x >= spawn.x) return q
      return point(q.x < line ? (q.x - edge) / outside : entryX + (q.x - line) / inside, q.y)
    },
  }
}

export function aimView(view: View, aim: Targeting | null) {
  return aim === 'rain' || aim === 'slash' ? combatView(view) : view
}

// Reserve the upright boss, weapon, shadow and HP bar plus 80 CSS pixels
// even at the slowest first paint (100 ms at 3x).
export function approachPosition(view: View, pos: Point, remaining: number) {
  const { line, edge } = entrance(view)
  const distance = line - edge + 120 * unitScale(view) + 81 / view.scale
  const firstFrame = 1 - 0.3 / approachSeconds
  const extra = Math.max(0, distance / firstFrame ** 2 - approachLength)
  return view.project(point(line + pos.x - entryX - extra * (remaining / approachSeconds) ** 2, pos.y))
}

function projectile(b: Brush, view: View, s: Shot) {
  if (s.age < 0) return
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
        b.path('M-8 0H7', null, s.form.branch === 'a' ? '#69ff98' : '#f8de85', 1.6)
        b.path('M5 -4L13 0 5 4Z', '#f0fff3', ink, 1.4)
      },
      Math.atan2(dy - arc * 4 * (1 - 2 * p), dx),
    )
  } else if (s.kind === 'mortar') {
    const lava = s.form.branch === 'a'
    if (lava) b.glow(x, y, 24, '#ff7f2cff')
    b.oval(x, y, 6, 6, lava ? '#ed491b' : s.form.level === 3 ? '#dc843b' : '#48454e', ink, 2)
    if (s.form.level > 1) b.path('M' + (x - 5) + ' ' + (y - 3) + 'l9 6', null, '#ffd883', 2)
    b.oval(x - 2, y - 2, 2, 2, '#dfd5ce')
    b.glow(x - 5, y - 5, 10, '#ff680cda')
  } else {
    b.glow(x, y, 20, s.form.branch === 'b' ? '#68ff87' : '#9740ff')
    b.oval(x, y, 6, 6, s.form.branch === 'b' ? '#94ff6e' : '#79eeff', '#5a1cb7', 2)
    if (s.form.level >= 3) b.oval(x, y, 10, 4, null, s.form.branch === 'b' ? '#5fff81' : '#e5b0ff', 2, p * 6)
    b.oval(x, y, 3, 3, '#f9f8ff')
  }
}

function effect(b: Brush, e: Effect, scale: number, view: View) {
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
  } else if (e.kind === 'frost' || e.kind === 'thaw') {
    frostRing(b, e.value || 55, f)
  } else if (e.kind === 'heal') {
    b.glow(0, -20, 34, '#55ffb990')
    b.c.translate(0, -f * 40)
    b.path('M-5 -16H5M0 -21V-11', null, ink, 6)
    b.path('M-5 -16H5M0 -21V-11', null, '#62f988', 3.5)
  } else if (e.kind === 'burst') {
    const reach = e.value || 62
    b.glow(0, -7, reach, '#ff7a16eb')
    b.oval(0, 0, reach * Math.sqrt(f), reach * 0.66 * Math.sqrt(f), '#ff9c1f39', '#ffdf58', 3)
    for (let i = 0; i < 9; i++)
      b.oval(
        Math.cos(i * 4) * f * 49,
        -Math.sin(i * 4) * f * 36 - 14,
        14 * (1 - f),
        10 * (1 - f),
        i % 2 ? '#ff832c' : '#ffe688',
      )
  } else if (e.kind !== 'hit' && e.kind !== 'build') specialEffect(b, e, view, f)
  else {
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
  canvas: View,
  game: Battle,
  t: number,
  selected: number,
  hover: number,
  preview: Form | null,
  reduced: boolean,
  aim: Targeting | null,
  cursor: Point | null,
) {
  const b = new Brush(c)
  const view = combatView(canvas)
  const { onRoad, routeLength, gate, sites } = game.field
  if (game.enemies.some((enemy) => enemy.progress >= routeLength * 0.85)) {
    const p = view.project(gate)
    b.at(p.x, p.y, 0.89, () => {
      b.c.globalAlpha = 0.74 + Math.sin(t * 6) * 0.23
      b.path('M-41 0V-38Q-40 -68 0 -77Q40 -68 41 -38V0', null, '#ff4435', 5)
    })
  }
  const entities: { pos: Point; size: number; draw: () => void }[] = []
  const unitSize = unitScale(view)
  const target = cursor && aim !== 'rain' && aim !== 'slash' ? view.world(canvas.screen(cursor)) : cursor
  groundEffects(b, view, game, aim, target, t)
  const current = sites[selected]
  if (current) {
    const tower = game.built.get(current.id)
    const kind = preview ?? tower?.form
    const p = view.project(current)
    if (kind) range(b, p, kind.range)
    if (tower?.kind === 'camp') {
      const flag = view.project(tower.rally)
      c.save()
      c.setLineDash([5, 4])
      b.path(`M${p.x} ${p.y} Q${p.x} ${flag.y - 25} ${flag.x} ${flag.y}`, null, '#ddffff', 2)
      c.restore()
      b.at(flag.x, flag.y, 0.72, () => {
        b.path('M0 0V-58', null, ink, 5)
        b.path('M0 0V-58', null, '#e5af47', 2.5)
        b.path(
          'M0 -58L32 -49 0 -37Z',
          tower.form.branch === 'a' ? '#ffc84e' : tower.form.branch === 'b' ? '#ff5654' : '#4786ee',
          ink,
          2,
        )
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
      entities.push({
        pos,
        size: 1,
        draw: () => {
          drawTower(b, tower, t, reduced, flip)
          if (tower.frozen) shell(b)
          if (tower.buff) swordMark(b, -77)
        },
      })
      for (const g of tower.guards) {
        if (g.hp > 0)
          entities.push({
            pos: view.project(g.pos),
            size: unitSize,
            draw: () => drawGuard(b, g, t, tower.form),
          })
      }
    } else b.at(pos.x, pos.y, 1, () => sign(b, lit))
  })
  const hero = game.hero
  const pos = view.project(hero.pos)
  for (const squad of game.aid)
    for (const g of squad.guards)
      if (g.hp > 0)
        entities.push({ pos: view.project(g.pos), size: unitSize, draw: () => drawGuard(b, g, t) })
  for (const { enemy, remaining } of game.approaching) {
    const pos = approachPosition(canvas, enemy.pos, remaining)
    entities.push({ pos, size: unitSize, draw: () => drawEnemy(b, enemy, t, false) })
  }
  for (const enemy of game.enemies) {
    const pos = view.project(enemy.pos)
    const ahead = view.project(onRoad(enemy.progress + 5, enemy.lane))
    entities.push({ pos, size: unitSize, draw: () => drawEnemy(b, enemy, t, ahead.x < pos.x) })
  }
  entities.sort((a, b) => a.pos.y - b.pos.y)
  for (const obj of entities) b.at(obj.pos.x, obj.pos.y, obj.size, obj.draw)
  // Keep the hero visible even while a squad surrounds the rally point.
  b.at(pos.x, pos.y, unitSize, () => warden(b, hero, t, view.project(hero.look).x < pos.x, aim === 'move'))
  for (const m of game.meteors) {
    const p = view.project(m.pos)
    b.oval(p.x, p.y, 28, 14, '#ff522548', '#ff9425', 2)
    if (m.remaining < 0.52)
      b.at(p.x - m.remaining * 132, p.y - m.remaining * 572, 1, () => {
        b.path('M-9 2L-25 -67L12 -3Z', '#ffb638', '#ee4c21', 3)
        b.glow(0, 0, 28, '#ff611cee')
        b.oval(0, 0, 10, 12, '#943021', '#ffdd62', 3)
      })
  }
  if (hero.ranged && hero.swing > 0) {
    const goal = view.project(hero.look)
    const f = 1 - hero.swing / 0.26
    b.at(
      pos.x + (goal.x - pos.x) * f,
      pos.y - 22 + (goal.y - pos.y + 10) * f,
      1,
      () => b.path('M-11 0H7L3 3M7 0L3 -3', null, '#ffdd6b', 3),
      Math.atan2(goal.y - pos.y, goal.x - pos.x),
    )
  }
  if (!reduced) boulder(b, game, view)
  for (const s of game.shots) projectile(b, view, s)
  for (const e of game.effects) {
    if (reduced && e.kind === 'build') continue
    const p = view.project(e.pos)
    b.at(p.x, p.y, 1, () => effect(b, e, view.scale, view))
  }
}
