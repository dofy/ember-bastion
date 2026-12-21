import type { FocusContext, InputMode } from './types.ts'

export type HintEntry = {
  key: string
  label: string
}

export const AUDIO_UNLOCK_HINT = '点一下屏幕或按任意键开启声音'

const HINT_MAP: Record<'keys' | 'gamepad', Record<FocusContext, readonly HintEntry[]>> = {
  keys: {
    splash: [
      { key: '任意键', label: '启程' },
      { key: 'M', label: '静音' },
    ],
    intro: [
      { key: 'Esc / Space / Enter', label: '跳过开场' },
      { key: 'Alt+F', label: '全屏' },
    ],
    title: [
      { key: '方向 / Tab', label: '选择' },
      { key: 'Enter', label: '确认' },
      { key: 'Alt+F', label: '全屏' },
    ],
    map: [
      { key: '方向', label: '选关' },
      { key: 'Enter', label: '查看简报' },
      { key: 'Esc', label: '返回' },
    ],
    battlefield: [
      { key: '方向', label: '选位' },
      { key: 'Enter', label: '确认' },
      { key: '1-4', label: '建塔' },
      { key: 'F', label: '技能' },
      { key: 'V', label: '倍速' },
      { key: 'Alt+F', label: '全屏' },
    ],
    ring: [
      { key: '方向', label: '选操作' },
      { key: 'Enter', label: '确认' },
      { key: '1-4/U/S/R', label: '快捷' },
      { key: 'Esc', label: '关闭' },
    ],
    aim: [
      { key: '方向', label: '瞄准' },
      { key: 'Enter', label: '释放' },
      { key: 'F', label: '切换' },
      { key: 'Esc', label: '取消' },
    ],
    modal: [
      { key: '方向', label: '切换' },
      { key: 'Enter', label: '确认' },
      { key: 'Esc', label: '返回' },
    ],
    ended: [
      { key: 'Enter', label: '重新挑战' },
      { key: 'Alt+F', label: '全屏' },
    ],
  },
  gamepad: {
    splash: [
      { key: 'A', label: '确认' },
      { key: 'Start', label: '启程' },
      { key: 'X', label: '静音' },
    ],
    intro: [
      { key: 'A / B / Start', label: '跳过开场' },
    ],
    title: [
      { key: '十字键/摇杆', label: '选择' },
      { key: 'A', label: '确认' },
    ],
    map: [
      { key: '十字键/摇杆', label: '选关' },
      { key: 'A', label: '查看简报' },
      { key: 'B', label: '返回' },
    ],
    battlefield: [
      { key: '十字键/摇杆', label: '移动' },
      { key: 'A', label: '确认' },
      { key: 'B', label: '取消' },
      { key: 'LB', label: '倍速' },
      { key: 'RB', label: '技能' },
      { key: 'Y', label: '发波' },
    ],
    ring: [
      { key: '十字键/摇杆', label: '选操作' },
      { key: 'A', label: '预览/确认' },
      { key: 'B', label: '关闭' },
      { key: 'X', label: '快捷' },
    ],
    aim: [
      { key: '摇杆/十字键', label: '瞄准' },
      { key: 'A', label: '释放' },
      { key: 'RB', label: '切换' },
      { key: 'B', label: '取消' },
    ],
    modal: [
      { key: '十字键/摇杆', label: '切换' },
      { key: 'A', label: '确认' },
      { key: 'B', label: '返回' },
    ],
    ended: [
      { key: 'A', label: '重新挑战' },
      { key: 'Select', label: '全屏' },
    ],
  },
}

export type InputHintState = {
  audioLocked?: boolean
  topLayer?: boolean
  canTurnChapter?: boolean
  splashMuteFocused?: boolean
}

export type HintsUpdateOptions = InputHintState

export function getHintsFor(
  mode: InputMode,
  context: FocusContext,
  state?: Pick<InputHintState, 'canTurnChapter' | 'splashMuteFocused'>,
): readonly HintEntry[] {
  if (mode !== 'keys' && mode !== 'gamepad') return []
  if (context === 'splash' && state?.splashMuteFocused) {
    return mode === 'gamepad'
      ? [
          { key: 'A', label: '切换静音' },
          { key: 'Start', label: '启程' },
          { key: 'X', label: '静音' },
        ]
      : [
          { key: 'Enter / Space', label: '切换静音' },
          { key: 'M', label: '静音' },
          { key: 'Tab', label: '切焦点' },
        ]
  }
  if (context === 'map' && state?.canTurnChapter) {
    return mode === 'gamepad'
      ? [
          { key: '十字键/摇杆', label: '选关' },
          { key: 'A', label: '查看简报' },
          { key: 'LB/RB', label: '切章' },
          { key: 'B', label: '返回' },
        ]
      : [
          { key: '方向', label: '选关' },
          { key: 'Enter', label: '查看简报' },
          { key: 'Q/E', label: '切章' },
          { key: 'Esc', label: '返回' },
        ]
  }
  return HINT_MAP[mode][context]
}

export function formatHintsText(
  mode: InputMode,
  context: FocusContext,
  state: boolean | InputHintState = false,
): string {
  const opts: InputHintState = typeof state === 'boolean' ? { audioLocked: state } : state
  const base = getHintsFor(mode, context, opts)
    .map((h) => `${h.key} ${h.label}`)
    .join(' · ')
  if (mode === 'gamepad' && opts.audioLocked && base) {
    return `${base} · ${AUDIO_UNLOCK_HINT}`
  }
  return base
}

export type HintsUi = {
  hintsElement: HTMLDivElement
  update(mode: InputMode, context: FocusContext, options?: HintsUpdateOptions): void
  dispose(): void
}

type PopoverEl = HTMLDivElement & {
  showPopover?: () => void
  hidePopover?: () => void
}

export function mountHintsUi(container: HTMLElement): HintsUi {
  const hintsEl = document.createElement('div') as PopoverEl
  hintsEl.id = 'input-hints'
  hintsEl.className = 'panel'
  hintsEl.setAttribute('aria-live', 'off')
  hintsEl.hidden = true

  container.append(hintsEl)

  let lastHintKey = ''
  let inTopLayer = false

  function syncTopLayer(promote: boolean) {
    if (typeof hintsEl.showPopover !== 'function' || typeof hintsEl.hidePopover !== 'function') return
    if (promote) {
      hintsEl.setAttribute('popover', 'manual')
      try {
        if (inTopLayer) hintsEl.hidePopover()
        hintsEl.showPopover()
        inTopLayer = true
      } catch {
        inTopLayer = false
      }
    } else {
      if (inTopLayer) {
        try {
          hintsEl.hidePopover()
        } catch {
          // Ignore if already closed.
        }
        inTopLayer = false
      }
      hintsEl.removeAttribute('popover')
    }
  }

  return {
    hintsElement: hintsEl,
    update(mode, context, options) {
      const showHints = mode === 'keys' || mode === 'gamepad'
      const audioLocked = showHints && mode === 'gamepad' && Boolean(options?.audioLocked)
      const topLayer = showHints && Boolean(options?.topLayer)
      const canTurnChapter = showHints && context === 'map' && Boolean(options?.canTurnChapter)
      const splashMuteFocused = showHints && context === 'splash' && Boolean(options?.splashMuteFocused)
      const hintKey = showHints
        ? `${mode}:${context}:${audioLocked ? 'locked' : 'ready'}:${topLayer ? 'top' : 'norm'}:${canTurnChapter ? 'ch' : '1ch'}:${splashMuteFocused ? 'mute' : 'main'}`
        : 'hidden'
      if (hintKey === lastHintKey) return
      lastHintKey = hintKey

      if (!showHints) {
        syncTopLayer(false)
        hintsEl.hidden = true
        delete hintsEl.dataset.audioLocked
        delete hintsEl.dataset.topLayer
        return
      }

      hintsEl.hidden = false
      hintsEl.dataset.context = context
      if (audioLocked) hintsEl.dataset.audioLocked = 'true'
      else delete hintsEl.dataset.audioLocked
      if (topLayer) hintsEl.dataset.topLayer = 'true'
      else delete hintsEl.dataset.topLayer

      const entries = getHintsFor(mode, context, { canTurnChapter, splashMuteFocused })
      const nodes: Node[] = []
      entries.forEach((entry, idx) => {
        if (idx > 0) {
          const sep = document.createElement('span')
          sep.className = 'hint-sep'
          sep.textContent = '·'
          nodes.push(sep)
        }
        const item = document.createElement('span')
        item.className = 'hint-item'
        const kbd = document.createElement('kbd')
        kbd.textContent = entry.key
        const label = document.createElement('span')
        label.textContent = entry.label
        item.append(kbd, label)
        nodes.push(item)
      })

      if (audioLocked) {
        if (nodes.length > 0) {
          const sep = document.createElement('span')
          sep.className = 'hint-sep'
          sep.textContent = '·'
          nodes.push(sep)
        }
        const audioItem = document.createElement('span')
        audioItem.className = 'hint-item hint-audio-unlock'
        audioItem.textContent = AUDIO_UNLOCK_HINT
        nodes.push(audioItem)
      }

      hintsEl.replaceChildren(...nodes)
      syncTopLayer(topLayer)
    },
    dispose() {
      syncTopLayer(false)
      hintsEl.remove()
    },
  }
}
