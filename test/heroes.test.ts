import { deepEqual, equal, ok, throws } from 'node:assert/strict'
import { test } from 'node:test'
import { bookProgress, reconcile } from '../src/achievements/engine.ts'
import { guards, updatePowers } from '../src/battle/abilities.ts'
import type { BattleEvent } from '../src/battle/events.ts'
import { Battle, type Enemy } from '../src/battle/game.ts'
import { heroIds, heroUnlocked, powers, respawnSeconds, type HeroId } from '../src/battle/hero.ts'
import { entryProgress } from '../src/battle/path.ts'
import { foes, type FoeKind } from '../src/battle/roster.ts'
import { available, first, prepare, type Orders } from '../src/campaign/rules.ts'
import { step } from '../src/clock.ts'
import { CampaignStore, saveKey } from '../src/save/campaign.ts'
import { decode, fresh } from '../src/save/schema.ts'
import { point } from '../src/world.ts'
import { waitForContact } from './entry-steps.ts'

const [kaelen, elara, borrik] = heroIds
const trio = 'ach.prog.all_heroes'
const master = 'ach.prog.hero_max'
const backup = saveKey + ':backup'

function memory() {
  const records = new Map<string, string>()
  const writes: string[] = []
  const open = () => new CampaignStore(() => ({
    getItem: (k) => records.get(k) ?? null,
    setItem(k, v) {
      writes.push(k)
      records.set(k, v)
    },
  }))
  return { records, writes, open }
}

test('all three are free; orders default to Kaelen, never to the last UI selection', () => {
  const save = fresh()
  save.selectedHero = elara
  save.campaignStars[first.stage] = 3
  for (const mode of ['campaign', 'heroic', 'iron'] as const) {
    equal(prepare({ ...first, mode }, save).hero, kaelen)
    for (const hero of heroIds) {
      ok(heroUnlocked(hero))
      const game = new Battle(undefined, { ...first, hero, mode }, save)
      equal(game.hero.id, hero)
      equal(game.hero.xp, 0)
    }
    for (const invalid of [null, 'other', 'constructor', {}, 1]) {
      const order = { ...first, mode, hero: invalid as HeroId }
      equal(available(order, save), false)
      throws(() => prepare(order, save))
    }
  }
})

test('legacy XP and hero proof migrate independently of stars on a multi-hero save', () => {
  const old = { version: 2, campaignStars: { 'stage-01': 2 }, heroXp: 47 }
  deepEqual(decode(old).sets.heroesClearedWith, [kaelen])
  deepEqual(decode({ ...old, sets: { heroesClearedWith: [] } }).sets.heroesClearedWith, [])
  deepEqual(decode({ ...old, heroXpById: {} }).sets.heroesClearedWith, [])
  for (const [legacy, modern, expected] of [[47, 9, 47], [9, 89, 89], [99, -1, 90], [4.2, '20', 0]] as const) {
    const save = decode({
      ...old, heroXp: legacy, selectedHero: 'unknown',
      heroXpById: { [kaelen]: modern, [elara]: -10, [borrik]: 93, other: 72 },
      sets: { heroesClearedWith: [elara, 'unknown', elara], bestiarySeen: [...heroIds] },
    })
    equal(save.selectedHero, kaelen)
    equal(save.heroXp, expected)
    deepEqual(save.heroXpById, { [kaelen]: expected, [elara]: 0, [borrik]: 90 })
    deepEqual(save.sets.heroesClearedWith, [elara])
    equal(bookProgress(save.sets.bestiarySeen), 0)
    reconcile(save)
    equal(save.progress[master], 1)
    equal(save.progress[trio], 1)
  }
})

test('a healthy old main and backup stay byte-identical until selection changes; future is read-only', () => {
  const { records, writes, open } = memory()
  const seed = fresh()
  seed.heroXp = 89
  const { selectedHero, heroXpById, ...old } = seed
  const raw = JSON.stringify(old)
  records.set(saveKey, raw)
  records.set(backup, raw)
  for (let n = 0; n < 2; n++) {
    const store = open()
    deepEqual(store.data.heroXpById, { ...heroXpById, [kaelen]: 89 })
    store.selectHero(selectedHero)
    deepEqual(writes, [])
  }
  const store = open()
  store.selectHero(elara)
  equal(open().data.selectedHero, elara)
  equal(records.get(backup), raw)
  records.set(saveKey, '{"version":3}')
  store.selectHero(kaelen)
  open().selectHero(borrik)
  deepEqual(writes, [backup, saveKey])
  equal(records.get(backup), raw)
})

function deploy(store: CampaignStore, order: Orders) {
  const game = new Battle((event) => store.observe(game, event), order, store.data)
  return game
}

test('cross-tab selection, talent purchase, low-cap win, retries and challenge never swap the owner', async () => {
  const { open, writes } = memory()
  const a = open()
  a.selectHero(elara)
  const campaign = deploy(a, { ...first, hero: elara })
  campaign.hero.xp = 9
  campaign.phase = 'won'
  a.finish(campaign)
  const b = open()
  deepEqual(b.data.sets.heroesClearedWith, [elara])
  equal(b.data.heroXp, 0)
  equal(b.data.progress[trio], 1)
  const second = deploy(a, campaign.mission)
  equal(second.hero.xp, 9)
  b.selectHero(borrik)
  equal(await b.changeTalents('bow', 0), 'ok')
  const count = writes.length
  a.selectHero(elara)
  equal(writes.length, count)
  equal(a.data.selectedHero, borrik)
  second.hero.earn(true)
  equal(second.hero.level, 2)
  second.phase = 'won'
  a.finish(second)
  const stale = deploy(b, campaign.mission)
  stale.phase = 'won'
  b.finish(stale)
  const retry = deploy(b, second.mission)
  equal(retry.hero.id, elara)
  equal(retry.hero.xp, 11)
  retry.hero.earn(true)
  retry.phase = 'lost'
  b.finish(retry)
  for (const mode of ['heroic', 'iron'] as const) {
    const challenge = deploy(b, { ...first, mode, hero: borrik })
    challenge.hero.earn(true)
    challenge.phase = 'won'
    b.finish(challenge)
  }
  const save = open().data
  deepEqual(save.talents, { bow: 1 })
  deepEqual(save.heroXpById, { [kaelen]: 0, [elara]: 11, [borrik]: 4 })
  deepEqual(save.sets.heroesClearedWith, [elara])
  equal(save.selectedHero, borrik)
  for (const hero of [borrik, kaelen, kaelen]) {
    const game = deploy(a, { ...first, hero })
    game.phase = 'won'
    a.observe(game, { type: 'battle.win' })
    a.finish(game)
  }
  const latest = open().data
  equal(latest.progress[trio], 3)
  deepEqual(latest.sets.heroesClearedWith, [elara, borrik, kaelen])
  ok(latest.unlocked[trio])
  latest.unlocked[trio] = 123
  reconcile(latest)
  equal(latest.unlocked[trio], 123)
})

test('a live level ten award survives a loss, without banking XP; replay cannot lower it', () => {
  const { open, records } = memory()
  const seed = fresh()
  seed.campaignStars['stage-07'] = 1
  seed.heroXpById[elara] = 89
  records.set(saveKey, JSON.stringify(seed))
  const store = open()
  const game = deploy(store, { ...first, hero: elara, stage: 'stage-08' })
  game.launch()
  waitForContact(game)
  game.hurt(game.enemies[0]!, 'hero', 1000)
  equal(game.hero.level, 10)
  const stamp = store.data.unlocked[master]
  ok(stamp)
  equal(store.data.progress[master], 1)
  game.phase = 'lost'
  store.finish(game)
  const earlier = deploy(store, { ...first, hero: elara })
  equal(earlier.hero.xp, 20)
  earlier.phase = 'won'
  store.finish(earlier)
  const saved = open().data
  equal(saved.unlocked[master], stamp)
  equal(saved.progress[master], 1)
  equal(saved.heroXpById[elara], 89)
  equal(saved.heroXp, 0)
})

function combat(hero: HeroId) {
  const events: BattleEvent[] = []
  const game = new Battle((e) => events.push(e), { ...first, hero })
  game.launch()
  waitForContact(game)
  game.enemies = []
  const progress = game.field.routeLength * game.field.startFraction
  function foe(kind: FoeKind, offset = 0): Enemy {
    const e = {
      kind, id: game.enemies.length + 1, lane: 0, pos: game.field.onRoad(progress + offset),
      progress: progress + offset, hp: foes[kind].hp, attack: 0, heal: 2, hit: 0,
    }
    game.enemies.push(e)
    return e
  }
  return { game, foe, events }
}

test('new skills require contact, ownership, valid target and life; iron bans only global spells', () => {
  for (const hero of [elara, borrik]) {
    const game = new Battle(undefined, { ...first, hero, mode: 'iron' },
      { heroXp: 0, campaignStars: { 'stage-01': 3 } })
    const h = game.hero
    const [q, e] = h.spec.skills
    equal(game.cast(q, h.pos), false)
    game.launch()
    for (const skill of [q, e]) {
      equal(game.cast(skill, h.pos), false)
      equal(h.remaining(skill), 0)
    }
    waitForContact(game)
    for (const skill of ['rain', 'aid', 'horn', 'slash', q] as const)
      equal(game.cast(skill, h.pos), false)
    equal(game.cast(e, point(-1, 0)), false)
    equal(h.remaining(e), 0)
    const target = game.enemies[0]!
    h.pos = h.destination = target.pos
    ok(game.cast(e, h.pos))
    ok(game.cast(q, h.pos))
    equal(h.remaining(q), powers[q].cd)
    equal(game.cast(q, h.pos), false)
    h.tick(powers[e].cd)
    equal(h.remaining(e), 0)
    h.hurt(1000)
    for (const skill of [q, e, 'move'] as const) equal(game.cast(skill, h.pos), false)
    h.tick(respawnSeconds)
    equal(h.hp, h.maxHp)
    ok(game.cast('move', h.pos))
  }
})

test('Elara hits air and uses resistance, not armor; roots do not prevent targeting', () => {
  const { game, foe, events } = combat(elara)
  const h = game.hero
  const air = foe('gargoyle', 150)
  updatePowers(game, step, new Set())
  equal(air.hp, 135 - Math.round(20 * 0.85))
  ok(h.ranged)
  const boss = foe('boss_velsara', 140)
  equal(game.cast('roots', air.pos), false)
  const shaman = foe('shaman', 130)
  const knight = foe('knight', 125)
  const imp = foe('imp', 155)
  const outside = foe('imp', 155)
  outside.progress = entryProgress - 1
  ok(game.cast('roots', shaman.pos))
  ok(game.cast('starfall', shaman.pos))
  equal(knight.hp, 150 - 69)
  equal(shaman.hp, 110 - Math.round(69 * 0.45))
  equal(boss.hp, 5100 - Math.round(69 * 0.64))
  equal(air.root, undefined)
  equal(boss.root, undefined)
  equal(outside.hp, 39)
  equal(outside.root, undefined)
  equal(h.xp, 2)
  const death = events.find((e) => e.type === 'enemy.death')
  ok(death?.type === 'enemy.death' && death.enemyId === imp.id && death.sourceKind === 'hero' && !death.spellId)
  deepEqual(events.filter((e) => e.type === 'hero.skill').map((e) => e.heroId), [elara, elara])
  game.enemies = [knight]
  const start = knight.progress
  h.cool = 0
  game.update(step)
  equal(knight.progress, start)
  equal(knight.hp, 61)
  h.cool = 10
  for (let n = 0; n < 242; n++) game.update(step)
  ok(knight.progress > start)
  const close = foe('brute', 30)
  const blocked = new Set<Enemy>()
  updatePowers(game, step, blocked)
  ok(blocked.has(close) && h.hp < h.maxHp)
})

test('Borrik cannot hit air; stun halts march and attacks against guards and heroes, not boss timers', () => {
  const { game, foe } = combat(borrik)
  const h = game.hero
  const air = foe('gargoyle')
  updatePowers(game, step, new Set())
  equal(air.hp, 135)
  equal(game.cast('quake', h.pos), false)
  const boss = foe('boss_grulk', 80)
  const target = foe('ogre', 10)
  const start = target.progress
  ok(game.cast('quake', h.pos))
  equal(air.hp, 135)
  ok(boss.hp < foes.boss_grulk.hp)
  equal(boss.stun, undefined)
  ok(target.stun)
  game.update(step)
  ok(boss.roar && boss.roar < 2.6)
  equal(h.hp, h.maxHp)
  const squad = { guards: guards(target.pos, 99, 1), rally: target.pos, time: 1 }
  game.skirmish(squad, step, new Set())
  equal(squad.guards[0]!.hp, 99)
  h.pos = h.destination = game.field.onRoad(start - 300)
  for (let i = 0; i < 118; i++) game.update(step)
  equal(target.progress, start)
  for (let i = 0; i < 4; i++) game.update(step)
  ok(target.progress > start)
  game.skirmish(squad, step, new Set())
  ok(squad.guards[0]!.hp < 99)
})

test('bulwark expires on simulation time or death, never survives revive', () => {
  const { game } = combat(borrik)
  const h = game.hero
  ok(game.cast('bulwark', h.pos))
  h.hurt(50)
  equal(h.hp, h.maxHp - 20)
  h.tick(6)
  h.hurt(50)
  equal(h.hp, h.maxHp - 70)
  h.tick(16)
  ok(game.cast('bulwark', h.pos))
  h.hurt(1000)
  equal(h.shield, 0)
  h.tick(respawnSeconds)
  equal(h.hp, h.maxHp)
  equal(h.remaining('bulwark'), 12)
})
