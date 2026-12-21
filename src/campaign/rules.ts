import { towerKinds, waves, type FoeKind, type TowerKind } from '../battle/roster.ts'
import { millField, jadeField, wheatField, type Field } from './fields.ts'
import { frostStages } from './frost.ts'
import { gloomwoodStages } from './gloomwood.ts'
import { obsidianStages } from './obsidian.ts'
import { expeditions } from './expeditions.ts'
import { secretUnlocks } from './gates.ts'
import type { Form } from '../battle/growth.ts'
import { heroId, heroUnlocked, heroXpFor, type HeroId, type Power } from '../battle/hero.ts'
import type { Talents } from './talents.ts'

// Display order is independent of the persisted identifiers.
export const storyIds = [
  'stage-01',
  'stage-02',
  'stage-03',
  'stage-04',
  'stage-05',
  'stage-06',
  'stage-07',
  'stage-08',
  'stage-09',
  'stage-10',
  'stage-11',
  'stage-12',
] as const
export type StageId = (typeof storyIds)[number]
export const secrets = ['secret-01', 'secret-02'] as const
export type SecretId = (typeof secrets)[number]
export type PlayableStageId = StageId | SecretId
export function isSecret(id: string): id is SecretId {
  return secrets.some((stage) => stage === id)
}
export const difficulties = { casual: '休闲', normal: '标准', veteran: '老兵' }
export type Difficulty = keyof typeof difficulties
export const modes = { campaign: '战役', heroic: '英雄挑战', iron: '钢铁挑战' }
export type Mode = keyof typeof modes
export type Orders = { stage: PlayableStageId; mode: Mode; difficulty: Difficulty; hero?: HeroId }
export const first = { stage: 'stage-01', mode: 'campaign', difficulty: 'normal' } satisfies Orders
export type Wave = { gap: number; units: readonly FoeKind[]; cargo?: number }
type Encounter = {
  gold: number
  hpScale: number
  maxTowerLevel?: Form['level']
  waves: readonly Wave[]
  towers: readonly TowerKind[]
}
export type CampaignStage = {
  field: Field
  gold: number
  name: string
  briefing?: string
  levelCap: number
  campaign: readonly Wave[]
}
export type Stage = CampaignStage & {
  heroic: Encounter
  iron: Encounter
}
function band(gap: number, count: number, ...line: FoeKind[]): Wave {
  return { gap, units: Array.from({ length: count }, () => line).flat() }
}
export const stages: Partial<Record<StageId, Stage>> = {
  'stage-01': {
    gold: 250,
    field: millField,
    name: '风车哨所',
    levelCap: 3,
    campaign: waves,
    heroic: {
      gold: 495,
      hpScale: 1.32,
      towers: ['bow', 'camp', 'mortar'],
      waves: [
        {
          gap: 0.84,
          units: [
            'brute',
            'wolf',
            'brute',
            'shaman',
            'knight',
            'brute',
            'wolf',
            'brute',
            'knight',
            'shaman',
            'wolf',
            'knight',
            'brute',
            'brute',
            'shaman',
            'knight',
            'wolf',
            'knight',
          ],
        },
      ],
    },
    iron: {
      gold: 345,
      hpScale: 1,
      towers: ['bow', 'camp'],
      waves: [
        { gap: 0.69, units: ['wolf', 'imp', 'imp', 'wolf', 'brute', 'imp', 'wolf', 'brute', 'imp', 'imp'] },
        {
          gap: 0.76,
          units: ['brute', 'imp', 'shaman', 'brute', 'wolf', 'wolf', 'imp', 'brute', 'shaman', 'knight'],
        },
        {
          gap: 0.68,
          units: [
            'knight',
            'wolf',
            'imp',
            'brute',
            'wolf',
            'shaman',
            'brute',
            'knight',
            'imp',
            'brute',
            'wolf',
            'knight',
          ],
        },
      ],
    },
  },
  'stage-02': {
    name: '碧石古桥',
    levelCap: 5,
    gold: 285,
    field: jadeField,
    campaign: [
      band(0.72, 4, 'imp', 'imp', 'wolf'),
      band(0.72, 4, 'brute', 'wolf', 'imp', 'imp'),
      band(0.67, 4, 'brute', 'shaman', 'wolf', 'brute'),
      band(0.66, 4, 'knight', 'wolf', 'wolf', 'brute'),
      band(0.58, 5, 'brute', 'knight', 'imp', 'imp', 'shaman'),
      band(0.54, 5, 'wolf', 'wolf', 'shaman', 'brute', 'brute'),
      band(0.57, 6, 'knight', 'shaman', 'wolf', 'brute', 'knight'),
    ],
    heroic: {
      gold: 560,
      hpScale: 1.46,
      towers: ['bow', 'magic', 'mortar'],
      waves: [band(0.65, 5, 'knight', 'brute', 'wolf', 'shaman', 'knight')],
    },
    iron: {
      gold: 470,
      hpScale: 1.12,
      towers: ['camp', 'magic'],
      waves: [
        band(0.82, 4, 'imp', 'wolf', 'brute'),
        band(0.68, 4, 'brute', 'knight', 'shaman'),
        band(0.82, 5, 'knight', 'wolf', 'brute', 'knight'),
      ],
    },
  },
  'stage-03': {
    name: '金穗堡垒',
    levelCap: 6,
    gold: 305,
    field: wheatField,
    campaign: [
      band(0.65, 5, 'wolf', 'imp', 'imp'),
      band(0.69, 4, 'brute', 'imp', 'shaman', 'brute'),
      band(0.63, 5, 'wolf', 'wolf', 'wolf', 'brute'),
      band(0.56, 5, 'knight', 'brute', 'shaman', 'imp'),
      band(0.5, 5, 'brute', 'knight', 'wolf', 'wolf', 'shaman'),
      band(0.57, 7, 'knight', 'brute', 'shaman', 'knight'),
      band(0.49, 7, 'shaman', 'knight', 'wolf', 'brute', 'wolf'),
      band(
        0.68,
        1,
        'brute',
        'knight',
        'shaman',
        'boss_grulk',
        'brute',
        'brute',
        'knight',
        'shaman',
        'knight',
        'brute',
        'knight',
        'wolf',
        'wolf',
        'shaman',
        'wolf',
        'wolf',
        'wolf',
      ),
    ],
    heroic: {
      gold: 600,
      hpScale: 1.76,
      towers: ['bow', 'camp', 'magic'],
      waves: [band(0.52, 6, 'knight', 'wolf', 'wolf', 'brute', 'shaman')],
    },
    iron: {
      gold: 505,
      hpScale: 1.35,
      towers: ['bow', 'mortar'],
      waves: [
        band(0.67, 5, 'wolf', 'brute', 'imp'),
        band(0.58, 5, 'brute', 'shaman', 'wolf', 'wolf'),
        band(0.62, 5, 'knight', 'brute', 'wolf', 'shaman'),
        band(0.53, 5, 'brute', 'wolf', 'knight', 'brute', 'wolf'),
      ],
    },
  },
  ...frostStages,
  ...gloomwoodStages,
  ...obsidianStages,
}
export const playableStages = { ...stages, ...expeditions }
export const chapters = [
  { title: '翠谷古道', stages: ['stage-01', 'stage-02', 'stage-03'] },
  { title: '霜脊隘口', stages: ['stage-04', 'stage-05', 'stage-06'] },
  { title: '幽影林海', stages: ['stage-07', 'stage-08', 'stage-09'] },
  { title: '黑曜焦土', stages: ['stage-10', 'stage-11', 'stage-12'] },
] satisfies { title: string; stages: StageId[] }[]
export function chapterOf(stage: PlayableStageId) {
  if (isSecret(stage)) return expeditions[stage].chapter
  return chapters.findIndex((chapter) => chapter.stages.some((id) => id === stage))
}
export const difficultyHp = { casual: 0.8, normal: 1, veteran: 1.22 }

export type Progress = {
  campaignStars: Partial<Record<StageId, number>>
  heroXp: number
  heroXpById?: Partial<Record<HeroId, number>>
  talents?: Talents
  easterEggsFound?: readonly string[]
}

export function available(order: Orders, progress: Progress) {
  if (
    (order.hero !== undefined && !heroUnlocked(order.hero)) ||
    typeof order.difficulty !== 'string' || typeof order.mode !== 'string' ||
    !Object.hasOwn(difficulties, order.difficulty) ||
    !Object.hasOwn(modes, order.mode)
  )
    return false
  if (isSecret(order.stage))
    return order.mode === 'campaign' && Array.isArray(progress.easterEggsFound) &&
      secretUnlocks(progress.easterEggsFound).includes(order.stage)
  const i = storyIds.indexOf(order.stage)
  if (i < 0 || !Object.hasOwn(stages, order.stage)) return false
  if (i > 0 && (progress.campaignStars[storyIds[i - 1]!] ?? 0) < 1) return false
  return (
    order.mode === 'campaign' || (order.difficulty === 'normal' && progress.campaignStars[order.stage] === 3)
  )
}

export function victoryMapStage(order: Orders, progress: Progress): PlayableStageId {
  if (isSecret(order.stage)) return order.stage
  const index = storyIds.indexOf(order.stage)
  if (index < 0) throw new Error('Unknown stage')
  const next = storyIds[index + 1]
  if (order.mode !== 'campaign' || !next || chapterOf(next) < 0) return order.stage
  return available({ ...first, stage: next }, progress) ? next : order.stage
}

export function prepare(order: Orders, progress: Progress) {
  if (!available(order, progress)) throw new Error('Mission unavailable')
  const hero = order.hero ?? heroId
  const stage = playableStages[order.stage]!
  const encounter: Encounter = order.mode !== 'campaign' && 'heroic' in stage
    ? stage[order.mode]
    : {
        gold: stage.gold,
        hpScale: difficultyHp[order.difficulty],
        waves: stage.campaign,
        towers: towerKinds,
      }
  return {
    stage: order.stage,
    mode: order.mode,
    difficulty: order.difficulty,
    ...encounter,
    maxTowerLevel: encounter.maxTowerLevel ?? 4,
    name: stage.name,
    field: stage.field,
    lives: order.mode === 'campaign' ? 20 : 1,
    levelCap: stage.levelCap,
    hero,
    heroXp: heroXpFor(hero, progress),
  }
}
export type Mission = ReturnType<typeof prepare>
export function restricted(mode: Mode, power: Power) {
  return mode === 'iron' && (power === 'rain' || power === 'aid')
}

export function starsFor(lives: number): number {
  return lives >= 18 ? 3 : lives >= 10 ? 2 : lives > 0 ? 1 : 0
}
