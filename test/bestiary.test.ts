import { deepEqual, equal, ok } from 'node:assert/strict'
import { test } from 'node:test'
import { reconcile } from '../src/achievements/engine.ts'
import { eventToSfx } from '../src/audio/synth.ts'
import type { BattleEvent } from '../src/battle/events.ts'
import { Battle } from '../src/battle/game.ts'
import { entryProgress } from '../src/battle/path.ts'
import { bookIds, bookProgress } from '../src/bestiary/roster.ts'
import { first, storyIds, type Orders } from '../src/campaign/rules.ts'
import { step } from '../src/clock.ts'
import { CampaignStore, saveKey } from '../src/save/campaign.ts'
import { decode, fresh } from '../src/save/schema.ts'
import { waitForContact } from './entry-steps.ts'
import { chapterFourBook, chapterThreeSave } from './obsidian-save.ts'

const key = 'ach.collection.bestiary'
function fixture(seed?: unknown) {
  const memory = new Map<string, string>()
  if (seed) memory.set(saveKey, JSON.stringify(seed))
  const writes: string[] = []
  const open = () => new CampaignStore(() => ({
    getItem: (k) => memory.get(k) ?? null,
    setItem(k, v) {
      writes.push(k)
      memory.set(k, v)
    },
  }))
  const events: BattleEvent[] = []
  const start = (store: CampaignStore, order: Orders = first) => {
    const game: Battle = new Battle((event) => {
      if (event.type === 'enemy.enter') {
        ok(game.enemies.some((e) => e.kind === event.foeKind))
        equal(eventToSfx(event), null)
        events.push(event)
      }
      store.observe(game, event)
    }, order, store.data)
    return game
  }
  return { memory, writes, open, start, events }
}

test('the first combat tick records a type once, even across a fatal leak and retry', () => {
  const { start, open, writes, events } = fixture()
  const store = open()
  const game = start(store)
  ok(game.launch())
  while (game.approaching[0]!.progress < entryProgress) game.update(step)
  deepEqual([game.enemies, events, writes], [[], [], []])
  game.update(step)
  deepEqual(open().data.sets.bestiarySeen, ['imp'])
  equal(store.data.progress['ach.combat.kill_1000'], undefined)
  while (game.enemies.length < 2) game.update(step)
  equal(events.length, 1)
  game.lives = 1
  game.enemies[0]!.progress = game.field.routeLength
  game.update(step)
  equal(game.phase, 'lost')
  const retry = start(open())
  ok(retry.launch())
  waitForContact(retry)
  equal(events.length, 2)
  deepEqual(writes, [saveKey + ':backup', saveKey])
  deepEqual(open().data.sets.bestiarySeen, ['imp'])
})

test('escorts count at frame end, shards never count, and a sighting is not a victory or a kill', () => {
  const { start, open, events } = fixture()
  const game = start(open())
  ok(game.launch())
  const boss = game.approaching[0]!
  Object.assign(boss, { kind: 'boss_velsara', hp: 2000, maxHp: 5100, progress: entryProgress })
  game.update(step)
  equal(game.enemies.filter((e) => e.kind === 'gargoyle').length, 2)
  deepEqual(events, [{ type: 'enemy.enter', foeKind: 'boss_velsara' }, { type: 'enemy.enter', foeKind: 'gargoyle' }])
  boss.progress = game.field.routeLength
  game.update(step)
  equal(game.phase, 'lost')
  const after = open().data
  deepEqual(after.sets.bestiarySeen, ['boss_velsara', 'gargoyle'])
  deepEqual(after.sets.bossesDefeated, [])
  deepEqual(after.campaignStars, {})
  const retry = start(open())
  ok(retry.launch())
  const golem = retry.approaching[0]!
  Object.assign(golem, { kind: 'golem', progress: entryProgress })
  retry.update(step)
  retry.hurt(golem, 'spell', 9999)
  retry.update(step)
  equal(retry.enemies.filter((e) => e.kind === 'shard').length, 2)
  equal(events.length, 3)
  deepEqual(open().data.sets.bestiarySeen, ['boss_velsara', 'gargoyle', 'golem'])
})

test('only paid forms count, with distinct branches, and a cap blocks both specializations', () => {
  const seed = fresh()
  seed.campaignStars = Object.fromEntries(storyIds.map((id) => [id, 3]))
  reconcile(seed)
  const { start, open } = fixture(seed)
  const game = start(open(), { ...first, stage: 'stage-12', mode: 'heroic' })
  const site = game.field.sites[0]!.id
  ok(game.build(site, 'bow'))
  deepEqual(open().data.sets.bestiarySeen, ['archer_1'])
  ok(game.upgrade(site))
  deepEqual(open().data.sets.bestiarySeen, ['archer_1', 'archer_2'])
  ok(game.upgrade(site))
  for (const branch of ['a', 'b'] as const) equal(game.upgrade(site, branch), false)
  deepEqual(open().data.sets.bestiarySeen, ['archer_1', 'archer_2', 'archer_3'])
  const normal = start(open())
  normal.gold = 0
  equal(normal.build('ford', 'magic'), false)
  normal.gold = 200
  ok(normal.build('ford', 'bow') && normal.upgrade('ford') && normal.upgrade('ford'))
  equal(normal.upgrade('ford', 'b'), false)
  deepEqual(open().data.sets.lv4BranchesBuilt, [])
  for (const branch of ['b', 'a'] as const) {
    normal.gold = 500
    if (branch === 'a') ok(normal.build('ford', 'bow') && normal.upgrade('ford') && normal.upgrade('ford'))
    ok(normal.upgrade('ford', branch) && normal.sell('ford'))
  }
  const after = open().data
  deepEqual(after.sets.bestiarySeen, ['archer_1', 'archer_2', 'archer_3', 'archer_4b', 'archer_4a'])
  deepEqual(after.sets.lv4BranchesBuilt, ['archer_4b', 'archer_4a'])
})

test('34 distinct canonical entries only; either discovery path completes it once', () => {
  deepEqual(bookIds.toSorted(), chapterFourBook)
  for (const last of chapterFourBook) {
    const seen = [...chapterFourBook.filter((id) => id !== last), 'shard', 'unknown', 'archer_4', 'mage_5']
    const save = decode({ version: 2, sets: { bestiarySeen: [...seen, ...seen] }, progress: { [key]: 999 } })
    equal(bookProgress(seen), 33)
    deepEqual(reconcile(save), [])
    equal(save.sets.bestiarySeen.length, 33)
    equal(save.progress[key], 33)
  }
  for (const last of ['imp', 'archer_1']) {
    const { open, start, writes } = fixture({
      version: 2, sets: { bestiarySeen: chapterFourBook.filter((id) => id !== last) }, progress: { [key]: 33 },
    })
    const store = open()
    const notifications: string[] = []
    store.onUnlock = ({ id }) => notifications.push(id)
    let stamp: number | undefined
    for (let i = 0; i < 2; i++) {
      const game = start(store)
      if (last === 'imp') {
        ok(game.launch())
        waitForContact(game)
      } else ok(game.build('ford', 'bow'))
      const saved = open().data
      stamp ??= saved.unlocked[key]
      ok(stamp)
      equal(saved.unlocked[key], stamp)
      equal(saved.progress[key], 34)
      deepEqual(notifications, [key])
      deepEqual(writes, [saveKey + ':backup', saveKey])
    }
  }
})

test('silent v2 backfill is durable without new awards; no inference from stars, badges or unlocks', () => {
  const old = chapterThreeSave()
  old.sets.bestiarySeen = []
  delete old.progress[key]
  const { open, memory, writes } = fixture(old)
  const expected = chapterThreeSave()
  expected.unlocked = old.unlocked
  deepEqual(open().data, expected)
  deepEqual(JSON.parse(memory.get(saveKey)!), expected)
  deepEqual(JSON.parse(memory.get(saveKey + ':backup')!), old)
  deepEqual(open().data, expected)
  deepEqual(writes, [saveKey + ':backup', saveKey])
  for (const version of [1, 2]) {
    deepEqual(decode({ version }).sets.bestiarySeen, [])
    const save = decode({ ...old, version, sets: {
      bossesDefeated: ['boss_unknown', 'wolf', 'boss_skarg'],
      lv4BranchesBuilt: ['mage_4b', 'mage_4b', 'archer_3', 'artillery_4x', 'weird_4a'],
      bestiarySeen: ['brute', 'brute', 'shard', 'boss_foo', 'barracks_4a'],
    } })
    deepEqual(save.sets.bestiarySeen, ['brute', 'barracks_4a', 'boss_skarg', 'mage_1', 'mage_2', 'mage_3', 'mage_4b'])
  }
})

test('full historical proof restores only 24 entries; backup and quota failure preserve recovery', () => {
  const seed = chapterThreeSave()
  seed.campaignStars = Object.fromEntries(storyIds.map((id) => [id, 3]))
  seed.challengeBadges = { heroic: [...storyIds], iron: [...storyIds] }
  seed.sets.bossesDefeated.push('boss_valkorn')
  seed.sets.lv4BranchesBuilt = chapterFourBook.filter((id) => /_4[ab]$/.test(id))
  seed.sets.bestiarySeen = []
  seed.talentRevision = 18
  seed.talents = { bow: 3, camp: 3, magic: 3, mortar: 3, aid: 3, rain: 3 }
  seed.progress['ach.prog.upgrades_25'] = 36
  reconcile(seed)
  const { open, memory, writes } = fixture(seed)
  const migrated = open().data
  deepEqual(migrated.sets.bestiarySeen.toSorted(), chapterFourBook.filter((id) => id.includes('_')))
  equal(migrated.progress[key], 24)
  deepEqual(migrated.unlocked, seed.unlocked)
  deepEqual(migrated.talents, seed.talents)
  deepEqual(migrated.challengeBadges, seed.challengeBadges)
  equal(migrated.talentRevision, 18)
  deepEqual(open().data, migrated)
  equal(writes.length, 2)
  memory.set(saveKey, '{')
  const recovered = open()
  equal(recovered.status, 'recovered')
  deepEqual(recovered.data, migrated)
  equal(writes.length, 2)
  const full = new CampaignStore(() => ({
    getItem: () => JSON.stringify(seed),
    setItem: () => { throw new Error('quota') },
  }))
  equal(full.status, 'session')
  deepEqual(full.data, migrated)
})

test('stale tabs refresh before entry, build, upgrade or reset; a future version stays read-only', async () => {
  const { open, start, memory } = fixture(chapterThreeSave())
  const a = open(), b = open()
  const game = start(a), other = start(b)
  ok(other.build('ford', 'camp'))
  ok(game.launch())
  waitForContact(game)
  equal(await b.changeTalents('bow', 1), 'ok')
  ok(game.build('ford', 'bow'))
  equal(await b.changeTalents('reset', 2), 'ok')
  ok(game.upgrade('ford'))
  const after = open().data
  deepEqual(after.talents, {})
  equal(after.talentRevision, 3)
  deepEqual(after.sets.bestiarySeen.slice(3), ['barracks_1', 'imp', 'archer_1', 'archer_2'])
  memory.set(saveKey, '{"version":3}')
  const snapshot = new Map(memory)
  ok(other.launch())
  waitForContact(other)
  ok(start(open()).build('ford', 'magic'))
  deepEqual(memory, snapshot)
})
