import type { AudioChannel, AudioEngine, AudioSettings } from './types.ts'

export type AudioControlOptions = {
  container?: HTMLElement | null
}

export type AudioControlHandle = {
  root: HTMLDivElement
  toggleButton: HTMLButtonElement
  panel: HTMLDivElement
  isOpen(): boolean
  open(): void
  close(): void
  destroy(): void
}

const CHANNEL_ROWS: readonly { channel: AudioChannel; label: string }[] = [
  { channel: 'master', label: '总音量' },
  { channel: 'music', label: '音乐' },
  { channel: 'sfx', label: '音效' },
]

const ICON_SOUND_ON =
  '<svg viewBox="0 0 32 32" aria-hidden="true">' +
  '<path d="M5 12H11L19 6V26L11 20H5Z" fill="#ffda78"/>' +
  '<path d="M22.5 11.5C24.8 13.8 24.8 18.2 22.5 20.5" fill="none" stroke="#ffda78" stroke-width="2.6"/>' +
  '<path d="M25.5 8.5C29.2 12.2 29.2 19.8 25.5 23.5" fill="none" stroke="#e5a93b" stroke-width="2.4"/>' +
  '</svg>'

const ICON_SOUND_MUTED =
  '<svg viewBox="0 0 32 32" aria-hidden="true">' +
  '<path d="M5 12H11L19 6V26L11 20H5Z" fill="#b79b80"/>' +
  '<path d="M22 11L29 21M29 11L22 21" fill="none" stroke="#ff6c5c" stroke-width="3"/>' +
  '</svg>'

export function mountAudioControl(
  engine: AudioEngine,
  options: AudioControlOptions = {},
): AudioControlHandle {
  const container = options.container ?? document.querySelector('main') ?? document.body
  const root = document.createElement('div')
  root.id = 'audio-control'

  const toggleButton = document.createElement('button')
  toggleButton.id = 'audio-toggle'
  toggleButton.type = 'button'
  toggleButton.setAttribute('aria-label', '音频设置')
  toggleButton.setAttribute('aria-expanded', 'false')
  toggleButton.setAttribute('aria-controls', 'audio-panel')

  const panel = document.createElement('div')
  panel.id = 'audio-panel'
  panel.setAttribute('role', 'dialog')
  panel.setAttribute('aria-label', '音频设置')
  panel.hidden = true

  const head = document.createElement('div')
  head.className = 'audio-panel-head'
  const title = document.createElement('span')
  title.className = 'audio-panel-title'
  title.textContent = '声律调校'
  const closeButton = document.createElement('button')
  closeButton.id = 'audio-close'
  closeButton.type = 'button'
  closeButton.setAttribute('aria-label', '关闭音频设置')
  closeButton.textContent = '✕'
  head.append(title, closeButton)

  const rowsWrap = document.createElement('div')
  rowsWrap.className = 'audio-rows'

  const rowRefs = new Map<
    AudioChannel,
    {
      row: HTMLDivElement
      muteBtn: HTMLButtonElement
      input: HTMLInputElement
      valueEl: HTMLSpanElement
    }
  >()

  for (const { channel, label } of CHANNEL_ROWS) {
    const row = document.createElement('div')
    row.className = 'audio-row'
    row.dataset.channel = channel

    const muteBtn = document.createElement('button')
    muteBtn.className = 'audio-mute'
    muteBtn.type = 'button'
    muteBtn.dataset.mute = channel
    muteBtn.setAttribute('aria-label', label + '静音')

    const sliderWrap = document.createElement('label')
    sliderWrap.className = 'audio-slider-wrap'

    const meta = document.createElement('span')
    meta.className = 'audio-slider-meta'
    const labelEl = document.createElement('span')
    labelEl.className = 'audio-label'
    labelEl.textContent = label
    const valueEl = document.createElement('span')
    valueEl.className = 'audio-value'
    meta.append(labelEl, valueEl)

    const input = document.createElement('input')
    input.className = 'audio-range'
    input.type = 'range'
    input.min = '0'
    input.max = '100'
    input.step = '1'
    input.dataset.volume = channel
    input.setAttribute('aria-label', label)

    sliderWrap.append(meta, input)
    row.append(muteBtn, sliderWrap)
    rowsWrap.append(row)
    rowRefs.set(channel, { row, muteBtn, input, valueEl })
  }

  panel.append(head, rowsWrap)
  root.append(toggleButton, panel)
  container.append(root)

  function syncUi(settings: AudioSettings) {
    const masterSilent = settings.muted.master || settings.master <= 0
    toggleButton.dataset.muted = String(masterSilent)
    toggleButton.innerHTML = masterSilent ? ICON_SOUND_MUTED : ICON_SOUND_ON
    toggleButton.setAttribute('aria-label', masterSilent ? '音频设置（已静音）' : '音频设置')

    for (const { channel, label } of CHANNEL_ROWS) {
      const ref = rowRefs.get(channel)
      if (!ref) continue
      const muted = settings.muted[channel]
      const pct = Math.round(settings[channel] * 100)
      ref.row.dataset.muted = String(muted)
      ref.muteBtn.setAttribute('aria-pressed', String(muted))
      ref.muteBtn.setAttribute('aria-label', label + (muted ? '取消静音' : '静音'))
      ref.muteBtn.innerHTML =
        (muted ? ICON_SOUND_MUTED : ICON_SOUND_ON) + '<span class="audio-mute-text">静音</span>'
      ref.input.value = String(pct)
      ref.input.style.setProperty('--pct', pct + '%')
      ref.valueEl.textContent = muted ? '静音' : pct + '%'
    }
  }

  let openState = false

  function setOpen(next: boolean) {
    if (openState === next) return
    openState = next
    panel.hidden = !next
    toggleButton.setAttribute('aria-expanded', String(next))
  }

  // Prevent pointer/click events inside #audio-control from reaching the battle canvas.
  const stopBubble = (e: Event) => {
    e.stopPropagation()
  }
  const stopEvents = ['pointerdown', 'pointerup', 'click', 'dblclick'] as const
  for (const evt of stopEvents) {
    root.addEventListener(evt, stopBubble)
  }

  toggleButton.addEventListener('click', () => {
    engine.unlock()
    setOpen(!openState)
    engine.play('ui.click')
  })

  closeButton.addEventListener('click', () => {
    engine.unlock()
    setOpen(false)
    engine.play('ui.click')
  })

  for (const { channel } of CHANNEL_ROWS) {
    const ref = rowRefs.get(channel)!
    ref.muteBtn.addEventListener('click', () => {
      engine.unlock()
      engine.toggleMute(channel)
      engine.play('ui.click')
    })
    ref.input.addEventListener('input', () => {
      engine.unlock()
      const next = Number(ref.input.value) / 100
      engine.setVolume(channel, next)
    })
    ref.input.addEventListener('change', () => {
      engine.unlock()
      engine.play('ui.click')
    })
  }

  const onOutsidePointerDown = (e: Event) => {
    if (!openState) return
    const target = e.target as Node | null
    if (target && !root.contains(target)) {
      setOpen(false)
    }
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (!openState) return
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      setOpen(false)
      engine.play('ui.cancel')
      toggleButton.focus()
    }
  }

  document.addEventListener('pointerdown', onOutsidePointerDown)
  document.addEventListener('keydown', onKeyDown, true)

  const unsubscribe = engine.subscribe(syncUi)
  syncUi(engine.getSettings())

  return {
    root,
    toggleButton,
    panel,
    isOpen: () => openState,
    open: () => setOpen(true),
    close: () => setOpen(false),
    destroy() {
      unsubscribe()
      for (const evt of stopEvents) {
        root.removeEventListener(evt, stopBubble)
      }
      document.removeEventListener('pointerdown', onOutsidePointerDown)
      document.removeEventListener('keydown', onKeyDown, true)
      root.remove()
    },
  }
}
