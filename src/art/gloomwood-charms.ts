import { marshLight, mushroom, type Discoveries, type Key, type Landmark } from '../campaign/discoveries.ts'
import { Brush, ink, shade } from './brush.ts'

function chimeRing(b: Brush, spots: Landmark[], age: number) {
  const list = spots.filter((s) => mushroom(s.key))
  if (list.length < 4) return
  const path = new Path2D()
  for (const s of list) path.lineTo(s.feet.x, s.feet.y - 16)
  b.path(path, null, '#54e6b877', 3)
  for (let i = 0; i < 6; i++) {
    const a = age * 2.6 + i * 1.05
    const s = list[i % list.length]!.feet
    b.glow(s.x + Math.cos(a) * 18, s.y - 24 - age * 14, 10, '#62f7e099')
    b.oval(s.x + Math.cos(a) * 18, s.y - 24 - age * 14, 2.5, 2.5, '#d4fff5')
  }
}

function glowCap(b: Brush, key: Key, lit: boolean, t: number) {
  const size = key === 'm1' ? 0.72 : key === 'm2' ? 0.88 : key === 'm3' ? 1.06 : 1.24
  b.at(0, 0, size, () => {
    b.oval(0, 4, 14, 5, shade)
    b.path('M-4 3V-14H4V3Z', '#d6d4be', ink, 2.2)
    if (lit || t) b.glow(0, -16, t ? 28 : 20, '#54e6b8bb')
    b.path('M-15 -11Q0 -28 15 -11Q0 -8 -15 -11Z', lit || t ? '#7effdc' : '#3eb596', ink, 2.4)
    b.oval(-4, -15, 2.6, 1.8, '#e3fff7')
    b.oval(5, -13, 1.8, 1.4, '#c7fff0')
  })
}

function rockBug(b: Brush, t: number) {
  const shift = t ? Math.min(t * 22, 34) : 0
  if (t) {
    for (let i = 0; i < 3; i++) b.oval(-10 + i * 9, 9, 3, 1.6, '#3b4a33')
  }
  b.at(shift, t ? -Math.abs(Math.sin(t * 10)) * 3 : 0, 1, () => {
    b.oval(0, 7, 19, 6, shade)
    if (t) {
      for (const side of [-1, 1]) {
        for (const ox of [-10, 0, 10]) {
          b.path(`M${ox} 4L${ox + side * 4} ${11 + Math.sin(t * 16 + ox) * 2}`, null, '#b8764c', 3)
        }
      }
    }
    b.path('M-18 4Q-20 -16 0 -20Q20 -16 18 4Q0 9 -18 4Z', '#697268', ink, 2.8)
    b.path('M-13 -4Q-2 -18 12 -9Q2 -6 -13 -4Z', '#51734b')
    if (t) {
      b.oval(-5, -5, 2.5, 2.5, '#1e1714')
      b.oval(5, -5, 2.5, 2.5, '#1e1714')
    }
  })
}

function wisp(b: Brush, out: boolean, t: number, now: number) {
  if (!out && !t) {
    const bob = Math.sin(now * 0.005) * 3
    b.glow(0, -10 + bob, 22, '#a7e8f5aa')
    b.path(`M0 ${-24 + bob}Q10 ${-12 + bob} 0 ${-2 + bob}Q-10 ${-12 + bob} 0 ${-24 + bob}Z`, '#d9f8ff', '#4b8f9e', 2)
    return
  }
  if (t) {
    const pop = Math.min(1, t * 2.4)
    b.at(0, 6 - pop * 18, 1, () => {
      b.oval(0, 0, 14, 10, '#4f8c8f', ink, 2.4)
      b.path('M-12 0L-19 -6V6Z', '#3b6d70', ink, 2)
      b.oval(6, -2, 3, 3, '#fff9db', ink, 1.4)
      b.oval(7, -2, 1.2, 1.2, ink)
      b.oval(14, -7 - t * 14, 4, 4, '#ff9be288', '#ffffffaa', 1.2)
      b.oval(19, -15 - t * 18, 3, 3, '#7efae088', '#ffffffaa', 1.2)
    })
    return
  }
  b.oval(0, 0, 9, 4, '#24474299', '#54e6b855', 1.2)
}

function spiderling(b: Brush, t: number) {
  const drop = t ? Math.sin(Math.min(1, t / 2.2) * Math.PI) * 34 : 0
  b.path(`M0 -42V${-8 + drop}`, null, '#eef6f5', 1.8)
  b.at(0, -6 + drop, 1, () => {
    for (const side of [-1, 1]) {
      for (const oy of [-4, 0, 4]) {
        b.path(`M${side * 5} ${oy}L${side * 12} ${oy - 2}L${side * 15} ${oy + 4}`, null, ink, 2.2)
      }
    }
    b.oval(0, 0, 9, 8, '#383044', ink, 2.2)
    for (const sx of [-3, 3]) {
      b.oval(sx, -1, 2.8, 3, '#fff', ink, 1)
      b.oval(sx, -1, 1.2, 1.3, ink)
    }
  })
}

function basin(b: Brush, t: number) {
  b.oval(2, 10, 26, 9, shade)
  b.path('M-22 6L-20 -12H20L22 6Q0 14 -22 6Z', '#6c736b', ink, 2.8)
  b.oval(0, -12, 22, 9, t ? '#8c3c2a' : '#4a8e94', ink, 2.4)
  if (t) {
    b.glow(0, -12, 22, '#ff8e3cbb')
    b.path('M-8 -10L-5 -18L0 -13L5 -18L8 -10Z', '#ffe170', ink, 1.5)
  } else {
    b.path('M-11 -13Q0 -17 11 -13', null, '#c9f8ff', 1.6)
  }
}

function breadBasket(b: Brush, t: number) {
  b.oval(2, 9, 22, 7, shade)
  b.path('M-18 5L-14 -10H14L18 5Q0 11 -18 5Z', '#4d7a42', ink, 2.6)
  b.oval(0, -9, 15, 5, '#c9b07a', ink, 2)
  if (t) {
    for (let i = 0; i < 4; i++) {
      const f = Math.min(1, t * 1.4)
      b.oval(-12 + i * 8 + (i - 1.5) * f * 9, -12 - Math.sin(f * Math.PI) * 18, 5, 3.5, '#e8cf8e', ink, 1.4)
    }
  }
}

export function gloomCharm(
  b: Brush,
  spots: Landmark[],
  key: Key,
  state: Discoveries,
  age: number,
  t: number,
  now: number,
) {
  if (state.active === 'm1' && age < 2.6 && key === 'm1') chimeRing(b, spots, t)
  const progress = state.progress(key, now)
  if (mushroom(key)) glowCap(b, key, !!progress, state.active === 'm1' && age < 2.6 ? t : 0)
  if (key === 'cloak') rockBug(b, t)
  if (marshLight(key)) wisp(b, !!progress, state.active === 'wisp1' && age < 2.6 ? t : 0, now)
  if (key === 'spider') spiderling(b, t)
  if (key === 'mirror') basin(b, t)
  if (key === 'basket') breadBasket(b, t)
}
