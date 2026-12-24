// Scenario data for scripts/achievement-audit.mjs. Contains clues: never print it or publish its output.
import { reconcile } from '../src/achievements/engine.ts'
import { bookIds, specializations } from '../src/bestiary/roster.ts'
import { localFinds } from '../src/campaign/gates.ts'
import { storyIds } from '../src/campaign/rules.ts'
import { decode, fresh, mainEggIds } from '../src/save/schema.ts'
import { price, purchases as greenvale } from '../test/greenvale-plans.ts'
import { purchases as gloomwood } from '../test/gloomwood-plans.ts'
import { purchases as obsidian } from '../test/obsidian-plans.ts'
import { purchases as expedition } from '../test/expedition-plans.ts'

// Re-encode until the product decoder and reconcile leave the record unchanged.
export function settle(save) {
  reconcile(save)
  for (let i = 0; i < 4; i++) {
    const next = decode(JSON.parse(JSON.stringify(save)))
    reconcile(next)
    if (JSON.stringify(next) === JSON.stringify(save)) return save
    save = next
  }
  throw Error('seed does not settle')
}

function cleared(save, count, campaign = ['normal'], badges = false) {
  for (const id of storyIds.slice(0, count)) {
    save.campaignStars[id] = 3
    save.clears[id] = { campaign: [...campaign], ...(badges ? { heroic: ['normal'], iron: ['normal'] } : {}) }
    if (badges) {
      save.challengeBadges.heroic.push(id)
      save.challengeBadges.iron.push(id)
    }
    if (campaign.includes('veteran')) save.sets.veteranStagesCleared.push(id)
  }
  if (count) save.sets.heroesClearedWith = ['hero_kaelen']
  return save
}

function veteranHero(save, count) {
  save.heroXp = 90
  save.talents = { camp: 1 }
  save.talentRevision = 1
  save.progress['ach.prog.upgrades_25'] = 1
  save.sets.bossesDefeated = ['boss_grulk', 'boss_skarg', 'boss_velsara', 'boss_valkorn'].slice(0, Math.floor(count / 3))
  return save
}

const seeds = {
  fresh: () => fresh(),
  kills: () => {
    const s = fresh()
    s.progress['ach.combat.kill_1000'] = 99
    return s
  },
  counters: () => {
    const s = cleared(fresh(), 6)
    s.heroXp = 80
    s.sets.bossesDefeated = ['boss_grulk', 'boss_skarg']
    Object.assign(s.progress, { 'ach.combat.kill_1000': 999, 'ach.combat.militia_100': 99, 'ach.combat.anti_air_50': 49 })
    return s
  },
  book: () => {
    const s = fresh()
    s.sets.lv4BranchesBuilt = specializations.filter((id) => id !== 'archer_4b')
    s.sets.bestiarySeen = bookIds.filter((id) => id !== 'archer_4b')
    return s
  },
  heroes: () => {
    const s = cleared(fresh(), 7)
    s.heroXpById = { hero_kaelen: 80, hero_elara: 89, hero_borrik: 40 }
    s.heroXp = 80
    s.selectedHero = 'hero_elara'
    s.sets.heroesClearedWith = ['hero_kaelen', 'hero_borrik']
    return s
  },
  talents: () => {
    const s = cleared(fresh(), 9)
    s.heroXp = 90
    s.talents = { bow: 3, camp: 3, magic: 3, mortar: 3 }
    s.talentRevision = 12
    s.progress['ach.prog.upgrades_25'] = 24
    return s
  },
  finale: () => veteranHero(cleared(fresh(), 11, ['normal', 'veteran'], true), 11),
  greenvale: () => {
    const s = cleared(fresh(), 2)
    s.heroXp = 40
    return s
  },
  veteran: () => {
    const s = cleared(fresh(), 1)
    s.heroXp = 20
    return s
  },
  expedition: () => {
    const s = veteranHero(cleared(fresh(), 12), 12)
    s.easterEggsFound = [...mainEggIds, ...Object.values(localFinds)]
    s.secretStages = { unlocked: [], cleared: ['secret-01'] }
    s.clears['secret-01'] = { campaign: ['normal'] }
    return s
  },
  tour: () => veteranHero(cleared(fresh(), 12), 12),
}
export function seed(name) {
  return settle(seeds[name]())
}

const bowOnly = [[1, 'bow'], [0, 'bow'], [1, 'upgrade'], [0, 'upgrade'], [3, 'bow'], [1, 'upgrade'], [1, 'b'],
  [0, 'upgrade'], [0, 'b'], [3, 'upgrade'], [3, 'upgrade'], [4, 'bow'], [4, 'upgrade'], [4, 'upgrade']]
const campMortar = [[0, 'camp'], [1, 'mortar'], [0, 'upgrade'], [1, 'upgrade'], [0, 'upgrade'], [1, 'upgrade'],
  [3, 'camp'], [3, 'upgrade'], [4, 'mortar'], [4, 'upgrade']]

// Spend in queue order every `every` frames, launch whenever the wave call is open.
// `opening` mirrors the pause scripts/greenvale.mjs takes after the first call.
export async function fight(d, { queue = [], from = 0, every = 10, max = 4000, opening = 0, hook, stop } = {}) {
  for (let f = 0; f < max; f += every) {
    let { gold, result } = await d.hud()
    if (result) return result
    if (f >= from)
      while (queue.length && gold >= queue[0].cost) {
        const { index, action, cost } = queue.shift()
        await d.buy(index, action, cost)
        gold -= cost
      }
    await d.launch()
    if (f === 0 && opening) await d.frames(opening)
    if (hook) await hook(f)
    // A repeat replays the same frames instead of stopping at an unlock that already exists.
    const halt = d.until ?? stop
    if (halt && await halt(f)) {
      d.stoppedAt = f
      return 'stopped'
    }
    await d.frames(every)
  }
  throw Error('battle did not settle')
}

const has = (id) => async (d) => id in (await d.save()).unlocked
const all = (...ids) => async (d) => {
  const { unlocked } = await d.save()
  return ids.every((id) => id in unlocked)
}

// Achievement scenarios: one isolated seed each, one or more real runs, each run owning its targets.
export const scenarios = [
  { name: 'first-run', seed: 'fresh', runs: [{
    order: { stage: 'stage-01' }, expect: 'won',
    targets: ['ach.combat.first_blood', 'ach.prog.first_lv4', 'ach.combat.early_waves',
      'ach.challenge.perfect_stage', 'ach.challenge.only_archer', 'ach.challenge.max_5_towers'],
    play: (d) => fight(d, { queue: price(bowOnly) }),
  }] },
  { name: 'pair', seed: 'fresh', runs: [{
    order: { stage: 'stage-01' }, expect: 'won', targets: ['ach.challenge.steel_powder'],
    play: (d) => fight(d, { queue: price(campMortar) }),
  }] },
  { name: 'last-life', seed: 'fresh', runs: [{
    order: { stage: 'stage-01', difficulty: 'casual' }, expect: 'won', targets: ['ach.combat.one_hp_win'],
    play: (d) => fight(d, { queue: price(bowOnly), from: 90 }),
  }] },
  { name: 'meteor', seed: 'fresh', runs: [{
    order: { stage: 'stage-01', difficulty: 'casual' }, targets: ['ach.combat.ember_rain_8'],
    play: async (d) => {
      for (const index of [0, 1, 2]) await d.buy(index, 'camp', 70)
      return fight(d, {
        hook: (f) => f === 100 && d.cast('rain', { x: 378, y: 350 }),
        stop: (f) => f >= 100 && has('ach.combat.ember_rain_8')(d),
      })
    },
  }] },
  { name: 'kills', seed: 'kills', runs: [{
    order: { stage: 'stage-01' }, targets: ['ach.combat.kill_100'],
    play: (d) => fight(d, { stop: () => has('ach.combat.kill_100')(d) }),
  }] },
  { name: 'counters', seed: 'counters', runs: [{
    order: { stage: 'stage-07' },
    targets: ['ach.combat.kill_1000', 'ach.combat.militia_100', 'ach.combat.anti_air_50'],
    play: (d) => fight(d, {
      queue: gloomwood('stage-07', 'campaign'),
      hook: (f) => f % 20 === 0 && d.cast('aid', d.road(0.2)),
      stop: () => all('ach.combat.kill_1000', 'ach.combat.militia_100', 'ach.combat.anti_air_50')(d),
    }),
  }] },
  { name: 'book', seed: 'book', runs: [{
    order: { stage: 'stage-01' }, targets: ['ach.prog.all_8_lv4', 'ach.collection.bestiary'],
    play: (d) => fight(d, {
      queue: price([[1, 'bow'], [1, 'upgrade'], [1, 'upgrade'], [1, 'b']]),
      stop: () => all('ach.prog.all_8_lv4', 'ach.collection.bestiary')(d),
    }),
  }] },
  { name: 'heroes', seed: 'heroes', runs: [{
    order: { stage: 'stage-08', hero: 'hero_elara' }, expect: 'won',
    targets: ['ach.prog.hero_max', 'ach.prog.all_heroes'],
    play: (d) => fight(d, { queue: gloomwood('stage-08', 'campaign') }),
  }] },
  { name: 'talents', seed: 'talents', runs: [{
    talent: 'rain', repeat: 'aid', targets: ['ach.prog.upgrades_25'],
  }] },
  { name: 'finale', seed: 'finale', runs: [
    { order: { stage: 'stage-12', difficulty: 'veteran' }, expect: 'won',
      targets: ['ach.combat.all_bosses', 'ach.prog.campaign_clear', 'ach.challenge.all_36_stars',
        'ach.challenge.veteran_all'],
      play: (d) => fight(d, { queue: obsidian('stage-12', 'campaign'), max: 1400 }) },
    { order: { stage: 'stage-12', mode: 'heroic' }, expect: 'won', targets: ['ach.challenge.heroic_all'],
      play: (d) => fight(d, { queue: obsidian('stage-12', 'heroic'), max: 1400 }) },
    { order: { stage: 'stage-12', mode: 'iron' }, expect: 'won', targets: ['ach.challenge.iron_all'],
      play: (d) => fight(d, { queue: obsidian('stage-12', 'iron'), max: 1400 }) },
  ] },
  { name: 'greenvale', seed: 'greenvale', runs: [
    { order: { stage: 'stage-02', mode: 'heroic' }, expect: 'won', targets: ['ach.challenge.heroic_one'],
      play: (d) => fight(d, { queue: greenvale('stage-02', 'heroic') }) },
    { order: { stage: 'stage-02', mode: 'iron' }, expect: 'won', targets: ['ach.challenge.iron_one'],
      play: (d) => fight(d, { queue: greenvale('stage-02', 'iron'), opening: 4 }) },
    { order: { stage: 'stage-03' }, expect: 'won', targets: ['ach.challenge.greenvale_3star'],
      play: (d) => fight(d, { queue: greenvale('stage-03', 'campaign') }) },
  ] },
  { name: 'veteran', seed: 'veteran', runs: [{
    order: { stage: 'stage-02', difficulty: 'veteran' }, expect: 'won',
    targets: ['ach.combat.four_towers', 'ach.challenge.veteran_one'],
    play: (d) => fight(d, { queue: greenvale('stage-02', 'campaign') }),
  }] },
  { name: 'expedition', seed: 'expedition', runs: [{
    order: { stage: 'secret-02' }, expect: 'won', targets: ['ach.egg.secret_stages'],
    play: (d) => fight(d, { queue: expedition('secret-02') }),
  }] },
]

// Discovery tour: every map find in order from an empty record. Taps are [landmark, count].
const taps = (key, n) => Array.from({ length: n }, () => key)
export const tour = [
  { stage: 'stage-01', finds: [
    ['egg.s01.windmill_meal', taps('mill', 5), ['ach.egg.first', 'ach.egg.morning_meal']],
    ['egg.s01.waterfall_vault', taps('waterfall', 6), ['ach.egg.waterfall_whisper']],
    ['egg.s01.fluffy_sheep', taps('sheep', 7)]] },
  { stage: 'stage-02', finds: [
    ['egg.s02.bridge_warden', taps('warden', 4), ['ach.egg.bridge_warden']],
    ['egg.s02.river_skillet', taps('sparkle', 5)]] },
  { stage: 'stage-03', finds: [
    ['egg.s03.sleepy_oak', taps('oak', 6), ['ach.egg.sleepy_oak']],
    ['egg.s03.hay_scarecrow', taps('straw', 5)]] },
  { stage: 'stage-04', finds: [
    ['egg.s04.seven_beacons', ['west', 'middle', 'east'], ['ach.egg.seven_beacons']],
    ['egg.s04.snow_recruit', taps('recruit', 5)]] },
  { stage: 'stage-05', finds: [
    ['egg.s05.moon_door', taps('moon', 4), ['ach.egg.moon_door', 'ach.egg.ten']],
    ['egg.s05.snow_bowling', taps('ball', 4)]] },
  { stage: 'stage-06', finds: [
    ['egg.s06.frozen_mug', taps('mug', 5)],
    ['egg.s06.tally_board', taps('tally', 1), ['ach.egg.tally_board'], 'tally']] },
  { stage: 'stage-07', finds: [
    ['egg.s07.glow_chime', ['m1', 'm2', 'm3', 'm4']],
    ['egg.s07.cloak_rock', taps('cloak', 5)]] },
  { stage: 'stage-08', finds: [
    ['egg.s08.marsh_lights', ['wisp1', 'wisp2', 'wisp3']],
    ['egg.s08.tiny_spider', taps('spider', 4)]] },
  { stage: 'stage-09', finds: [
    ['egg.s09.mirror_basin', taps('mirror', 5)],
    ['egg.s09.elven_bread', taps('basket', 5)]] },
  { stage: 'stage-10', finds: [
    ['egg.s10.walk_sign', taps('sign', 5)],
    ['egg.s10.lava_fish', taps('fisher', 5)]] },
  { stage: 'stage-11', finds: [
    ['egg.s11.anvil_sparks', taps('anvil', 6)],
    ['egg.s11.great_eagles', taps('eagles', 3), ['ach.egg.great_eagles'], 'wave4']] },
  { stage: 'stage-12', finds: [
    ['egg.s12.fiery_farewell', taps('fissure', 6)],
    ['egg.s12.sore_eye', taps('shutter', 8)],
    ['egg.s12.horn_banner', taps('banner', 3), [], 'boss']] },
  { stage: 'secret-01', finds: [['egg.sec01.sleeping_drake', taps('drake', 6)]] },
  { stage: 'secret-02', finds: [['egg.sec02.constellation_owl', taps('owl', 5), ['ach.egg.all']]] },
]

// Gated finds need a live battle. Tap every ten frames until the find is written.
export async function gated(d, stage, gate, [id, keys]) {
  const found = async () => (await d.save()).easterEggsFound.includes(id)
  const tapAll = async () => {
    for (const key of keys) await d.tap(key)
  }
  if (gate === 'tally') {
    const queue = price([[1, 'bow'], [1, 'upgrade'], [1, 'upgrade'], [1, 'b'], [2, 'camp']])
    return fight(d, { queue, max: 2000, hook: () => queue.length === 0 && tapAll(), stop: found })
  }
  const queue = obsidian(stage, 'campaign')
  const ready = async () => gate === 'wave4' ? (await d.hud()).wave >= 4 : (await d.hud()).wave === d.waves
  return fight(d, { queue, max: 1400, hook: async () => (await ready()) && tapAll(), stop: found })
}
