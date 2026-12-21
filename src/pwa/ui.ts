import type { SfxId } from '../audio/types.ts'
import { createFullscreenController, type FullscreenController } from './fullscreen.ts'
import { registerServiceWorker, type SwRegisterHandle, type SwUpdateState } from './sw-register.ts'

export type PwaUiOptions = {
  container?: HTMLElement | null
  pauseActions?: HTMLElement | null
  onResize: () => void
  isBattleActive: () => boolean
  onPlayUiSound?: (sfx: SfxId) => void
  onBeforeTipOpen?: () => void
  onTipClose?: () => void
  onBannerLayout?: (banner: HTMLDivElement, state: SwUpdateState) => void
  swUrl?: string
  baseUrl?: string
}

export type PwaUiHandle = {
  fullscreenButton: HTMLButtonElement
  dialogFullscreenButton: HTMLButtonElement | null
  tipDialog: HTMLDivElement
  updateBanner: HTMLDivElement
  fullscreen: FullscreenController
  sw: SwRegisterHandle
  isTipOpen(): boolean
  closeTip(): void
  toggleFullscreen(): Promise<void>
  notifyBattleStateChange(): void
  showUpdateBanner(state: SwUpdateState): void
  destroy(): void
}

const ICON_ENTER_FS =
  '<svg viewBox="0 0 32 32" aria-hidden="true">' +
  '<path d="M5 12V6H11M21 6H27V12M27 20V26H21M11 26H5V20" fill="none" stroke="#1e1714" stroke-width="5.6"/>' +
  '<path d="M5 12V6H11M21 6H27V12M27 20V26H21M11 26H5V20" fill="none" stroke="#ffda78" stroke-width="2.8"/>' +
  '</svg>'

const ICON_EXIT_FS =
  '<svg viewBox="0 0 32 32" aria-hidden="true">' +
  '<path d="M11 5V11H5M21 5V11H27M21 27V21H27M11 27V21H5" fill="none" stroke="#1e1714" stroke-width="5.6"/>' +
  '<path d="M11 5V11H5M21 5V11H27M21 27V21H27M11 27V21H5" fill="none" stroke="#ffda78" stroke-width="2.8"/>' +
  '</svg>'

const STOP_EVENTS = ['pointerdown', 'pointerup', 'click', 'dblclick'] as const

export function mountPwaControls(options: PwaUiOptions): PwaUiHandle {
  const container = options.container ?? document.querySelector('main') ?? document.body
  const playSound = (sfx: SfxId) => options.onPlayUiSound?.(sfx)

  // 1. Top-bar fullscreen button (hidden <= 360px via CSS; moved into pause dialog)
  const fullscreenButton = document.createElement('button')
  fullscreenButton.id = 'fullscreen-btn'
  fullscreenButton.type = 'button'
  fullscreenButton.className = 'panel'

  // 2. Narrow-screen fullscreen entry inside pause <dialog> (visible <= 360px)
  let dialogFullscreenButton: HTMLButtonElement | null = null
  if (options.pauseActions) {
    dialogFullscreenButton = document.createElement('button')
    dialogFullscreenButton.id = 'dialog-fullscreen-btn'
    dialogFullscreenButton.type = 'button'
    options.pauseActions.append(dialogFullscreenButton)
  }

  // 3. Non-<dialog> fullscreen / iOS Add-to-Home-Screen guide modal
  const tipDialog = document.createElement('div')
  tipDialog.id = 'fullscreen-tip'
  tipDialog.setAttribute('role', 'dialog')
  tipDialog.setAttribute('aria-modal', 'true')
  tipDialog.setAttribute('aria-labelledby', 'fullscreen-tip-title')
  tipDialog.hidden = true

  const tipCard = document.createElement('div')
  tipCard.className = 'pwa-tip-card panel'

  const tipBadge = document.createElement('small')
  tipBadge.className = 'pwa-tip-badge'
  tipBadge.textContent = '余烬堡垒　◆　全屏与安装'

  const tipTitle = document.createElement('h2')
  tipTitle.id = 'fullscreen-tip-title'

  const tipBody = document.createElement('div')
  tipBody.className = 'pwa-tip-body'

  const tipClose = document.createElement('button')
  tipClose.id = 'fullscreen-tip-close'
  tipClose.type = 'button'
  tipClose.className = 'pwa-action-primary'
  tipClose.textContent = '知道了'

  tipCard.append(tipBadge, tipTitle, tipBody, tipClose)
  tipDialog.append(tipCard)

  // 4. Non-blocking SW update banner (#pwa-update-banner, role="status")
  const updateBanner = document.createElement('div')
  updateBanner.id = 'pwa-update-banner'
  updateBanner.className = 'panel'
  updateBanner.setAttribute('role', 'status')
  updateBanner.setAttribute('aria-live', 'polite')
  updateBanner.hidden = true

  const updateText = document.createElement('span')
  updateText.className = 'pwa-update-text'

  const updateActions = document.createElement('div')
  updateActions.className = 'pwa-update-actions'

  const laterButton = document.createElement('button')
  laterButton.id = 'pwa-update-later'
  laterButton.type = 'button'
  laterButton.className = 'pwa-update-later'
  laterButton.textContent = '稍后'

  const applyButton = document.createElement('button')
  applyButton.id = 'pwa-update-apply'
  applyButton.type = 'button'
  applyButton.className = 'pwa-update-apply'
  applyButton.textContent = '立即刷新'

  updateActions.append(laterButton, applyButton)
  updateBanner.append(updateText, updateActions)

  container.append(fullscreenButton, updateBanner, tipDialog)

  let tipOpen = false

  const syncFullscreenUi = () => {
    const activeFs = fullscreen.isFullscreen()
    const standalone = fullscreen.isStandalone()
    const supported = fullscreen.isSupported()
    const effectiveFull = activeFs || standalone

    fullscreenButton.innerHTML = activeFs ? ICON_EXIT_FS : ICON_ENTER_FS
    fullscreenButton.dataset.fullscreen = String(activeFs)
    fullscreenButton.dataset.standalone = String(standalone)
    fullscreenButton.setAttribute('aria-pressed', String(effectiveFull))
    fullscreenButton.setAttribute(
      'aria-label',
      activeFs ? '退出全屏' : standalone ? '已处于全屏模式' : supported ? '进入全屏' : '全屏游玩指引',
    )

    if (dialogFullscreenButton) {
      dialogFullscreenButton.dataset.fullscreen = String(activeFs)
      dialogFullscreenButton.dataset.standalone = String(standalone)
      dialogFullscreenButton.textContent = activeFs
        ? '退出全屏'
        : standalone
          ? '已处于全屏'
          : supported
            ? '进入全屏'
            : '全屏指引'
    }
  }

  const fullscreen = createFullscreenController({
    onResize: options.onResize,
    onStateChange: () => syncFullscreenUi(),
  })

  const renderTipContent = (mode: 'ios' | 'unsupported' | 'standalone') => {
    tipBody.replaceChildren()
    if (mode === 'standalone') {
      tipTitle.textContent = '当前已处于全屏模式'
      const p = document.createElement('p')
      p.textContent = '你正在以主屏幕应用方式全屏游玩《余烬堡垒》，界面已自动贴合屏幕安全区并支持离线运行。'
      tipBody.append(p)
      return
    }

    tipTitle.textContent = mode === 'ios' ? '添加到主屏幕 · 全屏游玩' : '全屏游玩提示'
    const intro = document.createElement('p')
    intro.textContent =
      mode === 'ios'
        ? '当前 iOS 浏览器不支持网页全屏接口，可将《余烬堡垒》添加到主屏幕获得全屏与离线体验：'
        : '当前浏览器环境不支持网页全屏接口，建议通过浏览器菜单「添加到主屏幕 / 安装应用」全屏游玩：'
    const list = document.createElement('ol')
    list.className = 'pwa-tip-steps'
    const steps =
      mode === 'ios'
        ? [
            '轻点 Safari 底部工具栏的「分享」按钮（向上箭头方框）。',
            '在菜单中上滑，点击「添加到主屏幕」。',
            '点击右上角「添加」，再从桌面图标启动即可全屏畅玩。',
          ]
        : [
            '打开浏览器菜单，选择「安装应用」或「添加到主屏幕」。',
            '确认添加后，从主屏幕图标启动即可全屏并离线游玩。',
          ]
    for (const stepText of steps) {
      const li = document.createElement('li')
      li.textContent = stepText
      list.append(li)
    }
    tipBody.append(intro, list)
  }

  const openTip = (mode: 'ios' | 'unsupported' | 'standalone') => {
    renderTipContent(mode)
    if (tipOpen) {
      tipClose.focus()
      return
    }
    tipOpen = true
    tipDialog.hidden = false
    options.onBeforeTipOpen?.()
    tipClose.focus()
  }

  const closeTip = () => {
    if (!tipOpen) return
    tipOpen = false
    tipDialog.hidden = true
    options.onTipClose?.()
  }

  const showUpdateBanner = (state: SwUpdateState) => {
    updateBanner.hidden = !state.visible
    if (!state.visible) return
    updateBanner.dataset.mode = state.inBattle ? 'battle' : 'idle'
    const fullText = state.inBattle
      ? '新版本已就绪（当前对局不受影响）'
      : state.postBattleReminder
        ? '新版本已就绪，可立即刷新体验'
        : '发现新版本'
    updateBanner.dataset.fullText = fullText
    updateText.textContent = fullText
    options.onBannerLayout?.(updateBanner, state)
  }

  const sw = registerServiceWorker({
    isBattleActive: options.isBattleActive,
    onUpdateStateChange: showUpdateBanner,
    ...(options.swUrl !== undefined ? { swUrl: options.swUrl } : {}),
    ...(options.baseUrl !== undefined ? { baseUrl: options.baseUrl } : {}),
  })

  const handleToggleFullscreen = async () => {
    const outcome = await fullscreen.toggle()
    syncFullscreenUi()
    if (outcome === 'standalone') {
      openTip('standalone')
    } else if (outcome === 'unsupported' || outcome === 'failed') {
      openTip(fullscreen.isIOS() ? 'ios' : 'unsupported')
    }
  }

  // Stop events on PWA controls from bubbling down to canvas
  const stopBubble = (e: Event) => {
    e.stopPropagation()
  }
  const guardedNodes: HTMLElement[] = [fullscreenButton, updateBanner, tipDialog]
  for (const node of guardedNodes) {
    for (const evt of STOP_EVENTS) {
      node.addEventListener(evt, stopBubble)
    }
  }

  const onFsClick = () => {
    playSound('ui.click')
    void handleToggleFullscreen()
  }
  fullscreenButton.addEventListener('click', onFsClick)
  dialogFullscreenButton?.addEventListener('click', onFsClick)

  const onTipCloseClick = () => {
    playSound('ui.cancel')
    closeTip()
  }
  tipClose.addEventListener('click', onTipCloseClick)

  const onTipBackdropClick = (e: Event) => {
    if (e.target === tipDialog) {
      playSound('ui.cancel')
      closeTip()
    }
  }
  tipDialog.addEventListener('click', onTipBackdropClick)

  const onLaterClick = () => {
    playSound('ui.click')
    sw.dismissUpdate()
  }
  laterButton.addEventListener('click', onLaterClick)

  const onApplyClick = () => {
    playSound('ui.click')
    sw.applyUpdate()
  }
  applyButton.addEventListener('click', onApplyClick)

  const onKeyDown = (e: KeyboardEvent) => {
    if (!tipOpen) return
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      playSound('ui.cancel')
      closeTip()
    }
  }
  document.addEventListener('keydown', onKeyDown, true)

  syncFullscreenUi()

  return {
    fullscreenButton,
    dialogFullscreenButton,
    tipDialog,
    updateBanner,
    fullscreen,
    sw,
    isTipOpen: () => tipOpen,
    closeTip,
    toggleFullscreen: handleToggleFullscreen,
    notifyBattleStateChange: () => sw.notifyBattleStateChange(),
    showUpdateBanner,
    destroy() {
      fullscreen.destroy()
      sw.destroy()
      for (const node of guardedNodes) {
        for (const evt of STOP_EVENTS) {
          node.removeEventListener(evt, stopBubble)
        }
      }
      fullscreenButton.removeEventListener('click', onFsClick)
      dialogFullscreenButton?.removeEventListener('click', onFsClick)
      tipClose.removeEventListener('click', onTipCloseClick)
      tipDialog.removeEventListener('click', onTipBackdropClick)
      laterButton.removeEventListener('click', onLaterClick)
      applyButton.removeEventListener('click', onApplyClick)
      document.removeEventListener('keydown', onKeyDown, true)
      fullscreenButton.remove()
      dialogFullscreenButton?.remove()
      tipDialog.remove()
      updateBanner.remove()
    },
  }
}
