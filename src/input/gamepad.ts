import type { AxisStep, GamepadEnv, GamepadLike, InputAction } from './types.ts'

export const STICK_DEADZONE = 0.38
export const REPEAT_INITIAL_MS = 300
export const REPEAT_INTERVAL_MS = 140
export const BUTTON_PRESS_THRESHOLD = 0.5

// Standard Gamepad layout (Xbox / PlayStation / Switch Pro / RG P01)
export const GAMEPAD_BUTTON = {
  A: 0,
  B: 1,
  X: 2,
  Y: 3,
  LB: 4,
  RB: 5,
  BACK: 8,
  START: 9,
  DPAD_UP: 12,
  DPAD_DOWN: 13,
  DPAD_LEFT: 14,
  DPAD_RIGHT: 15,
} as const

export type GamepadDriverOptions = {
  isAiming: () => boolean
  onAction: (action: InputAction) => void
  onConnectionChange?: (connected: boolean) => void
  env?: GamepadEnv
}

export type GamepadDriver = {
  poll(nowMs?: number): void
  isConnected(): boolean
  isPolling(): boolean
  dispose(): void
}

function isPressed(pad: GamepadLike, index: number): boolean {
  const btn = pad.buttons[index]
  if (!btn) return false
  if (btn.pressed) return true
  return typeof btn.value === 'number' && btn.value >= BUTTON_PRESS_THRESHOLD
}

export function normalizeStickAxis(raw: number, deadzone = STICK_DEADZONE): number {
  if (!Number.isFinite(raw)) return 0
  const abs = Math.abs(raw)
  if (abs < deadzone) return 0
  const scaled = (abs - deadzone) / (1 - deadzone)
  return Math.sign(raw) * Math.min(1, scaled)
}

export function readDirectionalInput(
  pad: GamepadLike,
  deadzone = STICK_DEADZONE,
): { dx: AxisStep; dy: AxisStep; axisX: number; axisY: number; fromStick: boolean } {
  let dx: AxisStep = 0
  let dy: AxisStep = 0
  if (isPressed(pad, GAMEPAD_BUTTON.DPAD_LEFT)) dx = -1
  else if (isPressed(pad, GAMEPAD_BUTTON.DPAD_RIGHT)) dx = 1
  if (isPressed(pad, GAMEPAD_BUTTON.DPAD_UP)) dy = -1
  else if (isPressed(pad, GAMEPAD_BUTTON.DPAD_DOWN)) dy = 1

  const rawX = pad.axes[0] ?? 0
  const rawY = pad.axes[1] ?? 0
  const axisX = normalizeStickAxis(rawX, deadzone)
  const axisY = normalizeStickAxis(rawY, deadzone)
  const fromStick = dx === 0 && dy === 0 && (axisX !== 0 || axisY !== 0)

  if (dx === 0 && axisX !== 0) dx = axisX < 0 ? -1 : 1
  if (dy === 0 && axisY !== 0) dy = axisY < 0 ? -1 : 1

  return { dx, dy, axisX: dx !== 0 && !fromStick ? dx : axisX, axisY: dy !== 0 && !fromStick ? dy : axisY, fromStick }
}

function readConnectedGamepads(env?: GamepadEnv): GamepadLike[] {
  const getter =
    env?.getGamepads ??
    (typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function'
      ? () => navigator.getGamepads()
      : undefined)
  if (!getter) return []
  try {
    const raw = getter()
    if (!raw) return []
    const pads: GamepadLike[] = []
    for (let i = 0; i < raw.length; i++) {
      const pad = raw[i]
      if (pad && pad.connected !== false && Array.isArray(pad.buttons)) {
        pads.push(pad)
      }
    }
    return pads
  } catch {
    return []
  }
}

function selectActiveGamepad(pads: readonly GamepadLike[]): GamepadLike | null {
  if (!pads.length) return null
  return pads.find((p) => p.mapping === 'standard') ?? pads[0] ?? null
}

export function createGamepadDriver(options: GamepadDriverOptions): GamepadDriver {
  const env = options.env
  const win = env?.window ?? (typeof window !== 'undefined' ? window : undefined)
  const doc = env?.document ?? (typeof document !== 'undefined' ? document : undefined)
  const raf =
    env?.requestAnimationFrame ??
    (typeof requestAnimationFrame === 'function' ? (cb) => requestAnimationFrame(cb) : undefined)
  const caf =
    env?.cancelAnimationFrame ??
    (typeof cancelAnimationFrame === 'function' ? (id) => cancelAnimationFrame(id) : undefined)
  const nowFn =
    env?.now ?? (typeof performance !== 'undefined' ? () => performance.now() : () => Date.now())

  let disposed = false
  let connected = false
  let frameId: number | null = null
  let lastPollMs: number | null = null
  const prevButtons = new Map<number, boolean>()
  let prevDirKey = '0,0'
  let nextRepeatAt = 0
  let syncBaselineOnNextPoll = false

  const trackedButtons = [
    GAMEPAD_BUTTON.A,
    GAMEPAD_BUTTON.B,
    GAMEPAD_BUTTON.X,
    GAMEPAD_BUTTON.Y,
    GAMEPAD_BUTTON.LB,
    GAMEPAD_BUTTON.RB,
    GAMEPAD_BUTTON.BACK,
    GAMEPAD_BUTTON.START,
  ] as const

  function resetState() {
    prevButtons.clear()
    prevDirKey = '0,0'
    nextRepeatAt = 0
    lastPollMs = null
  }

  function stopLoop() {
    if (frameId !== null) {
      caf?.(frameId)
      frameId = null
    }
    lastPollMs = null
  }

  function setConnected(next: boolean) {
    if (connected === next) return
    connected = next
    if (!connected) resetState()
    options.onConnectionChange?.(connected)
  }

  function syncLoop() {
    if (disposed) {
      stopLoop()
      return
    }
    const hidden = Boolean(doc?.hidden)
    if (connected && !hidden && raf) {
      if (frameId === null) {
        frameId = raf(tick)
      }
    } else {
      stopLoop()
    }
  }

  function dispatchButton(index: number) {
    switch (index) {
      case GAMEPAD_BUTTON.A:
        options.onAction(
          options.isAiming()
            ? { type: 'target.confirm', source: 'gamepad' }
            : { type: 'confirm', source: 'gamepad' },
        )
        break
      case GAMEPAD_BUTTON.B:
        options.onAction({ type: 'cancel', source: 'gamepad' })
        break
      case GAMEPAD_BUTTON.X:
        options.onAction({ type: 'context.secondary' })
        break
      case GAMEPAD_BUTTON.Y:
        options.onAction({ type: 'wave.launch' })
        break
      case GAMEPAD_BUTTON.LB:
        options.onAction({ type: 'speed.toggle' })
        break
      case GAMEPAD_BUTTON.RB:
        options.onAction({ type: 'skill.cycle', delta: 1 })
        break
      case GAMEPAD_BUTTON.BACK:
        options.onAction({ type: 'fullscreen.toggle' })
        break
      case GAMEPAD_BUTTON.START:
        options.onAction({ type: 'pause.toggle' })
        break
      default:
        break
    }
  }

  function poll(nowMs = nowFn()) {
    if (disposed || doc?.hidden) return
    const pads = readConnectedGamepads(env)
    const pad = selectActiveGamepad(pads)
    if (!pad) {
      setConnected(false)
      stopLoop()
      return
    }
    setConnected(true)

    const dt = lastPollMs === null ? 1 / 60 : Math.min(0.05, Math.max(1 / 120, (nowMs - lastPollMs) / 1000))
    lastPollMs = nowMs

    // After returning from document.hidden, capture currently held buttons as baseline
    // so a button held across background/foreground never fires as a fresh press.
    if (syncBaselineOnNextPoll) {
      syncBaselineOnNextPoll = false
      for (const idx of trackedButtons) {
        prevButtons.set(idx, isPressed(pad, idx))
      }
      return
    }

    // Edge-triggered action buttons
    for (const idx of trackedButtons) {
      const pressed = isPressed(pad, idx)
      const wasPressed = prevButtons.get(idx) ?? false
      prevButtons.set(idx, pressed)
      if (pressed && !wasPressed) {
        dispatchButton(idx)
      }
    }

    // Directional input (D-pad + left stick)
    const dir = readDirectionalInput(pad, STICK_DEADZONE)
    const dirKey = `${dir.dx},${dir.dy}`
    const aiming = options.isAiming()

    if (dir.dx === 0 && dir.dy === 0) {
      prevDirKey = '0,0'
      nextRepeatAt = 0
      return
    }

    if (aiming && dir.fromStick) {
      prevDirKey = dirKey
      nextRepeatAt = 0
      options.onAction({
        type: 'focus.move',
        dx: dir.dx,
        dy: dir.dy,
        source: 'gamepad',
        continuous: true,
        axisX: dir.axisX,
        axisY: dir.axisY,
        dt,
      })
      return
    }

    if (dirKey !== prevDirKey) {
      prevDirKey = dirKey
      nextRepeatAt = nowMs + (aiming ? 120 : REPEAT_INITIAL_MS)
      options.onAction({
        type: 'focus.move',
        dx: dir.dx,
        dy: dir.dy,
        source: 'gamepad',
        continuous: false,
        axisX: dir.axisX,
        axisY: dir.axisY,
        dt,
      })
    } else if (nowMs >= nextRepeatAt) {
      nextRepeatAt = nowMs + (aiming ? 55 : REPEAT_INTERVAL_MS)
      options.onAction({
        type: 'focus.move',
        dx: dir.dx,
        dy: dir.dy,
        source: 'gamepad',
        continuous: false,
        axisX: dir.axisX,
        axisY: dir.axisY,
        dt,
      })
    }
  }

  function tick(ts: number) {
    frameId = null
    if (disposed) return
    poll(Number.isFinite(ts) ? ts : nowFn())
    syncLoop()
  }

  const onConnected = () => {
    if (disposed) return
    setConnected(true)
    syncLoop()
  }

  const onDisconnected = () => {
    if (disposed) return
    const pads = readConnectedGamepads(env)
    setConnected(pads.length > 0)
    syncLoop()
  }

  const onVisibilityChange = () => {
    if (disposed) return
    if (doc?.hidden) {
      resetState()
      syncBaselineOnNextPoll = true
      stopLoop()
    } else {
      const pads = readConnectedGamepads(env)
      if (pads.length > 0) setConnected(true)
      syncLoop()
    }
  }

  win?.addEventListener('gamepadconnected', onConnected)
  win?.addEventListener('gamepaddisconnected', onDisconnected)
  doc?.addEventListener('visibilitychange', onVisibilityChange)

  // Initial probe for already-connected gamepads
  const initialPads = readConnectedGamepads(env)
  if (initialPads.length > 0) {
    setConnected(true)
    syncLoop()
  }

  return {
    poll,
    isConnected: () => connected,
    isPolling: () => frameId !== null,
    dispose() {
      if (disposed) return
      disposed = true
      stopLoop()
      resetState()
      win?.removeEventListener('gamepadconnected', onConnected)
      win?.removeEventListener('gamepaddisconnected', onDisconnected)
      doc?.removeEventListener('visibilitychange', onVisibilityChange)
    },
  }
}
