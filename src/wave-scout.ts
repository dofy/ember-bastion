import type { InputMode } from './input/types.ts'

export type WavePointerType = 'touch' | 'mouse' | 'pen' | ''

export type WaveScoutOutcome = 'open' | 'launch' | 'noop'

/**
 * Pure interaction state machine for #incoming + #scout wave preview & launch.
 * - Touch: 1st tap on #incoming opens #scout (armed, never launches); 2nd tap on #incoming
 *   or tapping #summon inside #scout launches and closes; outside tap/Esc closes without launching.
 * - Mouse / Pen: hover previews #scout; direct click on #incoming or #summon launches immediately.
 * - Keys / Gamepad: Space / Y launches immediately and closes #scout if open.
 */
export class WaveScoutState {
  open = false
  armed = false

  clickIncoming(pointerType: WavePointerType, inputMode: InputMode): WaveScoutOutcome {
    const isTouch = pointerType === 'touch' || (pointerType === '' && inputMode === 'touch')
    if (isTouch) {
      if (!this.armed) {
        this.open = true
        this.armed = true
        return 'open'
      }
      this.open = false
      this.armed = false
      return 'launch'
    }
    this.open = false
    this.armed = false
    return 'launch'
  }

  clickSummon(): WaveScoutOutcome {
    this.open = false
    this.armed = false
    return 'launch'
  }

  hoverEnter(pointerType: WavePointerType): boolean {
    if (pointerType === 'touch') return false
    if (this.open) return false
    this.open = true
    this.armed = false
    return true
  }

  hoverLeave(pointerType: WavePointerType): boolean {
    if (pointerType === 'touch' || this.armed || !this.open) return false
    this.open = false
    return true
  }

  dismiss(): boolean {
    if (!this.open && !this.armed) return false
    this.open = false
    this.armed = false
    return true
  }
}
