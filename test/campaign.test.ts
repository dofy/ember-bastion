import { marchTicks, waitForContact } from './entry-steps.ts'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { equal, deepEqual, ok, throws } from 'node:assert/strict'
import { Battle } from '../src/battle/game.ts'
import { updatePowers } from '../src/battle/abilities.ts'
import { foes } from '../src/battle/roster.ts'
import { step } from '../src/clock.ts'
import { distance } from '../src/world.ts'
import {
  first, available, prepare, storyIds, starsFor, victoryMapStage, type Mode,
} from '../src/campaign/rules.ts'
import { Scenes } from '../src/campaign/scene.ts'
import { CampaignStore, saveKey } from '../src/save/campaign.ts'
import { fresh, decode, secretUnlocks } from '../src/save/schema.ts'

const qualified = { campaignStars: { 'stage-01': 3 }, heroXp: 20 }

test('unavailable stages, modes, difficulties and premature challenge entries fail closed', () => {
  equal(new Set(storyIds).size, 12)
  ok(available(first, fresh()))
  equal(available({ ...first, mode: 'constructor' as Mode }, qualified), false)
  equal(available({ ...first, difficulty: 'toString' as typeof first.difficulty }, qualified), false)
  equal(available({ ...first, stage: 'stage-04' }, qualified), false)
  for (const mode of ['iron', 'heroic'] as const) {
    const order = { ...first, mode }
    for (const stars of [0, 1, 2])
      throws(() => new Battle(undefined, order, { heroXp: 0, campaignStars: { 'stage-01': stars } }))
    ok(available(order, qualified))
    throws(() => prepare({ ...order, difficulty: 'casual' }, qualified))
  }
  deepEqual([20, 18, 17, 10, 9, 1, 0].map(starsFor), [3, 3, 2, 2, 1, 1, 0])
})

test('victory map focus advances only to a playable campaign flag and never changes progress', () => {
  const progress = fresh()
  equal(victoryMapStage(first, progress), 'stage-01')
  progress.campaignStars = {
    'stage-01': 3, 'stage-02': 1, 'stage-03': 1,
    'stage-04': 3, 'stage-05': 2, 'stage-06': 3,
  }
  const before = structuredClone(progress)
  equal(victoryMapStage(first, progress), 'stage-02')
  equal(victoryMapStage({ ...first, stage: 'stage-03' }, progress), 'stage-04')
  equal(victoryMapStage({ ...first, stage: 'stage-06' }, progress), 'stage-07')
  equal(victoryMapStage({ ...first, stage: 'stage-09' }, progress), 'stage-09')
  for (const mode of ['heroic', 'iron'] as const)
    equal(victoryMapStage({ ...first, mode }, progress), 'stage-01')
  deepEqual(progress, before)
})

test('the first wave uses difficulty HP for spawning and shaman healing', () => {
  for (const [difficulty, hp] of [
    ['casual', 31],
    ['normal', 39],
    ['veteran', 48],
  ] as const) {
    const game = new Battle(undefined, { ...first, difficulty })
    ok(game.launch())
    game.update(step)
    const enemy = game.approaching[0]!
    equal(enemy.maxHp, hp)
    equal(enemy.hp, hp)
    for (let i = 1; i < marchTicks('imp'); i++) game.update(step)
    equal(game.enemies.length, 0)
    game.update(step)
    equal(game.enemies[0], enemy)
    enemy.hp--
    game.enemies.push({ ...enemy, hp: foes.shaman.hp, kind: 'shaman', heal: 0, id: 2 })
    game.update(step)
    equal(enemy.hp, hp)
  }
})

test('each campaign difficulty can be cleared without boosts or a prior save', () => {
  for (const difficulty of ['casual', 'normal', 'veteran'] as const) {
    const b = new Battle(undefined, { ...first, difficulty })
    ok(b.build('antler', 'bow'))
    ok(b.build('bend', 'magic'))
    ok(b.build('ford', 'camp'))
    const plan = [
      () => b.build('ridge', 'mortar'),
      () => b.build('pine', 'magic'),
      () => b.build('bank', 'bow'),
      () => b.upgrade('antler'),
      () => b.upgrade('antler'),
      () => b.upgrade('antler', 'a'),
      () => b.build('gate', 'bow'),
      () => b.build('meadow', 'magic'),
    ]
    ok(b.launch())
    for (let tick = 0; tick < 160 / step && !b.ended; tick++) {
      if (tick % 60 === 0 && plan[0]?.()) plan.shift()
      b.update(step)
    }
    equal(b.phase, 'won', difficulty)
    equal(starsFor(b.lives), 3)
    equal(b.kills, 93)
  }
})

test('iron denies banned towers and global spells without charges, cooldowns or success events', () => {
  const events: string[] = []
  const b = new Battle((e) => events.push(e.type), { ...first, mode: 'iron' }, qualified)
  equal(b.build('ford', 'magic'), false)
  equal(b.build('ford', 'mortar'), false)
  equal(b.gold, 345)
  ok(b.launch())
  equal(b.cast('rain', b.hero.pos), false)
  equal(b.cast('aid', b.hero.pos), false)
  equal(b.hero.cooldown.rain + b.hero.cooldown.aid, 0)
  deepEqual(events, ['wave.start'])
  ok(b.cast('horn', b.hero.pos))
  const h = new Battle(undefined, { ...first, mode: 'heroic' }, qualified)
  equal(h.build('ford', 'magic'), false)
  ok(h.build('ford', 'mortar'))
  ok(h.launch())
  equal(h.cast('rain', h.hero.pos), false)
  waitForContact(h)
  ok(h.cast('rain', h.hero.pos))
})

function challenge(mode: 'heroic' | 'iron', defend = true) {
  const b = new Battle(undefined, { ...first, mode }, qualified)
  if (defend) {
    ok(b.build('antler', 'bow'))
    ok(b.upgrade('antler'))
    ok(b.upgrade('antler'))
    ok(b.upgrade('antler', 'b'))
    if (mode === 'heroic') {
      ok(b.build('bend', 'bow'))
      ok(b.build('ford', 'camp'))
    }
  }
  ok(b.launch())
  equal(b.launch(), false)
  for (let i = 0; i < 120 / step && !b.ended; i++) b.update(step)
  return b
}
for (const mode of ['heroic', 'iron'] as const) {
  test(mode + ' can fail and be beaten with legal starting resources', () => {
    equal(challenge(mode, false).phase, 'lost')
    const win = challenge(mode)
    equal(win.lives, 1)
    equal(win.phase, 'won')
    equal(win.kills, mode === 'heroic' ? 18 : 32)
    equal(win.wave, mode === 'heroic' ? 1 : 3)
  })
}

test('an overrun post moves the returning hero out of reach and clears the old order', () => {
  const game = new Battle()
  game.launch()
  for (let i = 0; i < marchTicks('imp'); i++) game.update(step)
  equal(game.enemies.length, 0)
  game.update(step)
  const enemy = game.enemies[0]!
  const h = game.hero
  enemy.pos = h.pos
  h.hurt(500)
  h.revive = step
  updatePowers(game, step, new Set())
  equal(h.hp, h.maxHp)
  ok(distance(h.pos, enemy.pos) >= 100)
  deepEqual(h.pos, h.destination)
  const pos = h.pos
  h.hurt(500)
  h.revive = step
  updatePowers(game, step, new Set())
  deepEqual(h.pos, pos)
})

function memory() {
  const map = new Map<string, string>()
  return {
    map,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => map.set(key, value),
  }
}

function result(mode: Mode = 'campaign', lives = 20) {
  const game = new Battle(undefined, { ...first, mode }, qualified)
  game.lives = lives
  game.phase = lives ? 'won' : 'lost'
  return game
}

test('separate stars, badges and best XP survive replay, failure, a second tab, and reload', () => {
  const storage = memory()
  const open = () => new CampaignStore(() => storage)
  const store = open()
  store.finish(result('campaign', 0))
  equal(storage.map.size, 0)
  const win = result()
  store.finish(win)
  const other = open()
  store.finish(result('heroic', 1))
  other.finish(result('iron', 1))
  other.finish(result('iron', 1))
  const veteran = new Battle(undefined, { ...first, difficulty: 'veteran' })
  veteran.phase = 'won'
  veteran.lives = 5
  store.finish(veteran)
  const loaded = open().data
  deepEqual(loaded.campaignStars, qualified.campaignStars)
  deepEqual(loaded.challengeBadges, { heroic: ['stage-01'], iron: ['stage-01'] })
  deepEqual(loaded.clears['stage-01'], {
    campaign: ['normal', 'veteran'],
    heroic: ['normal'],
    iron: ['normal'],
  })
  deepEqual(loaded.sets.veteranStagesCleared, ['stage-01'])
  equal(loaded.heroXp, 20)
  equal(new Battle(undefined, first, loaded).hero.level, 3)
  // A capped replay must not erase XP earned on a later map.
  loaded.heroXp = 80
  storage.setItem(saveKey, JSON.stringify(loaded))
  const earlier = new Battle(undefined, first, loaded)
  equal(earlier.hero.level, 3)
  earlier.phase = 'won'
  store.finish(earlier)
  equal(open().data.heroXp, 80)
})

test('legacy keys migrate and malformed or duplicate data does not create rewards', () => {
  const s = decode({
    version: 1,
    stars: { 'stage-1': 3, 'stage-3': 2, 'stage-5': 1, 'stage-7': 4, 'stage-8': 3, unknown: 1 },
    challengeBadges: { heroic: ['stage-1', 'stage-1', 'stage-3'], iron: ['stage-8'] },
    heroXp: -1,
    unlocked: { 'ach.test': 1, 'ach.broken': -1 },
  })
  deepEqual(s.campaignStars, { 'stage-01': 3, 'stage-04': 2, 'stage-07': 1, 'stage-12': 3 })
  deepEqual(s.challengeBadges, { heroic: ['stage-01'], iron: ['stage-12'] })
  equal(s.heroXp, 0)
  deepEqual(s.unlocked, { 'ach.test': 1 })
  deepEqual(decode(JSON.parse(JSON.stringify(s))), s)
})

test('storage recovery, write failure, and forward compatibility', () => {
  const storage = memory()
  const open = () => new CampaignStore(() => storage)
  const store = open()
  store.finish(result())
  storage.setItem(saveKey, '{')
  const restored = open()
  equal(restored.status, 'recovered')
  deepEqual(restored.data, store.data)
  restored.finish(result())
  equal(open().status, 'local')
  const later = JSON.stringify({ version: 3 })
  storage.setItem(saveKey, later)
  const newer = open()
  equal(newer.status, 'session')
  newer.finish(result())
  restored.finish(result())
  equal(storage.getItem(saveKey), later)
  const unavailable = new CampaignStore(() => {
    throw new Error('denied')
  })
  const full = new CampaignStore(() => ({
    getItem: () => null,
    setItem: () => {
      throw new Error('quota')
    },
  }))
  for (const session of [unavailable, full]) {
    session.finish(result())
    equal(session.status, 'session')
    equal(session.data.campaignStars['stage-01'], 3)
  }
})

test('both hidden stages are reachable from main finds alone, with no self-dependency', () => {
  const docs = readFileSync(new URL('../docs/easter-eggs-achievements.md', import.meta.url), 'utf8')
  const ids = [...new Set(docs.match(/egg\.s(?:0[1-9]|1[0-2])\.[a-z0-9_]+/g))]
  equal(ids.length, 26)
  const early = ids.filter((i) => /^egg\.s0[1-6]\./.test(i))
  equal(early.length, 13)
  const pair = ['egg.s01.waterfall_vault', 'egg.s05.moon_door']
  for (const id of pair) deepEqual(secretUnlocks([id, id]), [])
  deepEqual(secretUnlocks(pair), ['secret-01'])
  const nine = early.filter((k) => !pair.includes(k)).slice(0, 9)
  deepEqual(
    secretUnlocks([
      ...nine,
      ...nine,
      'egg.sec01.sleeping_drake',
      'egg.sec02.constellation_owl',
      'egg.s01.fake',
    ]),
    [],
  )
  for (const id of ids) if (!nine.includes(id)) deepEqual(secretUnlocks([...nine, id]), ['secret-02'])
  deepEqual(secretUnlocks(early), ['secret-01', 'secret-02'])
  const secretStages = { unlocked: ['secret-01', 'secret-02'], cleared: ['secret-01'] }
  deepEqual(decode({ version: 2, secretStages }).secretStages, { unlocked: [], cleared: [] })
  deepEqual(decode({ version: 2, secretStages, easterEggsFound: early }).secretStages, secretStages)
})

test('modal history cannot implicitly resume a result or deploy from the map', () => {
  const scenes = new Scenes()
  ok(scenes.fighting)
  for (const root of ['pause', 'result'] as const) {
    scenes.enter('battle')
    scenes.open(root)
    scenes.open('briefing')
    scenes.open('fullscreen')
    scenes.back()
    equal(scenes.top, 'briefing')
    scenes.back()
    equal(scenes.top, root)
    scenes.back()
    equal(scenes.fighting, root === 'pause')
  }
  scenes.enter('map')
  for (const top of ['achievements', 'skills', 'briefing'] as const) {
    scenes.open(top)
    scenes.open('fullscreen')
    scenes.back()
    equal(scenes.top, top)
    scenes.back()
    equal(scenes.fighting, false)
  }
})
