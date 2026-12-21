import { marchTicks } from './entry-steps.ts'
import { deepEqual, equal, ok } from 'node:assert/strict'
import { test } from 'node:test'
import {
  computeEffectiveGain,
  createAudioEngine,
  DEFAULT_AUDIO_SETTINGS,
  eventToSfx,
  MUSIC_TRACK_IDS,
  SFX_IDS,
  STORAGE_KEY,
  type StorageLike,
} from '../src/audio/index.ts'
import type { BattleEvent, DamageSource, TowerKind } from '../src/battle/events.ts'
import { Battle } from '../src/battle/game.ts'
import { nearestRoad, routeLength } from '../src/battle/path.ts'
import { foes } from '../src/battle/roster.ts'
import { step } from '../src/clock.ts'
import { gate } from '../src/world.ts'

class FakeAudioParam {
  value = 1
  scheduled: string[] = []

  setValueAtTime(value: number, time: number) {
    this.value = value
    this.scheduled.push(`set:${value}@${time}`)
    return this
  }
  linearRampToValueAtTime(value: number, time: number) {
    this.value = value
    this.scheduled.push(`lin:${value}@${time}`)
    return this
  }
  exponentialRampToValueAtTime(value: number, time: number) {
    this.value = value
    this.scheduled.push(`exp:${value}@${time}`)
    return this
  }
  setTargetAtTime(value: number, time: number) {
    this.value = value
    this.scheduled.push(`target:${value}@${time}`)
    return this
  }
  cancelScheduledValues(time: number) {
    this.scheduled.push(`cancel@${time}`)
    return this
  }
}

class FakeAudioNode {
  connections: FakeAudioNode[] = []
  connect(dest: FakeAudioNode) {
    this.connections.push(dest)
    return dest
  }
  disconnect() {}
}

class FakeGainNode extends FakeAudioNode {
  gain = new FakeAudioParam()
}

class FakeOscillatorNode extends FakeAudioNode {
  type: OscillatorType = 'sine'
  frequency = new FakeAudioParam()
  detune = new FakeAudioParam()
  startedAt: number | null = null
  stoppedAt: number | null = null
  start(when = 0) {
    this.startedAt = when
  }
  stop(when = 0) {
    this.stoppedAt = when
  }
}

class FakeBiquadFilterNode extends FakeAudioNode {
  type: BiquadFilterType = 'lowpass'
  frequency = new FakeAudioParam()
  Q = new FakeAudioParam()
}

class FakeBufferSourceNode extends FakeAudioNode {
  buffer: AudioBuffer | null = null
  startedAt: number | null = null
  stoppedAt: number | null = null
  start(when = 0) {
    this.startedAt = when
  }
  stop(when = 0) {
    this.stoppedAt = when
  }
}

class FakeCompressorNode extends FakeAudioNode {
  threshold = new FakeAudioParam()
  knee = new FakeAudioParam()
  ratio = new FakeAudioParam()
  attack = new FakeAudioParam()
  release = new FakeAudioParam()
}

class FakeAudioContext {
  state: AudioContextState | 'interrupted' = 'suspended'
  currentTime = 0
  sampleRate = 44100
  destination = new FakeAudioNode()
  gains: FakeGainNode[] = []
  oscillators: FakeOscillatorNode[] = []
  bufferSources: FakeBufferSourceNode[] = []
  createdBuffers: { channels: number; length: number; sampleRate: number }[] = []
  filters: FakeBiquadFilterNode[] = []
  compressors: FakeCompressorNode[] = []
  resumeCalls = 0
  suspendCalls = 0
  closeCalls = 0
  staySuspendedForResumes = 0
  deferRunningToStateChange = false
  private stateListeners = new Set<EventListener>()

  addEventListener(type: string, listener: EventListener) {
    if (type === 'statechange') this.stateListeners.add(listener)
  }
  removeEventListener(type: string, listener: EventListener) {
    if (type === 'statechange') this.stateListeners.delete(listener)
  }
  emitStateChange() {
    for (const listener of Array.from(this.stateListeners)) {
      listener({ type: 'statechange' } as Event)
    }
  }
  listenerCount() {
    return this.stateListeners.size
  }

  createGain() {
    const node = new FakeGainNode()
    this.gains.push(node)
    return node as unknown as GainNode
  }
  createOscillator() {
    const node = new FakeOscillatorNode()
    this.oscillators.push(node)
    return node as unknown as OscillatorNode
  }
  createBiquadFilter() {
    const node = new FakeBiquadFilterNode()
    this.filters.push(node)
    return node as unknown as BiquadFilterNode
  }
  createBufferSource() {
    const node = new FakeBufferSourceNode()
    this.bufferSources.push(node)
    return node as unknown as AudioBufferSourceNode
  }
  createDynamicsCompressor() {
    const node = new FakeCompressorNode()
    this.compressors.push(node)
    return node as unknown as DynamicsCompressorNode
  }
  createBuffer(channels: number, length: number, sampleRate: number) {
    this.createdBuffers.push({ channels, length, sampleRate })
    const data = new Float32Array(length)
    return {
      numberOfChannels: channels,
      length,
      sampleRate,
      duration: length / sampleRate,
      getChannelData: () => data,
    } as unknown as AudioBuffer
  }
  resume() {
    this.resumeCalls++
    if (this.staySuspendedForResumes > 0) {
      this.staySuspendedForResumes--
      return Promise.resolve()
    }
    if (!this.deferRunningToStateChange) {
      this.state = 'running'
      this.emitStateChange()
    }
    return Promise.resolve()
  }
  suspend() {
    this.suspendCalls++
    this.state = 'suspended'
    this.emitStateChange()
    return Promise.resolve()
  }
  close() {
    this.closeCalls++
    this.state = 'closed'
    this.emitStateChange()
    return Promise.resolve()
  }
}

class FakeEventTarget {
  private map = new Map<string, Set<EventListener>>()
  addEventListener(type: string, listener: EventListener) {
    let set = this.map.get(type)
    if (!set) {
      set = new Set()
      this.map.set(type, set)
    }
    set.add(listener)
  }
  removeEventListener(type: string, listener: EventListener) {
    this.map.get(type)?.delete(listener)
  }
  dispatch(type: string, init: Record<string, unknown> = {}) {
    const list = this.map.get(type)
    if (!list) return
    for (const listener of Array.from(list)) {
      listener({ type, ...init } as unknown as Event)
    }
  }
  listenerCount() {
    let total = 0
    for (const set of this.map.values()) total += set.size
    return total
  }
  hasListener(type: string) {
    return (this.map.get(type)?.size ?? 0) > 0
  }
}

type FakeUserActivation = {
  isActive: boolean
  hasBeenActive: boolean
}

class FakeWindow extends FakeEventTarget {
  navigator?: { userActivation?: FakeUserActivation }
}

class FakeDocument extends FakeEventTarget {
  hidden = false
}

class MemoryStorage implements StorageLike {
  data = new Map<string, string>()
  getItem(key: string) {
    return this.data.get(key) ?? null
  }
  setItem(key: string, value: string) {
    this.data.set(key, value)
  }
}

function createHarness(
  configureCtx?: (ctx: FakeAudioContext) => void,
  options?: { userActivation?: FakeUserActivation },
) {
  const contexts: FakeAudioContext[] = []
  const storage = new MemoryStorage()
  const win = new FakeWindow()
  if (options?.userActivation) {
    win.navigator = { userActivation: options.userActivation }
  }
  const doc = new FakeDocument()
  let clockMs = 1000
  const engine = createAudioEngine({
    createContext: () => {
      const c = new FakeAudioContext()
      configureCtx?.(c)
      contexts.push(c)
      return c as unknown as AudioContext
    },
    storage,
    window: win as unknown as Window,
    document: doc as unknown as Document,
    now: () => clockMs,
    random: () => 0.5,
  })
  return {
    engine,
    contexts,
    storage,
    win,
    doc,
    advanceMs(ms: number) {
      clockMs += ms
    },
  }
}

const UNLOCK_EVENTS = ['pointerdown', 'mousedown', 'pointerup', 'touchend', 'click', 'keydown'] as const

test('does not unlock before first interaction and starts queued BGM on unlock', () => {
  const h = createHarness()
  try {
    h.engine.playMusic('title')
    equal(h.contexts.length, 0)
    equal(h.engine.isUnlocked(), false)
    equal(h.engine.getActiveTrack(), 'title')
    equal(h.engine.play('ui.click'), false)

    // First valid mouse gesture unlocks AudioContext once and begins queued title BGM.
    h.win.dispatch('pointerdown', { pointerType: 'mouse' })
    equal(h.contexts.length, 1)
    equal(h.engine.isUnlocked(), true)
    const ctx = h.contexts[0]!
    equal(ctx.state, 'running')
    equal(ctx.compressors.length, 1)
    ok(ctx.oscillators.length > 0, 'queued title track scheduled notes on unlock')

    // Subsequent unlock gestures are idempotent and do not call resume() again.
    const resumesAfterUnlock = ctx.resumeCalls
    h.win.dispatch('keydown', { key: 'Enter' })
    h.win.dispatch('click')
    h.engine.unlock()
    equal(h.contexts.length, 1)
    equal(ctx.resumeCalls, resumesAfterUnlock)
  } finally {
    h.engine.dispose()
  }
})

test('ignores non-activating events (touchstart, touch pointerdown, inactive userActivation) without creating AudioContext', () => {
  const userActivation: FakeUserActivation = { isActive: false, hasBeenActive: false }
  const h = createHarness(undefined, { userActivation })
  try {
    h.engine.playMusic('battle')

    // touchstart must never be registered as an unlock listener.
    equal(h.win.hasListener('touchstart'), false)
    for (const evt of UNLOCK_EVENTS) {
      equal(h.win.hasListener(evt), true, `expected unlock listener for ${evt}`)
    }

    // Non-activating gestures and pre-activation calls must NOT create AudioContext or call resume/silent buffer.
    h.win.dispatch('pointerdown', { pointerType: 'touch', isTrusted: true })
    h.win.dispatch('pointerdown', { pointerType: 'pen', isTrusted: true })
    h.win.dispatch('touchstart', { isTrusted: true })
    h.win.dispatch('pointerup', { pointerType: 'touch', isTrusted: true })
    h.win.dispatch('touchend', { isTrusted: true })
    h.win.dispatch('click', { isTrusted: true })
    h.win.dispatch('keydown', { key: 'Escape', isTrusted: true })
    h.win.dispatch('keydown', { key: 'Enter', isTrusted: true })
    equal(h.engine.unlock(), false)

    equal(h.contexts.length, 0, 'AudioContext must not be created before valid user activation')
    equal(h.engine.isUnlocked(), false)
    for (const evt of UNLOCK_EVENTS) {
      equal(h.win.hasListener(evt), true, `listener for ${evt} must remain attached`)
    }

    // Even once userActivation is active, touch pointerdown and untrusted events are still ignored.
    userActivation.isActive = true
    userActivation.hasBeenActive = true
    h.win.dispatch('pointerdown', { pointerType: 'touch', isTrusted: true })
    h.win.dispatch('click', { isTrusted: false })
    h.win.dispatch('keydown', { key: 'Escape', isTrusted: true })
    equal(h.contexts.length, 0)

    // On touch release (pointerup with active userActivation), AudioContext is created and unlocked.
    h.win.dispatch('pointerup', { pointerType: 'touch', isTrusted: true })
    equal(h.contexts.length, 1)
    const ctx = h.contexts[0]!
    equal(ctx.state, 'running')
    equal(h.engine.isUnlocked(), true)
    ok(ctx.oscillators.length > 0, 'queued battle BGM starts on first valid activation')
    for (const evt of UNLOCK_EVENTS) {
      equal(h.win.hasListener(evt), false, `listener for ${evt} detached after running`)
    }
    const sfxBefore = ctx.oscillators.length + ctx.bufferSources.length
    equal(h.engine.playSfx({ type: 'tower.build', towerKind: 'bow' }), true)
    ok(ctx.oscillators.length + ctx.bufferSources.length > sfxBefore, 'first build SFX emits audio nodes')
  } finally {
    h.engine.dispose()
  }
})

test('unlocks cleanly on each valid first activating gesture and triggers queued BGM plus build SFX', () => {
  const gestures: readonly { type: string; init?: Record<string, unknown> }[] = [
    { type: 'touchend', init: { isTrusted: true } },
    { type: 'pointerup', init: { pointerType: 'touch', isTrusted: true } },
    { type: 'click', init: { isTrusted: true } },
    { type: 'pointerdown', init: { pointerType: 'mouse', isTrusted: true } },
    { type: 'mousedown', init: { isTrusted: true } },
    { type: 'keydown', init: { key: ' ', isTrusted: true } },
  ]

  for (const gesture of gestures) {
    const userActivation: FakeUserActivation = { isActive: false, hasBeenActive: false }
    const h = createHarness(undefined, { userActivation })
    try {
      h.engine.playMusic('battle')
      h.win.dispatch('pointerdown', { pointerType: 'touch', isTrusted: true })
      h.win.dispatch('touchstart', { isTrusted: true })
      equal(h.contexts.length, 0, `${gesture.type}: no early AudioContext on touch down`)

      userActivation.isActive = true
      userActivation.hasBeenActive = true
      h.win.dispatch(gesture.type, gesture.init)

      equal(h.contexts.length, 1, `${gesture.type}: creates one AudioContext`)
      const ctx = h.contexts[0]!
      equal(ctx.state, 'running', `${gesture.type}: unlocks to running`)
      equal(h.engine.isUnlocked(), true, `${gesture.type}: marks unlocked`)
      ok(ctx.oscillators.length > 0, `${gesture.type}: starts queued BGM`)
      for (const evt of UNLOCK_EVENTS) {
        equal(h.win.hasListener(evt), false, `${gesture.type}: detaches ${evt} listener`)
      }

      const nodesBefore = ctx.oscillators.length + ctx.bufferSources.length
      equal(h.engine.playSfx({ type: 'tower.build', towerKind: 'bow' }), true, `${gesture.type}: plays build SFX`)
      ok(ctx.oscillators.length + ctx.bufferSources.length > nodesBefore, `${gesture.type}: build SFX emits nodes`)
    } finally {
      h.engine.dispose()
    }
  }
})

test('retains unlock listeners when an activating gesture stays suspended and unlocks on subsequent activating gesture with silent buffer', () => {
  const h = createHarness((ctx) => {
    ctx.staySuspendedForResumes = 1
  })
  try {
    h.engine.playMusic('battle')

    // Touch down does nothing (even without navigator.userActivation).
    h.win.dispatch('pointerdown', { pointerType: 'touch' })
    h.win.dispatch('touchstart')
    equal(h.contexts.length, 0)

    // 1st activating gesture (pointerup): creates context, primes 1-frame silent buffer, stays suspended -> keeps listeners.
    h.win.dispatch('pointerup', { pointerType: 'touch' })
    equal(h.contexts.length, 1)
    const ctx = h.contexts[0]!
    equal(ctx.state, 'suspended')
    equal(ctx.resumeCalls, 1)
    equal(h.engine.isUnlocked(), false)
    equal(ctx.oscillators.length, 0, 'queued BGM must not start while still suspended')
    equal(h.win.hasListener('touchend'), true, 'unlock listeners remain attached while suspended')
    equal(h.win.hasListener('pointerup'), true)
    equal(h.win.hasListener('click'), true)

    // Verify 1-frame silent buffer (1ch, 1 frame, 22050Hz) was primed to destination at t=0.
    deepEqual(ctx.createdBuffers[0], { channels: 1, length: 1, sampleRate: 22050 })
    const firstSilent = ctx.bufferSources[0]!
    equal(firstSilent.startedAt, 0)
    equal(firstSilent.connections.includes(ctx.destination), true)

    // 2nd activating gesture (touchend): browser activates audio -> state becomes running, listeners detach, BGM starts.
    h.win.dispatch('touchend')
    equal(ctx.resumeCalls, 2)
    equal(ctx.state, 'running')
    equal(h.engine.isUnlocked(), true)
    ok(ctx.oscillators.length > 0, 'queued battle BGM starts once running')
    for (const evt of UNLOCK_EVENTS) {
      equal(h.win.hasListener(evt), false, `unlock listener for ${evt} detached after running`)
    }
    equal(h.win.hasListener('pagehide'), true, 'lifecycle listeners stay active')
    equal(h.win.hasListener('pageshow'), true)

    // Further gestures must NOT invoke resume() again.
    h.win.dispatch('pointerup')
    h.win.dispatch('click')
    h.win.dispatch('keydown')
    equal(ctx.resumeCalls, 2)
  } finally {
    h.engine.dispose()
  }
})

test('re-attaches unlock listeners on interrupted or unexpected suspended statechange and recovers on next valid gesture', () => {
  const userActivation: FakeUserActivation = { isActive: true, hasBeenActive: true }
  const h = createHarness(undefined, { userActivation })
  try {
    h.engine.playMusic('battle')
    h.win.dispatch('click', { isTrusted: true })
    const ctx = h.contexts[0]!
    equal(ctx.state, 'running')
    equal(h.engine.isUnlocked(), true)
    for (const evt of UNLOCK_EVENTS) {
      equal(h.win.hasListener(evt), false)
    }

    // 1) Simulate iOS interruption ('interrupted'): listeners re-attach and wait for a valid active gesture.
    userActivation.isActive = false
    ctx.state = 'interrupted'
    ctx.emitStateChange()
    equal(h.engine.isUnlocked(), false)
    for (const evt of UNLOCK_EVENTS) {
      equal(h.win.hasListener(evt), true, `expected ${evt} re-attached after interrupted`)
    }

    const resumesBeforeInterruptedTap = ctx.resumeCalls
    h.win.dispatch('pointerdown', { pointerType: 'touch', isTrusted: true })
    h.win.dispatch('pointerup', { pointerType: 'touch', isTrusted: true }) // still isActive: false
    equal(ctx.resumeCalls, resumesBeforeInterruptedTap, 'must not resume while transient activation is inactive')

    userActivation.isActive = true
    h.win.dispatch('touchend', { isTrusted: true })
    equal(ctx.state, 'running')
    equal(h.engine.isUnlocked(), true)
    equal(ctx.resumeCalls, resumesBeforeInterruptedTap + 1)
    for (const evt of UNLOCK_EVENTS) {
      equal(h.win.hasListener(evt), false, `expected ${evt} detached after recovery from interrupted`)
    }

    // 2) Simulate unexpected 'suspended' (neither document.hidden nor manualPaused): re-attaches unlock listeners.
    userActivation.isActive = false
    ctx.state = 'suspended'
    ctx.emitStateChange()
    equal(h.engine.isUnlocked(), false)
    for (const evt of UNLOCK_EVENTS) {
      equal(h.win.hasListener(evt), true, `expected ${evt} re-attached after unexpected suspended`)
    }

    const resumesBeforeUnexpectedRecovery = ctx.resumeCalls
    userActivation.isActive = true
    h.win.dispatch('pointerup', { pointerType: 'touch', isTrusted: true })
    equal(ctx.state, 'running')
    equal(h.engine.isUnlocked(), true)
    equal(ctx.resumeCalls, resumesBeforeUnexpectedRecovery + 1)
    for (const evt of UNLOCK_EVENTS) {
      equal(h.win.hasListener(evt), false, `expected ${evt} detached after unexpected suspended recovery`)
    }

    // 3) Intentional suspend via document.hidden or manualPaused must NOT re-attach unlock listeners.
    h.doc.hidden = true
    h.doc.dispatch('visibilitychange')
    equal(ctx.state, 'suspended')
    equal(h.engine.isUnlocked(), true)
    for (const evt of UNLOCK_EVENTS) {
      equal(h.win.hasListener(evt), false, `intentional hidden suspend must not re-attach ${evt}`)
    }
    h.doc.hidden = false
    h.doc.dispatch('visibilitychange')
    equal(ctx.state, 'running')

    h.engine.setPaused(true)
    equal(ctx.state, 'suspended')
    equal(h.engine.isUnlocked(), true)
    for (const evt of UNLOCK_EVENTS) {
      equal(h.win.hasListener(evt), false, `intentional manual pause must not re-attach ${evt}`)
    }
  } finally {
    h.engine.dispose()
  }
})

test('completes unlock via AudioContext statechange while respecting manual pause and mutes', () => {
  const h = createHarness((ctx) => {
    ctx.deferRunningToStateChange = true
  })
  try {
    h.engine.playMusic('battle')
    h.engine.setMuted('music', true)
    h.win.dispatch('click')
    const ctx = h.contexts[0]!
    equal(ctx.state, 'suspended')
    equal(h.engine.isUnlocked(), false)
    equal(ctx.listenerCount(), 1)

    // Manual pause before statechange completes: statechange unlocks listeners but keeps audio suspended.
    h.engine.setPaused(true)
    ctx.state = 'running'
    ctx.emitStateChange()
    equal(h.engine.isUnlocked(), true)
    equal(h.win.hasListener('click'), false)
    equal(ctx.state, 'suspended')
    equal(ctx.oscillators.length, 0)

    // Unpausing resumes context and starts BGM while keeping music bus muted at 0.
    ctx.deferRunningToStateChange = false
    h.engine.setPaused(false)
    equal(ctx.state, 'running')
    ok(ctx.oscillators.length > 0)
    equal(ctx.gains[1]!.gain.value, 0)
  } finally {
    h.engine.dispose()
  }
})

test('all 6 BGM tracks switch cleanly, playMusic is idempotent, and setScene is absent', () => {
  const h = createHarness()
  try {
    // Avoid colliding with scene router naming.
    equal('setScene' in h.engine, false)
    ok(h.engine.unlock())
    const ctx = h.contexts[0]!

    for (const track of MUSIC_TRACK_IDS) {
      const oscBefore = ctx.oscillators.length
      const gainsBefore = ctx.gains.length
      h.engine.playMusic(track)
      equal(h.engine.getActiveTrack(), track)
      ok(ctx.gains.length > gainsBefore, `track ${track} created track gain`)
      ok(ctx.oscillators.length > oscBefore, `track ${track} scheduled notes`)

      // Calling playMusic again with the active track must NOT restart it.
      const gainsAfter = ctx.gains.length
      const oscAfter = ctx.oscillators.length
      h.engine.playMusic(track)
      equal(ctx.gains.length, gainsAfter)
      equal(ctx.oscillators.length, oscAfter)
    }

    // setMusicScene('intro') maps to 'title' and does not restart when followed by 'title'.
    h.engine.setMusicScene('intro')
    equal(h.engine.getActiveTrack(), 'title')
    const gainsAtTitle = ctx.gains.length
    h.engine.setMusicScene('title')
    equal(ctx.gains.length, gainsAtTitle)

    // Ending scene transition + playMusic('victory') must remain idempotent.
    h.engine.setMusicScene('victory')
    const gainsAtVictory = ctx.gains.length
    h.engine.playMusic('victory')
    equal(ctx.gains.length, gainsAtVictory)

    h.engine.playMusic(null)
    equal(h.engine.getActiveTrack(), null)
  } finally {
    h.engine.dispose()
  }
})

test('all SfxId and BattleEvent mappings synthesize cleanly with distinct sources and throttling', () => {
  const h = createHarness()
  try {
    h.engine.unlock()
    const ctx = h.contexts[0]!

    for (const id of SFX_IDS) {
      h.advanceMs(300)
      const nodesBefore = ctx.oscillators.length + ctx.bufferSources.length
      equal(h.engine.play(id), true, `expected ${id} to play`)
      ok(ctx.oscillators.length + ctx.bufferSources.length > nodesBefore, `${id} emitted audio nodes`)
    }

    const towerKinds: TowerKind[] = ['bow', 'camp', 'magic', 'mortar']
    for (const kind of towerKinds) {
      deepEqual(eventToSfx({ type: 'tower.fire', towerKind: kind }), {
        id: `tower.fire.${kind}`,
        detail: { towerKind: kind },
      })
      h.advanceMs(200)
      equal(h.engine.playSfx({ type: 'tower.build', towerKind: kind }), true)
    }

    const sources: DamageSource[] = ['bow', 'camp', 'magic', 'mortar', 'hero', 'spell']
    for (const sourceKind of sources) {
      deepEqual(eventToSfx({ type: 'enemy.hit', sourceKind }), {
        id: `enemy.hit.${sourceKind}`,
        detail: { sourceKind },
      })
      h.advanceMs(200)
      equal(h.engine.playSfx({ type: 'enemy.hit', sourceKind, enemyId: 1 }), true)
    }

    for (const skillId of ['starfall', 'roots', 'quake', 'bulwark']) {
      const event = { type: 'hero.skill', skillId } as const
      deepEqual(eventToSfx(event), { id: 'hero.skill', detail: { skillId } })
      h.advanceMs(300)
      const before = ctx.oscillators.length + ctx.bufferSources.length
      equal(h.engine.playSfx(event), true)
      ok(ctx.oscillators.length + ctx.bufferSources.length > before)
    }
    for (const skillId of ['slash', 'horn'])
      deepEqual(eventToSfx({ type: 'hero.skill', skillId }), { id: 'hero.skill' })

    deepEqual(eventToSfx({ type: 'wave.start', wave: 1 }), { id: 'wave.start', detail: { wave: 1 } })
    deepEqual(eventToSfx({ type: 'wave.start', wave: 6, isBoss: true }), {
      id: 'wave.boss',
      detail: { wave: 6, isBoss: true },
    })

    // Dense burst throttling prevents audio clipping when many enemies die simultaneously.
    h.advanceMs(500)
    equal(h.engine.playSfx({ type: 'enemy.death', enemyId: 1 }), true)
    h.advanceMs(15)
    equal(h.engine.playSfx({ type: 'enemy.death', enemyId: 2 }), false)
    h.advanceMs(60)
    equal(h.engine.playSfx({ type: 'enemy.death', enemyId: 3 }), true)
  } finally {
    h.engine.dispose()
  }
})

test('three-channel volumes, mutes, localStorage persistence and corrupt storage recovery', () => {
  const h = createHarness()
  try {
    h.engine.unlock()
    const ctx = h.contexts[0]!
    const [masterBus, musicBus, sfxBus] = ctx.gains
    ok(masterBus && musicBus && sfxBus)

    const snapshots: number[] = []
    const unsub = h.engine.subscribe((s) => snapshots.push(s.master))

    equal(computeEffectiveGain(h.engine.getSettings(), 'music'), 0.44)
    equal(computeEffectiveGain(h.engine.getSettings(), 'sfx'), 0.68)

    h.engine.setVolume('master', 0.5)
    h.engine.setVolume('music', 0.4)
    h.engine.setVolume('sfx', 1.4) // clamps to 1
    equal(masterBus.gain.value, 0.5)
    equal(musicBus.gain.value, 0.4)
    equal(sfxBus.gain.value, 1)
    equal(computeEffectiveGain(h.engine.getSettings(), 'music'), 0.2)
    equal(computeEffectiveGain(h.engine.getSettings(), 'sfx'), 0.5)
    equal(snapshots.length, 3)

    h.engine.setMuted('sfx', true)
    equal(sfxBus.gain.value, 0)
    equal(computeEffectiveGain(h.engine.getSettings(), 'sfx'), 0)
    equal(h.engine.play('ui.click'), false)

    h.engine.toggleMute('master')
    equal(masterBus.gain.value, 0)
    equal(computeEffectiveGain(h.engine.getSettings(), 'music'), 0)

    unsub()

    // Persisted settings survive reload into a fresh engine.
    const raw = h.storage.getItem(STORAGE_KEY)
    ok(raw)
    const reloaded = createAudioEngine({
      storage: h.storage,
      autoAttach: false,
    })
    deepEqual(reloaded.getSettings(), h.engine.getSettings())
    reloaded.dispose()

    // Corrupt JSON and throwing storage never crash and recover defaults cleanly.
    const corrupt = new MemoryStorage()
    corrupt.setItem(STORAGE_KEY, '{bad-json')
    const recovered = createAudioEngine({ storage: corrupt, autoAttach: false })
    deepEqual(recovered.getSettings(), DEFAULT_AUDIO_SETTINGS)
    recovered.dispose()

    const partial = new MemoryStorage()
    partial.setItem(
      STORAGE_KEY,
      JSON.stringify({ master: Number.NaN, music: -2, sfx: 'oops', muted: { sfx: true } }),
    )
    const normalized = createAudioEngine({ storage: partial, autoAttach: false })
    deepEqual(normalized.getSettings(), {
      master: DEFAULT_AUDIO_SETTINGS.master,
      music: 0,
      sfx: DEFAULT_AUDIO_SETTINGS.sfx,
      muted: { master: false, music: false, sfx: true },
    })
    normalized.dispose()

    const throwingStorage: StorageLike = {
      getItem() {
        throw new Error('blocked')
      },
      setItem() {
        throw new Error('quota')
      },
    }
    const safe = createAudioEngine({ storage: throwingStorage, autoAttach: false })
    safe.setVolume('master', 0.3)
    equal(safe.getSettings().master, 0.3)
    safe.dispose()
  } finally {
    h.engine.dispose()
  }
})

test('visibilitychange and pagehide suspend cleanly and respect manual pause and mutes on return', () => {
  const h = createHarness()
  try {
    h.engine.playMusic('battle')
    h.engine.unlock()
    const ctx = h.contexts[0]!
    equal(ctx.state, 'running')

    // Page hidden via visibilitychange -> suspends context.
    h.doc.hidden = true
    h.doc.dispatch('visibilitychange')
    equal(ctx.state, 'suspended')
    equal(h.engine.play('ui.click'), false)

    // Page visible again -> resumes context automatically when not manually paused.
    h.doc.hidden = false
    h.doc.dispatch('visibilitychange')
    equal(ctx.state, 'running')

    // pagehide -> suspends, pageshow -> resumes.
    h.win.dispatch('pagehide')
    equal(ctx.state, 'suspended')
    h.win.dispatch('pageshow')
    equal(ctx.state, 'running')

    // Manual pause + visibility roundtrip MUST NOT resume while manually paused.
    h.engine.setMuted('music', true)
    h.engine.setPaused(true)
    equal(h.engine.isPaused(), true)
    equal(ctx.state, 'suspended')
    const resumesWhilePaused = ctx.resumeCalls

    h.doc.hidden = true
    h.doc.dispatch('visibilitychange')
    h.doc.hidden = false
    h.doc.dispatch('visibilitychange')
    equal(ctx.state, 'suspended')
    equal(ctx.resumeCalls, resumesWhilePaused)

    // Unpausing resumes context while preserving muted music gain = 0.
    h.engine.setPaused(false)
    equal(ctx.state, 'running')
    const musicBus = ctx.gains[1]!
    equal(musicBus.gain.value, 0)
  } finally {
    h.engine.dispose()
  }
})

test('Battle emits exact combat events without render coupling and guards stale instances on retry', () => {
  const events: BattleEvent[] = []
  let active = new Battle((e) => events.push(e))

  equal(active.build('ford', 'camp'), true)
  equal(active.build('ford', 'bow'), false) // already occupied -> no event
  equal(active.moveRally('ford', gate), false) // invalid rally -> no tower.rally event
  const camp = active.built.get('ford')!
  equal(active.moveRally('ford', nearestRoad(camp.site)), true)
  equal(active.launch(), true)
  for (let i = 0; i < marchTicks('imp'); i++) active.update(step)
  equal(active.time, 0)
  ok(!events.some((e) => e.type === 'tower.fire' || e.type === 'enemy.hit'))

  // Spawn and damage an enemy to verify tower.fire, enemy.hit (sourceKind only), and enemy.death.
  equal(active.build('pine', 'magic'), true)
  const foe = {
    id: 99,
    kind: 'imp' as const,
    hp: foes.imp.hp,
    progress: 400,
    pos: active.built.get('pine')!.site,
    lane: 0,
    attack: 0,
    heal: 1,
    hit: 0,
  }
  active.enemies = [foe]
  for (let i = 0; i < 60; i++) active.update(step)

  // Leak event + defeat event.
  active.lives = 1
  active.enemies = [
    {
      id: 100,
      kind: 'imp',
      hp: 10,
      progress: routeLength - 0.1,
      pos: gate,
      lane: 0,
      attack: 0,
      heal: 1,
      hit: 0,
    },
  ]
  active.update(step)

  ok(events.some((e) => e.type === 'tower.build' && e.towerKind === 'camp' && e.siteId === 'ford'))
  equal(events.filter((e) => e.type === 'tower.rally').length, 1)
  ok(events.some((e) => e.type === 'wave.start' && e.wave === 1))
  ok(events.some((e) => e.type === 'tower.fire' && e.towerKind === 'magic'))
  const hitEvent = events.find((e) => e.type === 'enemy.hit')
  ok(hitEvent && hitEvent.type === 'enemy.hit')
  equal(hitEvent.sourceKind, 'magic')
  equal('towerKind' in hitEvent, false)
  ok(events.some((e) => e.type === 'enemy.death' && e.enemyId === 99))
  ok(events.some((e) => e.type === 'enemy.leak' && e.enemyId === 100))
  ok(events.some((e) => e.type === 'battle.lose'))

  // Instance isolation on retry: old Battle events are ignored once replaced.
  const routed: BattleEvent[] = []
  let current: Battle
  const spawnBattle = () => {
    const inst = new Battle((e) => {
      if (current !== inst) return
      routed.push(e)
    })
    return inst
  }
  const stale = spawnBattle()
  current = stale
  const fresh = spawnBattle()
  current = fresh
  stale.build('ford', 'bow')
  equal(routed.length, 0)
  fresh.build('ford', 'bow')
  equal(routed.length, 1)
})

test('dispose removes all listeners, stops timers, and closes AudioContext', () => {
  const h = createHarness()
  ok(h.win.listenerCount() > 0)
  ok(h.doc.listenerCount() > 0)

  h.engine.playMusic('battle')
  h.engine.unlock()
  const ctx = h.contexts[0]!

  h.engine.dispose()
  equal(h.win.listenerCount(), 0)
  equal(h.doc.listenerCount(), 0)
  equal(ctx.listenerCount(), 0)
  equal(ctx.closeCalls, 1)
  equal(ctx.state, 'closed')
  equal(h.engine.isUnlocked(), false)
  equal(h.engine.play('ui.click'), false)

  // Second dispose is a safe no-op.
  h.engine.dispose()
  equal(ctx.closeCalls, 1)
})

test('subscribeUnlock emits transitions on unlock, interruption, and dispose without creating AudioContext early', () => {
  const h = createHarness()
  const states: boolean[] = []
  const unsub = h.engine.subscribeUnlock((next) => states.push(next))
  try {
    equal(h.engine.isUnlocked(), false)
    equal(h.contexts.length, 0)

    h.win.dispatch('pointerdown', { pointerType: 'mouse' })
    equal(h.engine.isUnlocked(), true)
    deepEqual(states, [true])

    // Duplicate gestures while unlocked do not re-emit
    h.win.dispatch('keydown', { key: 'Enter' })
    deepEqual(states, [true])

    // Interruption transitions back to false; recovery transitions to true
    const ctx = h.contexts[0]!
    ctx.state = 'interrupted'
    ctx.emitStateChange()
    equal(h.engine.isUnlocked(), false)
    deepEqual(states, [true, false])

    h.win.dispatch('click')
    equal(h.engine.isUnlocked(), true)
    deepEqual(states, [true, false, true])

    unsub()
    h.engine.dispose()
    deepEqual(states, [true, false, true])
  } finally {
    h.engine.dispose()
  }
})
