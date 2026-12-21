import { test } from 'node:test'
import { deepEqual, equal, ok } from 'node:assert/strict'
import { Battle } from '../src/battle/game.ts'
import { first, storyIds } from '../src/campaign/rules.ts'
import { balance } from '../src/campaign/talents.ts'
import { CampaignStore, saveKey } from '../src/save/campaign.ts'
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

test('immediate pagehide/beforeunload flushes pending upgrade and reset exactly once', async () => {
  for (const eventName of ['pagehide', 'beforeunload'] as const) {
    const fakeWin = makeFakeWindow()
    const deferred = makeDeferredLock()
    const storage = makeStorage([
      [saveKey, JSON.stringify({ ...fresh(), campaignStars: sixStars, heroXp: 40 })],
    ])
    const open = () => new CampaignStore(() => storage.port)

    await withEnv({ window: fakeWin.target, navigator: { locks: deferred.locks } }, async () => {
      // Upgrade flush before lock callback runs
      const s1 = open()
      const writesBefore = storage.writes.length
      const unlockAwards: string[] = []
      s1.onUnlock = (e) => unlockAwards.push(e.id)
      const pendingBuy = s1.changeTalents('magic', 0)
      equal(storage.writes.length, writesBefore, 'must wait for lock normally before unload')
      equal(fakeWin.listeners.get(eventName)?.size, 1)

      fakeWin.target.dispatch(eventName)

      // Listeners detached immediately after flush
      equal(fakeWin.listeners.get('pagehide')?.size ?? 0, 0)
      equal(fakeWin.listeners.get('beforeunload')?.size ?? 0, 0)

      // Reloaded store immediately sees the flushed upgrade with revision +1
      const reloadedAfterBuy = open()
      equal(reloadedAfterBuy.data.talentRevision, 1)
      deepEqual(reloadedAfterBuy.data.talents, { magic: 1 })
      deepEqual(balance(reloadedAfterBuy.data), { total: 18, spent: 1, free: 17 })

      // When delayed lock finally resolves, it must NOT double-spend or double-increment
      await deferred.releaseAll()
      equal(await pendingBuy, 'ok')
      const afterResolve = open()
      equal(afterResolve.data.talentRevision, 1)
      deepEqual(afterResolve.data.talents, { magic: 1 })
      deepEqual(balance(afterResolve.data), { total: 18, spent: 1, free: 17 })

      // Reset flush before lock callback runs
      const s2 = open()
      const pendingReset = s2.changeTalents('reset', 1)
      equal(fakeWin.listeners.get(eventName)?.size, 1)
      fakeWin.target.dispatch(eventName)

      const reloadedAfterReset = open()
      equal(reloadedAfterReset.data.talentRevision, 2)
      deepEqual(reloadedAfterReset.data.talents, {})
      deepEqual(balance(reloadedAfterReset.data), { total: 18, spent: 0, free: 18 })

      await deferred.releaseAll()
      equal(await pendingReset, 'ok')
      equal(open().data.talentRevision, 2)
      deepEqual(open().data.talents, {})

      // Zero leaked listeners
      equal(fakeWin.counts.added, fakeWin.counts.removed)
      equal(fakeWin.listeners.get('pagehide')?.size ?? 0, 0)
      equal(fakeWin.listeners.get('beforeunload')?.size ?? 0, 0)
      ok(unlockAwards.length >= 0)
    })
  }
})

test('normal lock settlement followed by pagehide never double-spends or leaves listeners', async () => {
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
    equal(open().data.talentRevision, 1)
    deepEqual(open().data.talents, { bow: 1 })

    const writeCountAfterSettle = storage.writes.length
    fakeWin.target.dispatch('pagehide')
    fakeWin.target.dispatch('beforeunload')
    equal(storage.writes.length, writeCountAfterSettle)
    equal(open().data.talentRevision, 1)
    deepEqual(open().data.talents, { bow: 1 })
    equal(fakeWin.counts.added, fakeWin.counts.removed)
  })
})

test('pagehide flush rejects stale expectedRevision when another tab already advanced revision', async () => {
  const fakeWin = makeFakeWindow()
  const deferred = makeDeferredLock()
  const storage = makeStorage([
    [saveKey, JSON.stringify({ ...fresh(), campaignStars: sixStars })],
  ])
  const open = () => new CampaignStore(() => storage.port)

  await withEnv({ window: fakeWin.target, navigator: { locks: deferred.locks } }, async () => {
    const tabB = open()
    const tabA = open()
    const pB = tabB.changeTalents('camp', 0)
    const pA = tabA.changeTalents('magic', 0)

    // Tab B commits first through the lock
    await deferred.releaseNext()
    equal(await pB, 'ok')
    const afterB = storage.map.get(saveKey)
    equal(open().data.talentRevision, 1)
    deepEqual(open().data.talents, { camp: 1 })

    // Now Tab A unloads while its old revision 0 intent is still waiting on the lock
    fakeWin.target.dispatch('pagehide')
    equal(storage.map.get(saveKey), afterB, 'stale pending intent must never overwrite newer revision')
    equal(open().data.talentRevision, 1)
    deepEqual(open().data.talents, { camp: 1 })

    await deferred.releaseAll()
    equal(await pA, 'stale')
    equal(storage.map.get(saveKey), afterB)
    equal(fakeWin.counts.added, fakeWin.counts.removed)
  })
})

test('pagehide flush never overwrites a future save version and dispose cleans listeners', async () => {
  const fakeWin = makeFakeWindow()
  const deferred = makeDeferredLock()
  const storage = makeStorage([
    [saveKey, JSON.stringify({ ...fresh(), campaignStars: sixStars })],
  ])
  const open = () => new CampaignStore(() => storage.port)

  await withEnv({ window: fakeWin.target, navigator: { locks: deferred.locks } }, async () => {
    const store = open()
    const pending = store.changeTalents('bow', 0)
    storage.map.set(saveKey, '{"version":3}')
    fakeWin.target.dispatch('pagehide')
    equal(store.status, 'session')
    equal(storage.map.get(saveKey), '{"version":3}')
    await deferred.releaseAll()
    await pending
    equal(storage.map.get(saveKey), '{"version":3}')
    equal(fakeWin.counts.added, fakeWin.counts.removed)

    // Explicit dispose detaches listeners before settlement
    const store2 = open()
    storage.map.set(saveKey, JSON.stringify({ ...fresh(), campaignStars: sixStars }))
    const store3 = open()
    const p3 = store3.changeTalents('bow', 0)
    equal(fakeWin.listeners.get('pagehide')?.size, 1)
    store3.dispose()
    equal(fakeWin.listeners.get('pagehide')?.size ?? 0, 0)
    equal(fakeWin.listeners.get('beforeunload')?.size ?? 0, 0)
    await deferred.releaseAll()
    equal(await p3, 'ok')
    void store2
  })
})
