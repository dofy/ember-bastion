import type { Key } from '../campaign/discoveries.ts'
import { Brush, ink, shade, tau } from './brush.ts'

function wing(b: Brush, s: number, t: number) {
  b.at(s * 5, -3, 1, () => {
    b.c.scale(s, 1)
    b.path('M0 2Q14 -25 40 -23L31 -16 36 -15 25 -9 29 -7 17 0 18 4 6 6Z', '#cb7937', ink)
    b.path('M4 0Q17 -21 35 -21L22 -13 24 -12 11 -5Z', '#ffdc6d')
  }, 0.34 * s * Math.sin(t * 14))
}

export function calderaCharm(b: Brush, key: Key, t: number, progress: number, wave: number) {
  const gold = '#ffdd66'
  if (progress) b.glow(0, -4, 23 + 28 * progress, '#ffa943ba')
  if (key !== 'eagles' && key !== 'shutter') b.oval(6, 15, 29, 8, shade)
  switch (key) {
    case 'sign':
      if (t) {
        const walk = 26 * t
        for (let i = 0; i <= Math.floor(walk / 18); i++) b.at(-18 * i, 10, 0.75, () => {
          b.oval(0, 0, 10, 8, gold, '#d75219')
          b.path('M-4 -3V-2M4 -3V-2M-4 1Q0 6 4 1', null, ink)
        })
        b.at(-walk, -Math.abs(Math.sin(t * 5)) * 14, 1, () => {
          b.path('M-6 -21H15L12 8H-22Q-25 -5 -8 -5Z', '#777786', ink, 3)
          b.path('M-7 -14H13M-20 3H12', null, '#fca144', 4)
          for (let i = 0; i < 4; i++) b.oval(5 + Math.sin(i + t) * 6, -26 - 8 * i, 4 + i, 6, '#b79b8d98')
        })
      } else {
        b.path('M-5 18L4 -21', null, ink, 9)
        b.path('M-25 -9L22 -21 30 -12 27 2 -19 11 -15 3Z', '#593b30', ink, 3)
        b.path('M-13 -1L15 -8 6 -11M15 -8L9 -1', null, '#edbf76', 3)
      }
      break
    case 'fisher':
      b.oval(15, 17, 38, 10, '#ff761f', ink)
      for (let i = 0; i < 4; i++) b.oval(11 * i, 16 - (t ? (t * 46 + i * 17) % 52 : 0), 4, 3, gold)
      b.path('M-26 13V-3H-7L-2 12Z', '#547899', ink)
      b.oval(-16, -9, 10, 11, '#efaf77', ink)
      b.path('M-30 -11Q-17 -37 -2 -12Z', '#afb5be', ink, 3)
      b.path(t ? 'M-24 3L-30 -12M-5 3L-3 -12' : 'M-8 0L4 -2', null, '#f6b372', 5)
      b.at(2, t ? 10 : -3, 1, () => {
        b.path('M-6 1L34 -9', null, ink, 4)
        b.path('M9 -5L3 -12 2 4 10 0Q25 5 31 -11Q18 -16 9 -5Z', t ? ink : '#dfa864', ink)
        b.oval(24, -9, 1.8, 2, t ? gold : ink)
      }, t ? 0.33 : 0)
      break
    case 'eagles':
      b.at(0, 0, 1, () => {
        b.c.scale(1, 0.32)
        b.glow(-12, 11, 69, '#d4a99926')
        b.glow(23, -17, 58, '#bca8aa22')
      })
      if (wave < 4) return
      b.path('M-67 7Q-46 6 -35 -4Q-28 -10 -17 -8Q-5 -24 19 -15Q27 -10 54 -12Q24 -3 -4 -2Z',
        b.gradient(-20, 27, '#83697800', '#b9a4a3ad', '#ffd99cba'))
      b.path('M-50 11Q-23 8 -5 3Q13 -3 30 1Q40 -3 66 -1Q45 1 38 8Q24 19 -3 15Q-23 18 -50 11Z',
        b.gradient(0, 18, '#efd4b2ba', '#87708065', '#75616e00'))
      b.glow(0, 0, 42, '#ffd036b3')
      b.path('M-31 6L3 -7 -3 0 27 -4', null, gold, 5)
      if (t) {
        b.at(-41 * t, -13 - Math.sin(t * 3) * 12, 0.94, () => {
          for (const side of [-1, 1]) wing(b, side, t)
          b.oval(0, 0, 13, 8, '#a75a29', ink)
          b.path('M-18 0Q-12 -18 -4 -3L-9 3Z', '#fff1c4', ink)
          b.path('M-4 3L10 2 11 13 -2 16Z', '#a74e31', ink)
        })
        b.at(-24, 30 * Math.min(1, t), 1, () => {
          b.path('M-14 -8H13V9H-14ZM-14 -8L0 2 13 -8', '#ffe19b', '#74391f', 3)
          b.oval(0, 1, 3, 3, '#db3916')
        })
      }
      break
    case 'anvil':
      b.path('M-19 14L-9 6V-3Q-25 -3 -32 -16H26L20 -5 10 -3 13 7 21 14Z', '#5b5866', ink, 3)
      b.path('M-31 -15H25M-10 0V6L-16 12', null, '#ccc2b6', 3)
      if (t) {
        const colors = ['#ff6935', '#ffa338', gold, '#aaf482', '#80ddff', '#e3aaff']
        for (const [i, color] of colors.entries()) {
          const a = -2.9 + i * 0.54, d = 16 + (t * 48) % 39
          b.oval(d * Math.cos(a), d * Math.sin(a) - 8, 3, 4, color)
        }
        b.at(0, -14 - 43 * Math.sin(Math.min(1, t) * Math.PI), 1, () => {
          b.glow(0, -20, 38, '#66e6ffaa')
          b.path('M0 0L-6 -25H6Z', '#bbffff', ink)
          b.path('M-10 -24H10M0 -24V-36', null, gold, 4)
        })
      }
      break
    case 'fissure':
      b.path('M-35 8L-24 -11 -15 -6 6 -14 33 0 27 10 -9 18Z', '#ad3723', ink, 4)
      b.path('M-27 7L-12 -3 3 1 22 -3 13 6 -4 10Z', gold, '#ff7929', 4)
      if (t) {
        for (const i of [-1, 0, 1]) b.at(i * Math.max(9, 27 - 20 * t), -22 * Math.min(1, t), 1, () => {
          b.path('M0 0L-7 -10 0 -22 7 -10Z', gold, '#be5b15')
        })
        if (t >= 0.8) for (let i = 0; i < 7; i++)
          b.at(0, -18, Math.min(1, 0.3 + t - 0.8), () => b.oval(0, 9, 5, 11, '#fff6ad', '#f98623'), i * tau / 7)
      }
      break
    case 'shutter':
      b.oval(0, 0, 25, 25, '#a05d37', ink, 3)
      b.oval(0, 0, 19, 19, '#ffac33', ink)
      for (let i = 0; i < 6; i++) b.at(0, 0, 1, () => {
        b.path(t ? 'M0 0L-9 -17 8 -17Z' : 'M0 -11L-9 -17 8 -17Z', '#534b54', ink)
      }, i * tau / 6)
      if (t) b.at(-40 * t, 36 * Math.sin(t * 2), 1, () => {
        for (const side of [-1, 1]) b.at(0, 0, 0.48, () => wing(b, side, t))
        b.oval(0, 0, 10, 9, '#453d44', ink)
        b.oval(-4, -3, 3, 3, 'white')
        b.path('M-8 0L-15 3 -6 4Z', gold)
      })
      break
    case 'banner':
      b.path('M-9 19V-43', null, ink, 6)
      b.path('M-9 -39L21 -34 14 -25 20 -17 7 -19 4 -10 -9 -14Z', '#b54a39', ink, 3)
      b.path('M-2 -30L4 -33 8 -25 1 -21Z', gold)
      if (t) {
        b.glow(0, -22, 46, '#ffc531ae')
        b.path('M-9 -15Q-25 -24 -13 -43L-8 -33 0 -57 10 -38 16 -41Q23 -10 -9 -15Z', gold, '#ed6d19')
        for (const i of [0, 1]) b.oval(0, -9, 30 + (t * 43 + i * 28) % 56, 11 + (t * 21 + i * 14) % 28, null, '#ffe676c0')
      }
  }
}
