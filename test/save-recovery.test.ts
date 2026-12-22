import { test } from 'node:test'
import { deepEqual, equal, ok } from 'node:assert/strict'
import { Battle } from '../src/battle/game.ts'
import { first, storyIds } from '../src/campaign/rules.ts'
import { balance } from '../src/campaign/talents.ts'
import { CampaignStore, pendingTalentKey, saveKey } from '../src/save/campaign.ts'
import { fresh } from '../src/save/schema.ts'

const sixStars = Object.fromEntries(storyIds.slice(0, 6).map((id) => [id, 3]))

function makeStorage(entries: Array<[string, string]> = []) {
  const map = new Map<string, string>(entries)
  const writes: string[] = []
  return {
    map,
    writes,
    port: {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => {
        writes.push(key)
        map.set(key, value)
      },
      removeItem: (key: string) => {
        map.delete(key)
      },
    },
  }
}

function makeFakeWindow() {
  const listeners = new Map<string, Set<EventListener>>()
  const counts = { added: 0, removed: 0 }
  return {
    listeners,
    counts,
    target: {
      addEventListener(type: string, listener: EventListener) {
        let set = listeners.get(type)
        if (!set) {
          set = new Set()
          listeners.set(type, set)
        }
        set.add(listener)
        counts.added++
      },
      removeEventListener(type: string, listener: EventListener) {
        const set = listeners.get(type)
        if (set?.delete(listener)) counts.removed++
      },
      dispatch(type: string) {
        const set = listeners.get(type)
        if (!set) return
        for (const fn of Array.from(set)) fn(new Event(type))
      },
    },
  }
}

function makeDeferredLock() {
  const queue: Array<() => Promise<unknown>> = []
  return {
    queue,
    locks: {
      request(_name: string, callback: () => unknown) {
        return new Promise<unknown>((resolve, reject) => {
          queue.push(async () => {
            try {
              resolve(await callback())
            } catch (err) {
              reject(err)
            }
          })
        })
      },
    },
    async releaseNext() {
      const fn = queue.shift()
      if (!fn) return false
      await fn()
      return true
    },
    async releaseAll() {
      while (queue.length) await this.releaseNext()
    },
  }
}

function withEnv<T>(
  overrides: { window?: unknown; navigator?: unknown },
  run: () => T | Promise<T>,
): Promise<T> {
  const prevWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
  const prevNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  if ('window' in overrides) {
    Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: overrides.window })
  }
  if ('navigator' in overrides) {
    Object.defineProperty(globalThis, 'navigator', { configurable: true, writable: true, value: overrides.navigator })
  }
  const restore = () => {
    if (prevWindow) Object.defineProperty(globalThis, 'window', prevWindow)
    else delete (globalThis as { window?: unknown }).window
    if (prevNav) Object.defineProperty(globalThis, 'navigator', prevNav)
    else delete (globalThis as { navigator?: unknown }).navigator
  }
  return Promise.resolve()
    .then(run)
    .finally(restore)
}

test('recoveredFromBackup is true only when restoring from backup without backfilling', () => {
  // 1. Fresh empty save
  const empty = makeStorage()
  const freshStore = new CampaignStore(() => empty.port)
  equal(freshStore.status, 'local')
  equal(freshStore.recoveredFromBackup, false)
  equal(empty.writes.length, 0)

  // 2. Normal valid v2 save
  const validSave = { ...fresh(), campaignStars: { 'stage-01': 3 }, heroXp: 20 }
  const validRaw = JSON.stringify(validSave)
  const normal = makeStorage([[saveKey, validRaw]])
  const normalStore = new CampaignStore(() => normal.port)
  equal(normalStore.status, 'local')
  equal(normalStore.recoveredFromBackup, false)

  // 3. Corrupt main save + valid backup -> recoveredFromBackup === true, no backfill writes
  const legacyBackup = JSON.stringify({
    version: 2,
    campaignStars: { 'stage-01': 3, 'stage-02': 2 },
    talents: { bow: 1 },
    talentRevision: 5,
    easterEggsFound: ['egg.s01.windmill_meal'],
  })
  const corruptWithBackup = makeStorage([
    [saveKey, '{broken'],
    [saveKey + ':backup', legacyBackup],
  ])
  const restored = new CampaignStore(() => corruptWithBackup.port)
  equal(restored.status, 'recovered')
  equal(restored.recoveredFromBackup, true)
  equal(restored.data.talentRevision, 5)
  deepEqual(restored.data.talents, { bow: 1 })
  deepEqual(restored.data.campaignStars, { 'stage-01': 3, 'stage-02': 2 })
  equal(corruptWithBackup.writes.length, 0, 'recovery must not silently rewrite or backfill storage')
  equal(corruptWithBackup.map.get(saveKey), '{broken')
  equal(corruptWithBackup.map.get(saveKey + ':backup'), legacyBackup)

  // Dismissing notice clears only the flag without touching save data or storage
  const snapshotBeforeDismiss = structuredClone(restored.data)
  restored.dismissRecoveryNotice()
  equal(restored.recoveredFromBackup, false)
  deepEqual(restored.data, snapshotBeforeDismiss)
  equal(corruptWithBackup.writes.length, 0)

  // 4. Corrupt main save + missing backup -> session, NOT recoveredFromBackup
  const noBackup = makeStorage([[saveKey, '{broken']])
  const noBackupStore = new CampaignStore(() => noBackup.port)
  equal(noBackupStore.status, 'session')
  equal(noBackupStore.recoveredFromBackup, false)

  // 5. Corrupt main save + corrupt backup -> session, NOT recoveredFromBackup
  const bothBad = makeStorage([
    [saveKey, '{broken'],
    [saveKey + ':backup', '{also-broken'],
  ])
  const bothBadStore = new CampaignStore(() => bothBad.port)
  equal(bothBadStore.status, 'session')
  equal(bothBadStore.recoveredFromBackup, false)

  // 6. Future version save -> session, NOT recoveredFromBackup
  const future = makeStorage([
    [saveKey, '{"version":3}'],
    [saveKey + ':backup', legacyBackup],
  ])
  const futureStore = new CampaignStore(() => future.port)
  equal(futureStore.status, 'session')
  equal(futureStore.recoveredFromBackup, false)

  // 7. Storage unavailable -> session, NOT recoveredFromBackup
  const unavailable = new CampaignStore(() => {
    throw new Error('denied')
  })
  equal(unavailable.status, 'session')
  equal(unavailable.recoveredFromBackup, false)

  // 8. Missing main save + missing v1 + valid backup -> recoveredFromBackup === true
  const onlyBackup = makeStorage([[saveKey + ':backup', legacyBackup]])
  const onlyBackupStore = new CampaignStore(() => onlyBackup.port)
  equal(onlyBackupStore.status, 'recovered')
  equal(onlyBackupStore.recoveredFromBackup, true)
  equal(onlyBackup.writes.length, 0)
  // Later valid save does not clear pending recovery notice until dismissed
  const win = new Battle(undefined, first, onlyBackupStore.data)
  win.phase = 'won'
  win.lives = 20
  onlyBackupStore.finish(win)
  equal(onlyBackupStore.status, 'local')
  equal(onlyBackupStore.recoveredFromBackup, true)
  onlyBackupStore.dismissRecoveryNotice()
  equal(onlyBackupStore.recoveredFromBackup, false)
})

test('pagehide/beforeunload only spools pending key without writing main save, then reload drains under lock exactly once', async () => {
  for (const eventName of ['pagehide', 'beforeunload'] as const) {
    const fakeWin = makeFakeWindow()
    const deferred = makeDeferredLock()
    const storage = makeStorage([
      [saveKey, JSON.stringify({ ...fresh(), campaignStars: sixStars, heroXp: 40 })],
    ])
    const open = () => new CampaignStore(() => storage.port)

    await withEnv({ window: fakeWin.target, navigator: { locks: deferred.locks } }, async () => {
      // Upgrade spool before lock callback runs
      const s1 = open()
      const mainBefore = storage.map.get(saveKey)
      const backupBefore = storage.map.get(saveKey + ':backup')
      const writesBefore = storage.writes.length
      const pendingBuy = s1.changeTalents('magic', 0)
      equal(storage.writes.length, writesBefore, 'must wait for lock normally before unload')
      equal(fakeWin.listeners.get(eventName)?.size, 1)

      fakeWin.target.dispatch(eventName)

      // STRICT: unload must NOT write saveKey or saveKey:backup outside the Web Lock
      equal(storage.map.get(saveKey), mainBefore, 'unload must never bypass lock to write saveKey')
      equal(storage.map.get(saveKey + ':backup'), backupBefore, 'unload must never write backup outside lock')
      const spooled = JSON.parse(storage.map.get(pendingTalentKey) ?? '[]')
      equal(spooled.length, 1)
      equal(spooled[0].action, 'magic')
      equal(spooled[0].revision, 0)
      equal(fakeWin.listeners.get('pagehide')?.size ?? 0, 0)
      equal(fakeWin.listeners.get('beforeunload')?.size ?? 0, 0)

      // Reloaded store schedules async drain under the same saveKey lock.
      // Simulate real page unload: old page's queued lock request is aborted/dropped,
      // and only the reloaded page's drain acquires the lock.
      deferred.queue.length = 0
      let changeNotified = 0
      const reloaded = open()
      reloaded.onChange = () => {
        changeNotified++
      }
      // Still untouched before the lock is granted
      equal(storage.map.get(saveKey), mainBefore)
      await deferred.releaseAll()
      await reloaded.ready
      void pendingBuy

      equal(reloaded.data.talentRevision, 1)
      deepEqual(reloaded.data.talents, { magic: 1 })
      deepEqual(balance(reloaded.data), { total: 18, spent: 1, free: 17 })
      equal(storage.map.get(pendingTalentKey), undefined, 'pending key cleared after drain')
      ok(changeNotified >= 1, 'onChange fires after drained mutation')

      // Reset spool + reload drain under lock
      const s2 = open()
      const mainAfterBuy = storage.map.get(saveKey)
      const pendingReset = s2.changeTalents('reset', 1)
      fakeWin.target.dispatch(eventName)
      equal(storage.map.get(saveKey), mainAfterBuy, 'reset unload must not bypass lock')
      const spooledReset = JSON.parse(storage.map.get(pendingTalentKey) ?? '[]')
      equal(spooledReset.length, 1)
      equal(spooledReset[0].action, 'reset')

      deferred.queue.length = 0
      const reloadedReset = open()
      await deferred.releaseAll()
      await reloadedReset.ready
      void pendingReset
      equal(reloadedReset.data.talentRevision, 2)
      deepEqual(reloadedReset.data.talents, {})
      deepEqual(balance(reloadedReset.data), { total: 18, spent: 0, free: 18 })
      equal(storage.map.get(pendingTalentKey), undefined)

      equal(fakeWin.counts.added, fakeWin.counts.removed)
    })
  }
})

test('normal lock settlement followed by pagehide writes no pending key and never double-spends', async () => {
  const fakeWin = makeFakeWindow()
  const deferred = makeDeferredLock()
  const storage = makeStorage([
    [saveKey, JSON.stringify({ ...fresh(), campaignStars: sixStars })],
  ])
  const open = () => new CampaignStore(() => storage.port)

  await withEnv({ window: fakeWin.target, navigator: { locks: deferred.locks } }, async () => {
    const store = open()
    const p = store.changeTalents('bow', 0)
    await deferred.releaseAll()
    equal(await p, 'ok')
    equal(storage.map.get(pendingTalentKey), undefined)
    equal(open().data.talentRevision, 1)
    deepEqual(open().data.talents, { bow: 1 })

    const writeCountAfterSettle = storage.writes.length
    fakeWin.target.dispatch('pagehide')
    fakeWin.target.dispatch('beforeunload')
    equal(storage.writes.length, writeCountAfterSettle)
    equal(storage.map.get(pendingTalentKey), undefined)
    equal(open().data.talentRevision, 1)
    deepEqual(open().data.talents, { bow: 1 })
    equal(fakeWin.counts.added, fakeWin.counts.removed)
  })
})

test('two-tab lock contention: B unloads to pending key while A holds lock, A commits rev 1, reloaded B rejects stale intent', async () => {
  const winA = makeFakeWindow()
  const winB = makeFakeWindow()
  const deferred = makeDeferredLock()
  const storage = makeStorage([
    [saveKey, JSON.stringify({ ...fresh(), campaignStars: sixStars })],
  ])
  const open = () => new CampaignStore(() => storage.port)

  const tabA = await withEnv({ window: winA.target, navigator: { locks: deferred.locks } }, () => open())
  const tabB = await withEnv({ window: winB.target, navigator: { locks: deferred.locks } }, () => open())
  const initialRaw = storage.map.get(saveKey)

  // Tab A acquires/waits first for the lock (simulating A holding lock before writing main save)
  const prevWin = Object.getOwnPropertyDescriptor(globalThis, 'window')
  const prevNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  Object.defineProperty(globalThis, 'navigator', { configurable: true, writable: true, value: { locks: deferred.locks } })
  try {
    Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: winA.target })
    const pA = tabA.changeTalents('camp', 0)
    // Tab B confirms upgrade and immediately unloads while A still holds the lock
    Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: winB.target })
    const pB = tabB.changeTalents('magic', 0)
    winB.target.dispatch('pagehide')

    // Assert B did NOT write saveKey while A held the lock; only pending key was written
    equal(storage.map.get(saveKey), initialRaw, 'B unload must not overwrite main save while A holds lock')
    const spooled = JSON.parse(storage.map.get(pendingTalentKey) ?? '[]')
    equal(spooled.length, 1)
    equal(spooled[0].action, 'magic')
    equal(spooled[0].revision, 0)

    // Drop old B's pre-reload lock waiter and boot reloaded B waiting on the same saveKey lock
    deferred.queue.splice(1, 1)
    void pB
    const reloadedB = open()

    // Tab A resumes inside the lock and commits revision 1 (camp)
    Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: winA.target })
    await deferred.releaseNext()
    equal(await pA, 'ok')
    const afterARaw = storage.map.get(saveKey)
    equal(JSON.parse(afterARaw!).talentRevision, 1)
    deepEqual(JSON.parse(afterARaw!).talents, { camp: 1 })

    // Now reloaded B acquires the lock, rejects stale magic(rev 0), and cleans pendingTalentKey
    Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: winB.target })
    await deferred.releaseAll()
    await reloadedB.ready

    // Both tabs strictly agree on A's revision 1 save, pending key is clean
    equal(storage.map.get(saveKey), afterARaw)
    equal(storage.map.get(pendingTalentKey), undefined)
    equal(reloadedB.data.talentRevision, 1)
    deepEqual(reloadedB.data.talents, { camp: 1 })
    equal(winA.counts.added, winA.counts.removed)
    equal(winB.counts.added, winB.counts.removed)
  } finally {
    if (prevWin) Object.defineProperty(globalThis, 'window', prevWin)
    else delete (globalThis as { window?: unknown }).window
    if (prevNav) Object.defineProperty(globalThis, 'navigator', prevNav)
    else delete (globalThis as { navigator?: unknown }).navigator
  }
})

test('drain removes only processed intent IDs, preserving concurrently appended entries and ignoring future saves', async () => {
  const fakeWin = makeFakeWindow()
  const deferred = makeDeferredLock()
  const storage = makeStorage([
    [saveKey, JSON.stringify({ ...fresh(), campaignStars: sixStars })],
    [pendingTalentKey, JSON.stringify([{ id: 'keep-me', action: 'rain', revision: 1 }])],
  ])
  const open = () => new CampaignStore(() => storage.port)

  await withEnv({ window: fakeWin.target, navigator: { locks: deferred.locks } }, async () => {
    const store = open()
    // Constructor saw pending key and queued drain on the lock.
    // Run the drain -> rain(rev 1) is stale against rev 0, so it gets dropped and key clears.
    await deferred.releaseAll()
    await store.ready
    equal(storage.map.get(pendingTalentKey), undefined)
    equal(open().data.talentRevision, 0)

    // Verify dispose cleans listeners before settlement & future save stays untouched
    storage.map.set(saveKey, '{"version":3}')
    const futureStore = open()
    const pendingFuture = futureStore.changeTalents('bow', 0)
    fakeWin.target.dispatch('pagehide')
    equal(storage.map.get(saveKey), '{"version":3}')
    await deferred.releaseAll()
    await pendingFuture
    equal(storage.map.get(saveKey), '{"version":3}')

    storage.map.set(saveKey, JSON.stringify({ ...fresh(), campaignStars: sixStars }))
    const store3 = open()
    const p3 = store3.changeTalents('bow', 0)
    equal(fakeWin.listeners.get('pagehide')?.size, 1)
    store3.dispose()
    equal(fakeWin.listeners.get('pagehide')?.size ?? 0, 0)
    equal(fakeWin.listeners.get('beforeunload')?.size ?? 0, 0)
    await deferred.releaseAll()
    equal(await p3, 'ok')
    equal(fakeWin.counts.added, fakeWin.counts.removed)
  })
})
