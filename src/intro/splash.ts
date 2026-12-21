import type { AudioSettings } from '../audio/types.ts'
import { renderTitleBackdrop } from './artwork.ts'
import { buildCrestSvg } from './title.ts'

export const SPLASH_FADE_MS = 260
export const SPLASH_CLICK_SWALLOW_MS = 450
export const SPLASH_ID_SWALLOW_MS = 4000
export const SPLASH_CLICK_COORD_RADIUS_PX = 24
export const SHORT_LANDSCAPE_MAX_HEIGHT = 460
export const SHORT_LANDSCAPE_CASTLE_SHIFT_PX = -12

export const SPLASH_NON_ACTIVATING_KEYS = new Set([
  'Escape',
  'Shift',
  'Control',
  'Alt',
  'Meta',
  'AltGraph',
  'CapsLock',
  'NumLock',
  'ScrollLock',
  'Tab',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Dead',
  'Unidentified',
  'Process',
])

export type SplashKeyEventLike = {
  readonly code?: string
  readonly key?: string
  readonly isTrusted?: boolean
  readonly repeat?: boolean
  readonly ctrlKey?: boolean
  readonly metaKey?: boolean
  readonly altKey?: boolean
}

export type SplashPointerEventLike = {
  readonly isTrusted?: boolean
}

export type SplashGesturePointerEventLike = {
  readonly pointerId?: number
  readonly clientX?: number
  readonly clientY?: number
}

export type SplashGestureMouseEventLike = {
  readonly clientX?: number
  readonly clientY?: number
  readonly detail?: number
}

export type SplashGestureClickEventLike = {
  readonly pointerId?: number
  readonly clientX?: number
  readonly clientY?: number
  readonly detail?: number
}

export type SplashGestureState = {
  readonly visible: boolean
  readonly exiting: boolean
  readonly targetIsMute: boolean
}

export type SplashGestureGuardOptions = {
  swallowTimeoutMs?: number
  idSwallowTimeoutMs?: number
  coordRadiusPx?: number
  maxEntries?: number
  now?: () => number
  setTimer?: (fn: () => void, ms: number) => number
  clearTimer?: (id: number) => void
}

export type SplashGestureGuard = {
  onPointerDown(event: SplashGesturePointerEventLike, state: SplashGestureState): void
  onPointerUp(event: SplashGesturePointerEventLike, state: SplashGestureState): boolean
  onPointerCancel(event: SplashGesturePointerEventLike): void
  shouldSwallowCompatMouse(event: SplashGestureMouseEventLike, phase: 'mousedown' | 'mouseup'): boolean
  shouldSwallowClick(event: SplashGestureClickEventLike): boolean
  getActivePointerCount(): number
  getPendingSwallowCount(): number
  dispose(): void
}

export type SplashKeyGuardState = {
  readonly visible: boolean
  readonly exiting: boolean
}

export type SplashKeyGuard = {
  onKeyDown(event: SplashKeyEventLike, state: SplashKeyGuardState): 'swallow' | 'pass'
  onKeyUp(event: SplashKeyEventLike, state: SplashKeyGuardState): 'swallow' | 'pass'
  clear(): void
  getQuarantinedCount(): number
}

function normalizePointerId(raw: unknown): number | null {
  return typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 ? raw : null
}

function normalizeKeyId(event: { readonly code?: string; readonly key?: string }): string | null {
  if (event.code && event.code !== 'Unidentified') return event.code
  if (event.key && event.key !== 'Unidentified') return event.key.toLowerCase()
  return null
}

/**
 * Window-capture keyboard quarantine for #intro-splash.
 * Any key held down while the splash is visible or exiting is quarantined until its keyup:
 * - While exiting or after splash hides, all repeat keydowns of quarantined keys are swallowed
 *   (preventing held Enter from cascading through skip -> title -> map -> briefing).
 * - On keyup while exiting or after hide, the key is released from quarantine and swallowed
 *   (preventing Space keyup from triggering native detail=0 button activation).
 * - On window blur or document.hidden, quarantine is cleared so keys can never get stuck.
 */
export function createSplashKeyGuard(): SplashKeyGuard {
  const quarantinedKeys = new Set<string>()

  return {
    onKeyDown(event, state) {
      if (event.isTrusted === false) return 'pass'
      const keyId = normalizeKeyId(event)

      if (state.exiting) {
        if (keyId !== null) quarantinedKeys.add(keyId)
        return 'swallow'
      }

      if (!state.visible) {
        if (keyId !== null && quarantinedKeys.has(keyId)) {
          return 'swallow'
        }
        return 'pass'
      }

      // Splash visible and not exiting: record key ownership so if splash exits before keyup
      // (via this key itself or mixed input), subsequent repeats & release are voided.
      if (keyId !== null) quarantinedKeys.add(keyId)
      return 'pass'
    },

    onKeyUp(event, state) {
      if (event.isTrusted === false) return 'pass'
      const keyId = normalizeKeyId(event)
      if (keyId === null || !quarantinedKeys.has(keyId)) return 'pass'
      quarantinedKeys.delete(keyId)
      // While splash is still active (not exiting), allow normal button Space activation on #splash-mute.
      if (state.visible && !state.exiting) return 'pass'
      return 'swallow'
    },

    clear() {
      quarantinedKeys.clear()
    },

    getQuarantinedCount: () => quarantinedKeys.size,
  }
}

type CompatMouseEntry = {
  pointerId: number | null
  x: number
  y: number
  expiresAt: number
  mouseDownConsumed: boolean
  mouseUpConsumed: boolean
}

/**
 * Document-capture gesture ownership state machine for #intro-splash.
 * - Preserves pointer ownership across beginExit()/finishExit().
 * - On pointerup during exiting/after-hide (or mute drag-out), arms both a reliable pointerId
 *   click swallow and a bounded compat mouse window that intercepts mousedown -> mouseup -> click
 *   BEFORE the browser's default mousedown focus transfer can steal focus to #intro-skip or #title-replay.
 * - On a fresh post-hide pointerdown, clears only matching pointerId / nearby fallback entries so
 *   recycled IDs and fresh taps pass through immediately without disturbing unrelated held fingers.
 */
export function createSplashGestureGuard(options: SplashGestureGuardOptions = {}): SplashGestureGuard {
  const swallowTimeoutMs = options.swallowTimeoutMs ?? SPLASH_CLICK_SWALLOW_MS
  const idSwallowTimeoutMs = options.idSwallowTimeoutMs ?? SPLASH_ID_SWALLOW_MS
  const coordRadiusPx = options.coordRadiusPx ?? SPLASH_CLICK_COORD_RADIUS_PX
  const maxEntries = options.maxEntries ?? 16
  const nowFn = options.now ?? (() => Date.now())
  const setTimer = options.setTimer ?? ((fn, ms) => Number(setTimeout(fn, ms)))
  const clearTimer = options.clearTimer ?? ((id) => clearTimeout(id))

  const activeSplashPointers = new Map<number, { startedOnMute: boolean }>()
  const swallowClickPointers = new Map<number, number>()
  const compatEntries: CompatMouseEntry[] = []
  let pruneTimerId: number | null = null

  function clearPruneTimer() {
    if (pruneTimerId !== null) {
      clearTimer(pruneTimerId)
      pruneTimerId = null
    }
  }

  function removeCompatForPointer(pid: number) {
    for (let i = compatEntries.length - 1; i >= 0; i--) {
      if (compatEntries[i]!.pointerId === pid) {
        compatEntries.splice(i, 1)
      }
    }
  }

  function removeCompatNear(x: number, y: number) {
    for (let i = compatEntries.length - 1; i >= 0; i--) {
      const entry = compatEntries[i]!
      if (Math.hypot(x - entry.x, y - entry.y) <= coordRadiusPx) {
        compatEntries.splice(i, 1)
      }
    }
  }

  function trimCaps() {
    while (swallowClickPointers.size > maxEntries) {
      const oldest = swallowClickPointers.keys().next().value
      if (oldest === undefined) break
      swallowClickPointers.delete(oldest)
    }
    if (compatEntries.length > maxEntries) {
      compatEntries.splice(0, compatEntries.length - maxEntries)
    }
  }

  function pruneExpired(now: number) {
    for (const [pid, expiresAt] of swallowClickPointers) {
      if (expiresAt <= now) swallowClickPointers.delete(pid)
    }
    for (let i = compatEntries.length - 1; i >= 0; i--) {
      if (compatEntries[i]!.expiresAt <= now) compatEntries.splice(i, 1)
    }
  }

  function syncPruneTimer() {
    clearPruneTimer()
    if (swallowClickPointers.size === 0 && compatEntries.length === 0) return
    const now = nowFn()
    let nextExpiry = Number.POSITIVE_INFINITY
    for (const expiresAt of swallowClickPointers.values()) {
      if (expiresAt < nextExpiry) nextExpiry = expiresAt
    }
    for (const entry of compatEntries) {
      if (entry.expiresAt < nextExpiry) nextExpiry = entry.expiresAt
    }
    const waitMs = Math.max(1, Math.ceil(nextExpiry - now))
    pruneTimerId = setTimer(() => {
      pruneTimerId = null
      pruneExpired(nowFn())
      syncPruneTimer()
    }, waitMs)
  }

  return {
    onPointerDown(event, state) {
      const now = nowFn()
      pruneExpired(now)
      const pid = normalizePointerId(event.pointerId)

      if (!state.visible && !state.exiting) {
        // Fresh post-hide gesture: clear only matching pointerId and nearby stale compat entries
        // so recycled IDs / fresh taps pass through immediately without disturbing another finger.
        if (pid !== null) {
          activeSplashPointers.delete(pid)
          swallowClickPointers.delete(pid)
          removeCompatForPointer(pid)
        }
        if (typeof event.clientX === 'number' && typeof event.clientY === 'number') {
          removeCompatNear(event.clientX, event.clientY)
        }
        syncPruneTimer()
        return
      }

      if (pid !== null) {
        swallowClickPointers.delete(pid)
        removeCompatForPointer(pid)
        activeSplashPointers.set(pid, { startedOnMute: state.targetIsMute })
      }
      if (!state.exiting && typeof event.clientX === 'number' && typeof event.clientY === 'number') {
        removeCompatNear(event.clientX, event.clientY)
      }
      syncPruneTimer()
    },

    onPointerUp(event, state) {
      const now = nowFn()
      pruneExpired(now)
      const pid = normalizePointerId(event.pointerId)
      if (pid === null) return false

      const info = activeSplashPointers.get(pid)
      if (!info) return false
      activeSplashPointers.delete(pid)

      const shouldSwallow =
        state.exiting || !state.visible || (info.startedOnMute && !state.targetIsMute)
      if (!shouldSwallow) {
        syncPruneTimer()
        return false
      }

      swallowClickPointers.set(pid, now + idSwallowTimeoutMs)
      removeCompatForPointer(pid)
      if (typeof event.clientX === 'number' && typeof event.clientY === 'number') {
        compatEntries.push({
          pointerId: pid,
          x: event.clientX,
          y: event.clientY,
          expiresAt: now + swallowTimeoutMs,
          mouseDownConsumed: false,
          mouseUpConsumed: false,
        })
      }
      trimCaps()
      syncPruneTimer()
      return true
    },

    onPointerCancel(event) {
      const now = nowFn()
      pruneExpired(now)
      const pid = normalizePointerId(event.pointerId)
      if (pid !== null) {
        activeSplashPointers.delete(pid)
        swallowClickPointers.delete(pid)
        removeCompatForPointer(pid)
      }
      syncPruneTimer()
    },

    shouldSwallowCompatMouse(event, phase) {
      const now = nowFn()
      pruneExpired(now)
      if (typeof event.clientX !== 'number' || typeof event.clientY !== 'number') {
        syncPruneTimer()
        return false
      }
      for (const entry of compatEntries) {
        const alreadyConsumed = phase === 'mousedown' ? entry.mouseDownConsumed : entry.mouseUpConsumed
        if (alreadyConsumed) continue
        if (Math.hypot(event.clientX - entry.x, event.clientY - entry.y) <= coordRadiusPx) {
          if (phase === 'mousedown') entry.mouseDownConsumed = true
          else entry.mouseUpConsumed = true
          syncPruneTimer()
          return true
        }
      }
      syncPruneTimer()
      return false
    },

    shouldSwallowClick(event) {
      const now = nowFn()
      pruneExpired(now)
      const pid = normalizePointerId(event.pointerId)

      if (pid !== null) {
        const matched = swallowClickPointers.delete(pid) || activeSplashPointers.has(pid)
        if (matched) {
          removeCompatForPointer(pid)
          syncPruneTimer()
          return true
        }
        syncPruneTimer()
        return false
      }

      // Compatibility fallback for browsers emitting MouseEvent click without valid pointerId.
      // Never match keyboard-synthesized clicks (detail === 0).
      const detail = event.detail ?? 0
      if (detail > 0 && typeof event.clientX === 'number' && typeof event.clientY === 'number') {
        for (let i = 0; i < compatEntries.length; i++) {
          const entry = compatEntries[i]!
          if (Math.hypot(event.clientX - entry.x, event.clientY - entry.y) <= coordRadiusPx) {
            compatEntries.splice(i, 1)
            if (entry.pointerId !== null) swallowClickPointers.delete(entry.pointerId)
            syncPruneTimer()
            return true
          }
        }
      }
      syncPruneTimer()
      return false
    },

    getActivePointerCount: () => activeSplashPointers.size,
    getPendingSwallowCount: () => swallowClickPointers.size + compatEntries.length,
    dispose() {
      clearPruneTimer()
      activeSplashPointers.clear()
      swallowClickPointers.clear()
      compatEntries.length = 0
    },
  }
}

export function isShortLandscapeViewport(width: number, height: number): boolean {
  return width > height && height > 0 && height <= SHORT_LANDSCAPE_MAX_HEIGHT
}

export function isSplashActivatingKey(event: SplashKeyEventLike): boolean {
  if (event.isTrusted === false) return false
  if (event.repeat) return false
  if (event.ctrlKey || event.metaKey || event.altKey) return false
  if (!event.key || SPLASH_NON_ACTIVATING_KEYS.has(event.key)) return false
  if (event.key.toLowerCase() === 'm') return false
  return true
}

export type SplashEmbarkSource = 'pointer' | 'keys' | 'gamepad'

export type SplashControllerOptions = {
  fadeDurationMs?: number
  setTimer?: (fn: () => void, ms: number) => number
  clearTimer?: (id: number) => void
  onShow?: () => void
  onEmbark: (source: SplashEmbarkSource) => void
  onExitStart?: () => void
  onExitComplete?: () => void
}

export type SplashController = {
  show(): void
  embark(source?: SplashEmbarkSource): boolean
  leave(): void
  hideImmediate(): void
  handleKeyDown(event: SplashKeyEventLike, targetIsMuteButton?: boolean): boolean
  handleSurfaceClick(event: SplashPointerEventLike, targetIsMuteButton?: boolean): boolean
  isVisible(): boolean
  isExiting(): boolean
  dispose(): void
}

export function createSplashController(options: SplashControllerOptions): SplashController {
  const fadeMs = options.fadeDurationMs ?? SPLASH_FADE_MS
  const setTimer = options.setTimer ?? ((fn, ms) => Number(setTimeout(fn, ms)))
  const clearTimer = options.clearTimer ?? ((id) => clearTimeout(id))

  let visible = false
  let exiting = false
  let fadeTimerId: number | null = null

  function clearPendingTimer() {
    if (fadeTimerId !== null) {
      clearTimer(fadeTimerId)
      fadeTimerId = null
    }
  }

  function finishExit() {
    clearPendingTimer()
    visible = false
    exiting = false
    options.onExitComplete?.()
  }

  return {
    show() {
      clearPendingTimer()
      visible = true
      exiting = false
      options.onShow?.()
    },
    embark(source: SplashEmbarkSource = 'pointer') {
      if (!visible || exiting) return false
      exiting = true
      options.onExitStart?.()
      options.onEmbark(source)
      if (fadeMs <= 0) {
        finishExit()
      } else {
        clearPendingTimer()
        fadeTimerId = setTimer(finishExit, fadeMs)
      }
      return true
    },
    leave() {
      if (!visible || exiting) return
      finishExit()
    },
    hideImmediate() {
      if (!visible && !exiting) return
      finishExit()
    },
    handleKeyDown(event, targetIsMuteButton = false) {
      if (!visible || exiting) return false
      if (targetIsMuteButton && (event.key === 'Enter' || event.key === ' ')) return false
      if (!isSplashActivatingKey(event)) return false
      return this.embark('keys')
    },
    handleSurfaceClick(event, targetIsMuteButton = false) {
      if (!visible || exiting) return false
      if (event.isTrusted === false) return false
      if (targetIsMuteButton) return false
      return this.embark('pointer')
    },
    isVisible: () => visible,
    isExiting: () => exiting,
    dispose() {
      clearPendingTimer()
      visible = false
      exiting = false
    },
  }
}

const ICON_SPEAKER_ON =
  '<svg viewBox="0 0 32 32" aria-hidden="true">' +
  '<path d="M5 12H11L19 6V26L11 20H5Z" fill="#ffda78"/>' +
  '<path d="M22.5 11.5C24.8 13.8 24.8 18.2 22.5 20.5" fill="none" stroke="#ffda78" stroke-width="2.6"/>' +
  '<path d="M25.5 8.5C29.2 12.2 29.2 19.8 25.5 23.5" fill="none" stroke="#e5a93b" stroke-width="2.4"/>' +
  '</svg>'

const ICON_SPEAKER_MUTED =
  '<svg viewBox="0 0 32 32" aria-hidden="true">' +
  '<path d="M5 12H11L19 6V26L11 20H5Z" fill="#b79b80"/>' +
  '<path d="M22 11L29 21M29 11L22 21" fill="none" stroke="#ff6c5c" stroke-width="3"/>' +
  '</svg>'

const PROMPT_SPEAKER_SVG =
  '<svg class="splash-prompt-icon" viewBox="0 0 24 24" aria-hidden="true">' +
  '<path d="M3.5 9.2H8L14 4.5V19.5L8 14.8H3.5Z" fill="#ffda78" stroke="#1e1714" stroke-width="1.8" stroke-linejoin="round"/>' +
  '<path d="M17 8.8C18.8 10.6 18.8 13.4 17 15.2" fill="none" stroke="#ffe787" stroke-width="2" stroke-linecap="round"/>' +
  '<path d="M19.7 6.3C22.5 9.1 22.5 14.9 19.7 17.7" fill="none" stroke="#e5a93b" stroke-width="1.8" stroke-linecap="round"/>' +
  '</svg>'

export type IntroSplashOptions = {
  container: HTMLElement
  reducedMotion?: () => boolean
  getAudioSettings: () => AudioSettings
  subscribeAudio: (listener: (settings: AudioSettings) => void) => () => void
  onToggleMute: () => void
  onEmbark: (source: SplashEmbarkSource) => void
  onExitStart?: () => void
  onExitComplete?: () => void
  onFocusChange?: () => void
  fadeDurationMs?: number
}

export type IntroSplashHandle = {
  root: HTMLDivElement
  muteButton: HTMLButtonElement
  promptElement: HTMLDivElement
  show(): void
  embark(source?: SplashEmbarkSource): boolean
  leave(): void
  hide(): void
  resize(): void
  isVisible(): boolean
  isExiting(): boolean
  destroy(): void
}

export function mountIntroSplash(options: IntroSplashOptions): IntroSplashHandle {
  const root = document.createElement('section') as unknown as HTMLDivElement
  root.id = 'intro-splash'
  root.setAttribute('aria-label', '余烬堡垒启程封面')
  root.hidden = true

  // Dynamic <canvas id="splash-canvas"> is ONLY attached inside #intro-splash while active.
  // Never a direct child of <main>, preserving `main > canvas` strictly for the battle canvas.
  const canvas = document.createElement('canvas')
  canvas.id = 'splash-canvas'
  canvas.setAttribute('aria-hidden', 'true')

  const muteButton = document.createElement('button')
  muteButton.id = 'splash-mute'
  muteButton.type = 'button'
  muteButton.setAttribute('aria-label', '切换静音')
  muteButton.setAttribute('aria-pressed', 'false')

  const inner = document.createElement('div')
  inner.className = 'splash-content'

  const brand = document.createElement('div')
  brand.className = 'splash-brand'

  const crestWrap = document.createElement('div')
  crestWrap.className = 'splash-crest'
  crestWrap.innerHTML = buildCrestSvg('eb-splash', 'splash-crest-svg')

  const heading = document.createElement('h1')
  heading.className = 'splash-heading'
  heading.textContent = '余烬堡垒'

  const sub = document.createElement('div')
  sub.className = 'splash-sub'
  sub.textContent = 'EMBER BASTION'

  const tagline = document.createElement('p')
  tagline.className = 'splash-tagline'
  tagline.textContent = '初火未熄 · 守护奥瑞利亚最后的防线'

  brand.append(crestWrap, heading, sub, tagline)

  const promptElement = document.createElement('div')
  promptElement.id = 'splash-prompt'
  promptElement.className = 'splash-prompt'
  promptElement.tabIndex = 0
  promptElement.setAttribute('role', 'button')
  promptElement.innerHTML =
    PROMPT_SPEAKER_SVG + '<span class="splash-prompt-text">轻触屏幕或按任意键启程</span>'

  inner.append(brand, promptElement)
  root.append(muteButton, inner)
  options.container.append(root)

  const ctx = canvas.getContext('2d', { alpha: false })
  let frameId = 0
  let animTime = 0
  let lastNow: number | null = null
  let pixelW = 1
  let pixelH = 1
  let cssW = 1280
  let cssH = 720
  let currentDpr = 1

  const isReduced = () => options.reducedMotion?.() ?? false

  function syncMuteUi(settings: AudioSettings) {
    const masterMuted = settings.muted.master
    const zeroVolume = !masterMuted && settings.master <= 0
    muteButton.dataset.muted = String(masterMuted)
    if (zeroVolume) muteButton.dataset.zeroVolume = 'true'
    else delete muteButton.dataset.zeroVolume
    muteButton.setAttribute('aria-pressed', String(masterMuted))
    muteButton.setAttribute(
      'aria-label',
      masterMuted ? '取消静音' : zeroVolume ? '静音（总音量为 0%）' : '静音',
    )
    muteButton.innerHTML = masterMuted ? ICON_SPEAKER_MUTED : ICON_SPEAKER_ON
  }

  function paint() {
    if (!ctx || pixelW < 1 || pixelH < 1) return
    const shiftDeviceY = isShortLandscapeViewport(cssW, cssH)
      ? SHORT_LANDSCAPE_CASTLE_SHIFT_PX * currentDpr
      : 0
    renderTitleBackdrop(ctx, pixelW, pixelH, animTime, isReduced(), {
      castleOffsetDeviceY: shiftDeviceY,
    })
  }

  function stopLoop() {
    cancelAnimationFrame(frameId)
    frameId = 0
    lastNow = null
  }

  function detachCanvas() {
    if (canvas.parentElement === root) {
      canvas.remove()
    }
  }

  function resize() {
    if (!controller.isVisible()) return
    const rect = root.getBoundingClientRect()
    cssW = Math.max(1, rect.width || window.innerWidth || 1280)
    cssH = Math.max(1, rect.height || window.innerHeight || 720)
    currentDpr = Math.min(window.devicePixelRatio || 1, 2)
    const nextW = Math.max(1, Math.round(cssW * currentDpr))
    const nextH = Math.max(1, Math.round(cssH * currentDpr))
    if (nextW !== pixelW || nextH !== pixelH || canvas.width !== nextW || canvas.height !== nextH) {
      pixelW = canvas.width = nextW
      pixelH = canvas.height = nextH
    }
    paint()
  }

  function tick(now: number) {
    frameId = 0
    if (!controller.isVisible() || controller.isExiting() || document.hidden) return
    if (lastNow === null) {
      lastNow = now
    } else {
      animTime += Math.max(0, Math.min(0.1, (now - lastNow) / 1000))
      lastNow = now
    }
    paint()
    if (controller.isVisible() && !controller.isExiting() && !document.hidden && !isReduced()) {
      frameId = requestAnimationFrame(tick)
    }
  }

  function syncLoop() {
    if (!controller.isVisible() || controller.isExiting() || document.hidden) {
      stopLoop()
      return
    }
    paint()
    if (!isReduced() && !frameId) {
      lastNow = null
      frameId = requestAnimationFrame(tick)
    }
  }

  const gestureGuard = createSplashGestureGuard()
  const keyGuard = createSplashKeyGuard()

  const controller = createSplashController({
    ...(options.fadeDurationMs !== undefined ? { fadeDurationMs: options.fadeDurationMs } : {}),
    onShow() {
      delete root.dataset.exiting
      root.classList.remove('is-exiting')
      muteButton.disabled = false
      root.hidden = false
      if (canvas.parentElement !== root) {
        root.prepend(canvas)
      }
      syncMuteUi(options.getAudioSettings())
      resize()
      syncLoop()
    },
    onExitStart() {
      stopLoop()
      // Keep gestureGuard activeSplashPointers intact so held fingers lifting after hide stay owned!
      root.dataset.exiting = 'true'
      root.classList.add('is-exiting')
      muteButton.disabled = true
      if (document.activeElement instanceof HTMLElement && root.contains(document.activeElement)) {
        document.activeElement.blur()
      }
      options.onExitStart?.()
    },
    onEmbark(source) {
      options.onEmbark(source)
    },
    onExitComplete() {
      stopLoop()
      // Keep gestureGuard activeSplashPointers / swallow entries intact across hide!
      delete root.dataset.exiting
      root.classList.remove('is-exiting')
      muteButton.disabled = false
      root.hidden = true
      detachCanvas()
      options.onExitComplete?.()
    },
  })

  const getGestureState = (target: EventTarget | null): SplashGestureState => ({
    visible: controller.isVisible(),
    exiting: controller.isExiting(),
    targetIsMute: target instanceof Node && muteButton.contains(target),
  })

  const onDocumentPointerDown = (e: PointerEvent) => {
    gestureGuard.onPointerDown(e, getGestureState(e.target))
  }

  const onDocumentPointerUp = (e: PointerEvent) => {
    gestureGuard.onPointerUp(e, getGestureState(e.target))
  }

  const onDocumentPointerCancel = (e: PointerEvent) => {
    gestureGuard.onPointerCancel(e)
  }

  const onDocumentMouseDownCapture = (e: MouseEvent) => {
    if (gestureGuard.shouldSwallowCompatMouse(e, 'mousedown')) {
      e.preventDefault()
      e.stopImmediatePropagation()
    }
  }

  const onDocumentMouseUpCapture = (e: MouseEvent) => {
    if (gestureGuard.shouldSwallowCompatMouse(e, 'mouseup')) {
      e.preventDefault()
      e.stopImmediatePropagation()
    }
  }

  const onDocumentClickCapture = (e: MouseEvent) => {
    if (gestureGuard.shouldSwallowClick(e as MouseEvent & { pointerId?: number })) {
      e.preventDefault()
      e.stopImmediatePropagation()
    }
  }

  const onMuteClick = (e: MouseEvent) => {
    e.stopPropagation()
    if (!controller.isVisible() || controller.isExiting()) return
    options.onToggleMute()
  }

  const onMuteKeyDown = (e: KeyboardEvent) => {
    if (e.repeat && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault()
      e.stopPropagation()
    }
  }

  const onSurfaceClick = (e: MouseEvent) => {
    if (controller.isExiting()) {
      e.preventDefault()
      e.stopPropagation()
      return
    }
    const hitMute = e.target instanceof Node && muteButton.contains(e.target)
    controller.handleSurfaceClick(e, hitMute)
  }

  const onWindowKeyDown = (e: KeyboardEvent) => {
    if (!e.isTrusted) return
    const keyState: SplashKeyGuardState = {
      visible: controller.isVisible(),
      exiting: controller.isExiting(),
    }
    if (keyGuard.onKeyDown(e, keyState) === 'swallow') {
      e.preventDefault()
      e.stopImmediatePropagation()
      return
    }
    if (!keyState.visible || keyState.exiting) return
    const targetIsMute = e.target instanceof Node && muteButton.contains(e.target)
    if (targetIsMute && e.repeat && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault()
      e.stopPropagation()
      return
    }
    if (controller.handleKeyDown(e, targetIsMute)) {
      e.preventDefault()
      e.stopPropagation()
    }
  }

  const onWindowKeyUp = (e: KeyboardEvent) => {
    if (!e.isTrusted) return
    const keyState: SplashKeyGuardState = {
      visible: controller.isVisible(),
      exiting: controller.isExiting(),
    }
    if (keyGuard.onKeyUp(e, keyState) === 'swallow') {
      e.preventDefault()
      e.stopImmediatePropagation()
    }
  }

  const onWindowBlur = () => {
    keyGuard.clear()
  }

  const onFocusShift = () => {
    if (!controller.isVisible() || controller.isExiting()) return
    options.onFocusChange?.()
  }

  const onVisibilityChange = () => {
    if (document.hidden) keyGuard.clear()
    if (!controller.isVisible()) return
    syncLoop()
  }

  muteButton.addEventListener('click', onMuteClick)
  muteButton.addEventListener('keydown', onMuteKeyDown)
  root.addEventListener('click', onSurfaceClick)
  root.addEventListener('focusin', onFocusShift)
  root.addEventListener('focusout', onFocusShift)
  document.addEventListener('pointerdown', onDocumentPointerDown, true)
  document.addEventListener('pointerup', onDocumentPointerUp, true)
  document.addEventListener('pointercancel', onDocumentPointerCancel, true)
  document.addEventListener('mousedown', onDocumentMouseDownCapture, true)
  document.addEventListener('mouseup', onDocumentMouseUpCapture, true)
  document.addEventListener('click', onDocumentClickCapture, true)
  window.addEventListener('keydown', onWindowKeyDown, true)
  window.addEventListener('keyup', onWindowKeyUp, true)
  window.addEventListener('blur', onWindowBlur)
  document.addEventListener('visibilitychange', onVisibilityChange)

  const unsubscribeAudio = options.subscribeAudio(syncMuteUi)
  syncMuteUi(options.getAudioSettings())

  return {
    root,
    muteButton,
    promptElement,
    show: () => controller.show(),
    embark: (source) => controller.embark(source),
    leave: () => controller.leave(),
    hide: () => controller.hideImmediate(),
    resize,
    isVisible: () => controller.isVisible(),
    isExiting: () => controller.isExiting(),
    destroy() {
      controller.dispose()
      stopLoop()
      gestureGuard.dispose()
      keyGuard.clear()
      unsubscribeAudio()
      muteButton.removeEventListener('click', onMuteClick)
      muteButton.removeEventListener('keydown', onMuteKeyDown)
      root.removeEventListener('click', onSurfaceClick)
      root.removeEventListener('focusin', onFocusShift)
      root.removeEventListener('focusout', onFocusShift)
      document.removeEventListener('pointerdown', onDocumentPointerDown, true)
      document.removeEventListener('pointerup', onDocumentPointerUp, true)
      document.removeEventListener('pointercancel', onDocumentPointerCancel, true)
      document.removeEventListener('mousedown', onDocumentMouseDownCapture, true)
      document.removeEventListener('mouseup', onDocumentMouseUpCapture, true)
      document.removeEventListener('click', onDocumentClickCapture, true)
      window.removeEventListener('keydown', onWindowKeyDown, true)
      window.removeEventListener('keyup', onWindowKeyUp, true)
      window.removeEventListener('blur', onWindowBlur)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      detachCanvas()
      root.remove()
    },
  }
}
