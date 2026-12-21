import type { Effect, Enemy } from '../battle/game.ts'
import { unitHoverOffset } from '../battle/path.ts'
import type { View } from '../world.ts'
import { Brush, ink, shade, tau } from './brush.ts'

export function velsaraGround(b: Brush, e: Enemy, t: number) {
  const beat = Math.sin(t * 4.5 + e.id * 0.7)
  const s = 1 - beat * 0.08
  b.oval(1, 0, 44 * s, 12 * s, shade)
  // Arcane dusk rune ring anchored strictly on the road at (0, 0).
  b.oval(0, 0, 38, 12, '#4a216b2e', '#8f5be8aa', 2)
  b.oval(0, 0, 29, 9, null, '#54e6b899', 1.4)
  for (let i = 0; i < 6; i++) {
    const a = t * 0.65 + (i * tau) / 6
    b.oval(Math.cos(a) * 33, Math.sin(a) * 10, 2.5, 1.3, i % 2 ? '#c48aff' : '#6cf5d4')
  }
}

export function velsaraBody(b: Brush, e: Enemy, t: number, flip: boolean) {
  const hover = unitHoverOffset('boss_velsara')
  const beat = Math.sin(t * 4.5 + e.id * 0.7)
  const wingLift = beat * 11
  const bob = beat * 4.2
  const breathing = (e.breath ?? 0) > 5.7
  b.at(0, hover + bob, 1, () => {
    if (flip) b.c.scale(-1, 1)
    // Back spectral bone wing (left/rear silhouette)
    b.at(-6, -24, 1, () => {
      const tipY = -44 - wingLift
      b.path(
        `M0 0L-26 ${tipY}L-56 ${-20 - wingLift * 0.6}Q-40 -4 -30 4Q-18 -6 -8 8Z`,
        'rgba(66, 178, 168, 0.56)',
        '#3a2159',
        2.4,
      )
      b.path(
        `M-2 -2L-26 ${tipY}L-54 ${-19 - wingLift * 0.6}M-26 ${tipY}L-32 2M-26 ${tipY}L-14 4`,
        null,
        '#d9d1bc',
        2.6,
      )
      b.path(`M-2 -2L-26 ${tipY}L-54 ${-19 - wingLift * 0.6}`, null, ink, 1.4)
    })
    // Segmented skeletal dragon tail sweeping back
    b.path('M-16 -12Q-42 -4 -58 -16Q-46 -22 -34 -18L-18 -20Z', '#5a4e6b', ink, 2.6)
    for (let i = 0; i < 5; i++) {
      const tx = -20 - i * 8
      const ty = -14 + Math.sin(i * 0.9 + t * 3) * 2
      b.oval(tx, ty, 4.5 - i * 0.4, 3.2 - i * 0.25, '#e0d9c5', ink, 1.6)
    }
    b.path('M-56 -16L-66 -22L-61 -13L-66 -8Z', '#54e6b8', ink, 1.8)
    // Skeletal torso & glowing soul ribcage
    b.glow(2, -20, 26, '#54e6b878')
    b.path('M-22 -28Q-4 -42 20 -30L24 -12Q4 -2 -20 -10Z', '#342c44', ink, 3)
    b.oval(3, -19, 13, 9, '#54e6b8', '#2a5f60', 1.8)
    b.oval(5, -20, 7, 5, '#d6fff4')
    // Pale ivory ribs arching across glowing chest core
    for (const rx of [-11, -4, 3, 10]) {
      b.path(`M${rx} -31Q${rx + 4} -20 ${rx - 1} -9`, null, ink, 4.4)
      b.path(`M${rx} -31Q${rx + 4} -20 ${rx - 1} -9`, null, '#ebe4cf', 2.2)
    }
    // Dorsal bone spine ridge
    for (const [sx, sy] of [
      [-16, -32],
      [-8, -36],
      [0, -37],
      [8, -34],
    ] as const) {
      b.path(`M${sx - 3} ${sy + 3}L${sx} ${sy - 7}L${sx + 4} ${sy + 3}Z`, '#d8d0ba', ink, 1.8)
    }
    // Front swept spectral bone wing (right/foreground)
    b.at(4, -22, 1, () => {
      const tipY = -48 + wingLift * 0.85
      b.path(
        `M0 0L24 ${tipY}L58 ${-16 + wingLift * 0.5}Q41 -1 28 7Q16 -4 6 9Z`,
        'rgba(104, 72, 186, 0.62)',
        '#1f1530',
        2.6,
      )
      b.path(
        `M4 -2L24 ${tipY}L54 ${-15 + wingLift * 0.5}Q38 -7 26 -1Z`,
        'rgba(84, 230, 184, 0.34)',
      )
      b.path(
        `M0 0L24 ${tipY}L57 ${-16 + wingLift * 0.5}M24 ${tipY}L29 4M24 ${tipY}L11 5`,
        null,
        ink,
        5,
      )
      b.path(
        `M0 0L24 ${tipY}L57 ${-16 + wingLift * 0.5}M24 ${tipY}L29 4M24 ${tipY}L11 5`,
        null,
        '#ece6d4',
        2.4,
      )
    })
    // Hanging bone claws beneath ribcage
    for (const side of [-1, 1]) {
      b.path(`M${side * 10} -8L${side * 13} 2L${side * 8} 6M${side * 13} 2L${side * 17} 5`, null, ink, 4)
      b.path(`M${side * 10} -8L${side * 13} 2L${side * 8} 6M${side * 13} 2L${side * 17} 5`, null, '#ded6c1', 1.8)
    }
    // Curved neck & draconic horned skull with dusk crown
    b.path('M16 -26Q26 -38 30 -49L38 -44Q33 -30 22 -18Z', '#473c5c', ink, 2.8)
    b.path('M21 -44L14 -64L25 -53L30 -68L36 -53L48 -62L42 -45Z', '#c9bfe0', ink, 2.4)
    b.path('M24 -47L30 -65L35 -50Z', '#fff5d9')
    // Skull jaw & snout
    b.path('M24 -46L44 -52L60 -42L55 -35L42 -36L31 -34Z', '#ede7d5', ink, 2.8)
    b.path('M35 -36L54 -34L48 -28L33 -31Z', '#c9c1ad', ink, 2.2)
    b.path('M41 -36L43 -32M47 -35L49 -31M53 -35L54 -32', null, ink, 1.8)
    // Blazing spectral eye & dusk-flame breath wisp
    b.glow(43, -44, 12, '#69fff0b8')
    b.oval(43, -44, 3.6, 2.2, '#80fff2', ink, 1.2)
    b.glow(58, -36, breathing ? 22 : 11, breathing ? '#b572ffcc' : '#54e6b888')
    if (breathing) {
      b.path('M56 -37Q66 -43 70 -34Q64 -28 55 -33Z', '#b97aff', '#54e6b8', 1.8)
    }
    if (e.hit > 0) b.glow(6, -24, 38, '#fffbeccc')
  })
}

/** Semi-transparent dusk-purple mist ring + slow indicator on a tower under Velsara's breath. */
export function mistShell(b: Brush, t: number, reduced: boolean) {
  b.oval(0, -18, 41, 18, 'rgba(92, 46, 138, 0.28)', '#b87cff', 2.4)
  b.oval(0, -34, 34, 14, 'rgba(62, 166, 162, 0.18)', 'rgba(184, 124, 255, 0.78)', 2)
  if (!reduced) {
    for (let i = 0; i < 4; i++) {
      const a = t * 2.2 + (i * tau) / 4
      const x = Math.cos(a) * 34
      const y = -26 + Math.sin(a) * 14
      b.glow(x, y, 10, '#a66bff88')
      b.oval(x, y, 3.5, 2.2, '#7ef5e2cc')
    }
  }
  // Compact downward slow chevron badge above tower top
  b.at(0, -82, 1, () => {
    b.oval(0, 0, 10, 10, '#3a1f59', ink, 2)
    b.path('M-4 -3L0 2L4 -3M-4 2L0 6L4 2', null, '#dfb3ff', 2.1)
  })
}

export function mistBreath(b: Brush, e: Effect, view: View, f: number, unitSize: number) {
  if (!e.from) return
  const from = view.project(e.from)
  const to = view.project(e.pos)
  const fromY = from.y + (e.fromHover ?? unitHoverOffset('boss_velsara')) * unitSize - 26 * unitSize
  const dx = from.x - to.x
  const dy = fromY - to.y
  const len = Math.max(1, Math.hypot(dx, dy))
  const nx = -dy / len
  const ny = dx / len
  const spread = 16 + f * 24
  const cone = new Path2D()
  cone.moveTo(dx, dy)
  cone.lineTo(nx * spread, ny * spread - 18)
  cone.lineTo(-nx * spread, -ny * spread - 18)
  cone.closePath()
  b.path(cone, 'rgba(130, 74, 204, 0.34)', 'rgba(104, 232, 206, 0.65)', 2.4)
  b.glow(0, -20, 34 * (0.5 + 0.5 * f), '#8d4ce099')
}

export function escortWave(b: Brush, radius: number, f: number) {
  const r = 18 + (radius || 96) * Math.sqrt(f)
  b.oval(0, -18, r, r * 0.62, 'rgba(155, 86, 235, 0.2)', '#ffe178', 3.5 * (1 - f * 0.5))
  b.oval(0, -18, r * 0.78, r * 0.48, null, '#c27dff', 2.4)
}
