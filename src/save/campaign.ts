import { AchievementRun, include, investment, reconcile } from '../achievements/engine.ts'
import type { AchievementId, Entry } from '../achievements/catalog.ts'
import type { BattleEvent } from '../battle/events.ts'
import type { Battle } from '../battle/game.ts'
import { heroId, heroUnlocked, heroXpFor, type HeroId } from '../battle/hero.ts'
import { available, isSecret, starsFor } from '../campaign/rules.ts'
import { secretUnlocks, validFind } from '../campaign/gates.ts'
import { balance, prices, talentIds, type Talent } from '../campaign/talents.ts'
import { fresh, decode, decodeRecord, type Save } from './schema.ts'

export const saveKey = 'ember-bastion:campaign:v2'
const previousKey = 'ember-bastion:campaign:v1'
type StoragePort = Pick<Storage, 'getItem' | 'setItem'>
export type TalentChangeResult = 'ok' | 'stale' | 'empty' | 'invalid' | 'max' | 'poor'
type PendingTalentChange = {
  action: Talent | 'reset'
  revision: number
  settled: boolean
  result?: TalentChangeResult
  awards?: Entry[]
}

export function recordResult(save: Save, game: Battle) {
  if (game.phase !== 'won' || game.lives <= 0 || !available(game.mission, save)) return false
  const { stage, mode, difficulty, hero } = game.mission
  const record = (save.clears[stage] ??= {})
  if (isSecret(stage)) {
    include(save.secretStages.cleared, stage)
    include((record.campaign ??= []), difficulty)
  } else {
    include((record[mode] ??= []), difficulty)
    if (mode === 'campaign') {
      save.campaignStars[stage] = Math.max(save.campaignStars[stage] ?? 0, starsFor(game.lives))
      if (difficulty === 'veteran') include(save.sets.veteranStagesCleared, stage)
    } else include(save.challengeBadges[mode], stage)
  }
  if (mode === 'campaign') include(save.sets.heroesClearedWith, hero)
  save.heroXpById[hero] = Math.max(heroXpFor(hero, save), game.hero.xp)
  save.heroXp = save.heroXpById[heroId]
  return true
}

// The backup holds the previous valid save. Never overwrite a future version.
export class CampaignStore {
  data = fresh()
  onUnlock?: (entry: Entry) => void
  private runs = new WeakMap<Battle, AchievementRun>()
  status: 'local' | 'recovered' | 'session' = 'local'
  private recoveryPending = false
  private pendingTalentChanges: PendingTalentChange[] = []
  private flushAttached = false
  private readonly handleUnloadFlush = () => {
    this.flushPendingTalents()
  }
  private target: StoragePort | undefined
  private previous: string | null = null
  private loaded: string | null = null
  constructor(open: () => StoragePort = () => window.localStorage) {
    try {
      const storage = open()
      const current = storage.getItem(saveKey)
      this.loaded = current
      const raw = current ?? storage.getItem(previousKey) ?? storage.getItem(saveKey + ':backup')
      let migrate = false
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
          const { save, bookChanged, gatesChanged } = decodeRecord(value)
          this.data = save
          migrate = bookChanged || gatesChanged
          this.previous = raw
          if (!current && storage.getItem(previousKey) === null) {
            this.status = 'recovered'
            this.recoveryPending = true
          }
        } catch {
          const backup = storage.getItem(saveKey + ':backup')
          if (backup === null) {
            this.status = 'session'
            return
          }
          this.data = decode(JSON.parse(backup))
          this.previous = backup
          this.status = 'recovered'
          this.recoveryPending = true
        }
      }
      this.target = storage
      // Restore only achievements proven by old records. No burst of old toasts on launch.
      const before = JSON.stringify(this.data.progress)
      const awards = reconcile(this.data)
      if ((awards.length || migrate || before !== JSON.stringify(this.data.progress)) && this.status === 'local') {
        this.refresh()
        if (this.loaded === current) this.persist()
      }
    } catch {
      this.status = 'session'
      this.recoveryPending = false
    }
  }
  get recoveredFromBackup(): boolean {
    return this.recoveryPending
  }
  dismissRecoveryNotice(): void {
    this.recoveryPending = false
  }
  observe(game: Battle, event: BattleEvent) {
    if (
      event.type === 'enemy.enter' ||
      event.type === 'enemy.death' ||
      event.type === 'tower.upgrade' ||
      event.type === 'tower.build' ||
      event.type === 'battle.win'
    )
      this.refresh()
    let run = this.runs.get(game)
    if (!run) {
      run = new AchievementRun()
      this.runs.set(game, run)
    }
    const instant = run.observe(game, event, this.data)
    if (!instant) return
    if (event.type === 'battle.win' && !recordResult(this.data, game)) return
    this.commit(instant)
  }
  finish(game: Battle) {
    if (game.phase !== 'won') return
    this.refresh()
    if (recordResult(this.data, game)) this.commit()
  }
  selectHero(id: HeroId, previous = this.data.selectedHero) {
    this.refresh()
    if (!heroUnlocked(id) || previous === id || this.data.selectedHero === id) return
    this.data.selectedHero = id
    this.persist()
  }
  discover(id: string) {
    this.refresh()
    const found = this.data.easterEggsFound
    const previous = secretUnlocks(found)
    if (found.includes(id) || !validFind(id, previous)) return []
    found.push(id)
    this.commit()
    return this.data.secretStages.unlocked.filter((stage) => !previous.includes(stage))
  }
  defeat(id: string) {
    this.refresh()
    include(this.data.sets.bossesDefeated, id)
    this.commit()
  }
  private commit(instant: AchievementId[] = []) {
    const awards = reconcile(this.data, instant)
    this.persist()
    for (const entry of awards) this.onUnlock?.(entry)
  }
  private get lifecycleTarget(): EventTarget | null {
    return typeof window !== 'undefined' &&
      typeof window.addEventListener === 'function' &&
      typeof window.removeEventListener === 'function'
      ? window
      : null
  }
  private syncFlushListeners() {
    const target = this.lifecycleTarget
    if (!target) return
    const need = this.pendingTalentChanges.length > 0
    if (need && !this.flushAttached) {
      target.addEventListener('pagehide', this.handleUnloadFlush)
      target.addEventListener('beforeunload', this.handleUnloadFlush)
      this.flushAttached = true
    } else if (!need && this.flushAttached) {
      target.removeEventListener('pagehide', this.handleUnloadFlush)
      target.removeEventListener('beforeunload', this.handleUnloadFlush)
      this.flushAttached = false
    }
  }
  private applyTalentChange(action: Talent | 'reset', revision: number): { result: TalentChangeResult; awards: Entry[] } {
    let awards: Entry[] = []
    this.refresh()
    const save = this.data
    if (revision !== save.talentRevision) return { result: 'stale', awards }
    const { spent, free } = balance(save)
    if (action === 'reset') {
      if (!spent) return { result: 'empty', awards }
      save.talents = {}
    } else {
      if (!talentIds.includes(action)) return { result: 'invalid', awards }
      const level = save.talents[action] ?? 0
      const cost = prices[level]
      if (!cost) return { result: 'max', awards }
      if (cost > free) return { result: 'poor', awards }
      save.talents[action] = level + 1
      investment(save, spent + cost)
      awards = reconcile(save)
    }
    save.talentRevision++
    this.persist()
    return { result: 'ok', awards }
  }
  private settleTalentChange(intent: PendingTalentChange): TalentChangeResult {
    if (intent.settled) return intent.result ?? 'stale'
    const idx = this.pendingTalentChanges.indexOf(intent)
    if (idx >= 0) this.pendingTalentChanges.splice(idx, 1)
    const outcome = this.applyTalentChange(intent.action, intent.revision)
    intent.settled = true
    intent.result = outcome.result
    if (outcome.awards.length) intent.awards = outcome.awards
    this.syncFlushListeners()
    return outcome.result
  }
  /**
   * Synchronously flush any confirmed-but-not-yet-locked talent mutation
   * (e.g. on pagehide/beforeunload immediately after confirmation).
   * Idempotent with the queued navigator.locks callback via intent.settled and talentRevision.
   */
  flushPendingTalents(): boolean {
    if (!this.pendingTalentChanges.length) return false
    const queued = [...this.pendingTalentChanges]
    let flushed = false
    for (const intent of queued) {
      if (!intent.settled) {
        this.settleTalentChange(intent)
        flushed = true
      }
    }
    this.syncFlushListeners()
    return flushed
  }
  dispose(): void {
    const target = this.lifecycleTarget
    if (target && this.flushAttached) {
      target.removeEventListener('pagehide', this.handleUnloadFlush)
      target.removeEventListener('beforeunload', this.handleUnloadFlush)
      this.flushAttached = false
    }
  }
  // Bind each confirmation to the allocation the player actually reviewed.
  async changeTalents(action: Talent | 'reset', revision: number): Promise<TalentChangeResult> {
    const intent: PendingTalentChange = { action, revision, settled: false }
    const useLock = Boolean(this.target && typeof navigator !== 'undefined' && navigator.locks)
    if (!useLock) {
      const result = this.settleTalentChange(intent)
      const awards = intent.awards
      delete intent.awards
      if (awards) for (const entry of awards) this.onUnlock?.(entry)
      return result
    }
    this.pendingTalentChanges.push(intent)
    this.syncFlushListeners()
    try {
      // Serialize concurrent tab confirmations, including a reset racing a purchase.
      const result = await navigator.locks.request(saveKey, () => this.settleTalentChange(intent))
      const awards = intent.awards
      delete intent.awards
      if (awards) for (const entry of awards) this.onUnlock?.(entry)
      return result
    } finally {
      const idx = this.pendingTalentChanges.indexOf(intent)
      if (idx >= 0) this.pendingTalentChanges.splice(idx, 1)
      this.syncFlushListeners()
    }
  }
  refresh() {
    // Another tab may have finished a different mode or upgraded the save.
    // Replay this result onto the latest data. Never replace an unreadable version.
    if (this.target) {
      try {
        const current = this.target.getItem(saveKey)
        if (current !== this.loaded) {
          this.data = current === null ? fresh() : decode(JSON.parse(current))
          reconcile(this.data)
          this.previous = current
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
