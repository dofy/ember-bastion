import type { CampaignStore } from './campaign.ts'
import './recovery-banner.css'

type Rect = { left: number; top: number; right: number; bottom: number }

export type RecoveryBannerOptions = {
  main: HTMLElement
  store: CampaignStore
  getScene: () => string
  getMapRoot: () => HTMLElement
  onDismissSound?: () => void
  onRestoreFocus?: () => void
}

export type RecoveryBannerHandle = {
  element: HTMLDivElement
  dismissButton: HTMLButtonElement
  sync(): void
  position(): void
  dismiss(): void
  destroy(): void
}

const INFO_ICON =
  '<svg class="save-recovery-icon" viewBox="0 0 24 24" aria-hidden="true">' +
  '<circle cx="12" cy="12" r="10" fill="#5e3e1e" stroke="#1e1714" stroke-width="2.2"/>' +
  '<circle cx="12" cy="12" r="8.2" fill="none" stroke="#ffda78" stroke-width="1.4"/>' +
  '<path d="M12 7.2v5.4" stroke="#ffefcf" stroke-width="2.4" stroke-linecap="round"/>' +
  '<circle cx="12" cy="16.4" r="1.35" fill="#ffefcf" stroke="none"/>' +
  '</svg>'

const STOP_EVENTS = ['pointerdown', 'pointerup', 'click', 'dblclick'] as const

function overlaps(a: Rect, b: Rect, pad = 6): boolean {
  return !(
    a.right + pad <= b.left ||
    a.left >= b.right + pad ||
    a.bottom + pad <= b.top ||
    a.top >= b.bottom + pad
  )
}

function readSafeRect(frame: DOMRect): Rect {
  const tl = document.getElementById('safe-probe-tl')
  const br = document.getElementById('safe-probe-br')
  const sTL = tl ? getComputedStyle(tl) : null
  const sBR = br ? getComputedStyle(br) : null
  const rootStyle = getComputedStyle(document.documentElement)
  const vvTop = parseFloat(rootStyle.getPropertyValue('--vv-top')) || 0
  const vvRight = parseFloat(rootStyle.getPropertyValue('--vv-right-gap')) || 0
  const vvBottom = parseFloat(rootStyle.getPropertyValue('--vv-bottom-gap')) || 0
  const vvLeft = parseFloat(rootStyle.getPropertyValue('--vv-left')) || 0
  return {
    left: (sTL ? parseFloat(sTL.width) || 0 : 0) + vvLeft,
    top: (sTL ? parseFloat(sTL.height) || 0 : 0) + vvTop,
    right: frame.width - (sBR ? parseFloat(sBR.width) || 0 : 0) - vvRight,
    bottom: frame.height - (sBR ? parseFloat(sBR.height) || 0 : 0) - vvBottom,
  }
}

function toLocalRect(el: Element, frame: DOMRect): Rect | null {
  if (!(el instanceof HTMLElement)) return null
  if (el.hidden) return null
  const style = getComputedStyle(el)
  if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return null
  const r = el.getBoundingClientRect()
  if (r.width <= 0 || r.height <= 0) return null
  // Account for visual focus ring/shadow bleed (e.g. 3px outline + 3px offset)
  const pad = el.matches('button') ? 6 : 2
  return {
    left: r.left - frame.left - pad,
    top: r.top - frame.top - pad,
    right: r.right - frame.left + pad,
    bottom: r.bottom - frame.top + pad,
  }
}

function collectObstacles(scene: string, container: HTMLElement, banner: HTMLElement, frame: DOMRect): Rect[] {
  const selectors =
    scene === 'map'
      ? '#atlas-header, #chapter-prev, #chapter-next, #chapter-title, #tally, #atlas-bar, #atlas-bar button, #chart [data-stage], #chart [data-stage] > *, #input-hints, #pwa-update-banner'
      : scene === 'title'
        ? '#title-screen .title-crest-svg, #title-screen .title-heading, #title-screen .title-sub, #title-screen .title-tagline, #title-screen #title-progress, #title-screen .title-actions, #title-screen #title-footer, #audio-toggle, #audio-panel, #fullscreen-btn, #pwa-update-banner, #input-hints'
        : 'header, #pause, #incoming, #scout, #level, #cancel, output, #audio-toggle, #audio-panel, #fullscreen-btn, #pwa-update-banner, #input-hints'
  const out: Rect[] = []
  const seen = new Set<Element>()
  for (const root of [container, document.body]) {
    for (const el of root.querySelectorAll(selectors)) {
      if (seen.has(el) || el === banner || banner.contains(el)) continue
      seen.add(el)
      const rect = toLocalRect(el, frame)
      if (rect) out.push(rect)
    }
  }
  return out
}

export function mountRecoveryBanner(options: RecoveryBannerOptions): RecoveryBannerHandle {
  const { main, store, getScene, getMapRoot } = options

  const element = document.createElement('div')
  element.id = 'save-recovery-banner'
  element.className = 'panel'
  element.setAttribute('role', 'status')
  element.setAttribute('aria-live', 'polite')
  element.hidden = true

  const messageWrap = document.createElement('span')
  messageWrap.className = 'save-recovery-message'
  messageWrap.innerHTML = INFO_ICON

  const text = document.createElement('span')
  text.className = 'save-recovery-text'
  text.textContent = '主存档异常，已从备份恢复进度'
  messageWrap.append(text)

  const dismissButton = document.createElement('button')
  dismissButton.id = 'save-recovery-dismiss'
  dismissButton.type = 'button'
  dismissButton.textContent = '知道了'

  element.append(messageWrap, dismissButton)
  main.append(element)

  let rafId = 0

  const stopBubble = (e: Event) => {
    e.stopPropagation()
  }
  for (const evt of STOP_EVENTS) {
    element.addEventListener(evt, stopBubble)
  }

  function schedulePosition() {
    if (element.hidden || rafId) return
    rafId = requestAnimationFrame(() => {
      rafId = 0
      position()
    })
  }

  function position() {
    if (element.hidden) return
    const scene = getScene()
    const host = element.parentElement ?? main
    const frame = host.getBoundingClientRect()
    if (frame.width < 1 || frame.height < 1) return

    const safe = readSafeRect(frame)
    const margin = safe.right - safe.left <= 380 ? 8 : 12
    const innerLeft = safe.left + margin
    const innerTop = safe.top + margin
    const innerRight = safe.right - margin
    const innerBottom = safe.bottom - margin
    const availW = Math.max(120, innerRight - innerLeft)
    const availH = Math.max(44, innerBottom - innerTop)

    const obstacles = collectObstacles(scene, host, element, frame)

    // Try regular row first on wide viewports, compact single-line on narrow viewports,
    // and wrapping only if a single line cannot fit.
    const layouts: Array<{ mode: 'row' | 'compact' | 'wrap'; maxWidth: number }> =
      availW <= 340
        ? [
            { mode: 'compact', maxWidth: availW },
            { mode: 'wrap', maxWidth: availW },
          ]
        : [
            { mode: 'row', maxWidth: Math.min(440, availW) },
            { mode: 'compact', maxWidth: Math.min(340, availW) },
            { mode: 'wrap', maxWidth: Math.min(280, availW) },
            { mode: 'wrap', maxWidth: Math.min(220, availW) },
            { mode: 'wrap', maxWidth: availW },
          ]

    let best: { x: number; y: number; w: number; h: number; mode: 'row' | 'compact' | 'wrap'; score: number } | null = null

    // Measure against actual banner box even if previously deferred.
    element.style.display = ''
    delete element.dataset.deferred
    delete element.dataset.fallback

    for (const layout of layouts) {
      element.dataset.layout = layout.mode
      element.style.left = '0px'
      element.style.top = '0px'
      element.style.maxWidth = layout.maxWidth + 'px'
      element.style.width = ''
      const rect = element.getBoundingClientRect()
      const w = Math.min(availW, Math.ceil(rect.width))
      const h = Math.min(availH, Math.ceil(rect.height))
      if (w <= 0 || h <= 0) continue

      const midX = innerLeft + (availW - w) / 2
      const candidates: Array<{ x: number; y: number; bonus: number }> = []

      if (scene === 'title') {
        const brandEl = document.querySelector('#title-screen .title-brand')
        const actionsEl = document.querySelector('#title-screen .title-actions')
        const brandRect = brandEl ? toLocalRect(brandEl, frame) : null
        const actionsRect = actionsEl ? toLocalRect(actionsEl, frame) : null
        // Preferred desktop slot: top-left corner away from centered crest/actions
        candidates.push({ x: innerLeft, y: innerTop, bonus: 0 })
        // Preferred portrait slot: centered in the open sky band between brand and actions
        if (brandRect && actionsRect && actionsRect.top - brandRect.bottom > h + 8) {
          const bandY = brandRect.bottom + (actionsRect.top - brandRect.bottom - h) / 2
          candidates.push({ x: midX, y: bandY, bonus: 2 })
        }
        // Compact landscape fallback: bottom-right clear of footer & centered buttons
        candidates.push({ x: innerRight - w, y: innerBottom - h, bonus: 10 })
        candidates.push({ x: innerLeft, y: innerBottom - h, bonus: 14 })
        // Top-center slot
        candidates.push({ x: midX, y: innerTop, bonus: 6 })
      } else if (scene === 'map') {
        const headerRect = toLocalRect(document.getElementById('atlas-header')!, frame)
        const barRect = toLocalRect(document.getElementById('atlas-bar')!, frame)
        const belowHeaderY = headerRect ? Math.min(innerBottom - h, headerRect.bottom + 8) : innerTop
        const aboveBarY = barRect ? Math.max(innerTop, barRect.top - h - 8) : innerBottom - h
        candidates.push({ x: midX, y: aboveBarY, bonus: 0 })
        candidates.push({ x: midX, y: belowHeaderY, bonus: 1 })
        candidates.push({ x: innerLeft, y: aboveBarY, bonus: 5 })
        candidates.push({ x: innerRight - w, y: aboveBarY, bonus: 5 })
        candidates.push({ x: innerLeft, y: belowHeaderY, bonus: 8 })
        candidates.push({ x: innerRight - w, y: belowHeaderY, bonus: 8 })
      } else {
        candidates.push({ x: midX, y: innerTop, bonus: 0 })
        candidates.push({ x: innerLeft, y: innerTop, bonus: 4 })
      }

      // Sweep additional Y positions derived from obstacle edges if preferred slots collide
      const ys = [innerTop, innerBottom - h]
      const xs = [midX, innerLeft, innerRight - w]
      for (const obs of obstacles) {
        ys.push(obs.bottom + 8, obs.top - h - 8)
        xs.push(obs.right + 8, obs.left - w - 8)
      }
      for (const x of xs) {
        for (const y of ys) {
          candidates.push({ x, y, bonus: 25 })
        }
      }

      for (const c of candidates) {
        const x = Math.max(innerLeft, Math.min(innerRight - w, c.x))
        const y = Math.max(innerTop, Math.min(innerBottom - h, c.y))
        const box: Rect = { left: x, top: y, right: x + w, bottom: y + h }
        if (obstacles.some((obs) => overlaps(box, obs, 6))) continue
        const score =
          c.bonus +
          (layout.mode === 'wrap' ? 60 : layout.mode === 'compact' && availW > 340 ? 40 : 0) +
          (layout.maxWidth < availW ? (availW - layout.maxWidth) * 0.01 : 0)
        if (!best || score < best.score) {
          best = { x, y, w, h, mode: layout.mode, score }
        }
      }
      if (best && best.score < 20) break
    }

    if (best) {
      element.style.display = ''
      delete element.dataset.deferred
      delete element.dataset.fallback
      element.dataset.layout = best.mode
      element.style.left = Math.round(best.x) + 'px'
      element.style.top = Math.round(best.y) + 'px'
      element.style.maxWidth = Math.round(best.w) + 'px'
      element.style.width = ''
    } else {
      // No zero-overlap slot fits cleanly right now. Defer without dismissing so
      // underlying controls (e.g. chapter arrows on compact map viewports) stay
      // directly tappable on the first press, and automatically re-evaluate on resize/scene change.
      element.style.display = 'none'
      element.dataset.deferred = 'true'
      delete element.dataset.fallback
    }
  }

  function sync() {
    const scene = getScene()
    const visible =
      store.recoveredFromBackup && (scene === 'title' || scene === 'map')

    // Reparent into #atlas while on the world map so <dialog>.showModal() keeps
    // the banner visible, clickable, and focusable inside the top layer.
    const desiredParent = scene === 'map' ? getMapRoot() : main
    if (element.parentElement !== desiredParent) {
      desiredParent.append(element)
    }

    element.hidden = !visible
    if (visible) {
      position()
      schedulePosition()
    }
  }

  function dismiss() {
    if (!store.recoveredFromBackup && element.hidden) return
    const hadFocus = element.contains(document.activeElement)
    store.dismissRecoveryNotice()
    element.hidden = true
    options.onDismissSound?.()
    if (hadFocus) options.onRestoreFocus?.()
  }

  dismissButton.addEventListener('click', dismiss)

  const observer = new MutationObserver(() => {
    if (!element.hidden) schedulePosition()
  })
  observer.observe(main, {
    attributes: true,
    attributeFilter: ['data-input', 'data-scene'],
  })
  const hintsEl = document.getElementById('input-hints')
  if (hintsEl) {
    observer.observe(hintsEl, { attributes: true, attributeFilter: ['hidden', 'data-context', 'data-audio-locked'], childList: true })
  }
  const updateBannerEl = document.getElementById('pwa-update-banner')
  if (updateBannerEl) {
    observer.observe(updateBannerEl, { attributes: true, attributeFilter: ['hidden', 'style', 'data-layout'] })
  }
  const resizeObserver =
    typeof ResizeObserver === 'function'
      ? new ResizeObserver(() => {
          if (!element.hidden) schedulePosition()
        })
      : null
  resizeObserver?.observe(main)
  resizeObserver?.observe(getMapRoot())

  return {
    element,
    dismissButton,
    sync,
    position,
    dismiss,
    destroy() {
      cancelAnimationFrame(rafId)
      rafId = 0
      observer.disconnect()
      resizeObserver?.disconnect()
      for (const evt of STOP_EVENTS) {
        element.removeEventListener(evt, stopBubble)
      }
      dismissButton.removeEventListener('click', dismiss)
      element.remove()
    },
  }
}
