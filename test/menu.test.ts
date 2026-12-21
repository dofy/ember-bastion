import { deepEqual, ok } from 'node:assert/strict'
import { test } from 'node:test'
import { Battle } from '../src/battle/game.ts'
import { markerAvoidance } from '../src/campaign/discoveries.ts'
import {
  defaultHudObstacles,
  ringMenuLayout,
  updateBannerLayout,
  viewport,
  waveMarkerLayout,
  type Rect,
} from '../src/world.ts'

test('Menu.position reserves the visible entrance hit area and pill, not their CSS-hidden boxes', async () => {
  const game = new Battle()
  const view = viewport(568, 320, 2, { left: 47, right: 47, bottom: 34 })
  const { header } = defaultHudObstacles(view)
  const avoidance = markerAvoidance(view, game.field)
  const incoming = waveMarkerLayout(view, game.field.sites, avoidance)
  const banner = updateBannerLayout(view, game.field.sites, { ...avoidance, incoming })
  ok(banner)
  const { badge, pillBox } = incoming
  const hit = { left: badge.left - 2, right: badge.right + 2, top: badge.top - 2, bottom: badge.bottom + 2 }
  const style = { left: '', top: '', setProperty() {} }
  const ring = { style, classList: { toggle() {} }, querySelectorAll: () => [] }
  let visible = false
  const element = (r: Rect, tagName: string, marker = false) => ({
    tagName,
    hidden: false,
    checkVisibility: (opts?: CheckVisibilityOptions) => !opts?.visibilityProperty || !marker || visible,
    getBoundingClientRect: () => ({ ...r, width: r.right - r.left, height: r.bottom - r.top }),
  })
  const nodes: Record<string, unknown> = {
    '#ring': ring,
    header: element(header, 'HEADER'),
    '#pwa-update-banner': element(banner.bounds, 'DIV'),
    '#incoming': element(badge, 'BUTTON', true),
    '#incoming-pill': element(pillBox, 'SPAN', true),
  }
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document')
  Object.defineProperty(globalThis, 'document', {
    value: { querySelector: (selector: string) => nodes[selector] ?? null },
    configurable: true,
  })
  try {
    const { Menu } = await import('../src/menu.ts')
    const menu = new Menu()
    menu.active = game.field.sites.findIndex((s) => s.id === 'ford')
    const center = view.screen(game.field.sites[menu.active]!)
    for (visible of [false, true]) {
      const obstacles = [header, banner.bounds, ...(visible ? [hit, pillBox] : [])]
      const expected = ringMenuLayout(view, center, { obstacles })
      menu.position(view, game)
      deepEqual([parseFloat(style.left), parseFloat(style.top)], [expected.x, expected.y], `visible=${visible}`)
      for (const r of expected.buttonRects) {
        for (const obs of obstacles) {
          ok(r.right <= obs.left || r.left >= obs.right || r.bottom <= obs.top || r.top >= obs.bottom)
        }
      }
    }
  } finally {
    if (previous) Object.defineProperty(globalThis, 'document', previous)
    else Reflect.deleteProperty(globalThis, 'document')
  }
})
