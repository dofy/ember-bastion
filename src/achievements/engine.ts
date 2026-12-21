import type { BattleEvent, TowerKind } from '../battle/events.ts'
import type { Battle } from '../battle/game.ts'
import type { FoeKind } from '../battle/roster.ts'
import { starsFor, storyIds } from '../campaign/rules.ts'
import { mainEggIds, secretUnlocks, type Save } from '../save/schema.ts'
import { entries, type AchievementId, type Entry } from './catalog.ts'

const names = { bow: 'archer', camp: 'barracks', magic: 'mage', mortar: 'artillery' }
const towers = Object.values(names).flatMap((kind) =>
  ['1', '2', '3', '4a', '4b'].map((tier) => kind + '_' + tier))
const specializations = towers.filter((id) => /_4[ab]$/.test(id))
const bosses = ['boss_grulk', 'boss_skarg', 'boss_velsara', 'boss_valkorn']
const heroes = ['hero_kaelen', 'hero_elara', 'hero_borrik']
const regular = [
  'imp', 'brute', 'knight', 'wolf', 'shaman', 'ogre', 'gargoyle', 'wraith', 'beetle', 'golem',
] satisfies FoeKind[]
const individual: Partial<Record<AchievementId, string>> = {
  'ach.egg.morning_meal': 'egg.s01.windmill_meal',
  'ach.egg.waterfall_whisper': 'egg.s01.waterfall_vault',
  'ach.egg.bridge_warden': 'egg.s02.bridge_warden',
  'ach.egg.sleepy_oak': 'egg.s03.sleepy_oak',
  'ach.egg.seven_beacons': 'egg.s04.seven_beacons',
  'ach.egg.moon_door': 'egg.s05.moon_door',
  'ach.egg.tally_board': 'egg.s06.tally_board',
  'ach.egg.great_eagles': 'egg.s11.great_eagles',
}

function count(list: readonly string[], allowed: readonly string[]) {
  return new Set(list.filter((id) => allowed.includes(id))).size
}

export function include<T>(list: T[], item: T) {
  if (!list.includes(item)) list.push(item)
}

// Only the bestiary can report seen entries. Its roster expands with the campaign.
export function bookProgress(seen: string[], roster?: readonly string[]) {
  const species = roster?.filter((id) => id !== 'shard' && !bosses.includes(id) && !towers.includes(id)) ?? regular
  return Math.min(10, count(seen, species)) + count(seen, bosses) + count(seen, towers)
}

export function investment(save: Save, spent: number) {
  const earned = storyIds.reduce((n, id) => n + (save.campaignStars[id] ?? 0), 0)
  if (!Number.isInteger(spent) || spent < 0 || spent > earned) return
  const key = 'ach.prog.upgrades_25'
  save.progress[key] = Math.max(save.progress[key] ?? 0, spent)
}

// Derive sets and totals from source records, never from other achievements.
// Legacy records carry no proof of a flawless run, its tower mix or launch timing.
export function reconcile(save: Save, instant: AchievementId[] = []): Entry[] {
  const { sets, campaignStars: stars, progress, challengeBadges, secretStages } = save
  const earned = storyIds.reduce((n, id) => n + (stars[id] ?? 0), 0)
  const investmentKey = 'ach.prog.upgrades_25'
  if (progress[investmentKey]) progress[investmentKey] = Math.min(earned, progress[investmentKey])
  const found = new Set(save.easterEggsFound.filter((id) => mainEggIds.has(id)))
  const mainCount = found.size
  secretStages.unlocked = secretUnlocks([...found])
  const secrets = [
    ['secret-01', 'egg.sec01.sleeping_drake'],
    ['secret-02', 'egg.sec02.constellation_owl'],
  ] as const
  for (const [stage, id] of secrets)
    if (secretStages.unlocked.includes(stage) && save.easterEggsFound.includes(id)) found.add(id)
  for (const id of storyIds)
    if (save.clears[id]?.campaign?.includes('veteran')) include(sets.veteranStagesCleared, id)
  const veterans = count(sets.veteranStagesCleared, storyIds)
  const heroic = count(challengeBadges.heroic, storyIds)
  const iron = count(challengeBadges.iron, storyIds)
  const branches = count(sets.lv4BranchesBuilt, specializations)
  const kills = Math.max(progress['ach.combat.kill_1000'] ?? 0, progress['ach.combat.kill_100'] ?? 0)
  const totals: Partial<Record<AchievementId, number>> = {
    'ach.combat.first_blood': Number(kills > 0),
    'ach.combat.kill_100': Math.min(100, kills),
    'ach.combat.kill_1000': kills,
    'ach.combat.all_bosses': count(sets.bossesDefeated, bosses),
    'ach.egg.first': Number(found.size > 0),
    'ach.egg.ten': mainCount,
    'ach.egg.all': found.size,
    'ach.egg.secret_stages': count(secretStages.cleared, secretStages.unlocked),
    'ach.collection.bestiary': bookProgress(sets.bestiarySeen),
    'ach.challenge.greenvale_3star': storyIds.slice(0, 3).filter((id) => stars[id] === 3).length,
    'ach.challenge.all_36_stars': earned,
    'ach.challenge.veteran_one': Number(veterans > 0),
    'ach.challenge.veteran_all': veterans,
    'ach.challenge.heroic_one': Number(heroic > 0),
    'ach.challenge.heroic_all': heroic,
    'ach.challenge.iron_one': Number(iron > 0),
    'ach.challenge.iron_all': iron,
    'ach.prog.first_lv4': Number(branches > 0),
    'ach.prog.all_8_lv4': branches,
    'ach.prog.all_heroes': count(sets.heroesClearedWith, heroes),
    'ach.prog.hero_max': Number(save.heroXp >= 90),
    'ach.prog.campaign_clear': Number(storyIds.every((id) => stars[id]) && sets.bossesDefeated.includes('boss_valkorn')),
  }
  const unlocked: Entry[] = []
  for (const entry of entries) {
    const { id, target } = entry
    const egg = individual[id]
    const value = egg ? Number(found.has(egg)) : totals[id]
    if (value !== undefined && (value || id in progress)) progress[id] = value
    const earned = value ?? (entry.scope === 'per_run' ? 0 : progress[id] ?? 0)
    if (!(id in save.unlocked) && (instant.includes(id) || earned >= target)) {
      save.unlocked[id] = Date.now()
      unlocked.push(entry)
    }
  }
  return unlocked
}

function increment(save: Save, id: AchievementId) {
  save.progress[id] = (save.progress[id] ?? 0) + 1
}

// Never serialize partial run state. Each deployment and retry gets its own ledger.
export class AchievementRun {
  private used = new Set<TowerKind>()
  private peak = 0
  private leaks = false
  private early = new Set<number>()
  private killed = new Set<number>()
  private rain = 0
  private ended = false

  observe(game: Battle, event: BattleEvent, save: Save): AchievementId[] | undefined {
    if (this.ended) return
    const awards: AchievementId[] = []
    switch (event.type) {
      case 'tower.build':
        this.used.add(event.towerKind)
        this.peak = Math.max(this.peak, game.built.size)
        if (new Set([...game.built.values()].map((t) => t.kind)).size < 4) return
        awards.push('ach.combat.four_towers')
        break
      case 'tower.upgrade': {
        const tower = game.built.get(event.siteId ?? '')
        if (!tower?.form.branch) return
        include(save.sets.lv4BranchesBuilt, names[tower.kind] + '_4' + tower.form.branch)
        break
      }
      case 'spell.cast':
        // The last meteor lands well before this spell can be cast again.
        if (event.spellId === 'rain') this.rain = 0
        return
      case 'enemy.death':
        if (event.enemyId === undefined || this.killed.has(event.enemyId)) return
        this.killed.add(event.enemyId)
        increment(save, 'ach.combat.kill_1000')
        if (event.spellId === 'aid') increment(save, 'ach.combat.militia_100')
        if (event.flying) increment(save, 'ach.combat.anti_air_50')
        if (event.spellId === 'rain' && ++this.rain === 8) awards.push('ach.combat.ember_rain_8')
        if (event.bossId) include(save.sets.bossesDefeated, event.bossId)
        if (game.hero.level >= 10) awards.push('ach.prog.hero_max')
        break
      case 'enemy.leak':
        this.leaks = true
        return
      case 'wave.start':
        if (event.early && event.wave > 1) this.early.add(event.wave)
        return
      case 'battle.lose':
        this.ended = true
        return
      case 'battle.win':
        if (game.phase !== 'won') return
        this.ended = true
        if (this.early.size > 0 && this.early.size === game.mission.waves.length - 1)
          awards.push('ach.combat.early_waves')
        if (game.mission.mode !== 'campaign') break
        if (game.lives === 1) awards.push('ach.combat.one_hp_win')
        if (!this.leaks && starsFor(game.lives) === 3) awards.push('ach.challenge.perfect_stage')
        if (this.used.size === 1 && this.used.has('bow')) awards.push('ach.challenge.only_archer')
        if (this.used.size === 2 && this.used.has('camp') && this.used.has('mortar'))
          awards.push('ach.challenge.steel_powder')
        if (this.peak <= 5) awards.push('ach.challenge.max_5_towers')
        break
      default:
        return
    }
    return awards
  }
}
