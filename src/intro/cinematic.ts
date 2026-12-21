import { renderIntroFrame } from './artwork.ts'
import {
  createIntroTimeline,
  INTRO_ACTS,
  INTRO_DURATION,
  type IntroBeat,
  type IntroStorageLike,
} from './storyboard.ts'

export type IntroCinematicOptions = {
  container: HTMLElement
  storage?: IntroStorageLike | null
  reducedMotion?: () => boolean
  canSkip?: () => boolean
  onFinish: (reason: 'completed' | 'skipped') => void
  onSkipClick?: () => void
}

export type IntroCinematicHandle = {
  root: HTMLDivElement
  skipButton: HTMLButtonElement
  start(): void
  skip(): boolean
  hide(): void
  resize(): void
  isActive(): boolean
  getTime(): number
  getBeat(): IntroBeat
  destroy(): void
}

export function mountIntroCinematic(options: IntroCinematicOptions): IntroCinematicHandle {
  const root = document.createElement('div')
  root.id = 'intro-overlay'
  root.setAttribute('aria-label', '余烬堡垒开场动画')
  root.hidden = true

  // Dynamic <canvas id="intro-canvas"> is ONLY attached inside #intro-overlay while intro is active.
  // Never a direct child of <main>, keeping `main > canvas` strictly pointing at the battle canvas.
  const canvas = document.createElement('canvas')
  canvas.id = 'intro-canvas'
  canvas.setAttribute('aria-hidden', 'true')

  const topBar = document.createElement('div')
  topBar.className = 'intro-top-bar'

  const actBadge = document.createElement('span')
  actBadge.id = 'intro-act-badge'
  actBadge.className = 'intro-act-badge'

  const skipButton = document.createElement('button')
  skipButton.id = 'intro-skip'
  skipButton.type = 'button'
  skipButton.className = 'panel'
  skipButton.textContent = '跳过 ››'
  skipButton.setAttribute('aria-label', '跳过开场动画')

  topBar.append(actBadge, skipButton)

  const bottomChrome = document.createElement('div')
  bottomChrome.className = 'intro-bottom-chrome'

  const subtitleEl = document.createElement('p')
  subtitleEl.id = 'intro-subtitle'
  subtitleEl.className = 'intro-subtitle'
  subtitleEl.setAttribute('aria-live', 'polite')

  const progressTrack = document.createElement('div')
  progressTrack.id = 'intro-progress'
  progressTrack.className = 'intro-progress'
  progressTrack.setAttribute('role', 'progressbar')
  progressTrack.setAttribute('aria-valuemin', '0')
  progressTrack.setAttribute('aria-valuemax', String(INTRO_DURATION))
  progressTrack.setAttribute('aria-label', '开场动画进度')

  const progressFill = document.createElement('div')
  progressFill.className = 'intro-progress-fill'
  progressTrack.append(progressFill)

  for (let i = 1; i < INTRO_ACTS.length; i++) {
    const tick = document.createElement('span')
    tick.className = 'intro-progress-tick'
    tick.style.left = (INTRO_ACTS[i]!.start / INTRO_DURATION) * 100 + '%'
    progressTrack.append(tick)
  }

  bottomChrome.append(subtitleEl, progressTrack)
  root.append(topBar, bottomChrome)
  options.container.append(root)

  const ctx = canvas.getContext('2d', { alpha: false })
  let active = false
  let frameId = 0
  let lastNow: number | null = null
  let pixelW = 1
  let pixelH = 1

  const isReduced = () => options.reducedMotion?.() ?? false

  function updateDom(beat: IntroBeat) {
    const badgeText = `第 ${beat.actIndex + 1} 幕 · ${beat.act.title}`
    if (actBadge.textContent !== badgeText) actBadge.textContent = badgeText
    if (subtitleEl.textContent !== beat.act.subtitle) {
      subtitleEl.textContent = beat.act.subtitle
      subtitleEl.hidden = !beat.act.subtitle
    }
    const pct = Math.round(beat.totalProgress * 1000) / 10
    progressFill.style.width = pct + '%'
    progressTrack.setAttribute('aria-valuenow', beat.time.toFixed(1))
    root.dataset.act = beat.act.id
  }

  function paint(beat: IntroBeat) {
    updateDom(beat)
    if (!ctx || pixelW < 1 || pixelH < 1) return
    renderIntroFrame(ctx, pixelW, pixelH, beat, isReduced())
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

  const timeline = createIntroTimeline({
    ...(options.storage !== undefined ? { storage: options.storage } : {}),
    onUpdate: paint,
    onFinish(reason) {
      active = false
      stopLoop()
      root.hidden = true
      detachCanvas()
      options.onFinish(reason)
    },
  })

  function resize() {
    if (!active) return
    const rect = root.getBoundingClientRect()
    const w = Math.max(1, rect.width || window.innerWidth || 1280)
    const h = Math.max(1, rect.height || window.innerHeight || 720)
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const nextW = Math.max(1, Math.round(w * dpr))
    const nextH = Math.max(1, Math.round(h * dpr))
    if (nextW !== pixelW || nextH !== pixelH || canvas.width !== nextW || canvas.height !== nextH) {
      pixelW = canvas.width = nextW
      pixelH = canvas.height = nextH
    }
    paint(timeline.getBeat())
  }

  function tick(now: number) {
    frameId = 0
    if (!active || document.hidden) return
    if (lastNow === null) {
      lastNow = now
      paint(timeline.getBeat())
    } else {
      const dt = Math.max(0, Math.min(0.15, (now - lastNow) / 1000))
      lastNow = now
      timeline.advance(dt)
    }
    if (active && !document.hidden) {
      frameId = requestAnimationFrame(tick)
    }
  }

  function syncLoop() {
    if (!active) {
      stopLoop()
      return
    }
    if (document.hidden) {
      timeline.pause()
      stopLoop()
      return
    }
    timeline.resume()
    if (!frameId) {
      lastNow = null
      frameId = requestAnimationFrame(tick)
    }
  }

  const onVisibilityChange = () => {
    if (!active) return
    syncLoop()
  }

  const onSkipButtonClick = () => {
    if (options.canSkip && !options.canSkip()) return
    options.onSkipClick?.()
    timeline.skip()
  }

  skipButton.addEventListener('click', onSkipButtonClick)
  document.addEventListener('visibilitychange', onVisibilityChange)

  return {
    root,
    skipButton,
    start() {
      stopLoop()
      active = true
      root.hidden = false
      if (canvas.parentElement !== root) {
        root.prepend(canvas)
      }
      timeline.start()
      resize()
      syncLoop()
    },
    skip() {
      if (!active || (options.canSkip && !options.canSkip())) return false
      return timeline.skip()
    },
    hide() {
      active = false
      timeline.stop()
      stopLoop()
      root.hidden = true
      detachCanvas()
    },
    resize,
    isActive: () => active,
    getTime: () => timeline.getTime(),
    getBeat: () => timeline.getBeat(),
    destroy() {
      active = false
      timeline.stop()
      stopLoop()
      skipButton.removeEventListener('click', onSkipButtonClick)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      detachCanvas()
      root.remove()
    },
  }
}
