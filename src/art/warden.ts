import type { Warden, Targeting } from '../battle/hero.ts'
import { powers, selfCentered } from '../battle/hero.ts'
import { borrik, elara } from './heroes.ts'
import { type Point, type View } from '../world.ts'
import { Brush, ink, shade } from './brush.ts'
import type { Battle, Effect } from '../battle/game.ts'

export function swordMark(b: Brush, y: number) {
  b.path('M-6 ' + y + 'l9 -11 4 -1 -1 5 -10 9Z', '#fff3a3', ink, 1.6)
  b.path('M-7 ' + (y - 6) + 'l8 8', null, '#ffb516', 3)
}
export function warden(b: Brush, h: Warden, t: number, flip: boolean, selected: boolean, portrait = false) {
  b.oval(1, 1, 19, 7, shade)
  if (!portrait) {
    b.oval(0, 0, 22, 10, '#ffca4340', '#ffdc53', 2.3)
    b.oval(0, 0, 18, 7, null, '#fff595b9', 2)
  }
  if (selected)
    for (let i = 0; i < 4; i++) {
      const a = t * 2 + (i * Math.PI) / 2
      b.oval(Math.cos(a) * 24, Math.sin(a) * 11, 4, 3, '#ffed8b', ink, 1.2)
    }
  if (h.hp <= 0) {
    b.path('M-8 1V-21Q0 -29 8 -21V1Z', '#bab7a0', ink, 2)
    swordMark(b, -7)
    return
  }
  b.at(0, h.moving ? Math.sin(t * 15) * 1.8 : 0, 1, () => {
    if (flip) b.c.scale(-1, 1)
    if (h.id === 'hero_elara') return elara(b, t, h.swing)
    if (h.id === 'hero_borrik') return borrik(b, h.swing)
    b.path('M-11 -25L-21 -4L-11 -7L-12 1L10 -6L7 -24Z', '#246141', ink, 2.4)
    b.path('M-9 -24L-17 -7L-9 -11L2 -23Z', '#72bd52')
    for (const x of [-6, 5]) b.oval(x, -4, 5, 5, '#935433', ink, 2.1)
    b.path('M-12 -22L-9 -8L0 -4L10 -9L13 -23Z', '#bccbd0', ink, 2.7)
    b.path('M-8 -18L2 -12L10 -19L6 -10L1 -7L-6 -10Z', '#396b53')
    b.path('M-14 -35Q-9 -51 6 -43Q18 -44 14 -22L8 -25L-13 -19Z', '#86391b', ink, 2.6)
    b.oval(1, -29, 11, 9, '#ffce9e', ink, 2.2)
    b.path('M-14 -25Q-18 -43 0 -45Q16 -46 15 -30L9 -36L1 -32L2 -37L-7 -30L-9 -22Z', '#9e4726', ink, 2.5)
    b.path('M-10 -35Q-6 -45 6 -42L-3 -39Z', '#ffac53')
    b.path('M-4 -30L1 -29M6 -29L10 -31', null, ink, 3)
    b.path('M-10 -23L1 -19L12 -23L9 -17L0 -15L-10 -18Z', '#55bd65', ink, 1.8)
    b.oval(1, -18, 3, 3, '#ffd54b', ink, 1.4)
    const firing = h.ranged && h.swing > 0
    b.at(
      firing ? 14 : -13,
      -19,
      1,
      () => {
        b.path('M0 -18Q15 -2 0 15Z', null, ink, 4)
        b.path('M0 -18Q15 -2 0 15', null, '#f0bf6d', 2)
      },
      firing ? 0 : -0.4,
    )
    if (!firing)
      b.at(
        11,
        -12,
        1,
        () => {
          b.path('M-3 2V-17L0 -23L4 -18L3 3Z', '#d6edff', ink, 2)
          b.path('M-6 0H7', null, '#ffdd5b', 3)
        },
        0.34 + h.swing * 5,
      )
    b.oval(10, -12, 4, 4, '#724230', ink, 1.7)
  })
  if (portrait) return
  if (h.shield) {
    b.path('M0 -51L31 -36V-3L0 13L-31 -3V-36Z', '#ff8f233e', '#ff9726', 4)
    b.path('M0 -48L28 -34V-5L0 10L-28 -5V-34Z', null, '#fff6a2', 2)
  }
  b.path('M-6 -55L-8 -62L-3 -59L0 -65L3 -59L8 -62L6 -55Z', '#ffcf36', ink, 1.5)
  b.path('M-16 -50H16', null, ink, 6)
  b.path('M-15 -50H' + (-15 + (30 * h.hp) / h.maxHp), null, '#68ec7e', 3)
  if (h.buff) swordMark(b, -67)
}

export function groundEffects(
  b: Brush,
  view: View,
  game: Battle,
  aim: Targeting | null,
  cursor: Point | null,
  t: number,
) {
  for (const pool of game.lava) {
    const p = view.project(pool.pos)
    b.at(p.x, p.y, 1, () => {
      b.c.globalAlpha = Math.min(0.87, pool.remaining)
      b.oval(0, 0, 68, 53, '#923625', '#422318', 3)
      for (let i = 0; i < 8; i++) {
        b.c.rotate(Math.PI / 4)
        b.path('M0 0L29 8L25 -8L49 4', null, '#ff9e22', 3 + Math.sin(t * 6 + i))
      }
    })
  }
  if (!aim || !cursor) return
  const h = view.project(game.hero.pos)
  const center = view.project(selfCentered(aim) ? game.hero.pos : cursor)
  const size = aim === 'rally' ? 24 : aim === 'move' ? game.hero.spec.range : powers[aim].radius
  const color = aim === 'rain' || aim === 'slash' || aim === 'quake' ? '#ff6627' : '#88eaff'
  if (aim === 'slash') {
    const angle = Math.atan2(center.y - h.y, center.x - h.x)
    const arc = new Path2D()
    arc.moveTo(h.x, h.y)
    arc.arc(h.x, h.y, size, angle - Math.PI / 3, angle + Math.PI / 3)
    arc.closePath()
    b.path(arc, '#ff702853', '#ffe884', 3)
  } else b.oval(center.x, center.y, size, size, color + '38', color, 3)
  b.at(center.x, center.y, 1, () => {
    b.oval(0, 0, 15, 15, null, ink, 4)
    b.oval(0, 0, 15, 15, null, '#ffec93', 2)
    b.path('M0 -23V-8M0 8V23M-23 0H-8M8 0H23', null, '#ffe77a', 4)
  })
}
export function specialEffect(b: Brush, e: Effect, view: View, f: number, unitSize = 1) {
  if (e.from) {
    const a = view.project(e.from),
      p = view.project(e.pos)
    const targetHover = (e.hover ?? 0) * unitSize
    const originY = e.fromHover !== undefined ? a.y + e.fromHover * unitSize - 16 * unitSize : a.y - 34
    const dx = a.x - p.x,
      dy = originY - (p.y + targetHover)
    const beam = e.kind === 'beam'
    const line = new Path2D()
    line.moveTo(dx, dy)
    for (let i = 1; i <= 6; i++)
      line.lineTo(dx * (1 - i / 6) + (beam || i === 6 ? 0 : i % 2 ? 9 : -9), dy * (1 - i / 6) - i * 2)
    b.path(line, null, beam ? '#b66eff' : '#47c7ff', 7)
    b.path(line, null, '#f4ffff', 2.7)
  } else if (e.kind === 'starfall') {
    b.oval(0, 0, e.value, e.value * 0.72, '#6e2cb18a', '#ffcc68', 4)
    b.path('M0 -73L87 36H-87ZM0 73L87 -36H-87Z', null, '#fff0a3', 3)
    for (const x of [-48, 0, 48]) {
      const y = x ? -12 : 25
      const reach = (1 - f) * (x ? 200 : 310)
      b.glow(x, y, 45, '#a659ff')
      b.path(`M${x} ${y}v-${reach}`, null, '#9a67ff99', 22)
      b.path(`M${x} ${y}v-${reach}`, null, '#fffce6', 6)
      b.oval(x, y, 18, 6, '#ffe292')
    }
  } else if (e.kind === 'quake') {
    for (let i = 0; i < 6; i++) {
      b.c.rotate(Math.PI / 3)
      b.at(0, 0, Math.min(1, 0.35 + f * 3), () => {
        const crack = 'M18 0L51 -9L65 5L86 -4L115 0M65 5L80 20'
        b.path(crack, null, '#3e211c', 9)
        b.path(crack, null, '#ff8724', 4)
        b.path(crack, null, '#ffe388', 1.5)
      })
    }
  } else if (e.kind === 'roots' || e.kind === 'bulwark') {
    const radius = e.value * (0.3 + f * 0.7)
    b.oval(0, 0, radius, radius * 0.7, null, e.kind === 'roots' ? '#8bffff' : '#ffb526', 4)
  } else if (e.kind === 'slash') {
    const angle = e.value - (view.portrait ? Math.PI / 2 : 0)
    const arc = new Path2D()
    arc.arc(0, 0, 55 + f * 62, angle - Math.PI / 3, angle + Math.PI / 3)
    b.path(arc, null, '#ff511f', 16 * (1 - f) + 1)
    b.path(arc, null, '#fff694', 6 * (1 - f) + 1)
  } else {
    const color =
      e.kind === 'vine'
        ? '#96ff58'
        : e.kind === 'warp'
          ? '#9cf6ff'
          : e.kind === 'spin'
            ? '#ff6643'
            : '#ffe171'
    const radius = e.kind === 'horn' ? e.value : e.kind === 'spin' ? 52 : 35
    b.oval(0, 0, 8 + radius * f, 4 + radius * f * 0.75, null, color, 4)
    b.oval(0, 0, 5 + radius * f * 0.8, 2 + radius * f * 0.6, null, '#fff6b4', 2)
    if (e.kind === 'level') swordMark(b, -58 - f * 28)
  }
}
