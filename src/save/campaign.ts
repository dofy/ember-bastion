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
export const pendingTalentKey = saveKey + ':pending-talent'
const previousKey = 'ember-bastion:campaign:v1'
type StoragePort = Pick<Storage, 'getItem' | 'setItem'> & Partial<Pick<Storage, 'removeItem'>>
export type TalentChangeResult = 'ok' | 'stale' | 'empty' | 'invalid' | 'max' | 'poor'
type StoredPendingTalentIntent = {
  id: string
  action: Talent | 'reset'
  revision: number
}
type PendingTalentChange = StoredPendingTalentIntent & {
  settled: boolean
  spooled: boolean
  result?: TalentChangeResult
  awards?: Entry[]
}

let intentSeq = 0
function nextIntentId(): string {
  intentSeq += 1
  return `t-${Date.now().toString(36)}-${intentSeq.toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

function readPendingIntents(storage: StoragePort): StoredPendingTalentIntent[] {
  try {
    const raw = storage.getItem(pendingTalentKey)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    const out: StoredPendingTalentIntent[] = []
    const seen = new Set<string>()
    for (const item of parsed) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue
      const rec = item as Record<string, unknown>
      const id = rec.id
      const action = rec.action
      const revision = rec.revision
      if (typeof id !== 'string' || !id || seen.has(id)) continue
      if (action !== 'reset' && (typeof action !== 'string' || !talentIds.includes(action as Talent))) continue
      if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0) continue
      seen.add(id)
      out.push({ id, action: action as Talent | 'reset', revision })
    }
    return out
  } catch {
    return []
  }
}

function writePendingIntents(storage: StoragePort, list: StoredPendingTalentIntent[]) {
  try {
    if (list.length > 0) {
      storage.setItem(pendingTalentKey, JSON.stringify(list))
    } else if (typeof storage.removeItem === 'function') {
      storage.removeItem(pendingTalentKey)
    } else {
      storage.setItem(pendingTalentKey, '[]')
    }
  } catch {
    // Ignore storage quota/access errors while spooling or clearing pending intents.
  }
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
  onChange?: () => void
  ready: Promise<boolean> = Promise.resolve(false)
  private runs = new WeakMap<Battle, AchievementRun>()
  status: 'local' | 'recovered' | 'session' = 'local'
  private recoveryPending = false
  private pendingTalentChanges: PendingTalentChange[] = []
  private settledIntentIds = new Set<string>()
  private flushAttached = false
  private readonly handleUnloadFlush = () => {
    this.flushPendingTalents()
  }
  private target: StoragePort | undefined
  private pendingStorage: StoragePort | undefined
  private previous: string | null = null
  private loaded: string | null = null
  constructor(open: () => StoragePort = () => window.localStorage) {
    try {
      const storage = open()
      this.pendingStorage = storage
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
      if (readPendingIntents(storage).length > 0) {
        this.ready = this.drainPendingTalents()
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
    const need = this.pendingTalentChanges.some((intent) => !intent.settled && !intent.spooled)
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
    if (!this.target) return { result: 'stale', awards }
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
  private drainUnderLock(focusIntent?: PendingTalentChange): {
    focusResult: TalentChangeResult
    changed: boolean
  } {
    const storage = this.pendingStorage
    const prevLoaded = this.loaded
    this.refresh()
    const queued = storage ? readPendingIntents(storage) : []
    const hadPendingKey = storage ? storage.getItem(pendingTalentKey) !== null : false
    const processedIds = new Set<string>()
    const drainedAwards: Entry[] = []
    let changed = this.loaded !== prevLoaded
    let focusResult: TalentChangeResult = 'stale'
    const focusInQueue = Boolean(focusIntent && queued.some((entry) => entry.id === focusIntent.id))

    // A live lock-holder applies its own confirmation before draining unloaded intents
    // from other tabs, unless this same intent was already spooled in the queue.
    if (focusIntent && !focusInQueue && !focusIntent.settled) {
      const outcome = this.applyTalentChange(focusIntent.action, focusIntent.revision)
      focusIntent.settled = true
      focusIntent.result = outcome.result
      if (outcome.awards.length) focusIntent.awards = outcome.awards
      this.settledIntentIds.add(focusIntent.id)
      processedIds.add(focusIntent.id)
      if (outcome.result === 'ok') changed = true
      focusResult = outcome.result
    }

    for (const entry of queued) {
      processedIds.add(entry.id)
      if (focusIntent && entry.id === focusIntent.id) {
        if (!focusIntent.settled) {
          const outcome = this.applyTalentChange(entry.action, entry.revision)
          focusIntent.settled = true
          focusIntent.result = outcome.result
          if (outcome.awards.length) focusIntent.awards = outcome.awards
          this.settledIntentIds.add(entry.id)
          if (outcome.result === 'ok') changed = true
        }
        focusResult = focusIntent.result ?? 'stale'
        continue
      }
      if (this.settledIntentIds.has(entry.id)) continue
      const outcome = this.applyTalentChange(entry.action, entry.revision)
      this.settledIntentIds.add(entry.id)
      if (outcome.result === 'ok') {
        changed = true
        drainedAwards.push(...outcome.awards)
      }
    }

    if (focusIntent) {
      processedIds.add(focusIntent.id)
      focusResult = focusIntent.result ?? focusResult
    }

    if (storage && hadPendingKey && processedIds.size > 0) {
      const latest = readPendingIntents(storage)
      const remaining = latest.filter((item) => !processedIds.has(item.id))
      writePendingIntents(storage, remaining)
    }

    for (const entry of drainedAwards) this.onUnlock?.(entry)
    if (changed) this.onChange?.()
    return { focusResult, changed }
  }
  /**
   * Drain any intents spooled to pendingTalentKey inside the same saveKey Web Lock.
   * Rejects stale expectedRevision entries and removes only processed intent IDs.
   */
  async drainPendingTalents(): Promise<boolean> {
    const storage = this.pendingStorage
    if (!storage) return false
    const run = () => this.drainUnderLock().changed
    const useLock = Boolean(typeof navigator !== 'undefined' && navigator.locks)
    return useLock ? await navigator.locks.request(saveKey, run) : run()
  }
  /**
   * On pagehide/beforeunload, spool unsettled talent confirmations into a separate
   * pending key WITHOUT touching saveKey or saveKey:backup outside the Web Lock.
   */
  flushPendingTalents(): boolean {
    const storage = this.pendingStorage
    if (!storage || !this.target) return false
    const toSpool = this.pendingTalentChanges.filter((intent) => !intent.settled && !intent.spooled)
    if (!toSpool.length) return false
    const existing = readPendingIntents(storage)
    const seen = new Set(existing.map((item) => item.id))
    let added = false
    for (const intent of toSpool) {
      if (!seen.has(intent.id)) {
        existing.push({ id: intent.id, action: intent.action, revision: intent.revision })
        seen.add(intent.id)
        added = true
      }
      intent.spooled = true
    }
    if (added) writePendingIntents(storage, existing)
    this.syncFlushListeners()
    return added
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
    const intent: PendingTalentChange = {
      id: nextIntentId(),
      action,
      revision,
      settled: false,
      spooled: false,
    }
    const useLock = Boolean(this.target && typeof navigator !== 'undefined' && navigator.locks)
    if (!useLock) {
      const { focusResult } = this.drainUnderLock(intent)
      const awards = intent.awards
      delete intent.awards
      if (awards) for (const entry of awards) this.onUnlock?.(entry)
      return focusResult
    }
    this.pendingTalentChanges.push(intent)
    this.syncFlushListeners()
    try {
      // Serialize concurrent tab confirmations, including a reset racing a purchase
      // and draining any intents spooled by a prior unload.
      const result = await navigator.locks.request(saveKey, () => this.drainUnderLock(intent).focusResult)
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
