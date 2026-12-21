import type { Point } from '../world.ts'
import type { AxisStep, InputMode } from './types.ts'

/**
 * Spatial nearest-neighbor navigation across arbitrary 2D screen coordinates.
 * Works identically in landscape and rotated portrait viewports because callers
 * supply projected screen CSS coordinates.
 */
export function findSpatialNeighbor(
  points: readonly Point[],
  currentIndex: number,
  dx: AxisStep,
  dy: AxisStep,
): number {
  if (!points.length) return -1
  if (dx === 0 && dy === 0) return currentIndex
  if (currentIndex < 0 || currentIndex >= points.length) {
    return dx < 0 || dy < 0 ? points.length - 1 : 0
  }

  const cur = points[currentIndex]!
  const len = Math.hypot(dx, dy)
  const ux = dx / len
  const uy = dy / len

  let bestConeIdx = -1
  let bestConeScore = Number.POSITIVE_INFINITY
  let bestAnyIdx = -1
  let bestAnyScore = Number.POSITIVE_INFINITY

  for (let i = 0; i < points.length; i++) {
    if (i === currentIndex) continue
    const p = points[i]!
    const vx = p.x - cur.x
    const vy = p.y - cur.y
    const along = vx * ux + vy * uy
    if (along <= 4) continue
    const perp = Math.abs(vx * -uy + vy * ux)
    const anyScore = along + perp * 2.5
    if (anyScore < bestAnyScore) {
      bestAnyScore = anyScore
      bestAnyIdx = i
    }
    if (perp <= along * 2.2) {
      const coneScore = along + perp * 1.8
      if (coneScore < bestConeScore) {
        bestConeScore = coneScore
        bestConeIdx = i
      }
    }
  }

  if (bestConeIdx >= 0) return bestConeIdx
  if (bestAnyIdx >= 0) return bestAnyIdx
  return currentIndex
}

/**
 * Spatial navigation inside the radial ring menu with cyclic fallback so
 * single-axis rings (e.g. upgrade/sell) still respond to Left/Right.
 */
export function findRingNeighbor(
  points: readonly Point[],
  currentIndex: number,
  dx: AxisStep,
  dy: AxisStep,
): number {
  if (!points.length) return -1
  if (dx === 0 && dy === 0) return currentIndex < 0 ? 0 : currentIndex
  if (currentIndex < 0 || currentIndex >= points.length) return 0

  const spatial = findSpatialNeighbor(points, currentIndex, dx, dy)
  if (spatial !== currentIndex) return spatial

  if (points.length === 1) return 0
  const step = dx > 0 || dy > 0 ? 1 : -1
  return (currentIndex + step + points.length) % points.length
}

/**
 * Resolve the highest-priority currently visible modal/overlay from an ordered
 * candidate list (topmost first). Ensures focus and input stay strictly inside
 * the active top layer (e.g. fullscreen tip > audio panel > briefing > dialog).
 */
export function resolveTopmostModal(candidates: readonly (HTMLElement | null | undefined)[]): HTMLElement | null {
  for (const el of candidates) {
    if (!el) continue
    if (el.tagName === 'DIALOG') {
      if ((el as HTMLDialogElement).open && !el.hidden) return el
    } else if (!el.hidden) {
      return el
    }
  }
  return null
}

function hasHiddenAncestor(el: HTMLElement, stopAt: HTMLElement): boolean {
  let cur: HTMLElement | null = el
  while (cur && cur !== stopAt) {
    if (cur.hidden || (cur as { inert?: boolean }).inert) return true
    if (cur.tagName === 'DIALOG' && !(cur as HTMLDialogElement).open) return true
    if (typeof getComputedStyle === 'function') {
      const style = getComputedStyle(cur)
      if (style.display === 'none' || style.visibility === 'hidden') return true
    }
    cur = (cur.parentElement ?? (cur as unknown as { parent?: HTMLElement | null }).parent ?? null)
  }
  return false
}

/**
 * Collect visible focusable controls inside a container (open modal or root <main>).
 * Skips disabled, tabindex="-1", inert, closed <dialog>, and hidden/display:none/visibility:hidden subtrees.
 */
export function getModalFocusables(modal: HTMLElement): HTMLElement[] {
  const candidates = modal.querySelectorAll<HTMLElement>(
    'button:not([disabled]):not([hidden]), input:not([disabled]):not([hidden]), [tabindex]:not([tabindex="-1"])',
  )
  const result: HTMLElement[] = []
  for (const el of candidates) {
    if (el.getAttribute?.('tabindex') === '-1') continue
    if (hasHiddenAncestor(el, modal)) continue
    result.push(el)
  }
  return result
}

function isAtlasStageControl(el: HTMLElement): boolean {
  return Boolean(
    el.dataset?.stage || (typeof el.hasAttribute === 'function' && el.hasAttribute('data-stage')),
  )
}

function getDirectionalModalFocusables(modal: HTMLElement): HTMLElement[] {
  const controls = getModalFocusables(modal)
  if (modal.id === 'atlas') {
    const stages = controls.filter(isAtlasStageControl)
    if (stages.length > 0) return stages
  }
  return controls
}

export function findAtlasChapterTurnTrigger(
  atlas: HTMLElement | null | undefined,
  delta?: -1 | 1,
): HTMLButtonElement | null {
  if (!atlas || atlas.hidden) return null
  const controls = getModalFocusables(atlas)
  const directional = controls.filter(
    (el): el is HTMLButtonElement =>
      el.tagName === 'BUTTON' &&
      Boolean(
        el.dataset?.chapterTurn ||
          (typeof el.hasAttribute === 'function' && el.hasAttribute('data-chapter-turn')),
      ),
  )
  if (directional.length > 0) {
    if (delta !== undefined) {
      const want = delta < 0 ? ['-1', 'prev'] : ['1', 'next']
      const exact = directional.find((el) => {
        const val = el.dataset?.chapterTurn ?? el.getAttribute?.('data-chapter-turn') ?? ''
        return want.includes(val)
      })
      return exact ?? null
    }
    return directional[0]!
  }
  const toggle = controls.find(
    (el): el is HTMLButtonElement => el.tagName === 'BUTTON' && el.id === 'chapter-turn',
  )
  return toggle ?? null
}

export function canTurnAtlasChapter(atlas: HTMLElement | null | undefined): boolean {
  return findAtlasChapterTurnTrigger(atlas) !== null
}

export function focusFirstAtlasStage(atlas: HTMLElement | null | undefined): HTMLElement | null {
  if (!atlas || atlas.hidden) return null
  const stages = getDirectionalModalFocusables(atlas).filter(isAtlasStageControl)
  const first = stages[0] ?? null
  if (first) first.focus({ preventScroll: true })
  return first
}

export function turnAtlasChapter(
  atlas: HTMLElement | null | undefined,
  delta: -1 | 1,
  turnChapter?: (delta: -1 | 1) => boolean,
): boolean {
  if (!atlas || atlas.hidden) return false
  if (turnChapter) {
    if (!turnChapter(delta)) return false
    focusFirstAtlasStage(atlas)
    return true
  }
  const trigger = findAtlasChapterTurnTrigger(atlas, delta)
  if (!trigger) return false
  if (typeof trigger.click === 'function') {
    trigger.click()
  } else {
    trigger.dispatchEvent(new Event('click', { bubbles: true }))
  }
  focusFirstAtlasStage(atlas)
  return true
}

export function stepModalFocus(
  modal: HTMLElement,
  dx: AxisStep,
  dy: AxisStep,
  activeElement: Element | null,
): HTMLElement | null {
  const controls = getDirectionalModalFocusables(modal)
  if (!controls.length) return null

  const currentIdx = activeElement ? controls.indexOf(activeElement as HTMLElement) : -1
  const current = currentIdx >= 0 ? controls[currentIdx]! : null

  // Adjust range sliders directly on horizontal input
  if (current && current.tagName === 'INPUT' && (current as HTMLInputElement).type === 'range' && dx !== 0) {
    const input = current as HTMLInputElement
    const min = Number(input.min || 0)
    const max = Number(input.max || 100)
    const step = Number(input.step || 1)
    const curVal = Number(input.value || 0)
    const nextVal = Math.max(min, Math.min(max, curVal + dx * Math.max(step, 5)))
    if (nextVal !== curVal) {
      input.value = String(nextVal)
      input.dispatchEvent(new Event('input', { bubbles: true }))
      input.dispatchEvent(new Event('change', { bubbles: true }))
    }
    return current
  }

  const delta = dy !== 0 ? dy : dx
  if (delta === 0) return current ?? controls[0]!
  const nextIdx =
    currentIdx < 0
      ? delta > 0
        ? 0
        : controls.length - 1
      : (currentIdx + delta + controls.length) % controls.length
  const next = controls[nextIdx]!
  next.focus()
  return next
}

export type FocusOverlay = {
  element: HTMLDivElement
  update(options: {
    visible: boolean
    mode: InputMode
    pos?: Point
    scale?: number
    label?: string
  }): void
  dispose(): void
}

export function createFocusOverlay(container: HTMLElement): FocusOverlay {
  const el = document.createElement('div')
  el.id = 'input-focus'
  el.setAttribute('aria-hidden', 'true')
  el.hidden = true

  const badge = document.createElement('span')
  badge.className = 'input-focus-label'
  el.append(badge)
  container.append(el)

  let lastState = ''

  return {
    element: el,
    update({ visible, mode, pos, scale = 1, label = '' }) {
      const show = visible && (mode === 'keys' || mode === 'gamepad') && !!pos
      if (!show) {
        if (!el.hidden) el.hidden = true
        lastState = ''
        return
      }
      const x = Math.round(pos.x * 10) / 10
      const y = Math.round(pos.y * 10) / 10
      const s = Math.max(0.62, Math.min(1.15, Math.round(scale * 100) / 100))
      const state = `${mode}|${x}|${y}|${s}|${label}`
      if (state === lastState && !el.hidden) return
      lastState = state
      el.hidden = false
      el.style.left = x + 'px'
      el.style.top = y + 'px'
      el.style.setProperty('--focus-scale', String(s))
      if (badge.textContent !== label) badge.textContent = label
      badge.hidden = !label
    },
    dispose() {
      el.remove()
    },
  }
}
