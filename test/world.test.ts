import { deepEqual, equal, ok } from 'node:assert/strict'
import { test } from 'node:test'
import { stages } from '../src/campaign/rules.ts'
import { Clock, step } from '../src/clock.ts'
import {
  bridgeCenter,
  distance,
  gate,
  spawn,
  point,
  route,
  siteAt,
  sites,
  stream,
  viewport,
  waveMarker,
  type SafeInsets,
} from '../src/world.ts'

test('fixed-step time is independent of presentation frequency', () => {
  for (const hz of [24, 30, 60, 90, 120, 144]) {
    const clock = new Clock()
    let ticks = 0
    for (let i = 0; i <= hz; i++) {
      const alpha = clock.advance((1000 * i) / hz, (dt) => {
        equal(dt, step)
        ticks++
      })
      ok(alpha >= 0 && alpha < 1)
    }
    equal(ticks, 60)
  }
})

test('pause drops time debt and long visible stalls are bounded', () => {
  let ticks = 0
  const tick = () => ticks++
  const clock = new Clock()
  clock.advance(0, tick)
  clock.advance(12, tick)
  clock.reset()
  clock.advance(60000, tick)
  clock.advance(60010, tick)
  equal(ticks, 0)
  clock.advance(120000, tick)
  equal(ticks, 6)
})

test('sites clear the road and every route segment leads continuously to the gate', () => {
  deepEqual(route.at(-1), gate)
  for (const site of sites) {
    ok(Math.min(...route.map((p) => distance(site, p))) > 72, site.name)
  }
  route.slice(1).forEach((p, i) => ok(distance(p, route[i]!) < 9))
})

test('the creek and its foam clear all four bridge corners, including the downstream bend', () => {
  deepEqual(bridgeCenter, point(197, spawn.y))
  ok(stream.some((p) => distance(p, bridgeCenter) === 0))
  for (const p of stream) {
    // Fold the four stone landing areas into one box in bridge-local coordinates.
    const x = Math.abs(p.x - bridgeCenter.x)
    const y = Math.abs(p.y - bridgeCenter.y)
    const gap = Math.hypot(Math.max(62 - x, x - 102, 0), Math.max(45 - y, y - 77, 0))
    const bank = (66 + 6 * 0.9) * p.widthScale
    const foam = 65 * p.widthScale + 7
    ok(gap > Math.max(bank, foam) + 3, 'wet footing near y=' + p.y)
  }
})

test('portrait bridge feet clear the banks and both outer lanes pass between the posts', () => {
  const { project } = viewport(390, 844, 2)
  // Conservative bounds of the four footings, folded into one quadrant.
  for (const [id, inner, outer, near, end] of [
    ['stage-01', 28, 67, 69, 95],
    ['stage-02', 23, 54, 78, 108],
    ['stage-05', 28, 58, 65, 87],
  ] as const) {
    const field = stages[id]?.field
    ok(field?.bridge, id + ' missing bridge')
    const center = project(field.bridge)
    for (const node of field.stream) {
      const p = project(node)
      const x = Math.abs(p.x - center.x)
      const y = Math.abs(p.y - center.y)
      const gap = Math.hypot(Math.max(inner - x, x - outer, 0), Math.max(near - y, y - end, 0))
      ok(gap > 80 * node.widthScale, id + ' wet footing')
    }
    for (const lane of [-10, 10]) {
      const crossing = []
      for (let i = 0; i < field.routeLength; i++) {
        const p = project(field.onRoad(i, lane))
        if (Math.abs(p.y - center.y) > end || Math.abs(p.x - center.x) > outer) continue
        ok(Math.abs(p.x - center.x) + 7 < inner, id + ' lane meets a post')
        crossing.push(p.y - center.y)
      }
      ok(crossing[0]! >= end - 2 && crossing.at(-1)! <= 2 - end, id + ' incomplete crossing')
    }
  }
})

test('resize, orientation and DPR preserve touch positions and visibility', () => {
  for (const [w, h] of [
    [1440, 900],
    [390, 844],
    [320, 568],
    [1024, 1024],
    [844, 390],
    [3840, 2160],
  ] as const) {
    for (const dpr of [1, 1.5, 3]) {
      const view = viewport(w, h, dpr)
      ok(view.pixelsX * view.pixelsY <= 6_010_000)
      equal(siteAt(view, view.screen(gate)), -1)
      sites.forEach((site, i) => {
        const pos = view.screen(site)
        ok(pos.x >= 23 && pos.x < w - 23 && pos.y >= 23 && pos.y < h - 23)
        ok(distance(site, view.world(pos)) < 1e-8)
        equal(siteAt(view, pos), i)
        equal(siteAt(view, point(pos.x + 20, pos.y)), i)
      })
    }
  }
})

test('1280×720 logical stage reserves the HUD and footer, independent of DPR', () => {
  deepEqual(route[0], spawn)
  for (const dpr of [1, 2]) {
    const view = viewport(1280, 720, dpr)
    equal(view.scale, 1)
    for (const p of [spawn, gate, ...sites]) {
      const { x, y } = view.screen(p)
      ok(x >= 72 && x <= 1208 && y >= 84 && y <= 610)
    }
  }
})

test('full-bleed viewport preserves safe playable area and exposes exact physical visible bounds', () => {
  const cases: readonly { w: number; h: number; dpr: number; insets?: SafeInsets }[] = [
    { w: 390, h: 844, dpr: 2, insets: { top: 59, bottom: 34 } },
    { w: 844, h: 390, dpr: 2, insets: { left: 59, right: 59, bottom: 21 } },
    { w: 320, h: 568, dpr: 2, insets: { top: 20, bottom: 16 } },
    { w: 568, h: 320, dpr: 2, insets: { left: 24, right: 24, bottom: 12 } },
    { w: 390, h: 664, dpr: 2, insets: { top: 0, bottom: 0 } },
    { w: 1280, h: 720, dpr: 2 },
  ]

  for (const c of cases) {
    const view = viewport(c.w, c.h, c.dpr, c.insets)
    equal(view.width, c.w)
    equal(view.height, c.h)
    const top = c.insets?.top ?? 0
    const right = c.insets?.right ?? 0
    const bottom = c.insets?.bottom ?? 0
    const left = c.insets?.left ?? 0
    deepEqual(view.safe, {
      left,
      top,
      right: c.w - right,
      bottom: c.h - bottom,
      width: c.w - left - right,
      height: c.h - top - bottom,
    })

    // All playable sites and the wave marker stay strictly within the safe area
    for (const [i, site] of sites.entries()) {
      const pos = view.screen(site)
      ok(pos.x >= view.safe.left + 23 && pos.x <= view.safe.right - 23, `${c.w}x${c.h} ${site.id} x`)
      ok(pos.y >= view.safe.top + 23 && pos.y <= view.safe.bottom - 23, `${c.w}x${c.h} ${site.id} y`)
      ok(distance(site, view.world(pos)) < 1e-8)
      equal(siteAt(view, pos), i)
    }
    const mark = waveMarker(view)
    ok(mark.x >= view.safe.left + 22 && mark.x <= view.safe.right - 22, `${c.w}x${c.h} waveMarker x`)
    ok(mark.y >= view.safe.top + 22 && mark.y <= view.safe.bottom - 22, `${c.w}x${c.h} waveMarker y`)

    // Physical visible bounds in world coordinates map exactly to the four full-canvas edges
    const tl = view.screen(point(view.visible.left, view.visible.top))
    const br = view.screen(point(view.visible.right, view.visible.bottom))
    const xs = [tl.x, br.x].sort((a, b) => a - b)
    const ys = [tl.y, br.y].sort((a, b) => a - b)
    ok(Math.abs(xs[0]! - 0) < 1e-6, `${c.w}x${c.h} visible min screen x`)
    ok(Math.abs(xs[1]! - c.w) < 1e-6, `${c.w}x${c.h} visible max screen x`)
    ok(Math.abs(ys[0]! - 0) < 1e-6, `${c.w}x${c.h} visible min screen y`)
    ok(Math.abs(ys[1]! - c.h) < 1e-6, `${c.w}x${c.h} visible max screen y`)
  }
})
