import type { Enemy } from '../battle/game.ts'
import { ashRadius, warningSeconds, type Ashfall } from '../battle/obsidian.ts'
import { foes } from '../battle/roster.ts'
import { Brush, ink, shade, tau } from './brush.ts'

const magma = '#ff6121'
const core = '#ffdd66'
const obsidian = '#443c48'
const iron = '#817986'

export function beetle(b: Brush, e: Enemy, t: number, reduced: boolean) {
  const danger = e.hp < (e.maxHp ?? foes.beetle.hp) * 0.35
  const heat = danger ? (reduced ? 0.7 : 0.5 + 0.5 * Math.sin(t * 22)) : 0
  for (const side of [-1, 1])
    for (let i = 0; i < 3; i++) {
      const step = reduced ? 0 : Math.sin(e.progress * 0.34 + i * 3) * side
      const spread = (i - 1) * 3 + side * 2
      b.at(-2 + (i - 1) * 7 + step * 1.8, side * 2 - 3, 1, () => {
        b.path(`M0 -6L${spread} -4L${spread + step} 2`, null, ink, 3.6)
        b.path(`M0 -6L${spread} -4L${spread + step} 0`, null, '#b56840', 1.4)
      })
    }
  b.at(-2, -11, 1 + heat * 0.08, () => {
    b.oval(0, 0, 11, 9, b.gradient(-9, 17, iron, obsidian, '#292434'), ink, 2.4)
    b.path('M-9 -3Q-6 -9 1 -7L-4 -4Z', '#c2b4a0')
    const fissure = 'M-10 2L-5 1L-1 -3L2 1L6 -2L9 -2M-1 -3L-1 -8M2 1L1 7'
    b.path(fissure, null, magma, 3.4)
    b.path(fissure, null, core, 1.3)
    if (danger) {
      b.glow(0, 0, 19, '#ff5427af')
      b.c.globalAlpha = 0.17 + heat * 0.56
      b.oval(0, 0, 10, 8, '#fffbd7')
    }
  })
  b.path('M5 -11L11 -13L14 -7L10 -4L5 -5Z', obsidian, ink, 2.3)
  b.path('M9 -9L12 -10', null, '#ff572d', 2.4)
  b.path('M11 -5L15 -3L16 -6', null, ink, 2)
}

export function shard(b: Brush, stride: number) {
  for (const side of [-1, 1])
    b.oval(side * 6 + stride * 2, -2, 4, 3, '#625968', ink, 2.2)
  b.path('M-12 -9L-8 -21L-3 -17L4 -25L11 -14L9 -6L1 -3L-8 -5Z', obsidian, ink, 2.3)
  b.path('M-10 -10L-7 -18L-3 -15L4 -23L1 -14Z', iron)
  b.path('M-4 -5L0 -10L-2 -13L4 -18', null, magma, 2)
  b.path('M1 -11L9 -14L7 -9L2 -8Z', ink)
  b.path('M3 -11L7 -12', null, core, 1.6)
}

export function golem(b: Brush, stride: number) {
  for (const side of [-1, 1])
    b.at(side * 9 + side * stride * 3, -2, 1, () => {
      b.path('M-7 1L-5 -18L5 -17L9 -4L7 2Z', obsidian, ink, 2.5)
      b.path('M-5 -5L0 -9L6 -7', null, magma, 2)
    })
  b.path('M-18 -34L-13 -45L10 -47L20 -36L12 -16L-3 -11L-14 -19Z', '#302939', ink, 2.5)
  b.path('M-15 -34L3 -28L16 -36L10 -20L-1 -16L-10 -21Z', obsidian)
  b.path('M-15 -36L1 -29L15 -35M1 -29L-2 -24L3 -18', null, magma, 4)
  b.glow(1, -29, 14, '#ff7436b0')
  b.path('M-3 -30L1 -34L5 -30L1 -24Z', core)
  for (const side of [-1, 1])
    b.at(side * 18, -33 + side * stride * 3, 1, () => {
      b.path('M-5 0L-4 18L5 20L6 -2Z', magma, ink, 2.4)
      b.path('M-8 -5L-5 -13L5 -14L10 -6L7 2L-4 5Z', obsidian, ink, 2.5)
      b.path('M-7 -5L-4 -12L5 -13L1 -7Z', '#918b93')
      b.path('M-8 11L0 7L9 10L11 22L5 28L-6 26L-10 19Z', '#342e3b', ink, 2.5)
      b.path('M-8 12L0 9L8 11L3 16L-7 18Z', '#6a6270')
      b.path('M-6 21L-5 25M-1 20L0 26M5 19L6 24', null, ink, 1.5)
      b.path('M-5 7L3 5', null, core, 1.7)
    })
  b.path('M-9 -41L-7 -51L4 -55L12 -50L11 -39L6 -34L-5 -35Z', obsidian, ink, 2.5)
  b.path('M-7 -44L-5 -50L4 -53L10 -49L2 -47Z', '#8a92a0')
  b.path('M-5 -45L4 -42L12 -45L9 -39L-3 -39Z', ink)
  b.path('M-3 -43L2 -41M7 -41L10 -43', null, '#ff6026', 2.2)
}

function hammer(b: Brush) {
  b.path('M0 13V-41', null, ink, 9)
  b.path('M0 12V-41', null, '#a46138', 4)
  b.path('M-17 -53L-10 -56L10 -54L17 -51V-29L9 -24L-15 -26L-19 -30Z', obsidian, ink, 3)
  b.path('M-16 -52L-10 -54L10 -52L5 -47L-16 -46Z', iron)
  b.path('M9 -51L15 -48V-31L9 -28Z', magma)
  b.path('M-13 -49V-29M5 -49V-28', null, '#cf8643', 3)
  b.glow(-4, -39, 17, '#ff532bc0')
  b.path('M-9 -39L-4 -47L1 -39L-4 -31Z', core, magma, 2.4)
  b.path('M-6 -3L0 -9L6 -4L6 5L-3 7L-7 4Z', '#63596b', ink, 2.8)
}

export function valkornBody(b: Brush, e: Enemy, t: number, flip: boolean, reduced: boolean) {
  const stride = reduced ? 0 : Math.sin(e.progress * 0.087)
  const cast = !reduced && (e.ash ?? 0) > 7.4
  b.oval(0, 0, 38, 12, shade)
  b.oval(0, 0, 43, 15, '#a3252940', '#912632', 2.8)
  for (let i = 0; i < 10; i++) {
    const a = (i * tau) / 10 + t * 0.5
    b.at(41 * Math.cos(a), 14 * Math.sin(a), 1, () => b.path('M-3 0L0 -4L3 0L0 3Z', magma), a)
  }
  b.at(0, -Math.abs(stride) * 2, 1, () => {
    if (flip) b.c.scale(-1, 1)
    b.path('M-22 -56Q-51 -47 -57 -17L-47 -22L-55 -7L-28 -13L-36 -5L30 -11L17 -55Z', '#352734', ink, 3)
    b.path('M-19 -49Q-42 -41 -45 -22L-34 -29L-41 -15L-17 -19Z', '#783438')
    for (let i = 0; i < 8; i++) {
      const p = (t * 0.65 + i * 0.37) % 1
      const x = -42 - p * 11 + Math.sin(i + p * 5) * 6
      b.oval(x, -24 - p * 51, 11 - p * 8, 14 - p * 11, '#322936a0')
      b.oval(x - 4, -20 - p * 58, 1.3, 2.4, i % 2 ? core : magma)
    }
    for (const side of [-1, 1])
      b.at(side * 13 + side * stride * 4, -2, 1, () => {
        b.path('M-9 1L-9 -25H7L9 -9L14 -5V2Z', obsidian, ink, 3)
        b.path('M-7 -19L0 -23L7 -20L1 -12Z', iron)
        b.path('M-5 -8L7 -10', null, magma, 2)
      })
    b.path('M-25 -52L-4 -66L24 -54L16 -34L22 -17L0 -12L-21 -19L-16 -34Z', '#302d3c', ink, 3)
    b.path('M-18 -51L1 -42L19 -51L13 -37L1 -29L-13 -37Z', '#5c5463', ink, 2)
    b.path('M-14 -31L1 -25L15 -32L14 -25L1 -19L-15 -25Z', '#bb7744', ink, 2)
    b.path('M-12 -47L1 -38L14 -47M1 -38V-29', null, magma, 3)
    b.glow(1, -38, 15, '#ff4428b0')
    b.path('M-4 -39L1 -46L6 -39L1 -32Z', core, magma, 2)
    for (const side of [-1, 1])
      b.at(side * 25, -49, 1, () => {
        b.path('M-10 3L-8 24L2 30L10 20L8 1Z', obsidian, ink, 3)
        b.path('M-8 13L7 10M-7 20L8 17', null, '#c98045', 2.5)
        b.path('M-15 1L-12 -11L-6 -19L1 -14L11 -19L15 -2L6 7L-5 6Z', '#3a373e', ink, 3)
        b.path('M-13 -1L-6 -16L0 -11L9 -16L6 -8Z', '#8a92a0')
        b.path('M-10 1L3 -4L11 0', null, '#ee9b4a', 2.4)
      })
    b.at(33, -30, 1, () => hammer(b), cast ? -0.32 : 0.26 + 0.08 * stride)
    b.path('M-14 -72L14 -73L15 -55L4 -47L-11 -53Z', obsidian, ink, 3)
    b.path('M-11 -66L4 -63L15 -67L10 -58L3 -57L-8 -60Z', ink)
    b.path('M-6 -63L0 -61M8 -61L12 -64', null, '#ff4825', 2.8)
    b.path('M-2 -56L4 -60L8 -56L4 -50Z', '#887788', ink, 1.4)
    b.glow(0, -81, 26, '#ff4e24a0')
    b.at(0, -71, 1 + Math.sin(t * 8) * 0.05, () => {
      b.path('M-13 2Q-24 -8 -15 -23L-8 -13Q-7 -23 2 -30Q0 -18 7 -14L14 -24Q22 -12 14 0Z', magma, '#942c27', 2)
      b.path('M-9 -1L-10 -15L-4 -9L1 -22L5 -9L12 -14L9 1Z', core)
    })
    b.path('M-14 -68L-22 -88L-11 -80L-10 -89L-4 -79L1 -94L7 -79L13 -88L12 -78L22 -85L15 -68L1 -65Z', '#362e3d', ink, 3)
    b.path('M-13 -73L1 -70L15 -74', null, '#f0a14b', 2.5)
    b.path('M-3 -73L1 -81L5 -73L1 -67Z', '#ffe88d', magma, 1.6)
    if (e.hit > 0) b.glow(0, -48, 44, '#fffbeccc')
  })
}

export function valkornPlate(b: Brush, e: Enemy) {
  const c = b.c
  const transform = c.getTransform()
  if (transform.f < 140 * transform.d) c.translate(0, 154)
  c.textAlign = 'center'
  c.font = 'bold 13px system-ui'
  c.lineWidth = 3.5
  c.strokeStyle = ink
  c.fillStyle = '#ffe596'
  c.strokeText(foes.boss_valkorn.name, 0, -118, 124)
  c.fillText(foes.boss_valkorn.name, 0, -118, 124)
  b.path('M-48 -110L-43 -114H43L48 -110L43 -106H-43Z', '#391e28', ink, 2.4)
  c.fillStyle = '#f54a36'
  c.fillRect(-42, -112, 84 * e.hp / (e.maxHp ?? foes.boss_valkorn.hp), 4)
}

export function ashGround(b: Brush, fall: Ashfall, t: number) {
  const r = ashRadius
  if (!fall.hits) {
    const remaining = Math.max(0, 1 - fall.age / warningSeconds)
    b.oval(0, 0, r, r, '#ff2a2440', '#86232b', 6)
    b.oval(0, 0, r, r, null, '#ff5945', 3)
    b.oval(0, 0, r * remaining, r * remaining, null, '#fff0ac', 3)
    for (let i = 0; i < 8; i++)
      b.at(0, 0, 1, () => b.path('M-7 -69L0 -54L7 -69Z', '#ff473d', ink, 2), (tau * i) / 8)
    return
  }
  b.oval(0, 0, r, r, '#321d29bb', '#e65028', 2.8)
  b.glow(0, 0, r, '#fa5418a0')
  for (let i = 0; i < 9; i++)
    b.at(0, 0, i % 2 ? 0.78 : 1, () => {
      b.path('M0 -8L-7 -25L0 -32L-4 -57L5 -31L-2 -23Z', magma)
      b.path('M-2 -17L-4 -24L2 -31L-1 -42', null, core, 1.6)
      b.oval(6, -46 + Math.sin(t * 5 + i) * 5, 2, 3, core)
    }, (tau * i) / 9)
}

export function ashRock(b: Brush, fall: Ashfall) {
  const distance = Math.max(0, warningSeconds - fall.age) * 590
  b.at(distance * 0.26, -distance, 1, () => {
    b.path('M-19 0L-14 -51L-7 -37L10 -88L11 -39L29 -51L18 4Z', magma, '#ab3321', 3)
    b.path('M-10 0L4 -52L6 -18L16 -27L12 5Z', core)
    b.glow(0, 0, 39, '#ff822bdd')
    b.path('M-18 -6L-9 -18L8 -19L20 -4L13 14L-4 19L-19 8Z', obsidian, ink, 3)
    b.path('M-16 -5L-9 -16L7 -17L0 -8Z', iron)
    b.path('M-15 7L-1 -4L4 3L14 -6M4 3L7 13', null, magma, 3.4)
  })
}

export function shock(b: Brush, radius: number, f: number, shatter: boolean, reduced: boolean) {
  const travel = reduced ? 0.65 : Math.sqrt(f)
  const r = (radius || 42) * travel
  if (!shatter) {
    b.glow(0, 0, radius, '#ff4a19d0')
    b.oval(0, 0, r, r * 0.72, '#ff612135', '#d53920', 8)
    b.oval(0, 0, r, r * 0.72, null, core, 3)
  }
  for (let i = 0; i < 11; i++) {
    const a = i * 2.4
    b.at(r * Math.cos(a), r * Math.sin(a) * 0.66 - 90 * travel * (1 - travel), i % 2 ? 0.74 : 1, () => {
      if (shatter) {
        b.path('M-6 1L-2 -7L6 -4L4 4L-3 6Z', obsidian, ink, 2)
        b.path('M-5 1L-2 -6L5 -4Z', iron)
      } else b.path('M-3 0L0 -10L3 0L0 6Z', core, magma, 1.6)
    }, a + travel * 4)
  }
}
