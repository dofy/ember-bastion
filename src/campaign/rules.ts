import { towerKinds, waves, type FoeKind, type TowerKind } from '../battle/roster.ts'
import type { Power } from '../battle/hero.ts'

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
export const difficulties = { casual: '休闲', normal: '标准', veteran: '老兵' }
export type Difficulty = keyof typeof difficulties
export const modes = { campaign: '战役', heroic: '英雄挑战', iron: '钢铁挑战' }
export type Mode = keyof typeof modes
export type Orders = { stage: StageId; mode: Mode; difficulty: Difficulty }
export const first: Orders = { stage: 'stage-01', mode: 'campaign', difficulty: 'normal' }
export type Wave = { gap: number; units: readonly FoeKind[] }
type Encounter = {
  gold: number
  hpScale: number
  waves: readonly Wave[]
  towers: readonly TowerKind[]
}
export type Stage = {
  name: string
  levelCap: number
  campaign: readonly Wave[]
  heroic: Encounter
  iron: Encounter
}
export const stages: Partial<Record<StageId, Stage>> = {
  'stage-01': {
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
}
export const difficultyHp = { casual: 0.8, normal: 1, veteran: 1.22 }

export type Progress = { campaignStars: Partial<Record<StageId, number>>; heroXp: number }

export function available(order: Orders, progress: Progress) {
  const i = storyIds.indexOf(order.stage)
  if (
    i < 0 ||
    !Object.hasOwn(stages, order.stage) ||
    !Object.hasOwn(difficulties, order.difficulty) ||
    !Object.hasOwn(modes, order.mode)
  )
    return false
  if (i > 0 && (progress.campaignStars[storyIds[i - 1]!] ?? 0) < 1) return false
  return (
    order.mode === 'campaign' || (order.difficulty === 'normal' && progress.campaignStars[order.stage] === 3)
  )
}

export function prepare(order: Orders, progress: Progress) {
  if (!available(order, progress)) throw new Error('Mission unavailable')
  const stage = stages[order.stage]!
  const encounter: Encounter =
    order.mode === 'campaign'
      ? { gold: 250, hpScale: difficultyHp[order.difficulty], waves: stage.campaign, towers: towerKinds }
      : stage[order.mode]
  return {
    stage: order.stage,
    mode: order.mode,
    difficulty: order.difficulty,
    ...encounter,
    name: stage.name,
    lives: order.mode === 'campaign' ? 20 : 1,
    levelCap: stage.levelCap,
    heroXp: progress.heroXp,
  }
}
export type Mission = ReturnType<typeof prepare>
export function restricted(mode: Mode, power: Power) {
  return mode === 'iron' && (power === 'rain' || power === 'aid')
}

export function starsFor(lives: number): number {
  return lives >= 18 ? 3 : lives >= 10 ? 2 : lives > 0 ? 1 : 0
}
