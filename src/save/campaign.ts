import type { Battle } from '../battle/game.ts'
import { heroId } from '../battle/hero.ts'
import { starsFor } from '../campaign/rules.ts'
import { balance, prices, talentAchievement, talentIds, type Talent } from '../campaign/talents.ts'
import { fresh, decode, secretUnlocks, type Save } from './schema.ts'

export const saveKey = 'ember-bastion:campaign:v2'
const previousKey = 'ember-bastion:campaign:v1'
type StoragePort = Pick<Storage, 'getItem' | 'setItem'>

function include<T>(values: T[], value: T) {
  if (!values.includes(value)) values.push(value)
}

export function recordResult(save: Save, game: Battle) {
  if (game.phase !== 'won') return false
  const { stage, mode, difficulty } = game.mission
  const record = (save.clears[stage] ??= {})
  include((record[mode] ??= []), difficulty)
  if (mode === 'campaign') {
    save.campaignStars[stage] = Math.max(save.campaignStars[stage] ?? 0, starsFor(game.lives))
    if (difficulty === 'veteran') include(save.sets.veteranStagesCleared, stage)
    include(save.sets.heroesClearedWith, heroId)
  } else include(save.challengeBadges[mode], stage)
  save.heroXp = Math.max(save.heroXp, game.hero.xp)
  return true
}

// The backup holds the previous valid save. Never overwrite a future version.
export class CampaignStore {
  data = fresh()
  status: 'local' | 'recovered' | 'session' = 'local'
  private target: StoragePort | undefined
  private previous: string | null = null
  private loaded: string | null = null
  constructor(open: () => StoragePort = () => window.localStorage) {
    try {
      const storage = open()
      const current = storage.getItem(saveKey)
      this.loaded = current
      const raw = current ?? storage.getItem(previousKey) ?? storage.getItem(saveKey + ':backup')
      if (raw !== null) {
        try {
          const value: unknown = JSON.parse(raw)
          if (
            value &&
            typeof value === 'object' &&
            'version' in value &&
            typeof value.version === 'number' &&
            value.version > 2
          ) {
            this.status = 'session'
            return
          }
          this.data = decode(value)
          this.previous = JSON.stringify(this.data)
          if (!current && storage.getItem(previousKey) === null) this.status = 'recovered'
        } catch {
          const backup = storage.getItem(saveKey + ':backup')
          if (backup === null) {
            this.status = 'session'
            return
          }
          this.data = decode(JSON.parse(backup))
          this.previous = backup
          this.status = 'recovered'
        }
      }
      this.target = storage
    } catch {
      this.status = 'session'
    }
  }
  finish(game: Battle) {
    if (game.phase !== 'won') return
    this.refresh()
    recordResult(this.data, game)
    this.persist()
  }
  discover(id: string) {
    this.refresh()
    include(this.data.easterEggsFound, id)
    this.data.secretStages.unlocked = secretUnlocks(this.data.easterEggsFound)
    this.persist()
  }
  defeat(id: string) {
    this.refresh()
    include(this.data.sets.bossesDefeated, id)
    this.persist()
  }
  // Bind each confirmation to the allocation the player actually reviewed.
  async changeTalents(action: Talent | 'reset', revision: number) {
    const change = () => {
      this.refresh()
      const save = this.data
      if (revision !== save.talentRevision) return 'stale'
      const { spent, free } = balance(save)
      if (action === 'reset') {
        if (!spent) return 'empty'
        save.talents = {}
      } else {
        if (!talentIds.includes(action)) return 'invalid'
        const level = save.talents[action] ?? 0
        const cost = prices[level]
        if (!cost) return 'max'
        if (cost > free) return 'poor'
        save.talents[action] = level + 1
        const peak = Math.max(save.progress[talentAchievement] ?? 0, spent + cost)
        save.progress[talentAchievement] = peak
        if (peak >= 25) save.unlocked[talentAchievement] ??= Date.now()
      }
      save.talentRevision++
      this.persist()
      return 'ok'
    }
    // Serialize concurrent tab confirmations, including a reset racing a purchase.
    if (this.target && typeof navigator !== 'undefined' && navigator.locks)
      return navigator.locks.request(saveKey, change)
    return change()
  }
  refresh() {
    // Another tab may have finished a different mode or upgraded the save.
    // Replay this result onto the latest data. Never replace an unreadable version.
    if (this.target) {
      try {
        const current = this.target.getItem(saveKey)
        if (current !== this.loaded) {
          this.data = current === null ? fresh() : decode(JSON.parse(current))
          this.previous = JSON.stringify(this.data)
          this.loaded = current
        }
      } catch {
        this.status = 'session'
        this.target = undefined
      }
    }
  }
  private persist() {
    if (!this.target) return
    try {
      const next = JSON.stringify(this.data)
      if (next === this.previous && this.status === 'local' && this.target.getItem(saveKey) === next) return
      this.target.setItem(saveKey + ':backup', this.previous ?? next)
      this.target.setItem(saveKey, next)
      this.previous = this.loaded = next
      this.status = 'local'
    } catch {
      this.status = 'session'
    }
  }
}
