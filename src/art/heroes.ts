import type { HeroId } from '../battle/hero.ts'
import type { Enemy } from '../battle/game.ts'
import { Brush, ink } from './brush.ts'

const faces: Record<HeroId, string> = {
  hero_kaelen: '<path d="M0 40Q1 27 13 26H28Q37 28 40 40" fill="#3a9662"/><path d="M6 26Q5 1 20 3Q35 4 35 27L27 32L12 30Z" fill="#89412b"/><path d="M10 18L11 12L28 11L31 20Q29 30 20 31Q11 28 10 18Z" fill="#ffce91"/><path d="M6 21Q6 0 23 4Q37 5 33 22L27 13L19 17L21 12L10 20L8 29Z" fill="#a95328"/><path d="M12 11L20 6L27 8" stroke="#ee9645" fill="none"/><path d="M14 20L18 21M23 21L27 19" stroke-width="3.5"/><path d="M9 28L20 33L31 27L26 38H12Z" fill="#2f9951"/><path d="M20 30L24 34L20 39L16 34Z" fill="#ffd759"/>',
  hero_elara: `<path d="M4 39Q10 26 8 14Q20 -6 32 14L37 39" fill="#3950a3"/>
    <path d="M10 16L1 12L7 24L12 25Q20 37 28 25L33 24L39 12L30 16L26 8H15Z" fill="#ffd5a5"/>
    <path d="M7 33Q2 4 20 2Q36 3 33 33L27 16L18 10L11 19Z" fill="#e9f7ff"/>
    <path d="M11 11L19 15L28 10M5 36L13 29L20 35L27 29L35 36" stroke="#ffdc72" fill="none"/>
    <path d="M13 20L17 21M23 21L27 20" stroke-width="3"/><path d="M20 10L24 14L20 19L16 14Z" fill="#70eeff"/>`,
  hero_borrik: `<path d="M3 23Q19 3 37 23L31 36L24 39L20 34L15 39L9 36Z" fill="#d75b24"/>
    <path d="M6 17H34V24L25 22L20 27L15 22L6 24Z" fill="#fda461"/>
    <path d="M5 14Q8 1 20 3Q32 1 35 14L38 16V21L20 16L2 21V16Z" fill="#8196a4"/>
    <path d="M16 5L20 1L24 5L20 18ZM12 26L6 30L15 31L20 26L25 31L34 30L28 26" fill="#ffbe46"/>
    <path d="M10 21L15 22M30 21L25 22" stroke-width="3"/><path d="M10 33L15 35M30 33L25 35" stroke="#ffd459"/>`,
}

export function heroBadge(id: HeroId) {
  return `<svg viewBox="0 0 40 40" aria-hidden="true">${faces[id]}</svg>`
}

export function elara(b: Brush, t: number, swing: number) {
  b.path('M-11 -34Q-18 -16 -23 -7L-7 -12L8 -30Z', '#c6daf2', ink, 2.2)
  b.path('M-7 -23L-17 -2Q0 4 13 -3L7 -22Z', '#fff3d5', ink, 2.4)
  b.path('M-6 -22L-10 -4L-3 -7L1 -2L9 -6L5 -23Z', '#324d9b', ink, 1.4)
  b.path('M-9 -17L-1 -12L9 -18M-1 -12V-5', null, '#ffdd78', 1.8)
  b.path('M-12 -34L-20 -36L-14 -26L-8 -25Q1 -14 10 -27L14 -36Z', '#ffcea0', ink, 2)
  b.path('M-13 -20Q-17 -45 -1 -46Q15 -47 14 -30L3 -36L-7 -31L-8 -23Z', '#f1f7ff', ink, 2.2)
  b.path('M-10 -37Q-4 -44 6 -41M-9 -37L3 -34L11 -39', null, '#98bde0', 2)
  b.path('M-4 -29L0 -28M7 -29L10 -30', null, ink, 2.6)
  b.path('M3 -38L6 -34L3 -31L0 -34Z', '#50caff', '#ffe796', 1.3)
  b.at(18, -19 + Math.sin(t * 3) * 2, 1, () => {
    b.path('M0 14V-13', null, ink, 4)
    b.path('M0 14V-13', null, '#ffcc66', 2)
    b.path('M-3 -25Q-13 -12 0 -10Q9 -9 9 -20Q0 -13 -3 -25Z', '#ffe78b', ink, 1.6)
    b.glow(3, -22, 9 + swing * 40, '#62afffaa')
    b.path('M3 -28L7 -22L3 -17L0 -22Z', '#64ffff', '#2943ae', 1.6)
  }, 0.14 + swing * 2)
}

export function borrik(b: Brush, swing: number) {
  for (const x of [-8, 8]) b.oval(x, -3, 7, 5, '#6f4130', ink, 2)
  b.path('M-20 -23L-14 -9L11 -6L20 -18L16 -26L-16 -28Z', '#8098a0', ink, 2.6)
  b.path('M-11 -24L-7 -9L4 -5L15 -17L12 -27Z', '#cb4d1d', ink, 2)
  b.oval(2, -26, 12, 7, '#ffaf72', ink, 2)
  b.path('M-6 -27L-1 -26M7 -26L12 -28', null, ink, 3)
  b.path('M-14 -29Q-12 -43 1 -43Q13 -44 15 -30L17 -27L2 -31L-15 -25Z', '#738695', ink, 2.4)
  b.path('M-10 -31L2 -35L13 -32M-2 -41L2 -37L6 -41M2 -37V-31', null, '#ffcc61', 2.3)
  for (const x of [-2, 9]) b.at(x, -19, 1, () => {
    b.path('M-5 -4L5 -3L4 9L0 14L-4 9Z', '#de611f', ink, 1.7)
    b.path('M-3 0L3 3L-3 6M-3 9H3', null, '#ffbf4c', 2.3)
  })
  b.path('M4 -24L-7 -21L-11 -16L-3 -16L4 -20L10 -16L17 -17L13 -22Z', '#f49326', ink, 1.7)
  b.path('M-23 -25L-14 -27L-6 -21L-7 -6L-15 -1L-23 -5Z', '#526782', ink, 2.5)
  b.path('M-20 -22L-14 -24L-9 -20L-10 -8L-15 -5L-20 -8ZM-15 -19V-10', null, '#ffd477', 1.8)
  b.at(18, -13, 1, () => {
    b.path('M0 5V-16', null, ink, 6)
    b.path('M-10 -23H10V-11H-10Z', '#762e1e', ink, 2.4)
    b.path('M-8 -22V-13M8 -22V-13M0 -21L4 -17L0 -13L-4 -17Z', null, '#ffb033', 2.2)
  }, 0.24 + swing * 6)
}

export function controlMark(b: Brush, enemy: Enemy, t: number) {
  if (enemy.root) {
    b.oval(0, 0, 20, 7, '#6cfff951', '#acfffd', 2)
    for (const x of [-1, 1]) b.at(0, 0, 1, () => {
      b.c.scale(x, 1)
      b.path('M-10 2Q19 -3 11 -19L17 -13M11 -19L8 -12', null, '#255f80', 5)
      b.path('M-10 2Q19 -3 11 -19L17 -13M11 -19L8 -12', null, '#a0ffff', 2.6)
    })
  }
  if (enemy.stun) for (let i = 0; i < 3; i++) {
    const a = t * 6 + i * 2 * Math.PI / 3
    b.at(17 * Math.cos(a), -49 + 5 * Math.sin(a), 1, () =>
      b.path('M0 -6L2 -2L6 -2L3 1L4 6L0 3L-4 6L-3 1L-6 -2L-2 -2Z', '#ffe55a', ink, 1.5), a)
  }
}
