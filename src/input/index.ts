import { point, type Point } from '../world.ts'
import {
  createFocusOverlay,
  findRingNeighbor,
  findSpatialNeighbor,
  getModalFocusables,
  stepModalFocus,
} from './focus.ts'
import { createGamepadDriver } from './gamepad.ts'
import { mountHintsUi } from './hints.ts'
import { bindPointerBridge } from './pointer.ts'
import type {
  AxisStep,
  BindInputOptions,
  FocusContext,
  InputAction,
  InputController,
  InputMode,
  TowerSlot,
} from './types.ts'

export {
  canTurnAtlasChapter,
  createFocusOverlay,
  findAtlasChapterTurnTrigger,
  findRingNeighbor,
  findSpatialNeighbor,
  focusFirstAtlasStage,
  getModalFocusables,
  resolveTopmostModal,
  stepModalFocus,
  turnAtlasChapter,
  type FocusOverlay,
} from './focus.ts'
export {
  BUTTON_PRESS_THRESHOLD,
  createGamepadDriver,
  GAMEPAD_BUTTON,
  normalizeStickAxis,
  readDirectionalInput,
  REPEAT_INITIAL_MS,
  REPEAT_INTERVAL_MS,
  STICK_DEADZONE,
  type GamepadDriver,
  type GamepadDriverOptions,
} from './gamepad.ts'
export {
  AUDIO_UNLOCK_HINT,
  formatHintsText,
  getHintsFor,
  mountHintsUi,
  type HintEntry,
  type HintsUi,
  type HintsUpdateOptions,
  type InputHintState,
} from './hints.ts'
export { bindPointerBridge, DRAG_THRESHOLD_PX, isPointerMode, type PointerBridge } from './pointer.ts'
export {
  createSceneActionRouter,
  type InputSceneKey,
  type SceneActionHandler,
  type SceneActionRouter,
  type SceneActionRouterOptions,
} from './router.ts'
export type {
  AxisStep,
  BindInputOptions,
  EventTargetLike,
  FocusContext,
  FocusState,
  GamepadButtonLike,
  GamepadEnv,
  GamepadLike,
  InputAction,
  InputController,
  InputMode,
  TowerSlot,
} from './types.ts'

const STANDALONE_MODIFIER_KEYS = new Set(['shift', 'control', 'alt', 'meta', 'altgraph'])

function isButtonElement(target: EventTarget | null): boolean {
  return typeof HTMLButtonElement !== 'undefined' && target instanceof HTMLButtonElement
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false
  const el = target as {
    tagName?: string
    type?: string
    isContentEditable?: boolean
  }
  if (el.isContentEditable) return true
  const tag = el.tagName?.toUpperCase()
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true
  if (tag === 'INPUT') {
    const inputType = (el.type ?? 'text').toLowerCase()
    return (
      inputType !== 'range' &&
      inputType !== 'button' &&
      inputType !== 'submit' &&
      inputType !== 'reset' &&
      inputType !== 'checkbox' &&
      inputType !== 'radio'
    )
  }
  return false
}

function getButtonPoint(btn: HTMLElement): Point {
  if (typeof btn.getBoundingClientRect === 'function') {
    const rect = btn.getBoundingClientRect()
    if (rect.width > 0 || rect.height > 0) {
      return point(rect.left + rect.width / 2, rect.top + rect.height / 2)
    }
  }
  const lx = Number.parseFloat(btn.style?.left || '50')
  const ly = Number.parseFloat(btn.style?.top || '50')
  return point(Number.isFinite(lx) ? lx : 50, Number.isFinite(ly) ? ly : 50)
}

export function bindInput(options: BindInputOptions): InputController {
  const { root, canvas } = options
  const doc = options.gamepadEnv?.document ?? (typeof document !== 'undefined' ? document : undefined)

  let disposed = false
  let mode: InputMode = options.initialMode ?? ((root.dataset.input as InputMode | undefined) || 'mouse')
  let siteIndex = -1
  let ringIndex = -1

  const focusOverlay = createFocusOverlay(root)
  const hintsUi = mountHintsUi(root)

  function getRingEl(): HTMLElement | null {
    return options.getRingElement?.() ?? (typeof document !== 'undefined' ? document.getElementById('ring') : null)
  }

  function getRingButtons(): HTMLElement[] {
    const ringEl = getRingEl()
    if (!ringEl || ringEl.hidden) return []
    const actionButtons = Array.from(ringEl.querySelectorAll<HTMLElement>('button[data-action]')).filter(
      (b) => !b.hidden,
    )
    if (actionButtons.length > 0) return actionButtons
    return Array.from(ringEl.querySelectorAll<HTMLElement>('button')).filter((b) => !b.hidden)
  }

  function clearRingFocusAttrs() {
    const ringEl = getRingEl()
    if (!ringEl) return
    for (const btn of ringEl.querySelectorAll<HTMLElement>('[data-input-focus]')) {
      btn.removeAttribute('data-input-focus')
    }
  }

  function resolveContext(): FocusContext {
    const modal = options.getOpenModal()
    if (modal) return modal.id === 'atlas' ? 'map' : 'modal'
    const screen = options.getScreenContext?.()
    if (screen === 'splash') return 'splash'
    if (screen === 'intro') return 'intro'
    if (screen === 'title') return 'title'
    if (options.getGame().ended) return 'ended'
    if (options.isAiming()) return 'aim'
    if (options.isRingOpen()) return 'ring'
    return 'battlefield'
  }

  function isNativeDialogModal(modal: HTMLElement | null): boolean {
    if (!modal) return false
    if (modal.tagName === 'DIALOG') return Boolean((modal as HTMLDialogElement).open)
    let cur: HTMLElement | null = modal
    while (cur) {
      if (cur.tagName === 'DIALOG') return Boolean((cur as HTMLDialogElement).open)
      cur = cur.parentElement ?? null
    }
    return false
  }

  function sync() {
    if (disposed) return
    const context = resolveContext()
    const view = options.getView()
    const keyboardOrPad = mode === 'keys' || mode === 'gamepad'

    // Keep siteIndex synced with active ring site when ring is open
    if (context === 'ring') {
      const active = options.getActiveSite()
      if (active >= 0 && keyboardOrPad) siteIndex = active
    }

    const sites = options.getGame().field.sites
    const showSiteFocus = keyboardOrPad && context === 'battlefield' && siteIndex >= 0 && siteIndex < sites.length && !!view
    const site = showSiteFocus ? sites[siteIndex] : undefined
    focusOverlay.update({
      visible: showSiteFocus,
      mode,
      ...(site && view ? { pos: view.screen(site), scale: view.scale, label: site.name } : {}),
    })

    if (context === 'ring' && keyboardOrPad) {
      const buttons = getRingButtons()
      if (buttons.length > 0) {
        if (ringIndex < 0 || ringIndex >= buttons.length) ringIndex = 0
        buttons.forEach((btn, idx) => {
          if (idx === ringIndex) btn.setAttribute('data-input-focus', 'true')
          else btn.removeAttribute('data-input-focus')
        })
      } else {
        ringIndex = -1
        clearRingFocusAttrs()
      }
    } else {
      ringIndex = -1
      clearRingFocusAttrs()
    }

    const modal = options.getOpenModal()
    hintsUi.update(mode, context, {
      audioLocked: options.isAudioUnlocked ? !options.isAudioUnlocked() : false,
      topLayer: (context === 'modal' || context === 'map') && isNativeDialogModal(modal),
      canTurnChapter: context === 'map' ? Boolean(options.canTurnChapter?.()) : false,
      splashMuteFocused: context === 'splash' ? Boolean(options.isSplashMuteFocused?.()) : false,
    })
  }

  function setMode(next: InputMode, keepSite = false) {
    if (disposed) return
    const changed = mode !== next
    mode = next
    if (root.dataset.input !== next) {
      root.dataset.input = next
    }
    if (next === 'mouse' || next === 'touch') {
      if (!keepSite) siteIndex = -1
      ringIndex = -1
      clearRingFocusAttrs()
    }
    if (changed) {
      options.onModeChange?.(next)
    }
    sync()
  }

  function emitAction(action: InputAction, actionMode: InputMode) {
    if (disposed) return
    setMode(actionMode)
    options.onAction(action, actionMode)
    sync()
  }

  function moveFocus(dx: AxisStep, dy: AxisStep, _source: 'keys' | 'gamepad'): boolean {
    if (disposed) return false
    const modal = options.getOpenModal()
    if (modal) {
      const activeEl = typeof document !== 'undefined' ? document.activeElement : null
      return stepModalFocus(modal, dx, dy, activeEl) !== null
    }
    if (options.isRingOpen()) {
      const buttons = getRingButtons()
      if (!buttons.length) return false
      const pts = buttons.map(getButtonPoint)
      ringIndex = findRingNeighbor(pts, ringIndex, dx, dy)
      sync()
      return true
    }
    const view = options.getView()
    if (!view) return false
    const pts = options.getGame().field.sites.map((s) => view.screen(s))
    const next = findSpatialNeighbor(pts, siteIndex, dx, dy)
    if (next < 0) return false
    siteIndex = next
    sync()
    return true
  }

  function getFocusedRingAction(): string | null {
    const buttons = getRingButtons()
    if (!buttons.length) return null
    const idx = ringIndex >= 0 && ringIndex < buttons.length ? ringIndex : 0
    return buttons[idx]?.dataset.action ?? null
  }

  // 1. Pointer / Touch / Mouse bridge
  const pointer = bindPointerBridge({
    root,
    canvas,
    onMode: (pointerMode) => {
      // A press on pause or its dialog must not lose the pending thaw.
      // A real canvas selection still clears focus via emitAction below.
      const game = options.getGame()
      const site = game.field.sites[siteIndex]
      setMode(pointerMode, !!site && !!game.built.get(site.id)?.frozen)
    },
    onSelect: (x, y, pointerType) => {
      emitAction({ type: 'pointer.select', x, y, pointerType }, pointerType)
    },
    ...(options.onPointerHover ? { onHover: options.onPointerHover } : {}),
    ...(options.onPointerLeave ? { onLeave: options.onPointerLeave } : {}),
    ...(options.shouldSuppressPointer ? { shouldSuppressPointer: options.shouldSuppressPointer } : {}),
    ...(options.isExcludedFromTapSuppression
      ? { isExcludedFromTapSuppression: options.isExcludedFromTapSuppression }
      : {}),
  })

  // 2. Gamepad API driver
  const gamepad = createGamepadDriver({
    isAiming: options.isAiming,
    onAction: (action) => {
      if (disposed) return
      options.onPointerLeave?.()
      if (options.getGame().ended && !options.getOpenModal() && action.type === 'confirm') {
        emitAction({ type: 'retry' }, 'gamepad')
        return
      }
      emitAction(action, 'gamepad')
    },
    ...(options.gamepadEnv ? { env: options.gamepadEnv } : {}),
  })

  // 3. Keyboard listener
  function hasCancellableState(): boolean {
    if (options.isAiming() || options.isRingOpen() || siteIndex >= 0) return true
    if (typeof document !== 'undefined') {
      const incoming = document.getElementById('incoming')
      if (incoming?.getAttribute('aria-expanded') === 'true') return true
      const cancelBtn = document.getElementById('cancel')
      if (cancelBtn && !cancelBtn.hidden) return true
    }
    return false
  }

  const onKeyDown = (rawEvent: Event) => {
    if (disposed) return
    const e = rawEvent as KeyboardEvent
    const key = e.key.toLowerCase()
    // Standalone modifier presses (e.g. Shift before Shift+Tab, Option before Option+F)
    // must not switch input mode or trigger onModeChange focus stealing.
    if (STANDALONE_MODIFIER_KEYS.has(key)) return
    const getActiveEl = (): Element | null =>
      (doc as { readonly activeElement?: Element | null } | undefined)?.activeElement ?? null
    const prevActive = getActiveEl()
    setMode('keys')
    options.onPointerLeave?.()
    if (e.defaultPrevented || e.ctrlKey || e.metaKey) return

    // Block auto-repeated Enter/Space across all scenes before modal branching so held keys
    // never trigger native <button> detail=0 click cascades (title -> map -> briefing).
    if (
      e.repeat &&
      (key === 'enter' || key === ' ' || e.code === 'Space') &&
      !isEditableTarget(e.target)
    ) {
      e.preventDefault()
      return
    }

    // Alt+F / macOS Option+F fullscreen shortcut (match physical code KeyF because macOS
    // Option+F emits 'ƒ' and Shift+Option+F emits 'Ï' in event.key).
    if (e.altKey) {
      if (e.code === 'KeyF' || key === 'f') {
        e.preventDefault()
        if (!e.repeat) emitAction({ type: 'fullscreen.toggle' }, 'keys')
      }
      return
    }

    const modal = options.getOpenModal()
    if (modal) {
      if (key === 'tab') {
        if (isEditableTarget(e.target)) return
        const controls = getModalFocusables(modal)
        if (controls.length > 0) {
          e.preventDefault()
          const prevIdx = prevActive ? controls.indexOf(prevActive as HTMLElement) : -1
          const activeEl = getActiveEl()
          const curIdx = activeEl ? controls.indexOf(activeEl as HTMLElement) : -1
          const idx = prevIdx >= 0 ? prevIdx : curIdx
          const delta = e.shiftKey ? -1 : 1
          const nextIdx =
            idx < 0
              ? delta > 0
                ? 0
                : controls.length - 1
              : (idx + delta + controls.length) % controls.length
          controls[nextIdx]?.focus()
        }
        return
      }
      if (key === 'arrowleft' || key === 'arrowright' || key === 'arrowup' || key === 'arrowdown') {
        const dx: AxisStep = key === 'arrowleft' ? -1 : key === 'arrowright' ? 1 : 0
        const dy: AxisStep = key === 'arrowup' ? -1 : key === 'arrowdown' ? 1 : 0
        e.preventDefault()
        emitAction({ type: 'focus.move', dx, dy, source: 'keys' }, 'keys')
        return
      }
      if (modal.id === 'atlas' && !e.repeat) {
        if (key === 'q' || key === '[' || key === 'pageup') {
          e.preventDefault()
          emitAction({ type: 'chapter.turn', delta: -1 }, 'keys')
          return
        }
        if (key === 'e' || key === ']' || key === 'pagedown') {
          e.preventDefault()
          emitAction({ type: 'chapter.turn', delta: 1 }, 'keys')
          return
        }
      }
      if (!e.repeat && key === 'enter') {
        if (isButtonElement(e.target) && modal.contains(e.target as Node)) return
        e.preventDefault()
        emitAction({ type: 'confirm', source: 'keys' }, 'keys')
      }
      // Escape inside open modals is handled by modal's own listener / dialog cancel event.
      return
    }

    // Programmatic Tab / Shift+Tab cycling outside modals so macOS Safari (where Tab skips
    // <button> by default) navigates title, splash, intro, and battle controls consistently.
    if (key === 'tab') {
      if (isEditableTarget(e.target)) return
      const controls = getModalFocusables(root)
      if (controls.length > 0) {
        e.preventDefault()
        const activeEl = getActiveEl()
        const prevIdx = prevActive ? controls.indexOf(prevActive as HTMLElement) : -1
        const curIdx = activeEl ? controls.indexOf(activeEl as HTMLElement) : -1
        const delta = e.shiftKey ? -1 : 1
        // Preserve any valid previous focus inside controls and step directly from it
        // (even if a host onModeChange moved focus). Only when starting with no valid
        // previous focus keep a host-chosen landing target on forward Tab, or land on
        // first (Tab) / last (Shift+Tab) control.
        if (prevIdx >= 0) {
          controls[(prevIdx + delta + controls.length) % controls.length]?.focus()
          return
        }
        if (curIdx >= 0) {
          if (delta < 0) controls[controls.length - 1]?.focus()
          return
        }
        controls[delta > 0 ? 0 : controls.length - 1]?.focus()
      }
      return
    }

    if (options.isAiming()) {
      if (key === 'arrowleft' || key === 'arrowright' || key === 'arrowup' || key === 'arrowdown') {
        if (isButtonElement(e.target)) (e.target as HTMLElement).blur()
        const dx: AxisStep = key === 'arrowleft' ? -1 : key === 'arrowright' ? 1 : 0
        const dy: AxisStep = key === 'arrowup' ? -1 : key === 'arrowdown' ? 1 : 0
        e.preventDefault()
        emitAction({ type: 'focus.move', dx, dy, source: 'keys' }, 'keys')
        return
      }
      if (e.repeat) return
      if (key === 'enter' && !isButtonElement(e.target)) {
        e.preventDefault()
        emitAction({ type: 'target.confirm', source: 'keys' }, 'keys')
      } else if (key === 'escape') {
        e.preventDefault()
        emitAction({ type: 'cancel', source: 'keys' }, 'keys')
      } else if (key === 'f') {
        e.preventDefault()
        emitAction({ type: 'skill.cycle', delta: e.shiftKey ? -1 : 1 }, 'keys')
      } else if (key === 'v') {
        e.preventDefault()
        emitAction({ type: 'speed.toggle' }, 'keys')
      } else if (key === 'm') {
        e.preventDefault()
        emitAction({ type: 'audio.mute' }, 'keys')
      }
      return
    }

    const screen = options.getScreenContext?.() ?? 'battle'
    const nonBattleScreen = screen === 'splash' || screen === 'intro' || screen === 'title'

    if (key === 'arrowleft' || key === 'arrowright' || key === 'arrowup' || key === 'arrowdown') {
      if (!nonBattleScreen && isButtonElement(e.target)) (e.target as HTMLElement).blur()
      const dx: AxisStep = key === 'arrowleft' ? -1 : key === 'arrowright' ? 1 : 0
      const dy: AxisStep = key === 'arrowup' ? -1 : key === 'arrowdown' ? 1 : 0
      e.preventDefault()
      emitAction({ type: 'focus.move', dx, dy, source: 'keys' }, 'keys')
      return
    }

    if (e.repeat) return

    if (key === 'enter' && !isButtonElement(e.target)) {
      e.preventDefault()
      emitAction({ type: 'confirm', source: 'keys' }, 'keys')
      return
    }

    if (key === 'escape') {
      e.preventDefault()
      if (nonBattleScreen) {
        emitAction({ type: 'cancel', source: 'keys' }, 'keys')
      } else if (hasCancellableState()) {
        emitAction({ type: 'cancel', source: 'keys' }, 'keys')
      } else {
        emitAction({ type: 'pause.toggle' }, 'keys')
      }
      return
    }

    if (key === ' ' && !isButtonElement(e.target)) {
      e.preventDefault()
      emitAction({ type: 'wave.launch' }, 'keys')
      return
    }

    if (key === 'm') {
      e.preventDefault()
      emitAction({ type: 'audio.mute' }, 'keys')
      return
    }

    if (nonBattleScreen) return

    if (key === 'f') {
      e.preventDefault()
      emitAction({ type: 'skill.cycle', delta: e.shiftKey ? -1 : 1 }, 'keys')
      return
    }

    if (key === 'v') {
      e.preventDefault()
      emitAction({ type: 'speed.toggle' }, 'keys')
      return
    }

    const hasSite = options.isRingOpen() || siteIndex >= 0
    if (hasSite) {
      if (key === '1' || key === '2' || key === '3' || key === '4') {
        e.preventDefault()
        emitAction({ type: 'tower.choose', slot: Number(key) as TowerSlot }, 'keys')
      } else if (key === 'u' || key === 'a' || key === 'b') {
        e.preventDefault()
        emitAction({ type: 'tower.upgrade', choice: key === 'u' ? 'upgrade' : key }, 'keys')
      } else if (key === 's') {
        e.preventDefault()
        emitAction({ type: 'tower.sell' }, 'keys')
      } else if (key === 'r') {
        e.preventDefault()
        emitAction({ type: 'tower.rally' }, 'keys')
      }
      return
    }

    if (key === '1') {
      e.preventDefault()
      emitAction({ type: 'hero.select' }, 'keys')
    } else if (key === '2') {
      e.preventDefault()
      emitAction({ type: 'skill.select', index: 1 }, 'keys')
    } else if (key === '3') {
      e.preventDefault()
      emitAction({ type: 'skill.select', index: 2 }, 'keys')
    } else if (key === 'q') {
      e.preventDefault()
      emitAction({ type: 'skill.select', index: 3 }, 'keys')
    } else if (key === 'e') {
      e.preventDefault()
      emitAction({ type: 'skill.select', index: 4 }, 'keys')
    }
  }

  doc?.addEventListener('keydown', onKeyDown)

  // Initial DOM sync (without changing mode away from touch/mouse)
  if (!root.dataset.input && options.initialMode) {
    root.dataset.input = options.initialMode
  }
  sync()

  function dispose() {
    if (disposed) return
    disposed = true
    doc?.removeEventListener('keydown', onKeyDown)
    pointer.dispose()
    gamepad.dispose()
    clearRingFocusAttrs()
    focusOverlay.dispose()
    hintsUi.dispose()
  }

  const controller = Object.assign(() => dispose(), {
    dispose,
    getMode: () => mode,
    setMode,
    getFocus: () => ({
      context: resolveContext(),
      siteIndex,
      ringIndex,
    }),
    setFocus(next: Partial<{ siteIndex: number; ringIndex: number }>) {
      if (next.siteIndex !== undefined) siteIndex = next.siteIndex
      if (next.ringIndex !== undefined) ringIndex = next.ringIndex
      sync()
    },
    getFocusedRingAction,
    moveFocus,
    sync,
    isGamepadConnected: () => gamepad.isConnected(),
  })

  return controller
}
