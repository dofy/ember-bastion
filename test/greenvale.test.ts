import { test } from 'node:test'
import { approachSeconds } from '../src/battle/path.ts'
import { step } from '../src/clock.ts'
import { deepEqual, equal, ok } from 'node:assert/strict'
import { Battle } from '../src/battle/game.ts'
import { towerKinds, type TowerKind } from '../src/battle/roster.ts'
import type { Upgrade } from '../src/battle/growth.ts'
import { available, first, stages, type Orders } from '../src/campaign/rules.ts'
import { Discoveries, landmarks, landmarkAt } from '../src/campaign/discoveries.ts'
import { Scenes } from '../src/campaign/scene.ts'
import { CampaignStore, saveKey } from '../src/save/campaign.ts'
import { fresh } from '../src/save/schema.ts'
import { distance, point, siteAt, viewport, waveMarker } from '../src/world.ts'
import { purchases } from './greenvale-plans.ts'

const chapter = ['stage-02', 'stage-03'] as const
const progress = { campaignStars: { 'stage-01': 3, 'stage-02': 3, 'stage-03': 3 }, heroXp: 20 }
function siege(orders: Orders & { stage: (typeof chapter)[number] }, defend: boolean) {
  const actions = purchases(orders.stage, orders.mode)
  let bossWaves = 0,
    boosted = false,
    deaths = 0
  const game = new Battle(
    (event) => {
      if (event.type === 'wave.start' && event.isBoss) bossWaves++
      if (event.type === 'enemy.death' && event.bossId === 'boss_grulk') deaths++
    },
    orders,
    progress,
  )
  for (let i = 0; i < 200 * 60 && !game.ended; i++) {
    if (i % 180 === 0) {
      while (defend && actions.length && game.gold >= actions[0]!.cost) {
        const { action, index, build } = actions.shift()!
        const id = game.field.sites[index]!.id
        ok(build ? game.build(id, action as TowerKind) : game.upgrade(id, action as Upgrade))
      }
      if (game.canLaunch) ok(game.launch())
    }
    game.update(1 / 60)
    if (game.enemies.some((e) => e.haste)) boosted = true
  }
  if (orders.stage === 'stage-03' && orders.mode === 'campaign' && defend) {
    equal(bossWaves, 1)
    equal(deaths, 1)
    ok(boosted)
  } else equal(deaths, 0)
  return game
}
for (const stage of chapter) {
  test(stage + ' can be cleared on all difficulties including the final wave', () => {
    for (const difficulty of ['casual', 'normal', 'veteran'] as const) {
      const game = siege({ ...first, stage, difficulty }, true)
      equal(game.phase, 'won')
      if (difficulty === 'normal') equal(game.lives, 20)
      equal(game.hero.level, stage === 'stage-02' ? 5 : 6)
      equal(game.wave, game.mission.waves.length)
    }
    equal(siege({ ...first, stage }, false).phase, 'lost')
  })
  for (const mode of ['heroic', 'iron'] as const)
    test(stage + ' ' + mode + ' is winnable, rejects forbidden towers and resets on retry', () => {
      const order = { ...first, stage, mode }
      const loss = siege(order, false)
      equal(loss.phase, 'lost')
      equal(loss.lives, 0)
      const game = new Battle(undefined, order, progress)
      equal(game.lives, 1)
      equal(game.built.size, 0)
      equal(game.hero.xp, 20)
      equal(game.wave, 0)
      const allowed =
        stage === 'stage-02'
          ? mode === 'heroic'
            ? ['bow', 'magic', 'mortar']
            : ['camp', 'magic']
          : mode === 'heroic'
            ? ['bow', 'camp', 'magic']
            : ['bow', 'mortar']
      deepEqual(game.mission.towers, allowed)
      for (const kind of towerKinds) {
        const id = game.field.sites[towerKinds.indexOf(kind)]!.id
        equal(game.build(id, kind), allowed.includes(kind))
      }
      game.launch()
      equal(game.cast('rain', game.field.onRoad(220)), false)
      for (let i = 0; i <= approachSeconds / step; i++) game.update(step)
      for (const power of ['aid', 'rain'] as const)
        equal(game.cast(power, game.field.onRoad(220)), mode !== 'iron')
      const win = siege(order, true)
      equal(win.phase, 'won')
      equal(win.lives, 1)
      equal(win.kills, win.mission.waves.flatMap((w) => w.units).length)
    })
}
test('map and briefing return to the same pause or result, never the running battle', () => {
  for (const base of ['pause', 'result'] as const) {
    const s = new Scenes()
    s.open(base)
    s.open('map')
    s.open('briefing')
    s.open('fullscreen')
    equal(s.screen, 'map')
    for (const layer of ['briefing', 'map', base]) {
      s.back()
      equal(s.top, layer)
      equal(s.fighting, false)
    }
    equal(s.screen, 'battle')
  }
})
test('old first-stage clears, XP and mode badges survive mixed writes and lower-level replays', () => {
  const old = fresh()
  old.campaignStars['stage-01'] = 3
  old.heroXp = 20
  old.clears['stage-01'] = { campaign: ['normal', 'veteran'], iron: ['normal'] }
  old.challengeBadges.iron.push('stage-01')
  const map = new Map([[saveKey, JSON.stringify(old)]])
  const load = () =>
    new CampaignStore(() => ({
      getItem: (k) => map.get(k) ?? null,
      setItem: (k, v) => {
        map.set(k, v)
      },
    }))
  const a = load(),
    b = load()
  const order = { ...first, stage: 'stage-02' } as const
  ok(available(order, a.data))
  equal(available({ ...order, mode: 'iron' }, a.data), false)
  equal(available({ ...first, stage: 'stage-03' }, a.data), false)
  equal(new Battle(undefined, order, a.data).hero.level, 3)
  a.finish(siege(order, true))
  b.discover('egg.s01.waterfall_vault')
  b.discover('egg.s01.waterfall_vault')
  ok(available({ ...first, stage: 'stage-03' }, b.data))
  a.finish(siege({ ...order, mode: 'heroic' }, true))
  b.defeat('boss_grulk')
  b.defeat('boss_grulk')
  a.finish(siege({ ...order, stage: 'stage-03' }, true))
  a.finish(siege(order, true))
  const save = load().data
  deepEqual(save.clears['stage-01'], old.clears['stage-01'])
  deepEqual(save.campaignStars, progress.campaignStars)
  deepEqual(save.challengeBadges, { heroic: ['stage-02'], iron: ['stage-01'] })
  deepEqual(save.easterEggsFound, ['egg.s01.waterfall_vault'])
  deepEqual(save.sets.bossesDefeated, ['boss_grulk'])
  equal(save.heroXp, 50)
  equal(new Battle(undefined, first, save).hero.level, 3)
})
test('all first chapter signals enforce timing, cooldown, per-run and mode reward limits', () => {
  const targets = [
    ['mill', 5],
    ['waterfall', 6],
    ['sheep', 7],
    ['warden', 4],
    ['sparkle', 5],
    ['oak', 6],
    ['straw', 5],
  ] as const
  const ids = new Set<string>()
  for (const [key, n] of targets) {
    const stage =
      key === 'sparkle' || key === 'warden'
        ? 'stage-02'
        : key === 'oak' || key === 'straw'
          ? 'stage-03'
          : 'stage-01'
    for (const mode of ['campaign', 'heroic', 'iron'] as const) {
      const game = new Battle(undefined, { ...first, mode, stage }, progress)
      const state = new Discoveries(),
        gold = game.gold
      state.tap(game, key, 0)
      for (let i = 0; i < n - 1; i++) equal(state.tap(game, key, 3000 + 2500 * i), undefined)
      const found = state.tap(game, key, 3000 + 2500 * (n - 1))
      ok(found)
      ids.add(found.id)
      state.elapsed = 7.99
      for (let i = 0; i < n; i++) equal(state.tap(game, key, 25000 + i), undefined)
      state.elapsed = 8
      for (let i = 1; i < n; i++) equal(state.tap(game, key, 26000 + i), undefined)
      deepEqual(state.tap(game, key, 26000 + n), found)
      equal(game.gold, gold + (key === 'waterfall' && mode === 'campaign' ? 10 : 0))
    }
  }
  equal(ids.size, 7)
})
test('independent routes, dry foundations and 44px target squares in both projections', () => {
  const views = [
    [320, 532],
    [520, 308],
    [390, 763],
    [750, 369],
    [768, 966],
    [390, 844],
    [844, 390],
    [768, 1024],
    [1280, 720],
  ] as const
  for (const stage of ['stage-01', ...chapter, 'stage-04', 'stage-05', 'stage-06'] as const) {
    const f = stages[stage]!.field
    equal(new Set(f.sites.map((s) => s.id)).size, f.sites.length)
    deepEqual(f.onRoad(f.routeLength), f.gate)
    for (const site of f.sites) {
      ok(distance(site, f.nearestRoad(site)) > 60, site.id)
      ok(
        f.stream.every((p) => distance(site, p) > 72 * p.widthScale + 36),
        site.id,
      )
    }
    for (const [w, h] of views) {
      const v = viewport(w, h, 2)
      const spots = landmarks(v, f.theme)
      const mark = waveMarker(v, f.sites)
      for (const site of f.sites) {
        const p = v.screen(site)
        ok(Math.max(Math.abs(mark.x - p.x), Math.abs(mark.y - p.y)) >= 46, site.id + ' ' + w)
      }
      for (const dx of [-22, 22])
        for (const dy of [-22, 22]) {
          for (const [i, site] of f.sites.entries()) {
            const center = v.screen(site)
            equal(siteAt(v, point(center.x + dx, center.y + dy), f.sites), i, w + ' ' + site.name)
          }
          for (const spot of spots) {
            const p = point(spot.screen.x + dx, spot.screen.y + dy)
            ok(p.x >= 0 && p.y >= 0 && p.x < w && p.y < h)
            equal(siteAt(v, p, f.sites), -1, w + ' ' + spot.key)
            equal(landmarkAt(spots, p), spot)
          }
        }
    }
  }
})
