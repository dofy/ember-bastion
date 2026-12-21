import { test } from 'node:test'
import { deepEqual, equal, ok } from 'node:assert/strict'
import { Battle, type Enemy } from '../src/battle/game.ts'
import { fire, impact } from '../src/battle/arsenal.ts'
import { updatePowers } from '../src/battle/abilities.ts'
import { forms } from '../src/battle/growth.ts'
import { foes, isBoss, isFlying, type FoeKind } from '../src/battle/roster.ts'
import { canHitAir, canTargetFoe, type AttackChannel } from '../src/battle/targeting.ts'
import { entrance, entryProgress, unitHoverOffset, unitScale } from '../src/battle/path.ts'
import type { BattleEvent } from '../src/battle/events.ts'
import { approachOuterX } from '../src/art/ground.ts'
import { chartPalette, drawChart, resolveChartTheme } from '../src/art/chart.ts'
import { first, stages } from '../src/campaign/rules.ts'
import { CampaignStore, saveKey } from '../src/save/campaign.ts'
import { bookProgress } from '../src/achievements/engine.ts'
import { point, spawn, viewport } from '../src/world.ts'
import { step } from '../src/clock.ts'

function makeEnemy(game: Battle, kind: FoeKind, progress = 260, id = 1, hp?: number): Enemy {
  const maxHp = hp ?? foes[kind].hp
  return {
    id,
    kind,
    hp: maxHp,
    maxHp,
    progress,
    pos: game.field.onRoad(progress),
    lane: 0,
    attack: 0,
    heal: 1.75,
    hit: 0,
  }
}

function advance(game: Battle, seconds: number) {
  const ticks = Math.round(seconds / step)
  for (let i = 0; i < ticks; i++) game.update(step)
}

test('PR-3B exposes stage-07..09 and never exposes unimplemented stage-10..12 or secret stages in playable stages table', () => {
  for (const id of ['stage-07', 'stage-08', 'stage-09'] as const) {
    equal(Object.hasOwn(stages, id), true)
  }
  for (const id of ['stage-10', 'stage-11', 'stage-12'] as const) {
    equal(Object.hasOwn(stages, id), false)
  }
  equal(Object.hasOwn(stages, 'secret-01'), false)
  equal(Object.hasOwn(stages, 'secret-02'), false)
  equal(Object.keys(stages).length, 9)
})

test('Ch3 enemy roster flags, boss classification, and single-source hover offsets match contract', () => {
  equal(foes.ogre.name, '腐沼食人魔')
  equal(foes.ogre.flying, false)
  equal(foes.ogre.loss, 3)

  equal(foes.gargoyle.name, '黑翼石像鬼')
  equal(foes.gargoyle.flying, true)
  equal(foes.gargoyle.loss, 2)

  equal(foes.wraith.name, '暗影幽魂')
  equal(foes.wraith.flying, false)
  equal(foes.wraith.resist, 0.65)
  equal(foes.wraith.armor, 0)
  equal(foes.wraith.loss, 2)

  equal(foes.boss_velsara.name, '暮骸巨龙·维尔萨拉')
  equal(foes.boss_velsara.flying, true)
  equal(foes.boss_velsara.loss, 20)
  equal(isBoss('boss_velsara'), true)
  equal(isBoss('gargoyle'), false)
  equal(isFlying('gargoyle'), true)
  equal(isFlying('boss_velsara'), true)
  equal(isFlying('wraith'), false)
  equal(isFlying('ogre'), false)

  equal(unitHoverOffset('gargoyle'), -26)
  equal(unitHoverOffset('boss_velsara'), -34)
  equal(unitHoverOffset('wraith'), -6)
  equal(unitHoverOffset('ogre'), 0)
  equal(unitHoverOffset('imp'), 0)
})

test('single-source anti-air/ground filter matrix matches every tower, summon, hero mode, and spell', () => {
  for (const form of forms.bow) {
    equal(canHitAir({ type: 'tower', form }), true, `bow Lv${form.level}${form.branch ?? ''}`)
    equal(canTargetFoe({ type: 'tower', form }, 'gargoyle'), true)
    equal(canTargetFoe({ type: 'tower', form }, 'boss_velsara'), true)
  }
  for (const form of forms.magic) {
    equal(canHitAir({ type: 'tower', form }), true, `magic Lv${form.level}${form.branch ?? ''}`)
    equal(canTargetFoe({ type: 'tower', form }, 'gargoyle'), true)
    equal(canTargetFoe({ type: 'tower', form }, 'boss_velsara'), true)
  }
  for (const form of forms.mortar) {
    const isTesla = form.branch === 'b'
    equal(canHitAir({ type: 'tower', form }), isTesla, `mortar Lv${form.level}${form.branch ?? ''}`)
    equal(canTargetFoe({ type: 'tower', form }, 'gargoyle'), isTesla)
    equal(canTargetFoe({ type: 'tower', form }, 'boss_velsara'), isTesla)
    equal(canTargetFoe({ type: 'tower', form }, 'wraith'), true)
  }
  for (const form of forms.camp) {
    equal(canHitAir({ type: 'tower', form }), false, `camp Lv${form.level}${form.branch ?? ''}`)
    equal(canTargetFoe({ type: 'tower', form }, 'gargoyle'), false)
    equal(canTargetFoe({ type: 'tower', form }, 'wraith'), true)
  }

  const expectedChannels: readonly [AttackChannel, boolean][] = [
    [{ type: 'guard' }, false],
    [{ type: 'lava' }, false],
    [{ type: 'hero', mode: 'melee' }, false],
    [{ type: 'hero', mode: 'slash' }, false],
    [{ type: 'hero', mode: 'ranged' }, true],
    [{ type: 'spell', spell: 'aid' }, false],
    [{ type: 'spell', spell: 'rain' }, true],
  ]
  for (const [ch, air] of expectedChannels) {
    equal(canHitAir(ch), air)
    equal(canTargetFoe(ch, 'gargoyle'), air)
    equal(canTargetFoe(ch, 'boss_velsara'), air)
    equal(canTargetFoe(ch, 'wraith'), true)
    equal(canTargetFoe(ch, 'ogre'), true)
  }
})

test('live combat enforces anti-air/ground contract across towers, splash, chain, lava, guards, hero, and rain', () => {
  // 1. Bow & Magic hit flying; Magic Lv4-A warps gargoyle but boss_velsara is immune
  {
    const g = new Battle()
    g.gold = 900
    ok(g.build('ford', 'magic'))
    for (const stepUp of ['upgrade', 'upgrade', 'a'] as const) ok(g.upgrade('ford', stepUp))
    const tower = g.built.get('ford')!
    const flyer = makeEnemy(g, 'gargoyle', 260, 1, 500)
    const sitePos = tower.site
    flyer.pos = point(sitePos.x + 20, sitePos.y)
    g.enemies = [flyer]
    tower.volleys = 2 // next shot is 3rd -> beam + warp
    ok(fire(g, tower, step))
    ok(flyer.hp < 500, 'magic Lv4-A beam must damage gargoyle')
    equal(flyer.progress, 260 - 98, 'magic Lv4-A must warp non-boss gargoyle back')

    const boss = makeEnemy(g, 'boss_velsara', 260, 2, 5000)
    boss.pos = point(sitePos.x + 20, sitePos.y)
    g.enemies = [boss]
    tower.cool = 0
    tower.volleys = 2
    ok(fire(g, tower, step))
    ok(boss.hp < 5000, 'magic Lv4-A beam must damage boss_velsara')
    equal(boss.progress, 260, 'boss_velsara must be immune to Lv4-A warp')
  }

  // 2. Mortar Lv1-3 & Lv4-A skip flying on targeting, splash, and lava; Lv4-B Tesla hits & chains flying
  {
    const g = new Battle()
    g.gold = 900
    ok(g.build('ford', 'mortar'))
    for (const stepUp of ['upgrade', 'upgrade', 'a'] as const) ok(g.upgrade('ford', stepUp))
    const tower = g.built.get('ford')!
    const flyer = makeEnemy(g, 'gargoyle', 260, 1, 500)
    flyer.pos = point(tower.site.x + 15, tower.site.y)
    g.enemies = [flyer]
    equal(fire(g, tower, step), false, 'mortar Lv4-A must not target flying foe alone')

    const ground = makeEnemy(g, 'ogre', 260, 2, 500)
    ground.pos = point(tower.site.x + 15, tower.site.y)
    g.enemies = [ground, flyer]
    ok(fire(g, tower, step), 'mortar Lv4-A targets ground ogre')
    impact(g, g.shots[0]!)
    const hpAfterShell = ground.hp
    ok(hpAfterShell < 500, 'mortar splash hits ogre')
    equal(flyer.hp, 500, 'mortar splash must strictly skip gargoyle')
    updatePowers(g, 0.5, new Set())
    equal(ground.hp, hpAfterShell - 13, 'lava damages ogre')
    equal(flyer.hp, 500, 'lava must strictly skip gargoyle')
  }

  {
    const g = new Battle()
    g.gold = 900
    ok(g.build('ford', 'mortar'))
    for (const stepUp of ['upgrade', 'upgrade', 'b'] as const) ok(g.upgrade('ford', stepUp))
    const tower = g.built.get('ford')!
    const f1 = makeEnemy(g, 'gargoyle', 280, 1, 500)
    const f2 = makeEnemy(g, 'boss_velsara', 270, 2, 5000)
    const f3 = makeEnemy(g, 'gargoyle', 260, 3, 500)
    const g1 = makeEnemy(g, 'wraith', 250, 4, 500)
    for (const e of [f1, f2, f3, g1]) e.pos = point(tower.site.x + 20, tower.site.y)
    g.enemies = [f1, f2, f3, g1]
    ok(fire(g, tower, step), 'Tesla mortar Lv4-B must target flying')
    ok(f1.hp < 500 && f2.hp < 5000 && f3.hp < 500 && g1.hp < 500, 'Tesla chains up to 4 targets across air and ground')
  }

  // 3. Camp Lv4-B whirlwind, aid militia, and magic Lv4-B stone golem skip flying, but block & hit wraith
  {
    const g = new Battle()
    g.gold = 900
    ok(g.build('ford', 'camp'))
    for (const stepUp of ['upgrade', 'upgrade', 'b'] as const) ok(g.upgrade('ford', stepUp))
    const camp = g.built.get('ford')!
    ok(g.build('antler', 'magic'))
    for (const stepUp of ['upgrade', 'upgrade', 'b'] as const) ok(g.upgrade('antler', stepUp))
    const obelisk = g.built.get('antler')!

    const flyer = makeEnemy(g, 'gargoyle', 250, 1, 500)
    flyer.pos = camp.rally
    const wraith = makeEnemy(g, 'wraith', 250, 2, 500)
    wraith.pos = camp.rally
    for (const guard of camp.guards) guard.pos = camp.rally
    obelisk.rally = camp.rally
    obelisk.guards[0]!.pos = camp.rally
    g.enemies = [flyer, wraith]

    const blocked = new Set<Enemy>()
    g.skirmish(camp, step, blocked)
    g.skirmish(obelisk, step, blocked)
    equal(blocked.has(flyer), false, 'camp & golem must never block flying gargoyle')
    equal(blocked.has(wraith), true, 'camp/golem must block ground low-hover wraith')
    equal(flyer.hp, 500, 'camp Lv4-B spin & golem must strictly skip gargoyle')
    ok(wraith.hp < 500, 'camp & golem damage wraith')
  }

  // 4. Hero Kaelen melee & slash skip flying; ranged shoots flying with lookHover; rain hits flying
  {
    const g = new Battle()
    g.phase = 'running'
    const flyer = makeEnemy(g, 'gargoyle', 300, 1, 500)
    flyer.pos = g.hero.pos // right on top of Kaelen (distance 0 <= 34)
    g.enemies = [flyer]
    const blocked = new Set<Enemy>()
    updatePowers(g, step, blocked)
    equal(blocked.has(flyer), false, 'Kaelen melee must never block flying gargoyle')
    equal(g.hero.ranged, true, 'Kaelen uses ranged bow against overhead flying gargoyle')
    equal(g.hero.lookHover, unitHoverOffset('gargoyle'))
    equal(g.hero.hp, g.hero.maxHp, 'flying gargoyle must not melee-counter Kaelen')
    ok(flyer.hp < 500, 'Kaelen ranged bow damages gargoyle')

    const hpAfterBow = flyer.hp
    ok(g.cast('slash', point(g.hero.pos.x + 20, g.hero.pos.y)))
    equal(flyer.hp, hpAfterBow, 'Kaelen melee slash must strictly skip flying gargoyle')

    ok(g.cast('rain', flyer.pos))
    equal(g.meteors.filter((m) => m.target === flyer).length, 4, 'rain meteors track flying gargoyle')
    for (const m of g.meteors) m.remaining = step
    updatePowers(g, step, new Set())
    ok(flyer.hp < hpAfterBow - 200, 'rain damages flying gargoyle')
  }

  // 5. Wraith magic resist 0.65 vs physical 0 armor
  {
    const g = new Battle()
    const w1 = makeEnemy(g, 'wraith', 260, 1, 200)
    const w2 = makeEnemy(g, 'wraith', 260, 2, 200)
    g.hurt(w1, 'magic', 100)
    g.hurt(w2, 'bow', 100)
    equal(w1.hp, 200 - 35, 'wraith takes 35% magic damage (0.65 resist)')
    equal(w2.hp, 200 - 100, 'wraith takes 100% physical damage (0 armor)')
  }
})

test('boss_velsara Dusk Breath applies tower.mist=3.5 at 0.5x cooldown step without mutating tower.form.interval', () => {
  const g = new Battle(undefined, first, {
    heroXp: 80,
    campaignStars: { 'stage-01': 3 },
    talents: { bow: 3 },
  })
  g.gold = 900
  ok(g.build('ford', 'bow'))
  ok(g.build('antler', 'camp'))
  ok(g.build('gate', 'magic'))
  const bow = g.built.get('ford')!
  const camp = g.built.get('antler')!
  const farMagic = g.built.get('gate')!
  const origBowInterval = bow.form.interval
  const origCampInterval = camp.form.interval

  const boss = makeEnemy(g, 'boss_velsara', 260, 1, foes.boss_velsara.hp)
  boss.pos = point(bow.site.x + 30, bow.site.y)
  boss.breath = step // triggers on next update
  g.enemies = [boss]
  g.phase = 'running'

  g.update(step)
  equal(bow.mist, 3.5, 'nearest tower #1 gets mist=3.5')
  equal(camp.mist, 3.5, 'nearest tower #2 gets mist=3.5')
  equal(farMagic.mist, 0, '3rd farthest tower is unaffected')
  equal(bow.form.interval, origBowInterval, 'bow form.interval MUST NOT be mutated under mist')
  equal(camp.form.interval, origCampInterval, 'camp form.interval MUST NOT be mutated under mist')
  ok(g.effects.some((e) => e.kind === 'mist' && e.from), 'Dusk Breath emits mist cone effect')

  // Verify 0.5x cooldown progression on bow and camp respawn/guard cooldowns while interval stays immutable
  bow.cool = 0.5
  camp.guards[0]!.cool = 0.8
  camp.guards[1]!.hp = 0
  camp.guards[1]!.respawn = 4
  g.enemies = [] // isolate cooldown stepping without firing or dying
  g.update(step)
  ok(Math.abs(bow.cool - (0.5 - step * 0.5)) < 1e-9, 'bow.cool ticks at 0.5x under mist')
  ok(Math.abs(camp.guards[0]!.cool - (0.8 - step * 0.5)) < 1e-9, 'camp guard attack cool ticks at 0.5x under mist')
  ok(Math.abs(camp.guards[1]!.respawn - (4 - step * 0.5)) < 1e-9, 'camp guard respawn ticks at 0.5x under mist')
  equal(bow.form.interval, origBowInterval, 'bow form.interval remains strictly constant for astrolabe outer-ring hold')

  // Verify mist expires cleanly after 3.5s
  advance(g, 3.5)
  equal(bow.mist, 0)
  equal(camp.mist, 0)
})

test('boss_velsara Duskbone Escort triggers strictly once at <=50% HP, clamps spawn progress, and separates boss defeat from stage clear', () => {
  // Clamping near entryProgress and near routeLength
  for (const rawProgress of [entryProgress + 5, 99999]) {
    const g = new Battle()
    const clampedStart = Math.min(rawProgress, g.field.routeLength - 5)
    const boss = makeEnemy(g, 'boss_velsara', clampedStart, 1, foes.boss_velsara.hp)
    boss.hp = Math.floor(boss.maxHp! * 0.5)
    g.enemies = [boss]
    g.phase = 'running'
    g.mission.waves = [{ gap: 1, units: ['boss_velsara'] }]
    g.wave = 1

    g.update(step)
    const escorts = g.enemies.filter((e) => e.kind === 'gargoyle')
    equal(escorts.length, 2, 'must spawn exactly 2 escort gargoyles at <= 50% HP')
    equal(boss.escorted, true)
    equal(g.mission.waves[0]!.units.length, 1, 'must not mutate wave.units.length')
    for (const escort of escorts) {
      ok(escort.progress >= entryProgress, `escort progress ${escort.progress} >= entryProgress`)
      ok(
        escort.progress <= g.field.routeLength - 40,
        `escort progress ${escort.progress} <= routeLength - 40`,
      )
    }

    // Even if healed above 50% and damaged back below 50%, escorts never trigger a second time
    boss.hp = boss.maxHp!
    g.update(step)
    boss.hp = Math.floor(boss.maxHp! * 0.4)
    g.update(step)
    equal(g.enemies.filter((e) => e.kind === 'gargoyle').length, 2, 'escort summon must trigger strictly once')
  }

  // Boss defeat vs stage clear separation + enemy.death event payload
  const storage = new Map<string, string>()
  const store = new CampaignStore(() => ({
    getItem: (k) => storage.get(k) ?? null,
    setItem: (k, v) => {
      storage.set(k, v)
    },
  }))
  const deathEvents: Extract<BattleEvent, { type: 'enemy.death' }>[] = []
  const g = new Battle((event) => {
    if (event.type === 'enemy.death') {
      deathEvents.push(event)
      if (event.bossId) store.defeat(event.bossId)
    } else if (event.type === 'battle.win') {
      store.finish(g)
    }
  })
  g.mission.waves = [{ gap: 1, units: ['boss_velsara'] }]
  ok(g.launch())
  // Move boss past entry line directly
  g.approaching = []
  g.awaitingFirstEnemy = false
  const boss = makeEnemy(g, 'boss_velsara', 300, 10, foes.boss_velsara.hp)
  boss.hp = Math.floor(boss.maxHp! * 0.49)
  g.enemies = [boss]
  g.update(step) // triggers 2 escort gargoyles
  equal(g.enemies.filter((e) => e.kind === 'gargoyle').length, 2)

  // Kill boss -> bossId recorded immediately, but battle is NOT won while escorts remain alive
  g.hurt(boss, 'magic', 99999)
  equal(deathEvents.length, 1)
  deepEqual(deathEvents[0], {
    type: 'enemy.death',
    enemyId: 10,
    sourceKind: 'magic',
    bossId: 'boss_velsara',
    foeKind: 'boss_velsara',
    flying: true,
  })
  deepEqual(store.data.sets.bossesDefeated, ['boss_velsara'])
  g.update(step)
  equal(g.phase, 'running', 'battle must continue while escort gargoyles remain alive')

  // Escort leaks and defeats player -> bossesDefeated persists, campaignStars stays empty!
  g.lives = 1
  for (const escort of g.enemies) escort.progress = g.field.routeLength - 1
  g.update(step)
  equal(g.phase, 'lost')
  const saved = JSON.parse(storage.get(saveKey)!)
  deepEqual(saved.sets.bossesDefeated, ['boss_velsara'])
  deepEqual(saved.campaignStars, {})
})

test('enemy.death payload accurately populates foeKind and flying across ground, wraith, gargoyle, and boss_velsara', () => {
  const deaths: Extract<BattleEvent, { type: 'enemy.death' }>[] = []
  const g = new Battle((e) => {
    if (e.type === 'enemy.death') deaths.push(e)
  })
  const sample: readonly [FoeKind, boolean, string | undefined][] = [
    ['imp', false, undefined],
    ['ogre', false, undefined],
    ['wraith', false, undefined],
    ['gargoyle', true, undefined],
    ['boss_velsara', true, 'boss_velsara'],
  ]
  sample.forEach(([kind, flying, bossId], i) => {
    const e = makeEnemy(g, kind, 250, i + 1, 10)
    g.enemies.push(e)
    g.hurt(e, 'spell', 999)
    const ev = deaths.at(-1)!
    equal(ev.enemyId, i + 1)
    equal(ev.sourceKind, 'spell')
    equal(ev.foeKind, kind)
    equal(ev.flying, flying)
    equal(ev.bossId, bossId)
  })
})

test('off-screen portrait entry and approachOuterX fully cover Ch3 foes including hover height', () => {
  for (const [w, h, insets] of [
    [320, 568, { top: 20, bottom: 16 }],
    [390, 844, { top: 59, bottom: 34 }],
    [568, 320, { left: 47, right: 0, bottom: 21 }],
    [844, 390, { left: 47, right: 47, bottom: 21 }],
    [1280, 720, {}],
  ] as const) {
    const view = viewport(w, h, 2, insets)
    const reach = Math.max(view.width, view.height) / view.scale + 320
    const outerX = approachOuterX(reach, view.visible.left)
    for (const kind of ['ogre', 'gargoyle', 'wraith', 'boss_velsara'] as const) {
      const startProgress = entrance(view)(kind)
      const spawnWorldX = spawn.x + startProgress
      ok(outerX <= spawnWorldX, `${w}x${h} ${kind}: approachOuterX ${outerX} > spawn ${spawnWorldX}`)
      const pos = view.screen(point(spawnWorldX, spawn.y))
      if (view.portrait) {
        const hoverTop = pos.y + unitHoverOffset(kind) * unitScale(view) * view.scale
        ok(hoverTop > h, `${w}x${h} portrait ${kind}: hovered top ${hoverTop} peeks into canvas height ${h}`)
      } else {
        ok(pos.x < 0, `${w}x${h} landscape ${kind}: spawn x ${pos.x} peeks into canvas`)
      }
    }
  }
})

test('chart.ts supports Chapter 3 gloomwood parchment theme with independent palette and landmarks', () => {
  equal(resolveChartTheme(false), 'greenvale')
  equal(resolveChartTheme(0), 'greenvale')
  equal(resolveChartTheme(true), 'frostspine')
  equal(resolveChartTheme(1), 'frostspine')
  equal(resolveChartTheme(2), 'gloomwood')
  equal(resolveChartTheme('gloomwood'), 'gloomwood')
  deepEqual(chartPalette.gloomwood.landmarks, ['星树残柱', '腐沼栈桥', '暮影古树要塞'])
  ok(chartPalette.gloomwood.paper[0] !== chartPalette.greenvale.paper[0])
  ok(chartPalette.gloomwood.paper[0] !== chartPalette.frostspine.paper[0])

  // Render all 3 themes against a headless Canvas2D stub to verify zero throws & distinct color stops
  const prevDoc = globalThis.document
  const prevPath2D = globalThis.Path2D
  const prevDpr = globalThis.devicePixelRatio
  const stopsByTheme = new Map<string, string[]>()

  class StubPath2D {
    moveTo() {}
    lineTo() {}
    bezierCurveTo() {}
    ellipse() {}
    closePath() {}
  }

  let currentStops: string[] = []
  const makeCtx = () => ({
    lineCap: '',
    lineJoin: '',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    scale() {},
    save() {},
    restore() {},
    translate() {},
    rotate() {},
    fillRect() {},
    fill() {},
    stroke() {},
    clip() {},
    setLineDash() {},
    createRadialGradient() {
      return {
        addColorStop(_o: number, color: string) {
          currentStops.push(color)
        },
      }
    },
    createLinearGradient() {
      return {
        addColorStop(_o: number, color: string) {
          currentStops.push(color)
        },
      }
    },
  })

  Object.defineProperty(globalThis, 'devicePixelRatio', { value: 1, configurable: true })
  Object.defineProperty(globalThis, 'Path2D', { value: StubPath2D, configurable: true })
  Object.defineProperty(globalThis, 'document', {
    value: {
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => makeCtx(),
        toDataURL: () => 'data:image/png;base64,stub',
      }),
    },
    configurable: true,
  })

  try {
    const pins = [point(0.2, 0.5), point(0.5, 0.42), point(0.8, 0.59)]
    for (const theme of ['greenvale', 'frostspine', 'gloomwood'] as const) {
      currentStops = []
      const url = drawChart(800, 500, pins, theme)
      equal(url, 'data:image/png;base64,stub')
      stopsByTheme.set(theme, currentStops.slice(0, 3))
    }
    deepEqual(stopsByTheme.get('greenvale'), [...chartPalette.greenvale.paper])
    deepEqual(stopsByTheme.get('frostspine'), [...chartPalette.frostspine.paper])
    deepEqual(stopsByTheme.get('gloomwood'), [...chartPalette.gloomwood.paper])
  } finally {
    Object.defineProperty(globalThis, 'document', { value: prevDoc, configurable: true })
    Object.defineProperty(globalThis, 'Path2D', { value: prevPath2D, configurable: true })
    Object.defineProperty(globalThis, 'devicePixelRatio', { value: prevDpr, configurable: true })
  }
})

test('achievement integration: flying kills increment ach.combat.anti_air_50, ground/wraith kills do not, boss_velsara & ch3 bestiary tracked', () => {
  const mem = new Map<string, string>()
  const store = new CampaignStore(() => ({
    getItem: (k) => mem.get(k) ?? null,
    setItem: (k, v) => {
      mem.set(k, v)
    },
  }))
  const unlocked: string[] = []
  store.onUnlock = (entry) => unlocked.push(entry.id)
  const game: Battle = new Battle((event) => store.observe(game, event), first)
  game.phase = 'running'

  let seq = 100
  // Kill 3 ground enemies including ch3 ogre and low-hover ground wraith: must NOT credit anti_air_50
  for (const kind of ['imp', 'ogre', 'wraith'] as const) {
    const e = makeEnemy(game, kind, 280, ++seq, 10)
    game.enemies.push(e)
    game.hurt(e, 'bow', 100)
  }
  equal(store.data.progress['ach.combat.kill_1000'], 3)
  equal(store.data.progress['ach.combat.anti_air_50'], undefined)
  equal(store.data.unlocked['ach.combat.anti_air_50'], undefined)

  // Kill 49 flying gargoyles: progresses to 49/50 without unlocking yet
  for (let i = 0; i < 49; i++) {
    const e = makeEnemy(game, 'gargoyle', 280, ++seq, 10)
    game.enemies.push(e)
    game.hurt(e, 'bow', 100)
  }
  equal(store.data.progress['ach.combat.kill_1000'], 52)
  equal(store.data.progress['ach.combat.anti_air_50'], 49)
  equal(store.data.unlocked['ach.combat.anti_air_50'], undefined)

  // 50th flying kill via boss_velsara: unlocks anti_air_50 AND records boss_velsara in bossesDefeated
  const boss = makeEnemy(game, 'boss_velsara', 280, ++seq, 10)
  game.enemies.push(boss)
  game.hurt(boss, 'magic', 500)
  equal(store.data.progress['ach.combat.kill_1000'], 53)
  equal(store.data.progress['ach.combat.anti_air_50'], 50)
  ok(store.data.unlocked['ach.combat.anti_air_50'])
  ok(unlocked.includes('ach.combat.anti_air_50'))
  ok(store.data.sets.bossesDefeated.includes('boss_velsara'))

  // Bestiary roster recognizes ch3 regular foes and boss_velsara distinctly
  equal(bookProgress(['ogre', 'gargoyle', 'wraith', 'boss_velsara']), 4)
})
