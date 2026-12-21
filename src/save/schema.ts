import {
  storyIds,
  secrets,
  type PlayableStageId,
  type StageId,
  type SecretId,
  type Difficulty,
  type Mode,
  difficulties,
} from '../campaign/rules.ts'
import { earnedStars, readTalents, spentStars, talentAchievement, type Talents } from '../campaign/talents.ts'
import { restoreBook } from '../bestiary/roster.ts'
import { experience, heroId, heroIds, heroUnlocked, type HeroId } from '../battle/hero.ts'
import { secretUnlocks, validFind } from '../campaign/gates.ts'
export { mainEggIds, secretUnlocks } from '../campaign/gates.ts'

export interface AchievementSaveV2 {
  version: 2
  campaignStars: Partial<Record<StageId, number>>
  challengeBadges: { heroic: StageId[]; iron: StageId[] }
  secretStages: { unlocked: SecretId[]; cleared: SecretId[] }
  easterEggsFound: string[]
  unlocked: Record<string, number>
  progress: Record<string, number>
  sets: {
    bossesDefeated: string[]
    lv4BranchesBuilt: string[]
    veteranStagesCleared: StageId[]
    bestiarySeen: string[]
    heroesClearedWith: HeroId[]
  }
}
export type Save = AchievementSaveV2 & {
  talents: Talents
  talentRevision: number
  heroXp: number
  heroXpById: Record<HeroId, number>
  selectedHero: HeroId
  clears: Partial<Record<PlayableStageId, Partial<Record<Mode, Difficulty[]>>>>
}
export function fresh(): Save {
  return {
    version: 2,
    talents: {},
    talentRevision: 0,
    heroXp: 0,
    heroXpById: { hero_kaelen: 0, hero_elara: 0, hero_borrik: 0 },
    selectedHero: heroId,
    campaignStars: {},
    clears: {},
    challengeBadges: { heroic: [], iron: [] },
    secretStages: { unlocked: [], cleared: [] },
    easterEggsFound: [],
    unlocked: {},
    progress: {},
    sets: {
      bossesDefeated: [],
      lv4BranchesBuilt: [],
      veteranStagesCleared: [],
      bestiarySeen: [],
      heroesClearedWith: [],
    },
  }
}

const legacyIds: Record<string, StageId> = {
  'stage-1': 'stage-01',
  'stage-2': 'stage-02',
  'stage-3': 'stage-04',
  'stage-4': 'stage-05',
  'stage-5': 'stage-07',
  'stage-6': 'stage-08',
  'stage-7': 'stage-11',
  'stage-8': 'stage-12',
}
function object(raw: unknown): Record<string, unknown> {
  return raw !== null && typeof raw === 'object' && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {}
}
function list(raw: unknown): string[] {
  return Array.isArray(raw)
    ? [...new Set(raw.filter((s): s is string => typeof s === 'string' && /^[a-z0-9._-]{1,80}$/.test(s)))]
    : []
}
function counters(raw: unknown) {
  return Object.fromEntries(
    Object.entries(object(raw)).filter(
      (entry): entry is [string, number] =>
        /^ach\.[a-z0-9_.]+$/.test(entry[0]) &&
        typeof entry[1] === 'number' &&
        Number.isSafeInteger(entry[1]) &&
        entry[1] >= 0,
    ),
  )
}
function stageId(raw: string, legacy: boolean): StageId | undefined {
  if (legacy && Object.hasOwn(legacyIds, raw)) return legacyIds[raw]
  return storyIds.find((id) => id === raw)
}
function mainStages(raw: unknown, legacy: boolean) {
  return [
    ...new Set(
      list(raw)
        .map((id) => stageId(id, legacy))
        .filter((s) => s !== undefined),
    ),
  ]
}

export function decode(value: unknown): Save {
  return decodeRecord(value).save
}

export function decodeRecord(value: unknown) {
  const r = object(value)
  const legacy = r.version === 1
  if (!legacy && r.version !== 2) throw new Error('Unsupported save format')
  const s = fresh()
  const xp = object(r.heroXpById)
  for (const id of heroIds) s.heroXpById[id] = experience(xp[id])
  s.heroXp = s.heroXpById[heroId] = Math.max(experience(r.heroXp), s.heroXpById[heroId])
  if (heroUnlocked(r.selectedHero)) s.selectedHero = r.selectedHero
  for (const [key, stars] of Object.entries(object(r.campaignStars ?? (legacy ? r.stars : null)))) {
    const id = stageId(key, legacy)
    if (id && typeof stars === 'number' && Number.isInteger(stars) && stars >= 1 && stars <= 3)
      s.campaignStars[id] = Math.max(stars, s.campaignStars[id] ?? 0)
  }
  const badges = object(r.challengeBadges)
  for (const mode of ['heroic', 'iron'] as const)
    s.challengeBadges[mode] = mainStages(badges[mode], legacy).filter((id) => s.campaignStars[id] === 3)
  for (const [key, payload] of Object.entries(object(r.clears))) {
    const id = stageId(key, legacy)
    if (!id || !s.campaignStars[id]) continue
    const record = object(payload)
    const entry: Save['clears'][StageId] = {}
    for (const mode of ['campaign', 'heroic', 'iron'] as const) {
      if (mode !== 'campaign' && !s.challengeBadges[mode].includes(id)) continue
      const values = list(record[mode]).filter(
        (item): item is Difficulty =>
          Object.hasOwn(difficulties, item) && (mode === 'campaign' || item === 'normal'),
      )
      if (values.length) entry[mode] = values
    }
    s.clears[id] = entry
  }
  const found = list(r.easterEggsFound)
  s.secretStages.unlocked = secretUnlocks(found)
  s.easterEggsFound = found.filter((id) => validFind(id, s.secretStages.unlocked))
  const saved = object(r.secretStages)
  const cleared = list(saved.cleared)
  s.secretStages.cleared = s.secretStages.unlocked.filter((id) => cleared.includes(id))
  const clears = object(r.clears)
  for (const id of s.secretStages.cleared) {
    const campaign = list(object(clears[id]).campaign).filter(
      (key): key is Difficulty => Object.hasOwn(difficulties, key),
    )
    if (campaign.length) s.clears[id] = { campaign }
  }
  const changed = (before: unknown, after: unknown) => JSON.stringify(before) !== JSON.stringify(after)
  const gatesChanged = changed(saved.unlocked ?? [], s.secretStages.unlocked) ||
    changed(saved.cleared ?? [], s.secretStages.cleared) ||
    changed(r.easterEggsFound ?? [], s.easterEggsFound) ||
    secrets.some((id) => changed(clears[id], s.clears[id]))
  s.unlocked = counters(r.unlocked)
  s.progress = counters(r.progress)
  if (!legacy) {
    s.talents = readTalents(r.talents, s.campaignStars)
    const revision = r.talentRevision
    if (typeof revision === 'number' && Number.isSafeInteger(revision) && revision > 0)
      s.talentRevision = revision
  }
  const peak = Math.max(s.progress[talentAchievement] ?? 0, spentStars(s.talents))
  if (peak) s.progress[talentAchievement] = Math.min(earnedStars(s.campaignStars), peak)
  const sets = object(r.sets)
  for (const k of ['bossesDefeated', 'lv4BranchesBuilt'] as const)
    s.sets[k] = list(sets[k])
  s.sets.heroesClearedWith = list(sets.heroesClearedWith).filter(heroUnlocked)
  if (!('heroesClearedWith' in sets) && !('heroXpById' in r) && !('selectedHero' in r) &&
      earnedStars(s.campaignStars) > 0) s.sets.heroesClearedWith.push(heroId)
  s.sets.veteranStagesCleared = mainStages(sets.veteranStagesCleared, legacy)
  const seen = restoreBook(list(sets.bestiarySeen), s.sets.bossesDefeated, s.sets.lv4BranchesBuilt)
  s.sets.bestiarySeen = seen
  const bookChanged = JSON.stringify(sets.bestiarySeen ?? []) !== JSON.stringify(seen) ||
    (s.progress['ach.collection.bestiary'] ?? 0) !== seen.length
  return { save: s, bookChanged, gatesChanged }
}
