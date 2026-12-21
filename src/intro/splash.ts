import type { AudioSettings } from '../audio/types.ts'
import { renderTitleBackdrop } from './artwork.ts'
import { buildCrestSvg } from './title.ts'

export const SPLASH_FADE_MS = 260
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

  const mutePointerIds = new Set<number>()
  let suppressNextSurfaceClick = false
  let clearSuppressTimer: ReturnType<typeof setTimeout> | null = null

  function clearMutePressSuppression() {
    mutePointerIds.clear()
    suppressNextSurfaceClick = false
    if (clearSuppressTimer !== null) {
      clearTimeout(clearSuppressTimer)
      clearSuppressTimer = null
    }
  }

  const controller = createSplashController({
    ...(options.fadeDurationMs !== undefined ? { fadeDurationMs: options.fadeDurationMs } : {}),
    onShow() {
      clearMutePressSuppression()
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
      clearMutePressSuppression()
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
      clearMutePressSuppression()
      delete root.dataset.exiting
      root.classList.remove('is-exiting')
      muteButton.disabled = false
      root.hidden = true
      detachCanvas()
      options.onExitComplete?.()
    },
  })

  const onMutePointerDown = (e: PointerEvent) => {
    if (!controller.isVisible() || controller.isExiting()) return
    mutePointerIds.add(e.pointerId)
    suppressNextSurfaceClick = true
    if (clearSuppressTimer !== null) {
      clearTimeout(clearSuppressTimer)
      clearSuppressTimer = null
    }
  }

  const onSurfacePointerDown = (e: PointerEvent) => {
    if (!controller.isVisible() || controller.isExiting()) return
    const targetIsMute = e.target instanceof Node && muteButton.contains(e.target)
    if (!targetIsMute && mutePointerIds.size === 0) {
      suppressNextSurfaceClick = false
    }
  }

  const onWindowPointerEnd = (e: PointerEvent) => {
    if (!mutePointerIds.delete(e.pointerId)) return
    if (mutePointerIds.size === 0 && suppressNextSurfaceClick) {
      if (clearSuppressTimer !== null) clearTimeout(clearSuppressTimer)
      clearSuppressTimer = setTimeout(() => {
        clearSuppressTimer = null
        if (mutePointerIds.size === 0) suppressNextSurfaceClick = false
      }, 0)
    }
  }

  const onMuteClick = (e: MouseEvent) => {
    e.stopPropagation()
    clearMutePressSuppression()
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
    if (suppressNextSurfaceClick) {
      clearMutePressSuppression()
      e.preventDefault()
      e.stopPropagation()
      return
    }
    const hitMute = e.target instanceof Node && muteButton.contains(e.target)
    controller.handleSurfaceClick(e, hitMute)
  }

  const onWindowKeyDown = (e: KeyboardEvent) => {
    if (!controller.isVisible()) return
    if (controller.isExiting()) {
      e.preventDefault()
      e.stopPropagation()
      return
    }
    if (!e.isTrusted) return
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

  const onFocusShift = () => {
    if (!controller.isVisible() || controller.isExiting()) return
    options.onFocusChange?.()
  }

  const onVisibilityChange = () => {
    if (!controller.isVisible()) return
    syncLoop()
  }

  muteButton.addEventListener('pointerdown', onMutePointerDown)
  muteButton.addEventListener('click', onMuteClick)
  muteButton.addEventListener('keydown', onMuteKeyDown)
  root.addEventListener('pointerdown', onSurfacePointerDown)
  root.addEventListener('click', onSurfaceClick)
  root.addEventListener('focusin', onFocusShift)
  root.addEventListener('focusout', onFocusShift)
  window.addEventListener('pointerup', onWindowPointerEnd, true)
  window.addEventListener('pointercancel', onWindowPointerEnd, true)
  window.addEventListener('keydown', onWindowKeyDown, true)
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
      clearMutePressSuppression()
      unsubscribeAudio()
      muteButton.removeEventListener('pointerdown', onMutePointerDown)
      muteButton.removeEventListener('click', onMuteClick)
      muteButton.removeEventListener('keydown', onMuteKeyDown)
      root.removeEventListener('pointerdown', onSurfacePointerDown)
      root.removeEventListener('click', onSurfaceClick)
      root.removeEventListener('focusin', onFocusShift)
      root.removeEventListener('focusout', onFocusShift)
      window.removeEventListener('pointerup', onWindowPointerEnd, true)
      window.removeEventListener('pointercancel', onWindowPointerEnd, true)
      window.removeEventListener('keydown', onWindowKeyDown, true)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      detachCanvas()
      root.remove()
    },
  }
}
