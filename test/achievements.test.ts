import { test } from 'node:test'
import { deepEqual, equal, ok } from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { entries, sections, type AchievementId } from '../src/achievements/catalog.ts'
import { bookProgress, investment, reconcile } from '../src/achievements/engine.ts'
import { Battle, type Enemy } from '../src/battle/game.ts'
import { updatePowers } from '../src/battle/abilities.ts'
import { towerKinds } from '../src/battle/roster.ts'
import { first, storyIds, type Orders } from '../src/campaign/rules.ts'
import { CampaignStore, saveKey } from '../src/save/campaign.ts'
import { decode, fresh, mainEggIds } from '../src/save/schema.ts'
import { waitForContact } from './entry-steps.ts'

function fixture(raw?: unknown) {
  const memory = new Map<string, string>()
  if (raw) memory.set(saveKey, JSON.stringify(raw))
  const open = () => new CampaignStore(() => ({
    getItem: (key) => memory.get(key) ?? null,
    setItem: (key, value) => { memory.set(key, value) },
  }))
  const store = open()
  const earned: AchievementId[] = []
  store.onUnlock = (entry) => earned.push(entry.id)
  const start = (orders: Orders = first) => {
    const game: Battle = new Battle((e) => store.observe(game, e), orders, store.data)
    return game
  }
  function win(game: Battle, lives = game.lives) {
    game.phase = 'won'
    game.lives = lives
    store.observe(game, { type: 'battle.win' })
  }
  return { memory, store, earned, open, start, win }
}

test('the catalog matches every stable ID and scope in v2.1, sealed titles stay separate from clues', () => {
  const doc = readFileSync(new URL('../docs/easter-eggs-achievements.md', import.meta.url), 'utf8')
  const rows = doc.split('\n').filter((line) => /^\| [*]*`ach\./.test(line))
  equal(entries.length, 41)
  equal(new Set(entries.map((e) => e.id)).size, 41)
  equal(rows.length, 41)
  for (const [i, entry] of entries.entries()) {
    const row = rows[i]!
    ok(row.includes('`' + entry.id + '`'))
    ok(row.includes('`' + entry.scope + '`'))
    equal(row.includes('secret: true'), entry.secret)
    if (entry.secret) ok(row.includes('「' + entry.hint + '」'))
  }
  deepEqual(Object.keys(sections).map((c) => entries.filter((e) => e.category === c).length), [10, 13, 12, 6])
})

test('13 real main discoveries, repeat and reload, both secret gates and no cyclic unlock', () => {
  const { store, earned, open } = fixture()
  const current = [...mainEggIds].filter((id) => /^egg\.s0[1-6]\./.test(id))
  const source = readFileSync(new URL('../src/campaign/discoveries.ts', import.meta.url), 'utf8')
  equal(current.length, 13)
  deepEqual(new Set(source.match(/egg\.s0[1-6]\.[a-z_]+/g)), new Set(current))
  for (const id of current) {
    store.discover(id)
    store.discover(id)
  }
  const saved = open().data
  equal(earned.length, 9)
  equal(new Set(earned).size, 9)
  equal(saved.progress['ach.egg.all'], 13)
  deepEqual(saved.secretStages, { unlocked: ['secret-01', 'secret-02'], cleared: [] })
  deepEqual(saved.unlocked, store.data.unlocked)
  const model = fresh()
  model.easterEggsFound = ['egg.sec01.sleeping_drake', 'egg.sec02.constellation_owl', 'egg.invalid']
  model.secretStages.cleared = ['secret-01', 'secret-02']
  deepEqual(reconcile(model), [])
  deepEqual(model.secretStages.unlocked, [])
  model.easterEggsFound = [...mainEggIds]
  model.secretStages.cleared = []
  reconcile(model)
  equal(model.progress['ach.egg.all'], 26)
  equal(model.unlocked['ach.egg.secret_stages'], undefined)
  model.easterEggsFound.push('egg.sec01.sleeping_drake', 'egg.sec02.constellation_owl')
  model.secretStages.cleared = ['secret-01', 'secret-02']
  deepEqual(reconcile(model).map((e) => e.id), ['ach.egg.all', 'ach.egg.secret_stages'])
})

test('actual deaths persist through loss, retries reset IDs, and a victory alone never credits a boss', () => {
  const { store, open, start, win, earned } = fixture()
  const won = start()
  win(won)
  deepEqual(store.data.sets.bossesDefeated, [])
  for (let n = 0; n < 2; n++) {
    const game = start()
    const e = foe(game, 1)
    e.kind = 'boss_grulk'
    game.hurt(e, 'hero', 4000)
    game.hurt(e, 'hero', 4000)
    store.observe(game, { type: 'enemy.death', enemyId: 1, bossId: 'boss_grulk' })
    game.phase = 'lost'
    store.observe(game, { type: 'battle.lose' })
    store.observe(game, { type: 'enemy.death', enemyId: 2 })
    equal(open().data.progress['ach.combat.kill_1000'], n + 1)
  }
  equal(earned.filter((id) => id === 'ach.combat.first_blood').length, 1)
  deepEqual(open().data.sets.bossesDefeated, ['boss_grulk'])
  for (const id of ['boss_skarg', 'boss_unknown', 'boss_velsara', 'boss_velsara']) store.defeat(id)
  equal(store.data.progress['ach.combat.all_bosses'], 3)
  store.defeat('boss_valkorn')
  ok(store.data.unlocked['ach.combat.all_bosses'])
})

function foe(game: Battle, id: number): Enemy {
  return { id, hp: 1, kind: 'imp', attack: 1, heal: 0, hit: 0, lane: 0, progress: 220, pos: game.field.onRoad(220) }
}

test('one meteor cast can reach eight on real waves before a loss without replaying the reward', () => {
  const { start, store, open, earned } = fixture()
  const game = start({ ...first, difficulty: 'casual' })
  for (const site of ['ford', 'antler', 'pine']) ok(game.build(site, 'camp'))
  for (let step = 0; !game.ended && step < 6000; step++) {
    if (game.canLaunch) ok(game.launch())
    if (step === 2275) ok(game.cast('rain', { x: 378, y: 350 }))
    game.update(1 / 60)
  }
  equal(game.phase, 'lost')
  const key = 'ach.combat.ember_rain_8'
  ok(store.data.unlocked[key])
  equal(open().data.unlocked[key], store.data.unlocked[key])
  equal(earned.filter((id) => id === key).length, 1)
  deepEqual(store.data.campaignStars, {})
})

test('one real meteor cast, two partial casts, summoned militia and camp kills use independent counters', () => {
  const { start, store, earned } = fixture()
  const game = start()
  ok(game.launch())
  waitForContact(game)
  let id = 0
  const cast = (n: number) => {
    game.hero.cooldown.rain = 0
    game.enemies = Array.from({ length: n }, () => foe(game, ++id))
    ok(game.cast('rain', game.enemies[0]!.pos))
    updatePowers(game, 1.5, new Set())
  }
  cast(7)
  cast(1)
  equal(store.data.unlocked['ach.combat.ember_rain_8'], undefined)
  cast(8)
  ok(earned.includes('ach.combat.ember_rain_8'))
  game.hurt(foe(game, ++id), 'camp', 40)
  equal(store.data.progress['ach.combat.militia_100'], undefined)
  const e = foe(game, ++id)
  game.enemies = [e]
  ok(game.cast('aid', e.pos))
  game.skirmish(game.aid[0]!, 1, new Set())
  equal(store.data.progress['ach.combat.militia_100'], 1)
  for (let n = 1; n < 100; n++)
    store.observe(game, { type: 'enemy.death', spellId: 'aid', enemyId: ++id, flying: n <= 50 })
  for (; id < 1000;) store.observe(game, { type: 'enemy.death', enemyId: ++id })
  for (const key of ['kill_100', 'kill_1000', 'militia_100', 'anti_air_50'])
    ok(store.data.unlocked['ach.combat.' + key])
})

test('all eight branches are unique, sold towers still count, four kinds must coexist, peak survives sales', () => {
  const { start, store, win } = fixture()
  const game = start()
  game.gold = 10000
  for (const kind of towerKinds) for (const branch of ['a', 'b'] as const) {
    ok(game.build('ford', kind))
    ok(game.upgrade('ford'))
    ok(game.upgrade('ford'))
    ok(game.upgrade('ford', branch))
    ok(game.sell('ford'))
  }
  equal(store.data.sets.lv4BranchesBuilt.length, 8)
  ok(store.data.unlocked['ach.prog.all_8_lv4'])
  equal(store.data.unlocked['ach.combat.four_towers'], undefined)
  for (const [i, kind] of ([...towerKinds, 'bow', 'bow'] as const).entries())
    ok(game.build(game.field.sites[i]!.id, kind))
  ok(store.data.unlocked['ach.combat.four_towers'])
  for (const tower of game.built.values()) if (tower.kind !== 'bow') ok(game.sell(tower.site.id))
  store.observe(game, { type: 'enemy.leak', enemyId: 1 })
  win(game, 19)
  for (const key of ['perfect_stage', 'only_archer', 'max_5_towers'])
    equal(store.data.unlocked['ach.challenge.' + key], undefined)
  const retry = start()
  ok(retry.build('ford', 'bow'))
  win(retry, 1)
  ok(store.data.unlocked['ach.combat.one_hp_win'])
  ok(store.data.unlocked['ach.challenge.only_archer'])
  ok(store.data.unlocked['ach.challenge.max_5_towers'])
  const pair = start()
  ok(pair.build('ford', 'camp'))
  ok(pair.build(pair.field.sites.find((s) => s.id !== 'ford')!.id, 'mortar'))
  win(pair)
  ok(store.data.unlocked['ach.challenge.steel_powder'])
  ok(store.data.unlocked['ach.challenge.perfect_stage'])
})

test('all subsequent launches must be manual, a single wave or an early loss never qualifies', () => {
  const { start, store, win } = fixture({ ...fresh(), campaignStars: { 'stage-01': 3 } })
  for (const mode of ['heroic', 'iron'] as const) {
    const game = start({ ...first, mode })
    win(game, 1)
    win(game, 1)
    deepEqual(store.data.challengeBadges[mode], ['stage-01'])
  }
  equal(store.data.unlocked['ach.combat.one_hp_win'], undefined)
  equal(store.data.unlocked['ach.challenge.perfect_stage'], undefined)
  equal(store.data.unlocked['ach.combat.early_waves'], undefined)
  for (const omit of [true, false]) {
    const game = start({ ...first, difficulty: 'veteran' })
    for (let i = 1; i <= game.mission.waves.length; i++) {
      game.untilWave = 10
      ok(game.launch(!omit || i !== 2))
    }
    win(game)
    equal(!!store.data.unlocked['ach.combat.early_waves'], !omit)
    ok(store.data.unlocked['ach.challenge.veteran_one'])
  }
  deepEqual(store.data.campaignStars, { 'stage-01': 3 })
})

test('v1/v2 restore known aggregate proof silently, cross-tab writes merge and future saves remain intact', () => {
  const { store, open, earned, memory } = fixture({
    version: 1, stars: { 'stage-1': 3 }, challengeBadges: { heroic: ['stage-1'] },
    clears: { 'stage-1': { campaign: ['veteran'] } },
  })
  ok(store.data.unlocked['ach.challenge.heroic_one'])
  ok(store.data.unlocked['ach.challenge.veteran_one'])
  equal(store.data.unlocked['ach.challenge.perfect_stage'], undefined)
  deepEqual(earned, [])
  const b = open()
  store.discover('egg.s01.fluffy_sheep')
  b.defeat('boss_skarg')
  store.discover('egg.s02.bridge_warden')
  deepEqual(open().data.sets.bossesDefeated, ['boss_skarg'])
  const backup = memory.get(saveKey + ':backup')
  memory.set(saveKey, '{"version":3}')
  store.discover('egg.s03.sleepy_oak')
  open().defeat('boss_grulk')
  equal(memory.get(saveKey), '{"version":3}')
  equal(memory.get(saveKey + ':backup'), backup)
})

test('isolated future progress requires real sets, 24/25/36 simultaneous stars, reset never rolls back', () => {
  let save = fresh()
  const key = 'ach.prog.upgrades_25'
  investment(save, 25)
  equal(save.progress[key], undefined)
  save.campaignStars = Object.fromEntries(storyIds.map((id) => [id, 3]))
  for (const n of [24, 0, 24, 25, 0, 36, 0]) {
    const before = save.unlocked[key]
    const peak = Math.max(n, save.progress[key] ?? 0)
    investment(save, n)
    reconcile(save)
    save = decode(JSON.parse(JSON.stringify(save)))
    equal(save.progress[key], peak)
    equal(!!save.unlocked[key], peak >= 25)
    if (before) equal(save.unlocked[key], before)
  }
  equal(save.unlocked['ach.prog.campaign_clear'], undefined)
  save.sets.bossesDefeated = ['boss_valkorn']
  save.sets.heroesClearedWith = ['hero_kaelen', 'hero_elara', 'hero_borrik']
  save.sets.veteranStagesCleared = [...storyIds]
  save.heroXp = 90
  save.challengeBadges = { heroic: [...storyIds], iron: [...storyIds] }
  reconcile(save)
  for (const id of ['prog.hero_max', 'prog.all_heroes', 'prog.campaign_clear', 'challenge.all_36_stars',
    'challenge.heroic_all', 'challenge.iron_all', 'challenge.veteran_all', 'challenge.greenvale_3star'])
    ok(save.unlocked['ach.' + id])
  const roster = ['imp', 'brute', 'knight', 'wolf', 'shaman', 'ogre', 'gargoyle', 'wraith', 'beetle', 'golem']
  const forms = ['archer', 'barracks', 'mage', 'artillery'].flatMap((kind) =>
    ['1', '2', '3', '4a', '4b'].map((tier) => kind + '_' + tier))
  const seen = [...roster, ...forms, 'boss_grulk', 'boss_skarg', 'boss_velsara', 'boss_valkorn']
  equal(bookProgress([...seen, ...seen, 'unknown']), 34)
  equal(bookProgress(Array.from({ length: 34 }, (_, i) => 'enemy_' + i)), 0)
  equal(bookProgress(Array(34).fill('unknown')), 0)
})

test('cross-tab talent purchases survive achievement observe, 18/25 stays locked, and clean reload is read-only', async () => {
  const { start, store, open, memory, win } = fixture({
    ...fresh(),
    campaignStars: Object.fromEntries(storyIds.slice(0, 6).map((id) => [id, 3])),
  })
  const tabB = open()
  equal(await tabB.changeTalents('bow', 0), 'ok')
  equal(await tabB.changeTalents('magic', 1), 'ok')
  const game = start()
  ok(game.build('ford', 'bow'))
  store.observe(game, { type: 'tower.build', towerKind: 'bow', siteId: 'ford' })
  win(game)
  const latest = open().data
  deepEqual(latest.talents, { bow: 1, magic: 1 })
  equal(latest.talentRevision, 2)
  const firstStamp = latest.unlocked['ach.challenge.only_archer']
  ok(typeof firstStamp === 'number')
  store.discover('egg.s01.fluffy_sheep')
  equal(open().data.unlocked['ach.challenge.only_archer'], firstStamp)
  // 18 earned stars across M3 cannot reach or mis-unlock the 25-star milestone.
  const seeded = decode(JSON.parse(memory.get(saveKey)!))
  seeded.progress['ach.prog.upgrades_25'] = 25
  memory.set(saveKey, JSON.stringify(seeded))
  let writes = 0
  const spyStorage = {
    getItem: (k: string) => memory.get(k) ?? null,
    setItem: (k: string, v: string) => {
      writes++
      memory.set(k, v)
    },
  }
  const reloaded = new CampaignStore(() => spyStorage)
  equal(reloaded.data.progress['ach.prog.upgrades_25'], 18)
  equal(reloaded.data.unlocked['ach.prog.upgrades_25'], undefined)
  equal(writes, 0)
})
