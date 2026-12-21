import { deepEqual, equal, ok } from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { Battle } from '../src/battle/game.ts'
import {
  buildCacheName,
  CACHE_PREFIX,
  createFullscreenController,
  isFullscreen,
  isFullscreenSupported,
  isIOS,
  isStandalone,
  mountPwaControls,
  registerServiceWorker,
  renderServiceWorkerSource,
  resolveSwUrl,
  selectObsoleteCaches,
  shouldInterceptRequest,
  shouldRegisterServiceWorker,
  toggleFullscreen,
  type FullscreenDocumentLike,
  type FullscreenElementLike,
  type FullscreenWindowLike,
  type ServiceWorkerContainerLike,
  type ServiceWorkerLike,
  type ServiceWorkerRegistrationLike,
  type SwUpdateState,
} from '../src/pwa/index.ts'

function readPngDimensions(buf: Buffer): { width: number; height: number } {
  // PNG signature is 8 bytes; IHDR chunk width/height are big-endian uint32 at offsets 16 and 20.
  equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  }
}

class FakeEventTarget {
  private listeners = new Map<string, Set<() => void>>()
  addEventListener(type: string, listener: () => void) {
    let set = this.listeners.get(type)
    if (!set) {
      set = new Set()
      this.listeners.set(type, set)
    }
    set.add(listener)
  }
  removeEventListener(type: string, listener: () => void) {
    this.listeners.get(type)?.delete(listener)
  }
  dispatch(type: string) {
    const handlers = this.listeners.get(type)
    if (!handlers) return
    for (const fn of Array.from(handlers)) fn()
  }
}

class FakeWorker extends FakeEventTarget implements ServiceWorkerLike {
  state = 'installing'
  messages: unknown[] = []
  postMessage(message: unknown) {
    this.messages.push(message)
  }
}

class FakeRegistration extends FakeEventTarget implements ServiceWorkerRegistrationLike {
  installing: FakeWorker | null = null
  waiting: FakeWorker | null = null
  active: FakeWorker | null = null
  updateCalls = 0
  async update() {
    this.updateCalls++
  }
}

class FakeSwContainer extends FakeEventTarget implements ServiceWorkerContainerLike {
  controller: FakeWorker | null = null
  registerCalls: string[] = []
  registration = new FakeRegistration()
  async register(scriptUrl: string) {
    this.registerCalls.push(scriptUrl)
    return this.registration
  }
}

test('manifest declares required PWA fields, /ember-bastion/ scope, and valid PNG icon dimensions', async () => {
  const raw = await readFile('public/manifest.webmanifest', 'utf8')
  const manifest = JSON.parse(raw) as {
    name: string
    short_name: string
    lang: string
    display: string
    display_override: string[]
    orientation: string
    scope: string
    start_url: string
    background_color: string
    theme_color: string
    icons: { src: string; sizes: string; type: string; purpose: string }[]
  }

  equal(manifest.name, '余烬堡垒 · Ember Bastion')
  equal(manifest.short_name, '余烬堡垒')
  equal(manifest.lang, 'zh-CN')
  equal(manifest.display, 'standalone')
  deepEqual(manifest.display_override, ['fullscreen', 'standalone'])
  equal(manifest.orientation, 'any')
  equal(manifest.scope, '/ember-bastion/')
  equal(manifest.start_url, '/ember-bastion/')
  equal(manifest.background_color.toLowerCase(), '#140e0e')
  equal(manifest.theme_color.toLowerCase(), '#140e0e')

  const icon192 = manifest.icons.find((i) => i.sizes === '192x192' && i.purpose === 'any')
  const icon512 = manifest.icons.find((i) => i.sizes === '512x512' && i.purpose === 'any')
  const iconMask = manifest.icons.find((i) => i.sizes === '512x512' && i.purpose === 'maskable')
  ok(icon192 && icon192.src === '/ember-bastion/icons/icon-192.png')
  ok(icon512 && icon512.src === '/ember-bastion/icons/icon-512.png')
  ok(iconMask && iconMask.src === '/ember-bastion/icons/icon-maskable-512.png')

  deepEqual(readPngDimensions(await readFile('public/icons/icon-192.png')), { width: 192, height: 192 })
  deepEqual(readPngDimensions(await readFile('public/icons/icon-512.png')), { width: 512, height: 512 })
  deepEqual(readPngDimensions(await readFile('public/icons/icon-maskable-512.png')), {
    width: 512,
    height: 512,
  })
  deepEqual(readPngDimensions(await readFile('public/icons/apple-touch-icon.png')), {
    width: 180,
    height: 180,
  })
})

test('SW cache isolation only prunes stale ember-bastion-v* caches and restricts fetch scope', () => {
  equal(CACHE_PREFIX, 'ember-bastion-v')
  const current = buildCacheName('2026abc123')
  equal(current, 'ember-bastion-v2026abc123')

  const obsolete = selectObsoleteCaches(
    [
      'ember-bastion-v0001',
      'ember-bastion-v0002',
      current,
      'other-project-v1',
      'dofy-blog-cache',
      'workbox-precache-v2',
    ],
    current,
  )
  deepEqual(obsolete, ['ember-bastion-v0001', 'ember-bastion-v0002'])

  const ghScope = 'https://dofy.github.io/ember-bastion/'
  equal(shouldInterceptRequest('https://dofy.github.io/ember-bastion/', 'GET', ghScope), true)
  equal(shouldInterceptRequest('https://dofy.github.io/ember-bastion', 'GET', ghScope), true)
  equal(shouldInterceptRequest('https://dofy.github.io/ember-bastion/assets/index-abc.js', 'GET', ghScope), true)
  equal(shouldInterceptRequest('https://dofy.github.io/ember-bastion/sw.js', 'GET', ghScope), false)
  equal(shouldInterceptRequest('https://dofy.github.io/ember-bastion/', 'POST', ghScope), false)
  equal(shouldInterceptRequest('https://dofy.github.io/other-repo/index.html', 'GET', ghScope), false)
  equal(shouldInterceptRequest('https://example.com/ember-bastion/index.html', 'GET', ghScope), false)

  const localScope = 'http://127.0.0.1:4173/'
  equal(shouldInterceptRequest('http://127.0.0.1:4173/index.html', 'GET', localScope), true)
  equal(shouldInterceptRequest('http://127.0.0.1:4173/sw.js', 'GET', localScope), false)

  const swSource = renderServiceWorkerSource('deadbeef1234', [
    'index.html',
    'assets/index-123.js',
    'manifest.webmanifest',
  ])
  ok(swSource.includes('ember-bastion-vdeadbeef1234'))
  ok(swSource.includes('./assets/index-123.js'))
  ok(swSource.includes("event.data.type === 'SKIP_WAITING'"))
  // Must not auto-skipWaiting inside install
  const installBlock = swSource.slice(swSource.indexOf("addEventListener('install'"), swSource.indexOf("addEventListener('activate'"))
  equal(installBlock.includes('skipWaiting'), false)
})

test('SW registration skips file:// protocol completely without errors or network requests', async () => {
  equal(shouldRegisterServiceWorker('file:'), false)
  equal(shouldRegisterServiceWorker('http:'), true)
  equal(shouldRegisterServiceWorker('https:'), true)

  const swContainer = new FakeSwContainer()
  const states: SwUpdateState[] = []
  const handle = registerServiceWorker({
    isBattleActive: () => false,
    onUpdateStateChange: (s) => states.push(s),
    serviceWorker: swContainer,
    locationLike: {
      protocol: 'file:',
      href: 'file:///tmp/ember-pwa-offline.html',
      origin: 'null',
      reload() {
        throw new Error('Should never reload on file://')
      },
    },
  })

  equal(handle.registered, false)
  equal(await handle.ready, null)
  equal(swContainer.registerCalls.length, 0)
  equal(states.length, 0)
  equal(handle.hasUpdate(), false)
  equal(handle.applyUpdate(), false)
  handle.destroy()
})

test('waiting SW during active battle shows non-blocking banner without auto-reload and re-prompts after battle', async () => {
  const swContainer = new FakeSwContainer()
  swContainer.controller = new FakeWorker()
  swContainer.controller.state = 'activated'

  let battleActive = true
  let reloadCount = 0
  const states: SwUpdateState[] = []

  const handle = registerServiceWorker({
    isBattleActive: () => battleActive,
    onUpdateStateChange: (s) => states.push(s),
    serviceWorker: swContainer,
    locationLike: {
      protocol: 'https:',
      href: 'https://dofy.github.io/ember-bastion/',
      origin: 'https://dofy.github.io',
      reload() {
        reloadCount++
      },
    },
  })

  equal(handle.registered, true)
  await handle.ready
  deepEqual(swContainer.registerCalls, ['https://dofy.github.io/ember-bastion/sw.js'])
  equal(resolveSwUrl({ href: 'https://dofy.github.io/ember-bastion/', origin: 'https://dofy.github.io' }), 'https://dofy.github.io/ember-bastion/sw.js')

  // Simulate new SW installing and entering waiting during active battle
  const nextWorker = new FakeWorker()
  swContainer.registration.installing = nextWorker
  swContainer.registration.dispatch('updatefound')
  swContainer.registration.waiting = nextWorker
  nextWorker.state = 'installed'
  nextWorker.dispatch('statechange')

  // Must NOT auto-send SKIP_WAITING or reload during active battle
  equal(nextWorker.messages.length, 0)
  equal(reloadCount, 0)
  equal(handle.hasUpdate(), true)
  deepEqual(states.at(-1), {
    visible: true,
    hasWaiting: true,
    inBattle: true,
    postBattleReminder: false,
  })

  // Player clicks "稍后" while still in battle
  handle.dismissUpdate()
  deepEqual(states.at(-1), {
    visible: false,
    hasWaiting: true,
    inBattle: true,
    postBattleReminder: false,
  })

  // Battle ends (won/lost): gently re-prompt once
  battleActive = false
  handle.notifyBattleStateChange()
  deepEqual(states.at(-1), {
    visible: true,
    hasWaiting: true,
    inBattle: false,
    postBattleReminder: true,
  })
  equal(reloadCount, 0)

  // Player clicks "立即刷新": sends SKIP_WAITING and reloads strictly once on controllerchange
  equal(handle.applyUpdate(), true)
  deepEqual(nextWorker.messages, [{ type: 'SKIP_WAITING' }])
  swContainer.dispatch('controllerchange')
  swContainer.dispatch('controllerchange')
  equal(reloadCount, 1)

  handle.destroy()
})

test('Fullscreen API, iOS fallback, standalone detection, and resize without rebuilding Battle', async () => {
  // 1. Standard Fullscreen API enter/exit
  const docTarget = new FakeEventTarget()
  let fsElement: Element | null = null
  const rootEl: FullscreenElementLike = {
    async requestFullscreen() {
      fsElement = {} as Element
      docTarget.dispatch('fullscreenchange')
    },
  }
  const doc: FullscreenDocumentLike = {
    documentElement: rootEl,
    fullscreenEnabled: true,
    get fullscreenElement() {
      return fsElement
    },
    async exitFullscreen() {
      fsElement = null
      docTarget.dispatch('fullscreenchange')
    },
    addEventListener: (t, l) => docTarget.addEventListener(t, l),
    removeEventListener: (t, l) => docTarget.removeEventListener(t, l),
  }

  const winTarget = new FakeEventTarget()
  const vvTarget = new FakeEventTarget()
  const win: FullscreenWindowLike = {
    matchMedia: () => ({ matches: false }),
    visualViewport: {
      addEventListener: (t, l) => vvTarget.addEventListener(t, l),
      removeEventListener: (t, l) => vvTarget.removeEventListener(t, l),
    },
    addEventListener: (t, l) => winTarget.addEventListener(t, l),
    removeEventListener: (t, l) => winTarget.removeEventListener(t, l),
  }

  // Keep a live Battle instance and confirm fullscreen/orientation/viewport events ONLY resize
  const battle = new Battle()
  ok(battle.build('ford', 'bow'))
  ok(battle.launch())
  const snapWave = battle.wave
  const snapGold = battle.gold
  const snapBuilt = battle.built.size

  let resizeCalls = 0
  const stateHistory: boolean[] = []
  const controller = createFullscreenController({
    doc,
    win,
    nav: { userAgent: 'Mozilla/5.0 Chrome/130.0' },
    onResize: () => {
      resizeCalls++
    },
    onStateChange: (active) => stateHistory.push(active),
  })

  equal(controller.isSupported(), true)
  equal(controller.isFullscreen(), false)
  equal(controller.isIOS(), false)
  equal(controller.isStandalone(), false)

  equal(await controller.toggle(), 'entered')
  equal(isFullscreen({ doc }), true)
  equal(resizeCalls, 1)
  deepEqual(stateHistory, [true])

  equal(await controller.toggle(), 'exited')
  equal(isFullscreen({ doc }), false)
  equal(resizeCalls, 2)
  deepEqual(stateHistory, [true, false])

  // WebKit fullscreenchange, orientationchange, visualViewport resize all call onResize only
  docTarget.dispatch('webkitfullscreenchange')
  winTarget.dispatch('orientationchange')
  vvTarget.dispatch('resize')
  equal(resizeCalls, 5)
  // Battle state untouched
  equal(battle.wave, snapWave)
  equal(battle.gold, snapGold)
  equal(battle.built.size, snapBuilt)

  controller.destroy()

  // 2. iOS Safari fallback (fullscreenEnabled = false, not standalone)
  const iosEnv = {
    doc: {
      documentElement: {},
      fullscreenEnabled: false,
      addEventListener() {},
      removeEventListener() {},
    },
    win: {
      matchMedia: () => ({ matches: false }),
      addEventListener() {},
      removeEventListener() {},
    },
    nav: {
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
    },
  }
  equal(isIOS(iosEnv), true)
  equal(isFullscreenSupported(iosEnv), false)
  equal(isStandalone(iosEnv), false)
  equal(await toggleFullscreen(iosEnv), 'unsupported')

  // 3. Standalone installed PWA on iOS
  const standaloneEnv = {
    ...iosEnv,
    nav: { ...iosEnv.nav, standalone: true },
  }
  equal(isStandalone(standaloneEnv), true)
  equal(await toggleFullscreen(standaloneEnv), 'standalone')
})

test('createFullscreenController listens to pageshow/load and runs rAF + 150ms + 400ms settle recalculations cleaned up on destroy', () => {
  const docTarget = new FakeEventTarget()
  const winTarget = new FakeEventTarget()
  const rafQueue = new Map<number, () => void>()
  let rafSeq = 0
  const timers = new Map<number, { cb: () => void; ms: number }>()
  let timerSeq = 0
  const clearedTimers: number[] = []
  const cancelledRafs: number[] = []

  const doc: FullscreenDocumentLike = {
    documentElement: {
      style: { setProperty() {}, removeProperty() {} },
      setAttribute() {},
      removeAttribute() {},
    },
    addEventListener: (t, fn) => docTarget.addEventListener(t, fn),
    removeEventListener: (t, fn) => docTarget.removeEventListener(t, fn),
  }
  const win: FullscreenWindowLike = {
    innerWidth: 390,
    innerHeight: 844,
    addEventListener: (t, fn) => winTarget.addEventListener(t, fn),
    removeEventListener: (t, fn) => winTarget.removeEventListener(t, fn),
    requestAnimationFrame: (cb) => {
      const id = ++rafSeq
      rafQueue.set(id, cb)
      return id
    },
    cancelAnimationFrame: (id) => {
      cancelledRafs.push(id)
      rafQueue.delete(id)
    },
    setTimeout: (cb, ms) => {
      const id = ++timerSeq
      timers.set(id, { cb, ms })
      return id
    },
    clearTimeout: (id) => {
      clearedTimers.push(id)
      timers.delete(id)
    },
  }

  let resizes = 0
  const controller = createFullscreenController({
    doc,
    win,
    onResize: () => {
      resizes++
    },
  })

  // Initial mount schedules rAF + 150ms + 400ms settle passes
  equal(resizes, 0)
  equal(rafQueue.size, 1)
  deepEqual(
    Array.from(timers.values()).map((t) => t.ms),
    [150, 400],
  )
  for (const [id, fn] of Array.from(rafQueue)) {
    rafQueue.delete(id)
    fn()
  }
  for (const [id, t] of Array.from(timers)) {
    timers.delete(id)
    t.cb()
  }
  equal(resizes, 3)

  // load triggers immediate resize + rAF (no delayed timers)
  winTarget.dispatch('load')
  equal(resizes, 4)
  equal(rafQueue.size, 1)
  equal(timers.size, 0)
  for (const [id, fn] of Array.from(rafQueue)) {
    rafQueue.delete(id)
    fn()
  }
  equal(resizes, 5)

  // pageshow triggers immediate resize + rAF + 150ms + 400ms settle passes
  winTarget.dispatch('pageshow')
  equal(resizes, 6)
  equal(rafQueue.size, 1)
  deepEqual(
    Array.from(timers.values()).map((t) => t.ms),
    [150, 400],
  )

  // destroy cancels all pending rAF & timers and detaches listeners
  controller.destroy()
  equal(rafQueue.size, 0)
  equal(timers.size, 0)
  ok(cancelledRafs.length >= 1)
  ok(clearedTimers.length >= 2)
  winTarget.dispatch('pageshow')
  winTarget.dispatch('load')
  equal(resizes, 6)
})

test('openTip sets isTipOpen() true before onBeforeTipOpen and preserves/restores pause state on close', async () => {
  class FakeDomNode {
    tagName: string
    id = ''
    type = ''
    className = ''
    textContent = ''
    innerHTML = ''
    hidden = false
    open = false
    focused = false
    dataset: Record<string, string> = {}
    attrs = new Map<string, string>()
    children: FakeDomNode[] = []
    private listeners = new Map<string, Set<(e: unknown) => void>>()

    constructor(tag: string) {
      this.tagName = tag.toUpperCase()
    }
    setAttribute(name: string, value: string) {
      this.attrs.set(name, value)
    }
    getAttribute(name: string) {
      return this.attrs.get(name) ?? null
    }
    append(...nodes: FakeDomNode[]) {
      this.children.push(...nodes)
    }
    replaceChildren(...nodes: FakeDomNode[]) {
      this.children = [...nodes]
    }
    remove() {}
    focus() {
      this.focused = true
    }
    addEventListener(type: string, fn: (e: unknown) => void) {
      let set = this.listeners.get(type)
      if (!set) {
        set = new Set()
        this.listeners.set(type, set)
      }
      set.add(fn)
    }
    removeEventListener(type: string, fn: (e: unknown) => void) {
      this.listeners.get(type)?.delete(fn)
    }
    dispatch(type: string, event: unknown = { target: this, stopPropagation() {}, preventDefault() {} }) {
      const set = this.listeners.get(type)
      if (!set) return
      for (const fn of Array.from(set)) fn(event)
    }
    showModal() {
      this.open = true
    }
    close() {
      this.open = false
    }
  }

  const prevDoc = globalThis.document
  const prevWin = globalThis.window
  const prevNav = globalThis.navigator

  const mainEl = new FakeDomNode('main')
  const pauseDialog = new FakeDomNode('dialog')
  const pauseActions = new FakeDomNode('div')
  pauseDialog.append(pauseActions)
  const docListeners = new Map<string, Set<(e: unknown) => void>>()

  const fakeDocument = {
    documentElement: {},
    fullscreenEnabled: false,
    createElement: (tag: string) => new FakeDomNode(tag),
    querySelector: (sel: string) => (sel === 'main' ? mainEl : null),
    addEventListener(type: string, fn: (e: unknown) => void) {
      let set = docListeners.get(type)
      if (!set) {
        set = new Set()
        docListeners.set(type, set)
      }
      set.add(fn)
    },
    removeEventListener(type: string, fn: (e: unknown) => void) {
      docListeners.get(type)?.delete(fn)
    },
  }
  const fakeWindow = {
    location: {
      protocol: 'file:',
      href: 'file:///tmp/test.html',
      origin: 'null',
      reload() {},
    },
    matchMedia: () => ({ matches: false }),
    addEventListener() {},
    removeEventListener() {},
  }
  const fakeNavigator = {
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1',
  }

  Object.defineProperty(globalThis, 'document', { value: fakeDocument, configurable: true })
  Object.defineProperty(globalThis, 'window', { value: fakeWindow, configurable: true })
  Object.defineProperty(globalThis, 'navigator', { value: fakeNavigator, configurable: true })

  try {
    const trace: string[] = []
    let audioPaused = false
    let clockRunning = true
    let restorePauseAfterTip = false
    let handle!: ReturnType<typeof mountPwaControls>

    const syncClock = () => {
      clockRunning = !pauseDialog.open && !handle.isTipOpen()
      trace.push('syncClock:' + (clockRunning ? 'running' : 'paused'))
    }

    handle = mountPwaControls({
      container: mainEl as unknown as HTMLElement,
      pauseActions: pauseActions as unknown as HTMLElement,
      onResize() {},
      isBattleActive: () => true,
      onBeforeTipOpen() {
        trace.push('beforeOpen:isTipOpen=' + handle.isTipOpen())
        restorePauseAfterTip = pauseDialog.open
        if (pauseDialog.open) pauseDialog.close()
        audioPaused = true
        syncClock()
      },
      onTipClose() {
        trace.push('onClose:isTipOpen=' + handle.isTipOpen())
        const shouldRestore = restorePauseAfterTip
        restorePauseAfterTip = false
        if (shouldRestore) {
          pauseDialog.showModal()
          audioPaused = true
          syncClock()
        } else {
          audioPaused = false
          syncClock()
        }
      },
    })

    equal(pauseActions.children.at(-1)?.id, 'dialog-fullscreen-btn')
    // Path A: opened directly from active gameplay (pause dialog closed)
    await handle.toggleFullscreen()
    equal(handle.isTipOpen(), true)
    equal(clockRunning, false)
    equal(audioPaused, true)
    deepEqual(trace, ['beforeOpen:isTipOpen=true', 'syncClock:paused'])

    handle.closeTip()
    equal(handle.isTipOpen(), false)
    equal(pauseDialog.open, false)
    equal(clockRunning, true)
    equal(audioPaused, false)
    deepEqual(trace, [
      'beforeOpen:isTipOpen=true',
      'syncClock:paused',
      'onClose:isTipOpen=false',
      'syncClock:running',
    ])

    // Path B: opened from narrow-screen pause dialog -> must stay paused and restore pause dialog on close
    trace.length = 0
    pauseDialog.showModal()
    audioPaused = true
    clockRunning = false

    await handle.toggleFullscreen()
    equal(handle.isTipOpen(), true)
    equal(pauseDialog.open, false)
    equal(clockRunning, false)
    equal(audioPaused, true)
    deepEqual(trace, ['beforeOpen:isTipOpen=true', 'syncClock:paused'])

    handle.closeTip()
    equal(handle.isTipOpen(), false)
    equal(pauseDialog.open, true)
    equal(clockRunning, false)
    equal(audioPaused, true)
    deepEqual(trace, [
      'beforeOpen:isTipOpen=true',
      'syncClock:paused',
      'onClose:isTipOpen=false',
      'syncClock:paused',
    ])

    handle.destroy()
  } finally {
    Object.defineProperty(globalThis, 'document', { value: prevDoc, configurable: true })
    Object.defineProperty(globalThis, 'window', { value: prevWin, configurable: true })
    Object.defineProperty(globalThis, 'navigator', { value: prevNav, configurable: true })
  }
})
