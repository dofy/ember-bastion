import { point, type Point } from '../world.ts'
import type { InputMode } from './types.ts'

export const DRAG_THRESHOLD_PX = 10

export type PointerBridgeOptions = {
  root: HTMLElement
  canvas: HTMLCanvasElement
  onMode: (mode: 'mouse' | 'touch') => void
  onSelect: (x: number, y: number, pointerType: 'mouse' | 'touch') => void
  onHover?: (x: number, y: number, pointerType: 'mouse' | 'touch') => void
  onLeave?: () => void
  shouldSuppressPointer?: (event: PointerEvent) => boolean
  isExcludedFromTapSuppression?: (target: EventTarget | null) => boolean
}

export type PointerBridge = {
  isSuppressed(): boolean
  dispose(): void
}

export function bindPointerBridge(options: PointerBridgeOptions): PointerBridge {
  const { root, canvas } = options
  let touchStart: Point | null = null
  let suppressTap = false
  let lastPointerType: 'mouse' | 'touch' = 'mouse'

  function canvasPosition(e: { clientX: number; clientY: number }): Point {
    const box = canvas.getBoundingClientRect()
    return point(e.clientX - box.left, e.clientY - box.top)
  }

  const onContextMenu = (e: Event) => e.preventDefault()

  // Track input mode even if a child control (audio/PWA) stops pointerdown propagation.
  const onRootPointerDownCapture = (e: PointerEvent) => {
    const type: 'mouse' | 'touch' = e.pointerType === 'touch' ? 'touch' : 'mouse'
    lastPointerType = type
    options.onMode(type)
  }

  const onRootPointerDown = (e: PointerEvent) => {
    const touch = e.pointerType === 'touch'
    const blocked = options.shouldSuppressPointer?.(e) ?? false
    suppressTap = blocked || (touch && !e.isPrimary)
    touchStart = touch ? point(e.clientX, e.clientY) : null
    if (touch) options.onLeave?.()
  }

  const onRootPointerMove = (e: PointerEvent) => {
    if (
      e.pointerType === 'touch' &&
      touchStart &&
      Math.hypot(e.clientX - touchStart.x, e.clientY - touchStart.y) > DRAG_THRESHOLD_PX
    ) {
      suppressTap = true
    }
  }

  const onRootPointerCancel = () => {
    suppressTap = true
  }

  // Suppress dragged/multi-finger/outside-modal taps before they reach any game click listener.
  const onRootClickCapture = (e: MouseEvent) => {
    if (suppressTap && e.detail > 0 && !(options.isExcludedFromTapSuppression?.(e.target) ?? false)) {
      e.preventDefault()
      e.stopPropagation()
    }
  }

  const onCanvasPointerMove = (e: PointerEvent) => {
    const type: 'mouse' | 'touch' = e.pointerType === 'touch' ? 'touch' : 'mouse'
    if (type !== 'touch') {
      const p = canvasPosition(e)
      options.onHover?.(p.x, p.y, type)
    }
  }

  const onCanvasPointerLeave = () => {
    options.onLeave?.()
  }

  const onCanvasClick = (e: MouseEvent) => {
    const p = canvasPosition(e)
    const pointerType: 'mouse' | 'touch' =
      'pointerType' in e && (e as PointerEvent).pointerType === 'touch' ? 'touch' : lastPointerType
    options.onSelect(p.x, p.y, pointerType)
  }

  const contextTarget: EventTarget = root.ownerDocument ?? root
  contextTarget.addEventListener('contextmenu', onContextMenu)
  root.addEventListener('pointerdown', onRootPointerDownCapture, true)
  root.addEventListener('pointerdown', onRootPointerDown)
  root.addEventListener('pointermove', onRootPointerMove)
  root.addEventListener('pointercancel', onRootPointerCancel)
  root.addEventListener('click', onRootClickCapture, true)
  canvas.addEventListener('pointermove', onCanvasPointerMove)
  canvas.addEventListener('pointerleave', onCanvasPointerLeave)
  canvas.addEventListener('click', onCanvasClick)

  return {
    isSuppressed: () => suppressTap,
    dispose() {
      contextTarget.removeEventListener('contextmenu', onContextMenu)
      root.removeEventListener('pointerdown', onRootPointerDownCapture, true)
      root.removeEventListener('pointerdown', onRootPointerDown)
      root.removeEventListener('pointermove', onRootPointerMove)
      root.removeEventListener('pointercancel', onRootPointerCancel)
      root.removeEventListener('click', onRootClickCapture, true)
      canvas.removeEventListener('pointermove', onCanvasPointerMove)
      canvas.removeEventListener('pointerleave', onCanvasPointerLeave)
      canvas.removeEventListener('click', onCanvasClick)
    },
  }
}

export function isPointerMode(mode: InputMode): mode is 'mouse' | 'touch' {
  return mode === 'mouse' || mode === 'touch'
}
