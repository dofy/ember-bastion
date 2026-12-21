import type { FocusContext, InputMode } from './types.ts'

export type HintEntry = {
  key: string
  label: string
}

const HINT_MAP: Record<'keys' | 'gamepad', Record<FocusContext, readonly HintEntry[]>> = {
  keys: {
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

export function getHintsFor(mode: InputMode, context: FocusContext): readonly HintEntry[] {
  if (mode !== 'keys' && mode !== 'gamepad') return []
  return HINT_MAP[mode][context]
}

export function formatHintsText(mode: InputMode, context: FocusContext): string {
  return getHintsFor(mode, context)
    .map((h) => `${h.key} ${h.label}`)
    .join(' · ')
}

export type HintsUi = {
  hintsElement: HTMLDivElement
  update(mode: InputMode, context: FocusContext): void
  dispose(): void
}

export function mountHintsUi(container: HTMLElement): HintsUi {
  const hintsEl = document.createElement('div')
  hintsEl.id = 'input-hints'
  hintsEl.className = 'panel'
  hintsEl.setAttribute('aria-live', 'off')
  hintsEl.hidden = true

  container.append(hintsEl)

  let lastHintKey = ''

  return {
    hintsElement: hintsEl,
    update(mode, context) {
      const showHints = mode === 'keys' || mode === 'gamepad'
      const hintKey = showHints ? `${mode}:${context}` : 'hidden'
      if (hintKey === lastHintKey) return
      lastHintKey = hintKey
      hintsEl.hidden = !showHints
      if (!showHints) return
      hintsEl.dataset.context = context
      const entries = getHintsFor(mode, context)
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
      hintsEl.replaceChildren(...nodes)
    },
    dispose() {
      hintsEl.remove()
    },
  }
}
