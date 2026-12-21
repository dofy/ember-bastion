import type { BattleEvent } from '../battle/events.ts'
import { MusicSequencer } from './music.ts'
import {
  clampVolume,
  cloneSettings,
  computeEffectiveGain,
  loadAudioSettings,
  saveAudioSettings,
} from './storage.ts'
import { eventToSfx, playSynthesizedSfx } from './synth.ts'
import type {
  AudioChannel,
  AudioEngine,
  AudioEngineOptions,
  AudioSettings,
  AudioStateListener,
  AudioUnlockListener,
  MusicSceneId,
  MusicTrackId,
  SfxDetail,
  SfxId,
  StorageLike,
} from './types.ts'

const SFX_COOLDOWN_MS: Partial<Record<SfxId, number>> = {
  'tower.fire.bow': 50,
  'tower.fire.camp': 55,
  'tower.fire.magic': 55,
  'tower.fire.mortar': 70,
  'enemy.hit.bow': 45,
  'enemy.hit.camp': 50,
  'enemy.hit.magic': 50,
  'enemy.hit.mortar': 65,
  'enemy.hit.hero': 55,
  'enemy.hit.spell': 55,
  'enemy.death': 60,
  'enemy.leak': 140,
  'ui.click': 24,
  'ui.cancel': 24,
  'ui.deny': 80,
}

const GLOBAL_BURST_WINDOW_MS = 120
const GLOBAL_BURST_LIMIT = 8
const NON_ACTIVATING_KEYS = new Set(['Escape', 'Shift', 'Control', 'Alt', 'Meta'])

type UserActivationLike = {
  readonly isActive: boolean
  readonly hasBeenActive?: boolean
}

function defaultCreateContext(): AudioContext {
  const win = globalThis as typeof globalThis & { webkitAudioContext?: typeof AudioContext }
  const Ctor = win.AudioContext ?? win.webkitAudioContext
  if (!Ctor) throw new Error('WebAudio AudioContext is unavailable')
  return new Ctor()
}

function resolveSceneTrack(scene: MusicSceneId): MusicTrackId {
  return scene === 'intro' ? 'title' : scene
}

export function createAudioEngine(options: AudioEngineOptions = {}): AudioEngine {
  const storage: StorageLike | null | undefined = options.storage
  const win: Window | null =
    options.window !== undefined ? options.window : typeof window !== 'undefined' ? window : null
  const doc: Document | null =
    options.document !== undefined ? options.document : typeof document !== 'undefined' ? document : null
  const nowFn = options.now ?? (() => Date.now())
  const randomFn = options.random ?? Math.random
  const createCtx = options.createContext ?? defaultCreateContext
  const autoAttach = options.autoAttach ?? true

  let settings: AudioSettings = loadAudioSettings(storage)
  let ctx: AudioContext | null = null
  let masterBus: GainNode | null = null
  let musicBus: GainNode | null = null
  let sfxBus: GainNode | null = null
  let desiredTrack: MusicTrackId | null = null
  let unlocked = false
  let manualPaused = false
  let hidden = Boolean(doc?.hidden)
  let disposed = false
  let attached = false
  let unlockListenersAttached = false

  const sequencer = new MusicSequencer()
  const listeners = new Set<AudioStateListener>()
  const unlockListeners = new Set<AudioUnlockListener>()
  const lastPlayedAt = new Map<SfxId, number>()
  const recentBursts: number[] = []

  const isEffectivelySuspended = () => hidden || Boolean(doc?.hidden) || manualPaused

  function getUserActivation(): UserActivationLike | null {
    if (!win) return null
    const nav = (win as Window & { navigator?: { userActivation?: UserActivationLike } }).navigator
    return nav?.userActivation ?? null
  }

  function hasBrowserActivation(requireTransient: boolean): boolean {
    const activation = getUserActivation()
    if (!activation) return true
    if (activation.isActive) return true
    return !requireTransient && Boolean(activation.hasBeenActive)
  }

  function isActivatingGesture(event: Event): boolean {
    if (event.type === 'touchstart') return false
    if (event.type === 'pointerdown') {
      const pointerType = (event as Partial<PointerEvent>).pointerType
      if (pointerType !== 'mouse') return false
    }
    if (event.type === 'keydown') {
      const key = (event as Partial<KeyboardEvent>).key
      if (key && NON_ACTIVATING_KEYS.has(key)) return false
    }
    if (event.isTrusted === false) return false
    return hasBrowserActivation(true)
  }

  function notify() {
    const snapshot = cloneSettings(settings)
    for (const listener of listeners) {
      listener(snapshot)
    }
  }

  function setUnlockedState(next: boolean) {
    if (unlocked === next) return
    unlocked = next
    for (const listener of unlockListeners) {
      listener(next)
    }
  }

  function applyGain(node: GainNode | null, value: number) {
    if (!node || !ctx) return
    const clamped = clampVolume(value, 0)
    try {
      const t = ctx.currentTime
      if (typeof node.gain.cancelScheduledValues === 'function') {
        node.gain.cancelScheduledValues(t)
      }
      if (typeof node.gain.setTargetAtTime === 'function') {
        node.gain.setTargetAtTime(clamped, t, 0.015)
      } else {
        node.gain.value = clamped
      }
    } catch {
      node.gain.value = clamped
    }
  }

  function syncBusGains() {
    applyGain(masterBus, settings.muted.master ? 0 : settings.master)
    applyGain(musicBus, settings.muted.music ? 0 : settings.music)
    applyGain(sfxBus, settings.muted.sfx ? 0 : settings.sfx)
  }

  function safeResumeContext() {
    if (!ctx) return
    try {
      const result = ctx.resume()
      if (result && typeof result.catch === 'function') {
        result.catch(() => {
          if (!disposed && ctx && !isContextRunning(ctx) && !isEffectivelySuspended()) {
            setUnlockedState(false)
            sequencer.pause()
            attachUnlockListeners()
          }
        })
      }
    } catch {
      // Ignore resume errors when browser policy still blocks playback.
    }
  }

  function safeSuspendContext() {
    if (!ctx) return
    try {
      const result = ctx.suspend()
      if (result && typeof result.catch === 'function') {
        result.catch(() => {})
      }
    } catch {
      // Ignore suspend errors on closed or mock contexts.
    }
  }

  function playSilentUnlockBuffer(targetCtx: AudioContext) {
    try {
      if (
        typeof targetCtx.createBuffer !== 'function' ||
        typeof targetCtx.createBufferSource !== 'function' ||
        !targetCtx.destination
      ) {
        return
      }
      const buffer = targetCtx.createBuffer(1, 1, 22050)
      const src = targetCtx.createBufferSource()
      src.buffer = buffer
      src.connect(targetCtx.destination)
      src.start(0)
    } catch {
      // Ignore silent prime errors on restricted or partial contexts.
    }
  }

  const isContextRunning = (target: AudioContext | null): boolean => target?.state === 'running'

  function completeUnlock() {
    if (disposed || !ctx || !isContextRunning(ctx)) return
    if (!unlocked) {
      detachUnlockListeners()
      setUnlockedState(true)
    }
    syncPlaybackState()
  }

  function handleStateChange() {
    if (disposed || !ctx) return
    const state: string = ctx.state
    if (state === 'running') {
      completeUnlock()
      return
    }
    if (state === 'interrupted' || (state === 'suspended' && !isEffectivelySuspended())) {
      setUnlockedState(false)
      sequencer.pause()
      attachUnlockListeners()
    }
  }

  function syncPlaybackState() {
    if (disposed || !ctx) return
    syncBusGains()
    if (isEffectivelySuspended()) {
      sequencer.pause()
      if (isContextRunning(ctx)) safeSuspendContext()
      return
    }
    if (!unlocked) return
    if (!isContextRunning(ctx)) safeResumeContext()
    if (!desiredTrack) {
      sequencer.stop(true)
    } else if (sequencer.getTrack() !== desiredTrack) {
      sequencer.play(desiredTrack)
    } else if (!sequencer.isPlaying()) {
      sequencer.resume()
    }
  }

  function unlock(): boolean {
    if (disposed) return false
    if (!ctx) {
      if (!hasBrowserActivation(false)) {
        return false
      }
      try {
        const nextCtx = createCtx()
        const master = nextCtx.createGain()
        const music = nextCtx.createGain()
        const sfx = nextCtx.createGain()

        music.connect(master)
        sfx.connect(master)

        if (typeof nextCtx.createDynamicsCompressor === 'function') {
          const limiter = nextCtx.createDynamicsCompressor()
          limiter.threshold.value = -10
          limiter.knee.value = 12
          limiter.ratio.value = 6
          limiter.attack.value = 0.004
          limiter.release.value = 0.15
          master.connect(limiter)
          limiter.connect(nextCtx.destination)
        } else {
          master.connect(nextCtx.destination)
        }

        ctx = nextCtx
        masterBus = master
        musicBus = music
        sfxBus = sfx
        sequencer.attach(nextCtx, music)
        if (typeof nextCtx.addEventListener === 'function') {
          nextCtx.addEventListener('statechange', handleStateChange)
        }
        syncBusGains()
      } catch {
        return false
      }
    }

    if (unlocked && isContextRunning(ctx)) {
      syncPlaybackState()
      return true
    }

    if (isContextRunning(ctx)) {
      completeUnlock()
      return true
    }

    if (isEffectivelySuspended() || !hasBrowserActivation(false)) {
      return false
    }

    playSilentUnlockBuffer(ctx)

    try {
      const result = ctx.resume()
      if (isContextRunning(ctx)) {
        completeUnlock()
        return true
      }
      if (result && typeof result.then === 'function') {
        result
          .then(() => {
            if (!disposed && isContextRunning(ctx)) {
              completeUnlock()
            }
          })
          .catch(() => {})
      }
    } catch {
      // Ignore resume errors when browser policy still blocks playback.
    }

    return unlocked
  }

  function handleUnlockGesture(event: Event) {
    if (!isActivatingGesture(event)) return
    unlock()
  }

  function handleVisibilityChange() {
    if (disposed) return
    hidden = Boolean(doc?.hidden)
    syncPlaybackState()
  }

  function handlePageHide() {
    if (disposed) return
    hidden = true
    syncPlaybackState()
  }

  function handlePageShow() {
    if (disposed) return
    hidden = Boolean(doc?.hidden)
    syncPlaybackState()
  }

  const unlockEvents = ['pointerdown', 'mousedown', 'pointerup', 'touchend', 'click', 'keydown'] as const

  function attachUnlockListeners() {
    if (!attached || disposed || unlockListenersAttached || !win) return
    unlockListenersAttached = true
    for (const evt of unlockEvents) {
      win.addEventListener(evt, handleUnlockGesture, { capture: true, passive: true })
    }
  }

  function detachUnlockListeners() {
    if (!unlockListenersAttached || !win) return
    unlockListenersAttached = false
    for (const evt of unlockEvents) {
      win.removeEventListener(evt, handleUnlockGesture, { capture: true })
    }
  }

  function attachListeners() {
    if (attached || disposed) return
    attached = true
    attachUnlockListeners()
    if (win) {
      win.addEventListener('pagehide', handlePageHide)
      win.addEventListener('pageshow', handlePageShow)
    }
    if (doc) {
      doc.addEventListener('visibilitychange', handleVisibilityChange)
    }
  }

  function detachAllListeners() {
    if (!attached) return
    attached = false
    detachUnlockListeners()
    if (win) {
      win.removeEventListener('pagehide', handlePageHide)
      win.removeEventListener('pageshow', handlePageShow)
    }
    if (doc) {
      doc.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }

  if (autoAttach) {
    attachListeners()
  }

  function play(sfxId: SfxId, detail?: SfxDetail): boolean {
    if (disposed || !ctx || !sfxBus || !unlocked || isEffectivelySuspended()) return false
    if (computeEffectiveGain(settings, 'sfx') <= 0) return false

    const now = nowFn()
    const cooldown = SFX_COOLDOWN_MS[sfxId] ?? 0
    const prev = lastPlayedAt.get(sfxId)
    if (cooldown > 0 && prev !== undefined && now - prev < cooldown) {
      return false
    }

    while (recentBursts.length > 0 && now - recentBursts[0]! > GLOBAL_BURST_WINDOW_MS) {
      recentBursts.shift()
    }
    const isCritical =
      sfxId === 'battle.win' ||
      sfxId === 'battle.lose' ||
      sfxId === 'wave.start' ||
      sfxId === 'wave.boss' ||
      sfxId === 'enemy.leak' ||
      sfxId === 'tower.build' ||
      sfxId === 'tower.sell' ||
      sfxId === 'tower.rally' ||
      sfxId === 'ui.click' ||
      sfxId === 'ui.cancel' ||
      sfxId === 'ui.deny'
    if (!isCritical && recentBursts.length >= GLOBAL_BURST_LIMIT) {
      return false
    }

    lastPlayedAt.set(sfxId, now)
    recentBursts.push(now)

    try {
      playSynthesizedSfx(ctx, sfxBus, sfxId, detail, randomFn)
      return true
    } catch {
      return false
    }
  }

  function playMusic(trackId: MusicTrackId | null): void {
    if (disposed) return
    // Strictly idempotent: calling with the same target track never restarts it.
    if (desiredTrack === trackId) return
    desiredTrack = trackId
    if (!ctx || !unlocked) return
    if (trackId === null) {
      sequencer.stop(true)
      return
    }
    if (isEffectivelySuspended()) {
      sequencer.stop(false)
      return
    }
    sequencer.play(trackId)
  }

  function playSfx(event: BattleEvent): boolean {
    const mapped = eventToSfx(event)
    return mapped !== null && play(mapped.id, mapped.detail)
  }

  function setMusicScene(scene: MusicSceneId): void {
    playMusic(resolveSceneTrack(scene))
  }

  function setPaused(paused: boolean): void {
    if (disposed) return
    const next = Boolean(paused)
    if (manualPaused === next) return
    manualPaused = next
    syncPlaybackState()
  }

  function getSettings(): AudioSettings {
    return cloneSettings(settings)
  }

  function setVolume(channel: AudioChannel, value: number): void {
    if (disposed) return
    const next = clampVolume(value, settings[channel])
    if (settings[channel] === next) return
    settings = {
      ...cloneSettings(settings),
      [channel]: next,
    }
    saveAudioSettings(settings, storage)
    syncBusGains()
    notify()
  }

  function setMuted(channel: AudioChannel, muted: boolean): void {
    if (disposed) return
    const next = Boolean(muted)
    if (settings.muted[channel] === next) return
    const copy = cloneSettings(settings)
    copy.muted[channel] = next
    settings = copy
    saveAudioSettings(settings, storage)
    syncBusGains()
    notify()
  }

  function toggleMute(channel: AudioChannel = 'master'): boolean {
    const next = !settings.muted[channel]
    setMuted(channel, next)
    return next
  }

  function subscribe(listener: AudioStateListener): () => void {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }

  function subscribeUnlock(listener: AudioUnlockListener): () => void {
    unlockListeners.add(listener)
    return () => {
      unlockListeners.delete(listener)
    }
  }

  function dispose(): void {
    if (disposed) return
    disposed = true
    setUnlockedState(false)
    detachAllListeners()
    sequencer.dispose()
    listeners.clear()
    unlockListeners.clear()
    lastPlayedAt.clear()
    recentBursts.length = 0
    if (ctx) {
      if (typeof ctx.removeEventListener === 'function') {
        ctx.removeEventListener('statechange', handleStateChange)
      }
      try {
        const result = ctx.close()
        if (result && typeof result.catch === 'function') {
          result.catch(() => {})
        }
      } catch {
        // Ignore close errors.
      }
      ctx = null
    }
    masterBus = null
    musicBus = null
    sfxBus = null
  }

  return {
    play,
    playMusic,
    playSfx,
    setMusicScene,
    unlock,
    setPaused,
    getSettings,
    setVolume,
    setMuted,
    toggleMute,
    subscribe,
    subscribeUnlock,
    getActiveTrack: () => desiredTrack,
    getContextState: () => (ctx ? (ctx.state as AudioContextState | 'interrupted') : 'uninitialized'),
    getCurrentTime: () => (ctx ? ctx.currentTime : 0),
    isMusicPlaying: () => sequencer.isPlaying(),
    isUnlocked: () => unlocked,
    isPaused: () => manualPaused,
    dispose,
  }
}
