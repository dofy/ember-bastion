import { storyIds, type StageId } from './rules.ts'

export const tracks = {
  bow: { title: '鹰眼', target: '弓箭塔射程', percent: 3 },
  camp: { title: '铁壁', target: '兵营士兵生命', percent: 6 },
  magic: { title: '星芒', target: '法师塔直接伤害', percent: 4 },
  mortar: { title: '雷鸣', target: '火炮每次命中伤害', percent: 5 },
  rain: { title: '陨火', target: '天火每枚陨星伤害', percent: 7 },
  aid: { title: '坚守', target: '召唤民兵生命', percent: 10 },
}
export type Talent = keyof typeof tracks
export type Talents = Partial<Record<Talent, number>>
export const talentIds = Object.keys(tracks) as Talent[]
export const prices = [1, 2, 3] as const
export const talentAchievement = 'ach.prog.upgrades_25'

type Wallet = { campaignStars: Partial<Record<StageId, number>>; talents: Talents }

export function earnedStars(stars: Wallet['campaignStars']) {
  return storyIds.reduce((sum, id) => {
    const count = stars[id] ?? 0
    return sum + (Number.isInteger(count) && count >= 1 && count <= 3 ? count : 0)
  }, 0)
}

export function spentStars(levels: Talents) {
  return talentIds.reduce((sum, id) => {
    const level = levels[id] ?? 0
    return sum + prices.slice(0, level).reduce<number>((cost, price) => cost + price, 0)
  }, 0)
}

// Load a complete allocation or none. Never guess which overspent ranks to keep.
export function readTalents(raw: unknown, stars: Wallet['campaignStars']): Talents {
  const levels: Talents = {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return levels
  for (const id of talentIds) {
    if (!Object.hasOwn(raw, id)) continue
    const level = (raw as Record<string, unknown>)[id]
    if (typeof level !== 'number' || !Number.isInteger(level) || level < 0 || level > prices.length)
      return {}
    if (level) levels[id] = level
  }
  return spentStars(levels) <= earnedStars(stars) ? levels : {}
}

export function balance(save: Wallet) {
  const total = earnedStars(save.campaignStars)
  const spent = spentStars(save.talents)
  return { total, spent, free: total - spent }
}

export const powerBase = { rain: 70, aid: 90 }

// One rounding per form, never compound a rounded previous rank.
export function bonus(levels: Talents, id: Talent, base: number) {
  return Math.round(base * (levels[id] ?? 0) * tracks[id].percent / 100)
}
