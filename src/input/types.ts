import type { Battle } from '../battle/game.ts'
import type { Upgrade } from '../battle/growth.ts'
import type { View } from '../world.ts'

export type InputMode = 'mouse' | 'touch' | 'keys' | 'gamepad'
export type TowerSlot = 1 | 2 | 3 | 4
export type AxisStep = -1 | 0 | 1
export type FocusContext = 'splash' | 'intro' | 'title' | 'map' | 'battlefield' | 'ring' | 'aim' | 'modal' | 'ended'

export type InputAction =
  | {
      type: 'focus.move'
      dx: AxisStep
      dy: AxisStep
      source: 'keys' | 'gamepad'
      continuous?: boolean
      axisX?: number
      axisY?: number
      dt?: number
    }
  | { type: 'pointer.select'; x: number; y: number; pointerType: 'mouse' | 'touch' }
  | { type: 'tower.choose'; slot: TowerSlot }
  | { type: 'tower.upgrade'; choice?: Upgrade }
  | { type: 'tower.sell' }
  | { type: 'tower.rally' }
  | { type: 'hero.select' }
  | { type: 'skill.select'; index: number }
  | { type: 'skill.cycle'; delta: -1 | 1 }
  | { type: 'speed.toggle' }
  | { type: 'confirm'; source: 'keys' | 'gamepad' }
  | { type: 'cancel'; source: 'keys' | 'gamepad' }
  | { type: 'target.confirm'; source: 'keys' | 'gamepad' }
  | { type: 'wave.launch' }
  | { type: 'pause.toggle' }
  | { type: 'retry' }
  | { type: 'fullscreen.toggle' }
  | { type: 'audio.mute' }
  | { type: 'context.secondary' }
  | { type: 'chapter.turn'; delta: -1 | 1 }

export type FocusState = {
  context: FocusContext
  siteIndex: number
  ringIndex: number
}

export type GamepadButtonLike = {
  readonly pressed: boolean
  readonly value?: number
}

export type GamepadLike = {
  readonly id?: string
  readonly index?: number
  readonly connected?: boolean
  readonly mapping?: string
  readonly buttons: readonly (GamepadButtonLike | undefined)[]
  readonly axes: readonly number[]
}

export type EventTargetLike = {
  addEventListener(type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions): void
  removeEventListener(type: string, listener: EventListenerOrEventListenerObject, options?: boolean | EventListenerOptions): void
}

export type GamepadEnv = {
  getGamepads?: () => readonly (GamepadLike | null | undefined)[]
  window?: EventTargetLike
  document?: EventTargetLike & { readonly hidden?: boolean }
  requestAnimationFrame?: (cb: (now: number) => void) => number
  cancelAnimationFrame?: (id: number) => void
  now?: () => number
}

export type BindInputOptions = {
  root: HTMLElement
  canvas: HTMLCanvasElement
  getView: () => View | undefined
  getGame: () => Battle
  isAiming: () => boolean
  isRingOpen: () => boolean
  getActiveSite: () => number
  getOpenModal: () => HTMLElement | null
  getScreenContext?: () => 'splash' | 'intro' | 'title' | 'map' | 'battle'
  isAudioUnlocked?: () => boolean
  canTurnChapter?: () => boolean
  isSplashMuteFocused?: () => boolean
  getRingElement?: () => HTMLElement | null
  onAction: (action: InputAction, mode: InputMode) => void
  onModeChange?: (mode: InputMode) => void
  onPointerHover?: (x: number, y: number, pointerType: 'mouse' | 'touch') => void
  onPointerLeave?: () => void
  shouldSuppressPointer?: (event: PointerEvent) => boolean
  isExcludedFromTapSuppression?: (target: EventTarget | null) => boolean
  gamepadEnv?: GamepadEnv
  initialMode?: InputMode
}

export type InputController = (() => void) & {
  dispose(): void
  getMode(): InputMode
  setMode(mode: InputMode): void
  getFocus(): FocusState
  setFocus(next: Partial<{ siteIndex: number; ringIndex: number }>): void
  getFocusedRingAction(): string | null
  moveFocus(dx: AxisStep, dy: AxisStep, source: 'keys' | 'gamepad'): boolean
  sync(): void
  isGamepadConnected(): boolean
}
