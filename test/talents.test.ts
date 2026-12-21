import { test } from 'node:test'
import { deepEqual, equal, ok } from 'node:assert/strict'
import { Battle, type Enemy } from '../src/battle/game.ts'
import { forms } from '../src/battle/growth.ts'
import { fire, impact } from '../src/battle/arsenal.ts'
import { updatePowers } from '../src/battle/abilities.ts'
import { towerKinds } from '../src/battle/roster.ts'
import { first, storyIds, available } from '../src/campaign/rules.ts'
import { balance, earnedStars, talentAchievement, talentIds, type Talents } from '../src/campaign/talents.ts'
import { CampaignStore, saveKey } from '../src/save/campaign.ts'
import { decode, fresh } from '../src/save/schema.ts'
import { point } from '../src/world.ts'
import { step } from '../src/clock.ts'
import { waitForContact } from './entry-steps.ts'

const six = Object.fromEntries(storyIds.slice(0, 6).map((id) => [id, 3]))
const progress = { heroXp: 80, campaignStars: six }

function memory(initial: unknown) {
  const map = new Map([[saveKey, JSON.stringify(initial)]])
  const open = () => new CampaignStore(() => ({
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => { map.set(key, value) },
  }))
  return { map, open }
}

test('legacy saves keep best stars, independent badges and challenge access after spending', async () => {
  const { map, open } = memory({})
  map.delete(saveKey)
  map.set('ember-bastion:campaign:v1', JSON.stringify({
    version: 1,
    stars: { 'stage-1': 3, 'stage-3': 1, 'secret-01': 3 },
    challengeBadges: { iron: ['stage-1'], heroic: ['stage-1'] },
  }))
  const store = open()
  deepEqual(balance(store.data), { total: 4, spent: 0, free: 4 })
  equal(await store.changeTalents('camp', 0), 'ok')
  equal(await store.changeTalents('camp', 1), 'ok')
  const raw = map.get(saveKey)
  equal(await store.changeTalents('camp', 2), 'poor')
  equal(map.get(saveKey), raw)
  const reloaded = open().data
  deepEqual(reloaded.campaignStars, { 'stage-01': 3, 'stage-04': 1 })
  deepEqual(reloaded.challengeBadges, { iron: ['stage-01'], heroic: ['stage-01'] })
  deepEqual(balance(reloaded), { total: 4, spent: 3, free: 1 })
  ok(available({ ...first, mode: 'iron' }, reloaded))
  ok(available({ ...first, stage: 'stage-02' }, reloaded))
  deepEqual(decode({ version: 2, ...progress }).talents, {})
  const dirty = { ...six, 'stage-07': 4, 'stage-08': 1.5, 'secret-01': 3 }
  equal(earnedStars(dirty), 18)
})

test('stale confirmations cannot double spend, undo a reset or erase another tab’s progress', async () => {
  const { open, map } = memory({ ...fresh(), ...progress })
  const a = open(), b = open()
  deepEqual(await Promise.all([a.changeTalents('bow', 0), b.changeTalents('magic', 0)]), ['ok', 'stale'])
  const old = map.get(saveKey)
  equal(await a.changeTalents('bow', 0), 'stale')
  equal(map.get(saveKey), old)
  b.discover('egg.s01.windmill_meal')
  equal(await a.changeTalents('bow', 1), 'ok')
  equal(await b.changeTalents('reset', 1), 'stale')
  const game = new Battle(undefined, first, b.data)
  equal(await a.changeTalents('reset', 2), 'ok')
  equal(await b.changeTalents('bow', 2), 'stale')
  game.phase = 'won'
  game.lives = 5
  b.finish(game)
  deepEqual(open().data.easterEggsFound, ['egg.s01.windmill_meal'])
  deepEqual(balance(open().data), { total: 18, spent: 0, free: 18 })
  equal(open().data.progress[talentAchievement], 3)
  equal(await b.changeTalents('reset', 3), 'empty')
  equal(await b.changeTalents('constructor' as 'bow', 3), 'invalid')
  equal(game.talents.bow, 2)
  equal(new Battle(undefined, first, open().data).talents.bow, undefined)
  map.set(saveKey, JSON.stringify({ version: 3 }))
  await b.changeTalents('magic', 3)
  equal(b.status, 'session')
  equal(map.get(saveKey), '{"version":3}')
})

test('bad levels, unknown tracks and overspending never grant free combat bonuses', () => {
  const data = { version: 2, heroXp: 0, campaignStars: { 'stage-01': 1 } }
  for (const talents of [{ bow: 4 }, { bow: -1 }, { bow: 0.5 }, { bow: '1' }, { bow: 1, magic: 1 }, { secret: 1 }]) {
    deepEqual(decode({ ...data, talents }).talents, {})
    deepEqual(new Battle(undefined, first, { ...data, talents: talents as Talents }).talents, {})
  }
})

// Only the model has a twelve-stage fixture. Browser acceptance uses six real stage IDs.
test('24, 25 and 36 spent stars survive reload and reset, repeated respecs cannot farm the achievement', async () => {
  const { open } = memory({ ...fresh(), campaignStars: Object.fromEntries(storyIds.map((id) => [id, 3])) })
  const buy = async (id: keyof Talents) => {
    const store = open()
    equal(await store.changeTalents(id, store.data.talentRevision), 'ok')
  }
  const reset = async () => {
    const store = open()
    equal(await store.changeTalents('reset', store.data.talentRevision), 'ok')
    equal(balance(open().data).free, 36)
  }
  for (let pass = 0; pass < 2; pass++) {
    for (const id of talentIds.slice(0, 4)) for (let n = 0; n < 3; n++) await buy(id)
    equal(balance(open().data).spent, 24)
    equal(open().data.unlocked[talentAchievement], undefined)
    if (!pass) await reset()
  }
  await buy('rain')
  const milestone = open().data
  equal(balance(milestone).spent, 25)
  equal(milestone.progress[talentAchievement], 25)
  const stamp = milestone.unlocked[talentAchievement]
  ok(stamp)
  await reset()
  equal(open().data.progress[talentAchievement], 25)
  equal(open().data.unlocked[talentAchievement], stamp)
  for (const id of talentIds) for (let n = 0; n < 3; n++) await buy(id)
  const full = open()
  deepEqual(balance(full.data), { total: 36, spent: 36, free: 0 })
  equal(await full.changeTalents('rain', full.data.talentRevision), 'max')
  await reset()
  equal(open().data.progress[talentAchievement], 36)
  equal(open().data.unlocked[talentAchievement], stamp)
})

test('each of 20 base forms, all ranks, both branches, costs, HP and no bonus stacking', () => {
  const pristine = structuredClone(forms)
  for (const kind of towerKinds) for (const branch of ['a', 'b'] as const) {
    for (let rank = 0; rank <= 3; rank++) {
      const game = new Battle(undefined, first, { ...progress, talents: { [kind]: rank } })
      game.gold = 600
      ok(game.build('ford', kind))
      const tower = game.built.get('ford')!
      for (const index of [0, 1, 2, branch === 'a' ? 3 : 4]) {
        if (index) ok(game.upgrade('ford', index < 3 ? 'upgrade' : branch))
        const raw = forms[kind][index]!
        if (!rank) equal(tower.form, raw)
        equal(tower.form.range, raw.range + (kind === 'bow' ? Math.round(raw.range * rank * 3 / 100) : 0))
        equal(tower.form.damage, raw.damage + (kind === 'magic' || kind === 'mortar' ? Math.round(raw.damage * rank * (kind === 'magic' ? 4 : 5) / 100) : 0))
        equal(tower.form.hp, raw.hp + (kind === 'camp' ? Math.round(raw.hp * rank * 6 / 100) : 0))
        equal(tower.form.cost, raw.cost)
        for (const g of tower.guards) {
          equal(g.hp, tower.form.hp)
          equal(g.maxHp, tower.form.hp)
        }
      }
    }
  }
  deepEqual(forms, pristine)
})

function enemy(game: Battle, id = 1): Enemy {
  return { id, hp: 1000, kind: 'imp', attack: 1, heal: 0, hit: 0, lane: 0, progress: 0, pos: game.field.onRoad(40) }
}

test('range, magic beam, splash, chain lightning, lava and golem use only their own modifiers', () => {
  for (const kind of ['bow', 'magic', 'mortar'] as const) {
    for (const branch of ['a', 'b'] as const) {
      const b = new Battle(undefined, first, { ...progress, talents: { [kind]: 3, camp: 3 } })
      b.gold = 600
      ok(b.build('ford', kind))
      for (const upgrade of ['upgrade', 'upgrade', branch] as const) ok(b.upgrade('ford', upgrade))
      const tower = b.built.get('ford')!
      const e = enemy(b), other = enemy(b, 2)
      e.pos = other.pos = point(tower.site.x + (kind === 'bow' ? tower.form.range - 1 : 20), tower.site.y)
      b.enemies = [e, other]
      tower.volleys = 2
      ok(fire(b, tower, step))
      if (b.shots.length) impact(b, b.shots[0]!)
      equal(e.hp, 1000 - tower.form.damage)
      if (kind === 'mortar') {
        equal(other.hp, e.hp)
        if (branch === 'a') {
          updatePowers(b, 0.5, new Set())
          equal(e.hp, 1000 - tower.form.damage - 13)
        }
      }
      if (kind === 'magic' && branch === 'b') equal(tower.guards[0]!.hp, 160)
    }
  }
})

test('real meteor damage and militia HP scale once, iron and unavailable towers stay restricted', () => {
  for (let rank = 0; rank <= 3; rank++) {
    const data = { ...progress, talents: { rain: rank, aid: rank, magic: rank } }
    for (const mode of ['campaign', 'heroic', 'iron'] as const) {
      const game = new Battle(undefined, { ...first, mode }, data)
      ok(game.launch())
      equal(game.cast('rain', game.field.onRoad(40)), false)
      equal(game.hero.cooldown.rain, 0)
      waitForContact(game)
      const e = enemy(game)
      game.enemies = [e]
      equal(game.cast('rain', e.pos), mode !== 'iron')
      equal(game.cast('aid', e.pos), mode !== 'iron')
      equal(game.build('ford', 'magic'), mode === 'campaign')
      if (mode === 'iron') {
        deepEqual(game.talents, {})
        equal(game.hero.cooldown.rain + game.hero.cooldown.aid, 0)
        continue
      }
      deepEqual(game.aid[0]!.guards.map((g) => g.hp), [90 + 9 * rank, 90 + 9 * rank])
      game.aid = []
      updatePowers(game, 1.5, new Set())
      equal(e.hp, 1000 - 4 * (70 + Math.round(70 * rank * 7 / 100)))
    }
  }
})

test('outer ring waits only while closing, never beyond one interval or through a block', () => {
  for (const motion of ['in', 'out', 'blocked', 'slow', 'gate', 'priority']) {
    const game = new Battle(undefined, first, { ...progress, talents: { bow: 3 } })
    ok(game.build('ford', 'bow'))
    const tower = game.built.get('ford')!
    const e = enemy(game)
    const road = (p: number) => point(tower.site.x + 190 + (motion === 'out' ? p : -p), tower.site.y)
    game.mission.field = { ...game.field, onRoad: road, routeLength: motion === 'gate' ? 10 : 300 }
    e.pos = road(0)
    game.enemies = [e]
    if (motion === 'priority') {
      const close = enemy(game, 2)
      close.pos = road(20)
      e.progress = 1
      game.enemies.push(close)
      ok(fire(game, tower, step))
      equal(tower.target, close)
      continue
    }
    const immediate = motion === 'out' || motion === 'gate'
    equal(fire(game, tower, step), immediate)
    if (immediate) continue
    while (!tower.volleys && game.time < 1) {
      game.time += step
      if (motion !== 'blocked') e.progress += (motion === 'slow' ? 1 : 91) * step
      e.pos = road(e.progress)
      fire(game, tower, step)
    }
    equal(tower.volleys, 1)
    ok(game.time <= tower.form.interval + step)
    if (motion === 'blocked') equal(game.time, step)
    if (motion === 'slow') ok(game.time >= tower.form.interval)
  }
})

test('camp ranks 1..3 preserve targets, formation slots and blocking while scaling HP once', () => {
  const snapshot = (talents: Record<string, number>) => {
    const game = new Battle(undefined, first, { ...progress, talents })
    ok(game.build('ford', 'camp'))
    const tower = game.built.get('ford')!
    const e = enemy(game)
    e.pos = tower.rally
    game.enemies = [e]
    tower.guards.forEach((g, i) => { g.pos = point(e.pos.x + 40 - i * 5, e.pos.y) })
    const approachBlocked = new Set<Enemy>()
    game.skirmish(tower, step, approachBlocked)
    const approach = {
      targets: tower.guards.map((g) => g.target?.id ?? 0),
      positions: tower.guards.map((g) => ({ ...g.pos })),
      blocked: [...approachBlocked].map((foe) => foe.id),
    }
    tower.guards[0]!.pos = e.pos
    tower.guards[2]!.pos = point(e.pos.x + 16, e.pos.y)
    const engageBlocked = new Set<Enemy>()
    game.skirmish(tower, step, engageBlocked)
    return {
      hp: tower.guards.map((g) => g.maxHp),
      approach,
      engage: {
        targets: tower.guards.map((g) => g.target?.id ?? 0),
        positions: tower.guards.map((g) => ({ ...g.pos })),
        blocked: [...engageBlocked].map((foe) => foe.id),
      },
    }
  }
  const base = snapshot({})
  for (const rank of [1, 2, 3]) {
    const ranked = snapshot({ camp: rank })
    const expectedHp = forms.camp[0]!.hp + Math.round((forms.camp[0]!.hp * rank * 6) / 100)
    deepEqual(ranked.hp, [expectedHp, expectedHp, expectedHp])
    deepEqual(ranked.approach, base.approach)
    deepEqual(ranked.engage, base.engage)
  }
})
