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
export const pendingTalentPrefix = saveKey + ':pending-talent:'
const legacyPendingTalentKey = saveKey + ':pending-talent'
const previousKey = 'ember-bastion:campaign:v1'
type StoragePort = Pick<Storage, 'getItem' | 'setItem'> &
  Partial<Pick<Storage, 'removeItem' | 'key' | 'length'>>
export type TalentChangeResult = 'ok' | 'stale' | 'empty' | 'invalid' | 'max' | 'poor'
type StoredPendingTalentIntent = {
  id: string
  action: Talent | 'reset'
  revision: number
}
type PendingEntry = {
  key: string
  legacy: boolean
  intent: StoredPendingTalentIntent
}
type PendingTalentChange = StoredPendingTalentIntent & {
  settled: boolean
  spooled: boolean
  result?: TalentChangeResult
  awards?: Entry[]
}
type TalentApplyOutcome = {
  result: TalentChangeResult | 'io-error'
  awards: Entry[]
  error?: unknown
}

let intentSeq = 0
function nextIntentId(): string {
  intentSeq += 1
  const ts = Date.now().toString(36).padStart(9, '0')
  const seq = intentSeq.toString(36).padStart(4, '0')
  return `${ts}-${seq}-${Math.random().toString(36).slice(2, 8)}`
}

function parsePendingIntent(raw: unknown): StoredPendingTalentIntent | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const rec = raw as Record<string, unknown>
  const id = rec.id
  const action = rec.action
  const revision = rec.revision
  if (typeof id !== 'string' || !id) return null
  if (action !== 'reset' && (typeof action !== 'string' || !talentIds.includes(action as Talent))) return null
  if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0) return null
  return { id, action: action as Talent | 'reset', revision }
}

function listPendingKeys(storage: StoragePort): string[] {
  try {
    if (typeof storage.length !== 'number' || typeof storage.key !== 'function') return []
    const keys: string[] = []
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i)
      if (typeof k === 'string' && k.startsWith(pendingTalentPrefix)) keys.push(k)
    }
    return keys.sort()
  } catch {
    return []
  }
}

function hasPendingKeys(storage: StoragePort): boolean {
  if (listPendingKeys(storage).length > 0) return true
  try {
    return storage.getItem(legacyPendingTalentKey) !== null
  } catch {
    return false
  }
}

function readPendingEntries(storage: StoragePort): { entries: PendingEntry[]; invalidKeys: string[]; hasLegacy: boolean } {
  const entries: PendingEntry[] = []
  const invalidKeys: string[] = []
  const seen = new Set<string>()
  let hasLegacy = false

  for (const key of listPendingKeys(storage)) {
    let raw: string | null
    try {
      raw = storage.getItem(key)
    } catch {
      // Read failure (e.g. transient SecurityError) is NOT format corruption; keep the key intact.
      continue
    }
    if (raw === null) continue
    if (raw === '') {
      invalidKeys.push(key)
      continue
    }
    try {
      const parsed = parsePendingIntent(JSON.parse(raw))
      if (!parsed) {
        invalidKeys.push(key)
        continue
      }
      if (!seen.has(parsed.id)) {
        seen.add(parsed.id)
        entries.push({ key, legacy: false, intent: parsed })
      } else {
        invalidKeys.push(key)
      }
    } catch {
      invalidKeys.push(key)
    }
  }

  // Read legacy shared array key only if present so upgrades from prior versions don't drop entries.
  let legacyRaw: string | null = null
  try {
    legacyRaw = storage.getItem(legacyPendingTalentKey)
  } catch {
    legacyRaw = null
  }
  if (legacyRaw !== null) {
    hasLegacy = true
    try {
      const parsed: unknown = JSON.parse(legacyRaw)
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          const intent = parsePendingIntent(item)
          if (intent && !seen.has(intent.id)) {
            seen.add(intent.id)
            entries.push({ key: legacyPendingTalentKey, legacy: true, intent })
          }
        }
      }
    } catch {
      // Ignore malformed legacy pending key payload.
    }
  }

  return { entries, invalidKeys, hasLegacy }
}

function removeKeySafe(storage: StoragePort, key: string) {
  try {
    if (typeof storage.removeItem === 'function') {
      storage.removeItem(key)
    } else {
      storage.setItem(key, '')
    }
  } catch {
    // Ignore storage quota/access errors while removing a key.
  }
}

function writePendingIntent(storage: StoragePort, intent: StoredPendingTalentIntent): boolean {
  try {
    storage.setItem(pendingTalentPrefix + intent.id, JSON.stringify({
      id: intent.id,
      action: intent.action,
      revision: intent.revision,
    }))
    return true
  } catch {
    return false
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
  private lastPersistError: unknown
  private lastRefreshError: unknown
  private refreshIoError = false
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
      this.pendingStorage = storage
      // Restore only achievements proven by old records. No burst of old toasts on launch.
      const before = JSON.stringify(this.data.progress)
      const awards = reconcile(this.data)
      if ((awards.length || migrate || before !== JSON.stringify(this.data.progress)) && this.status === 'local') {
        this.refresh()
        if (this.loaded === current) this.persist()
      }
      if (hasPendingKeys(storage)) {
        this.ready = this.drainPendingTalents()
      }
    } catch {
      this.status = 'session'
      this.target = undefined
      this.pendingStorage = undefined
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
  private applyTalentChange(
    action: Talent | 'reset',
    revision: number,
    persistent: boolean,
  ): TalentApplyOutcome {
    if (persistent) {
      this.refresh()
      if (!this.target) {
        return {
          result: 'io-error',
          awards: [],
          error: this.lastRefreshError ?? new Error('Storage unavailable'),
        }
      }
    }
    if (revision !== this.data.talentRevision) return { result: 'stale', awards: [] }
    const { spent, free } = balance(this.data)
    if (action === 'reset') {
      if (!spent) return { result: 'empty', awards: [] }
    } else {
      if (!talentIds.includes(action)) return { result: 'invalid', awards: [] }
      const level = this.data.talents[action] ?? 0
      const cost = prices[level]
      if (!cost) return { result: 'max', awards: [] }
      if (cost > free) return { result: 'poor', awards: [] }
    }
    // Mutate a deep clone so a failed persist leaves this.data and talentRevision completely unchanged.
    const candidate = structuredClone(this.data)
    let awards: Entry[] = []
    if (action === 'reset') {
      candidate.talents = {}
    } else {
      const level = candidate.talents[action] ?? 0
      const cost = prices[level]!
      candidate.talents[action] = level + 1
      investment(candidate, spent + cost)
      awards = reconcile(candidate)
    }
    candidate.talentRevision++
    if (persistent && !this.persist(candidate)) {
      return {
        result: 'io-error',
        awards: [],
        error: this.lastPersistError ?? new Error('Failed to save talent change'),
      }
    }
    this.data = candidate
    return { result: 'ok', awards }
  }
  private drainUnderLock(focusIntent?: PendingTalentChange): {
    focusResult: TalentChangeResult
    focusFailed: boolean
    focusError?: unknown
    changed: boolean
  } {
    const storage = this.pendingStorage
    const prevLoaded = this.loaded
    if (this.target) this.refresh()
    if (!this.target || !this.pendingStorage || !storage) {
      if (focusIntent) focusIntent.settled = true
      return {
        focusResult: 'stale',
        focusFailed: this.refreshIoError,
        focusError: this.refreshIoError
          ? this.lastRefreshError ?? new Error('Storage unavailable')
          : undefined,
        changed: false,
      }
    }
    const { entries, invalidKeys, hasLegacy } = readPendingEntries(storage)
    for (const badKey of invalidKeys) removeKeySafe(storage, badKey)
    const legacyProcessedIds = new Set<string>()
    const drainedAwards: Entry[] = []
    let changed = this.loaded !== prevLoaded
    let focusResult: TalentChangeResult = 'stale'
    let focusFailed = false
    let focusError: unknown
    const focusInQueue = Boolean(focusIntent && entries.some((entry) => entry.intent.id === focusIntent.id))

    const finalizeEntry = (entry: PendingEntry) => {
      if (!this.target || !this.pendingStorage) return
      if (entry.legacy) legacyProcessedIds.add(entry.intent.id)
      else removeKeySafe(storage, entry.key)
    }

    // A live lock-holder applies its own confirmation before draining unloaded intents
    // from other tabs, unless this same intent was already spooled in the queue.
    if (focusIntent && !focusInQueue && !focusIntent.settled) {
      const outcome = this.applyTalentChange(focusIntent.action, focusIntent.revision, true)
      focusIntent.settled = true
      if (outcome.result === 'io-error') {
        focusFailed = true
        focusError = outcome.error
      } else {
        focusIntent.result = outcome.result
        if (outcome.awards.length) focusIntent.awards = outcome.awards
        this.settledIntentIds.add(focusIntent.id)
        if (focusIntent.spooled) removeKeySafe(storage, pendingTalentPrefix + focusIntent.id)
        if (outcome.result === 'ok') changed = true
        focusResult = outcome.result
      }
    }

    if (this.target && this.pendingStorage) {
      for (const entry of entries) {
        const id = entry.intent.id
        if (focusIntent && id === focusIntent.id) {
          if (!focusIntent.settled) {
            const outcome = this.applyTalentChange(entry.intent.action, entry.intent.revision, true)
            focusIntent.settled = true
            if (outcome.result === 'io-error') {
              focusFailed = true
              focusError = outcome.error
              if (!this.target || !this.pendingStorage) break
              // Preserve the independent key so storage recovery can retry this intent.
              continue
            }
            focusIntent.result = outcome.result
            if (outcome.awards.length) focusIntent.awards = outcome.awards
            this.settledIntentIds.add(id)
            if (outcome.result === 'ok') changed = true
          }
          finalizeEntry(entry)
          focusResult = focusIntent.result ?? 'stale'
          continue
        }
        if (this.settledIntentIds.has(id)) {
          finalizeEntry(entry)
          continue
        }
        const outcome = this.applyTalentChange(entry.intent.action, entry.intent.revision, true)
        if (outcome.result === 'io-error') {
          if (!this.target || !this.pendingStorage) break
          // Keep the pending key intact and unsettled so a future drain/reload retries.
          continue
        }
        this.settledIntentIds.add(id)
        finalizeEntry(entry)
        if (outcome.result === 'ok') {
          changed = true
          drainedAwards.push(...outcome.awards)
        }
      }
    }

    if (this.target && this.pendingStorage && hasLegacy && legacyProcessedIds.size > 0) {
      try {
        const raw = storage.getItem(legacyPendingTalentKey)
        if (raw !== null) {
          const parsed: unknown = JSON.parse(raw)
          const remaining = Array.isArray(parsed)
            ? parsed.filter((item) => {
                const intent = parsePendingIntent(item)
                return intent !== null && !legacyProcessedIds.has(intent.id)
              })
            : []
          if (remaining.length > 0) {
            storage.setItem(legacyPendingTalentKey, JSON.stringify(remaining))
          } else {
            removeKeySafe(storage, legacyPendingTalentKey)
          }
        }
      } catch {
        // Ignore legacy cleanup errors.
      }
    }

    for (const entry of drainedAwards) this.onUnlock?.(entry)
    if (changed) this.onChange?.()
    return { focusResult, focusFailed, focusError, changed }
  }
  /**
   * Drain any intents spooled under pendingTalentPrefix inside the same saveKey Web Lock.
   * Rejects stale expectedRevision entries, keeps keys on persist I/O errors, and removes
   * only each individual processed key (never wiping keys added concurrently by other tabs).
   */
  async drainPendingTalents(): Promise<boolean> {
    const storage = this.pendingStorage
    if (!storage || !this.target) return false
    const run = () => this.drainUnderLock().changed
    const useLock = Boolean(typeof navigator !== 'undefined' && navigator.locks)
    return useLock ? await navigator.locks.request(saveKey, run) : run()
  }
  /**
   * On pagehide/beforeunload, spool unsettled talent confirmations into independent
   * per-intent pending keys WITHOUT touching saveKey or saveKey:backup outside the Web Lock.
   */
  flushPendingTalents(): boolean {
    const storage = this.pendingStorage
    if (!storage || !this.target) return false
    const toSpool = this.pendingTalentChanges.filter((intent) => !intent.settled && !intent.spooled)
    if (!toSpool.length) return false
    let anySpooled = false
    for (const intent of toSpool) {
      if (writePendingIntent(storage, intent)) {
        intent.spooled = true
        anySpooled = true
      }
    }
    this.syncFlushListeners()
    return anySpooled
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
    // Pure in-memory session mode (disabled storage / SecurityError / future save on boot):
    // operate directly in memory without touching localStorage, Web Locks, or pending keys.
    if (!this.target) {
      const outcome = this.applyTalentChange(action, revision, false)
      if (outcome.result === 'io-error') throw outcome.error ?? new Error('Failed to apply talent change')
      for (const entry of outcome.awards) this.onUnlock?.(entry)
      if (outcome.result === 'ok') this.onChange?.()
      return outcome.result
    }
    const intent: PendingTalentChange = {
      id: nextIntentId(),
      action,
      revision,
      settled: false,
      spooled: false,
    }
    const useLock = Boolean(typeof navigator !== 'undefined' && navigator.locks)
    if (!useLock) {
      const outcome = this.drainUnderLock(intent)
      if (outcome.focusFailed) throw outcome.focusError ?? new Error('Failed to save talent change')
      const awards = intent.awards
      delete intent.awards
      if (awards) for (const entry of awards) this.onUnlock?.(entry)
      return outcome.focusResult
    }
    this.pendingTalentChanges.push(intent)
    this.syncFlushListeners()
    try {
      // Serialize concurrent tab confirmations, including a reset racing a purchase
      // and draining any intents spooled by a prior unload.
      const outcome = await navigator.locks.request(saveKey, () => this.drainUnderLock(intent))
      if (outcome.focusFailed) throw outcome.focusError ?? new Error('Failed to save talent change')
      const awards = intent.awards
      delete intent.awards
      if (awards) for (const entry of awards) this.onUnlock?.(entry)
      return outcome.focusResult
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
      let current: string | null
      try {
        current = this.target.getItem(saveKey)
      } catch (error) {
        this.status = 'session'
        this.target = undefined
        this.pendingStorage = undefined
        this.lastRefreshError = error
        this.refreshIoError = true
        return
      }
      try {
        if (current !== this.loaded) {
          this.data = current === null ? fresh() : decode(JSON.parse(current))
          reconcile(this.data)
          this.previous = current
          this.loaded = current
        }
        this.lastRefreshError = undefined
        this.refreshIoError = false
      } catch {
        // Unsupported/future save format or corrupt main save: disconnect persistence
        // without reporting a transient storage I/O failure.
        this.status = 'session'
        this.target = undefined
        this.pendingStorage = undefined
        this.lastRefreshError = undefined
        this.refreshIoError = false
      }
    }
  }
  private persist(data: Save = this.data): boolean {
    if (!this.target) return false
    try {
      const next = JSON.stringify(data)
      if (next === this.previous && this.status === 'local' && this.target.getItem(saveKey) === next) {
        this.lastPersistError = undefined
        return true
      }
      this.target.setItem(saveKey + ':backup', this.previous ?? next)
      this.target.setItem(saveKey, next)
      this.previous = this.loaded = next
      this.status = 'local'
      this.lastPersistError = undefined
      return true
    } catch (error) {
      this.status = 'session'
      this.lastPersistError = error
      return false
    }
  }
}
