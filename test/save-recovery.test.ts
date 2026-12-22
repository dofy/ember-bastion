import { test } from 'node:test'
import { deepEqual, equal, ok, rejects } from 'node:assert/strict'
import { Battle } from '../src/battle/game.ts'
import { first, storyIds } from '../src/campaign/rules.ts'
import { balance } from '../src/campaign/talents.ts'
import { CampaignStore, pendingTalentPrefix, saveKey } from '../src/save/campaign.ts'
import { fresh } from '../src/save/schema.ts'

const sixStars = Object.fromEntries(storyIds.slice(0, 6).map((id) => [id, 3]))

function makeStorage(entries: Array<[string, string]> = []) {
  const map = new Map<string, string>(entries)
  const writes: string[] = []
  let failSetItem: ((key: string, value: string) => Error | null) | null = null
  let failGetItem: ((key: string) => Error | null) | null = null
  const port = {
    get length() {
      return map.size
    },
    key: (index: number) => Array.from(map.keys())[index] ?? null,
    getItem: (key: string) => {
      const err = failGetItem?.(key)
      if (err) throw err
      return map.get(key) ?? null
    },
    setItem: (key: string, value: string) => {
      const err = failSetItem?.(key, value)
      if (err) throw err
      writes.push(key)
      map.set(key, value)
    },
    removeItem: (key: string) => {
      map.delete(key)
    },
  }
  const pendingKeys = () => Array.from(map.keys()).filter((k) => k.startsWith(pendingTalentPrefix)).sort()
  const pendingValues = () => pendingKeys().map((k) => JSON.parse(map.get(k)!))
  return {
    map,
    writes,
    port,
    pendingKeys,
    pendingValues,
    setFailSetItem(fn: ((key: string, value: string) => Error | null) | null) {
      failSetItem = fn
    },
    setFailGetItem(fn: ((key: string) => Error | null) | null) {
      failGetItem = fn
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
  const empty = makeStorage()
  const freshStore = new CampaignStore(() => empty.port)
  equal(freshStore.status, 'local')
  equal(freshStore.recoveredFromBackup, false)
  equal(empty.writes.length, 0)

  const validSave = { ...fresh(), campaignStars: { 'stage-01': 3 }, heroXp: 20 }
  const normal = makeStorage([[saveKey, JSON.stringify(validSave)]])
  const normalStore = new CampaignStore(() => normal.port)
  equal(normalStore.status, 'local')
  equal(normalStore.recoveredFromBackup, false)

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
  equal(corruptWithBackup.writes.length, 0)
  equal(corruptWithBackup.map.get(saveKey), '{broken')
  equal(corruptWithBackup.map.get(saveKey + ':backup'), legacyBackup)

  const snapshotBeforeDismiss = structuredClone(restored.data)
  restored.dismissRecoveryNotice()
  equal(restored.recoveredFromBackup, false)
  deepEqual(restored.data, snapshotBeforeDismiss)
  equal(corruptWithBackup.writes.length, 0)

  const noBackupStore = new CampaignStore(() => makeStorage([[saveKey, '{broken']]).port)
  equal(noBackupStore.status, 'session')
  equal(noBackupStore.recoveredFromBackup, false)

  const bothBadStore = new CampaignStore(() => makeStorage([
    [saveKey, '{broken'],
    [saveKey + ':backup', '{also-broken'],
  ]).port)
  equal(bothBadStore.status, 'session')
  equal(bothBadStore.recoveredFromBackup, false)

  const futureStore = new CampaignStore(() => makeStorage([
    [saveKey, '{"version":3}'],
    [saveKey + ':backup', legacyBackup],
  ]).port)
  equal(futureStore.status, 'session')
  equal(futureStore.recoveredFromBackup, false)

  const unavailable = new CampaignStore(() => {
    throw new Error('denied')
  })
  equal(unavailable.status, 'session')
  equal(unavailable.recoveredFromBackup, false)

  const onlyBackup = makeStorage([[saveKey + ':backup', legacyBackup]])
  const onlyBackupStore = new CampaignStore(() => onlyBackup.port)
  equal(onlyBackupStore.status, 'recovered')
  equal(onlyBackupStore.recoveredFromBackup, true)
  equal(onlyBackup.writes.length, 0)
  const win = new Battle(undefined, first, onlyBackupStore.data)
  win.phase = 'won'
  win.lives = 20
  onlyBackupStore.finish(win)
  equal(onlyBackupStore.status, 'local')
  equal(onlyBackupStore.recoveredFromBackup, true)
  onlyBackupStore.dismissRecoveryNotice()
  equal(onlyBackupStore.recoveredFromBackup, false)
})

test('pagehide/beforeunload only spools independent pending key without writing main save, then reload drains under lock', async () => {
  for (const eventName of ['pagehide', 'beforeunload'] as const) {
    const fakeWin = makeFakeWindow()
    const deferred = makeDeferredLock()
    const storage = makeStorage([
      [saveKey, JSON.stringify({ ...fresh(), campaignStars: sixStars, heroXp: 40 })],
    ])
    const open = () => new CampaignStore(() => storage.port)

    await withEnv({ window: fakeWin.target, navigator: { locks: deferred.locks } }, async () => {
      const s1 = open()
      const mainBefore = storage.map.get(saveKey)
      const backupBefore = storage.map.get(saveKey + ':backup')
      const writesBefore = storage.writes.length
      const pendingBuy = s1.changeTalents('magic', 0)
      equal(storage.writes.length, writesBefore)
      equal(fakeWin.listeners.get(eventName)?.size, 1)

      fakeWin.target.dispatch(eventName)

      equal(storage.map.get(saveKey), mainBefore, 'unload must never bypass lock to write saveKey')
      equal(storage.map.get(saveKey + ':backup'), backupBefore, 'unload must never write backup outside lock')
      const spooled = storage.pendingValues()
      equal(spooled.length, 1)
      equal(spooled[0].action, 'magic')
      equal(spooled[0].revision, 0)
      equal(fakeWin.listeners.get('pagehide')?.size ?? 0, 0)
      equal(fakeWin.listeners.get('beforeunload')?.size ?? 0, 0)

      deferred.queue.length = 0
      let changeNotified = 0
      const reloaded = open()
      reloaded.onChange = () => {
        changeNotified++
      }
      equal(storage.map.get(saveKey), mainBefore)
      await deferred.releaseAll()
      await reloaded.ready
      void pendingBuy

      equal(reloaded.data.talentRevision, 1)
      deepEqual(reloaded.data.talents, { magic: 1 })
      deepEqual(balance(reloaded.data), { total: 18, spent: 1, free: 17 })
      deepEqual(storage.pendingKeys(), [])
      ok(changeNotified >= 1)

      const s2 = open()
      const mainAfterBuy = storage.map.get(saveKey)
      const pendingReset = s2.changeTalents('reset', 1)
      fakeWin.target.dispatch(eventName)
      equal(storage.map.get(saveKey), mainAfterBuy)
      equal(storage.pendingValues().length, 1)
      equal(storage.pendingValues()[0].action, 'reset')

      deferred.queue.length = 0
      const reloadedReset = open()
      await deferred.releaseAll()
      await reloadedReset.ready
      void pendingReset
      equal(reloadedReset.data.talentRevision, 2)
      deepEqual(reloadedReset.data.talents, {})
      deepEqual(balance(reloadedReset.data), { total: 18, spent: 0, free: 18 })
      deepEqual(storage.pendingKeys(), [])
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
    deepEqual(storage.pendingKeys(), [])
    equal(open().data.talentRevision, 1)
    deepEqual(open().data.talents, { bow: 1 })

    const writeCountAfterSettle = storage.writes.length
    fakeWin.target.dispatch('pagehide')
    fakeWin.target.dispatch('beforeunload')
    equal(storage.writes.length, writeCountAfterSettle)
    deepEqual(storage.pendingKeys(), [])
    equal(fakeWin.counts.added, fakeWin.counts.removed)
  })
})

test('two-tab independent pending keys: A deletes only id_A while B rev-1 key survives and commits rev 2', async () => {
  const fakeWin = makeFakeWindow()
  const deferred = makeDeferredLock()
  const keyA = pendingTalentPrefix + 'id_A'
  const keyB = pendingTalentPrefix + 'id_B'
  const storage = makeStorage([
    [saveKey, JSON.stringify({ ...fresh(), campaignStars: sixStars })],
    [keyA, JSON.stringify({ id: 'id_A', action: 'camp', revision: 0 })],
  ])
  const open = () => new CampaignStore(() => storage.port)

  await withEnv({ window: fakeWin.target, navigator: { locks: deferred.locks } }, async () => {
    const storeA = open()
    // Right before A finishes draining id_A, inject B's valid rev-1 key into storage
    // inside the setItem hook after saveKey is written for rev 1.
    let injected = false
    storage.setFailSetItem((key) => {
      if (key === saveKey && !injected) {
        injected = true
        // Simulate B unloading and appending its independent key right before A deletes id_A
        queueMicrotask(() => {
          // Also verify synchronous injection right before removeItem via direct wrap below
        })
      }
      return null
    })
    const origRemove = storage.port.removeItem
    storage.port.removeItem = (key: string) => {
      if (key === keyA && !storage.map.has(keyB)) {
        storage.map.set(keyB, JSON.stringify({ id: 'id_B', action: 'magic', revision: 1 }))
      }
      origRemove(key)
    }

    await deferred.releaseAll()
    await storeA.ready
    storage.port.removeItem = origRemove
    storage.setFailSetItem(null)

    // Assert A ONLY deleted id_A and left id_B completely intact!
    equal(storage.map.has(keyA), false, 'id_A must be removed after commit')
    equal(storage.map.has(keyB), true, 'id_B must NEVER be deleted by A')
    equal(open().data.talentRevision, 1)
    deepEqual(open().data.talents, { camp: 1 })

    // Next locked drain commits id_B (rev 1 -> 2) cleanly!
    const storeB = open()
    await deferred.releaseAll()
    await storeB.ready
    equal(storage.map.has(keyB), false, 'id_B removed after commit')
    equal(open().data.talentRevision, 2)
    deepEqual(open().data.talents, { camp: 1, magic: 1 })
    deepEqual(storage.pendingKeys(), [])
  })
})

test('disabled localStorage (SecurityError / session mode) supports pure in-memory upgrade and reset', async () => {
  const fakeWin = makeFakeWindow()
  const deferred = makeDeferredLock()
  let storageReadsAfterBoot = 0
  await withEnv({ window: fakeWin.target, navigator: { locks: deferred.locks } }, async () => {
    const store = new CampaignStore(() => {
      storageReadsAfterBoot++
      throw new DOMException('storage disabled', 'SecurityError')
    })
    equal(store.status, 'session')
    equal(store.recoveredFromBackup, false)
    store.data.campaignStars = { ...sixStars }
    let changes = 0
    store.onChange = () => {
      changes++
    }

    // Upgrade and reset work purely in memory without touching storage or Web Locks
    equal(await store.changeTalents('bow', 0), 'ok')
    equal(store.data.talentRevision, 1)
    deepEqual(store.data.talents, { bow: 1 })
    deepEqual(balance(store.data), { total: 18, spent: 1, free: 17 })

    equal(await store.changeTalents('reset', 1), 'ok')
    equal(store.data.talentRevision, 2)
    deepEqual(store.data.talents, {})
    deepEqual(balance(store.data), { total: 18, spent: 0, free: 18 })
    equal(changes, 2)
    equal(storageReadsAfterBoot, 1, 'session mode must never re-touch disabled localStorage')
    equal(deferred.queue.length, 0, 'session mode must not enqueue Web Lock requests')
    equal(store.flushPendingTalents(), false)
    equal(await store.drainPendingTalents(), false)
  })
})

test('QuotaExceededError rolls back live mutation, leaves spooled false on failed spool, and retains pending key for retry', async () => {
  const fakeWin = makeFakeWindow()
  const deferred = makeDeferredLock()
  const storage = makeStorage([
    [saveKey, JSON.stringify({ ...fresh(), campaignStars: sixStars })],
  ])
  const open = () => new CampaignStore(() => storage.port)

  await withEnv({ window: fakeWin.target, navigator: { locks: deferred.locks } }, async () => {
    // 1. Live confirm fails with QuotaExceededError -> rejects, rolls back this.data & talentRevision
    const store = open()
    const initialRaw = storage.map.get(saveKey)
    storage.setFailSetItem((key) =>
      key === saveKey || key.startsWith(pendingTalentPrefix)
        ? new DOMException('quota exceeded', 'QuotaExceededError')
        : null,
    )
    const pendingLive = store.changeTalents('magic', 0)
    // Spool failure must NOT mark intent as spooled or swallow error
    equal(store.flushPendingTalents(), false, 'failed pending setItem must return false')
    await deferred.releaseAll()
    await rejects(pendingLive, (err: unknown) => err instanceof Error && err.name === 'QuotaExceededError')
    equal(store.data.talentRevision, 0, 'talentRevision must roll back on quota error')
    deepEqual(store.data.talents, {}, 'talents must roll back on quota error')
    equal(storage.map.get(saveKey), initialRaw)

    // 2. Pending independent key exists while main save still throws QuotaExceededError -> retained!
    const retryKey = pendingTalentPrefix + 'retry_1'
    storage.map.set(retryKey, JSON.stringify({ id: 'retry_1', action: 'camp', revision: 0 }))
    storage.setFailSetItem((key) =>
      key === saveKey ? new DOMException('quota exceeded', 'QuotaExceededError') : null,
    )
    const storeRetryFail = open()
    await deferred.releaseAll()
    await storeRetryFail.ready
    equal(storeRetryFail.data.talentRevision, 0, 'failed drain must roll back memory')
    deepEqual(storeRetryFail.data.talents, {})
    equal(storage.map.has(retryKey), true, 'pending key MUST remain when main save write fails')

    // 3. Quota clears -> retry/drain succeeds and deletes retryKey cleanly!
    storage.setFailSetItem(null)
    const drainPromise = storeRetryFail.drainPendingTalents()
    await deferred.releaseAll()
    equal(await drainPromise, true)
    equal(storeRetryFail.data.talentRevision, 1)
    deepEqual(storeRetryFail.data.talents, { camp: 1 })
    equal(storage.map.has(retryKey), false, 'pending key deleted once persisted')
    equal(open().data.talentRevision, 1)
    deepEqual(open().data.talents, { camp: 1 })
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

  const prevWin = Object.getOwnPropertyDescriptor(globalThis, 'window')
  const prevNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  Object.defineProperty(globalThis, 'navigator', { configurable: true, writable: true, value: { locks: deferred.locks } })
  try {
    Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: winA.target })
    const tabA = open()
    Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: winB.target })
    const tabB = open()
    const initialRaw = storage.map.get(saveKey)

    Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: winA.target })
    const pA = tabA.changeTalents('camp', 0)
    Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: winB.target })
    const pB = tabB.changeTalents('magic', 0)
    winB.target.dispatch('pagehide')

    equal(storage.map.get(saveKey), initialRaw)
    equal(storage.pendingValues().length, 1)
    equal(storage.pendingValues()[0].action, 'magic')

    deferred.queue.splice(1, 1)
    void pB
    const reloadedB = open()

    Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: winA.target })
    await deferred.releaseNext()
    equal(await pA, 'ok')
    const afterARaw = storage.map.get(saveKey)
    equal(JSON.parse(afterARaw!).talentRevision, 1)
    deepEqual(JSON.parse(afterARaw!).talents, { camp: 1 })

    Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: winB.target })
    await deferred.releaseAll()
    await reloadedB.ready

    equal(storage.map.get(saveKey), afterARaw)
    deepEqual(storage.pendingKeys(), [])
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

test('single SecurityError on getItem(saveKey) during drain preserves pending key and commits exactly once after reload', async () => {
  const fakeWin = makeFakeWindow()
  const deferred = makeDeferredLock()
  const initialSave = { ...fresh(), campaignStars: sixStars, talents: { bow: 1 }, talentRevision: 1 }
  const intentKey = pendingTalentPrefix + 'sec_main_1'
  const storage = makeStorage([
    [saveKey, JSON.stringify(initialSave)],
    [intentKey, JSON.stringify({ id: 'sec_main_1', action: 'magic', revision: 1 })],
  ])
  const open = () => new CampaignStore(() => storage.port)

  await withEnv({ window: fakeWin.target, navigator: { locks: deferred.locks } }, async () => {
    const store1 = open()
    // Throw SecurityError once when drainUnderLock calls refresh() -> getItem(saveKey)
    let failedOnce = false
    storage.setFailGetItem((key) => {
      if (key === saveKey && !failedOnce) {
        failedOnce = true
        return new DOMException('transient read error', 'SecurityError')
      }
      return null
    })
    await deferred.releaseAll()
    await store1.ready
    storage.setFailGetItem(null)

    equal(failedOnce, true)
    equal(JSON.parse(storage.map.get(saveKey)!).talentRevision, 1, 'main save must stay at rev 1')
    deepEqual(JSON.parse(storage.map.get(saveKey)!).talents, { bow: 1 })
    equal(storage.map.has(intentKey), true, 'pending key must NOT be deleted after saveKey SecurityError')

    // Reload after recovery -> commits exactly once to rev 2 and clears pending key
    const store2 = open()
    await deferred.releaseAll()
    await store2.ready
    equal(JSON.parse(storage.map.get(saveKey)!).talentRevision, 2)
    deepEqual(JSON.parse(storage.map.get(saveKey)!).talents, { bow: 1, magic: 1 })
    equal(storage.map.has(intentKey), false, 'pending key cleared after successful drain')

    // Second reload stays at rev 2 (exactly once)
    const store3 = open()
    await deferred.releaseAll()
    await store3.ready
    equal(JSON.parse(storage.map.get(saveKey)!).talentRevision, 2)
    deepEqual(JSON.parse(storage.map.get(saveKey)!).talents, { bow: 1, magic: 1 })
  })
})

test('single SecurityError on getItem(pendingKey) preserves key while truly corrupt JSON key is still cleaned', async () => {
  const fakeWin = makeFakeWindow()
  const deferred = makeDeferredLock()
  const initialSave = { ...fresh(), campaignStars: sixStars, talents: { bow: 1 }, talentRevision: 1 }
  const validKey = pendingTalentPrefix + 'sec_pending_1'
  const corruptKey = pendingTalentPrefix + 'corrupt_1'
  const storage = makeStorage([
    [saveKey, JSON.stringify(initialSave)],
    [validKey, JSON.stringify({ id: 'sec_pending_1', action: 'camp', revision: 1 })],
    [corruptKey, '{bad-json'],
  ])
  const open = () => new CampaignStore(() => storage.port)

  await withEnv({ window: fakeWin.target, navigator: { locks: deferred.locks } }, async () => {
    const store1 = open()
    let failedOnce = false
    storage.setFailGetItem((key) => {
      if (key === validKey && !failedOnce) {
        failedOnce = true
        return new DOMException('transient pending read error', 'SecurityError')
      }
      return null
    })
    await deferred.releaseAll()
    await store1.ready
    storage.setFailGetItem(null)

    equal(failedOnce, true)
    equal(storage.map.has(validKey), true, 'valid key with read SecurityError must NOT be treated as corrupt')
    equal(storage.map.has(corruptKey), false, 'truly corrupt JSON key MUST still be cleaned')
    equal(JSON.parse(storage.map.get(saveKey)!).talentRevision, 1)

    // Reload after recovery -> commits validKey exactly once to rev 2
    const store2 = open()
    await deferred.releaseAll()
    await store2.ready
    equal(JSON.parse(storage.map.get(saveKey)!).talentRevision, 2)
    deepEqual(JSON.parse(storage.map.get(saveKey)!).talents, { bow: 1, camp: 1 })
    equal(storage.map.has(validKey), false)

    // Second reload stays at rev 2
    const store3 = open()
    await deferred.releaseAll()
    await store3.ready
    equal(JSON.parse(storage.map.get(saveKey)!).talentRevision, 2)
    deepEqual(JSON.parse(storage.map.get(saveKey)!).talents, { bow: 1, camp: 1 })
  })
})
