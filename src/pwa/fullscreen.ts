export type FullscreenToggleOutcome = 'entered' | 'exited' | 'standalone' | 'unsupported' | 'failed'

export type FullscreenElementLike = {
  requestFullscreen?: () => Promise<void> | void
  webkitRequestFullscreen?: () => Promise<void> | void
  style?: {
    setProperty(name: string, value: string): void
    removeProperty(name: string): void
  }
  setAttribute?: (name: string, value: string) => void
  removeAttribute?: (name: string) => void
  getBoundingClientRect?: () => { width: number; height: number }
}

export type FullscreenDocumentLike = {
  documentElement?: FullscreenElementLike
  fullscreenEnabled?: boolean
  webkitFullscreenEnabled?: boolean
  fullscreenElement?: Element | null
  webkitFullscreenElement?: Element | null
  exitFullscreen?: () => Promise<void> | void
  webkitExitFullscreen?: () => Promise<void> | void
  addEventListener(type: string, listener: () => void): void
  removeEventListener(type: string, listener: () => void): void
}

export type FullscreenNavigatorLike = {
  userAgent?: string
  platform?: string
  maxTouchPoints?: number
  standalone?: boolean
}

export type VisualViewportLike = {
  width?: number
  height?: number
  offsetTop?: number
  offsetLeft?: number
  scale?: number
  addEventListener(type: string, listener: () => void): void
  removeEventListener(type: string, listener: () => void): void
}

export type FullscreenWindowLike = {
  innerWidth?: number
  innerHeight?: number
  screen?: {
    width?: number
    height?: number
  }
  matchMedia?: (query: string) => { matches: boolean }
  visualViewport?: VisualViewportLike | null
  addEventListener(type: string, listener: () => void): void
  removeEventListener(type: string, listener: () => void): void
  requestAnimationFrame?: (cb: () => void) => number
  cancelAnimationFrame?: (id: number) => void
  setTimeout?: (cb: () => void, ms: number) => number
  clearTimeout?: (id: number) => void
}

export type FullscreenEnv = {
  doc?: FullscreenDocumentLike
  win?: FullscreenWindowLike
  nav?: FullscreenNavigatorLike
  target?: FullscreenElementLike
}

function defaultDoc(env?: FullscreenEnv): FullscreenDocumentLike | undefined {
  return env?.doc ?? (typeof document !== 'undefined' ? (document as unknown as FullscreenDocumentLike) : undefined)
}

function defaultWin(env?: FullscreenEnv): FullscreenWindowLike | undefined {
  return env?.win ?? (typeof window !== 'undefined' ? (window as unknown as FullscreenWindowLike) : undefined)
}

function defaultNav(env?: FullscreenEnv): FullscreenNavigatorLike | undefined {
  return env?.nav ?? (typeof navigator !== 'undefined' ? (navigator as unknown as FullscreenNavigatorLike) : undefined)
}

export function isIOS(env?: FullscreenEnv): boolean {
  const nav = defaultNav(env)
  if (!nav) return false
  const ua = nav.userAgent ?? ''
  if (/iPhone|iPad|iPod/i.test(ua)) return true
  return nav.platform === 'MacIntel' && (nav.maxTouchPoints ?? 0) > 1
}

export function isStandalone(env?: FullscreenEnv): boolean {
  const nav = defaultNav(env)
  if (nav?.standalone === true) return true
  const win = defaultWin(env)
  if (win?.matchMedia) {
    if (win.matchMedia('(display-mode: fullscreen)').matches) return true
    if (win.matchMedia('(display-mode: standalone)').matches) return true
  }
  return false
}

export function isFullscreen(env?: FullscreenEnv): boolean {
  const doc = defaultDoc(env)
  if (!doc) return false
  return Boolean(doc.fullscreenElement || doc.webkitFullscreenElement)
}

export function isFullscreenSupported(env?: FullscreenEnv): boolean {
  const doc = defaultDoc(env)
  if (!doc) return false
  const target = env?.target ?? doc.documentElement
  if (!target) return false
  const enabled = doc.fullscreenEnabled === true || doc.webkitFullscreenEnabled === true
  const hasMethod =
    typeof target.requestFullscreen === 'function' ||
    typeof target.webkitRequestFullscreen === 'function'
  return enabled && hasMethod
}

export async function toggleFullscreen(env?: FullscreenEnv): Promise<FullscreenToggleOutcome> {
  const doc = defaultDoc(env)
  if (!doc) return 'unsupported'

  if (isFullscreen(env)) {
    try {
      if (typeof doc.exitFullscreen === 'function') {
        await doc.exitFullscreen()
      } else if (typeof doc.webkitExitFullscreen === 'function') {
        await doc.webkitExitFullscreen()
      } else {
        return 'unsupported'
      }
      return 'exited'
    } catch {
      return 'failed'
    }
  }

  if (isFullscreenSupported(env)) {
    const target = env?.target ?? doc.documentElement
    try {
      if (typeof target?.requestFullscreen === 'function') {
        await target.requestFullscreen()
      } else if (typeof target?.webkitRequestFullscreen === 'function') {
        await target.webkitRequestFullscreen()
      } else {
        return 'unsupported'
      }
      return 'entered'
    } catch {
      return isStandalone(env) ? 'standalone' : isIOS(env) ? 'unsupported' : 'failed'
    }
  }

  if (isStandalone(env)) return 'standalone'
  return 'unsupported'
}

export type FullscreenControllerOptions = FullscreenEnv & {
  onResize: () => void
  onStateChange?: (active: boolean) => void
}

export type FullscreenController = {
  isSupported(): boolean
  isFullscreen(): boolean
  isStandalone(): boolean
  isIOS(): boolean
  toggle(): Promise<FullscreenToggleOutcome>
  destroy(): void
}

export function syncVisualViewport(env?: FullscreenEnv): void {
  const doc = defaultDoc(env)
  const win = defaultWin(env)
  const root = doc?.documentElement
  const style = root?.style
  if (!style) return
  const vv = win?.visualViewport
  const scale = vv?.scale ?? 1
  const setFlag = (name: string, on: boolean) => {
    if (on) root?.setAttribute?.(name, 'true')
    else root?.removeAttribute?.(name)
  }
  const clearVvVars = () => {
    style.removeProperty('--vv-width')
    style.removeProperty('--vv-height')
    style.removeProperty('--vv-top')
    style.removeProperty('--vv-left')
    style.removeProperty('--vv-right-gap')
    style.removeProperty('--vv-bottom-gap')
  }

  const standalone = isStandalone(env)
  setFlag('data-standalone', standalone)

  const rawW = win?.innerWidth ?? vv?.width ?? 0
  const rawH = win?.innerHeight ?? vv?.height ?? 0
  let standaloneHeightPx: number | null = null
  if (isIOS(env) && standalone && win?.screen?.width && win?.screen?.height && rawW > 0 && rawH > 0) {
    const sw = win.screen.width
    const sh = win.screen.height
    const landscape = rawW >= rawH
    const expectedW = landscape ? Math.max(sw, sh) : Math.min(sw, sh)
    const expectedH = landscape ? Math.min(sw, sh) : Math.max(sw, sh)
    const heightDiff = Math.round((expectedH - rawH) * 100) / 100
    if (Math.abs(rawW - expectedW) <= 2 && heightDiff >= 1 && heightDiff <= 160) {
      standaloneHeightPx = Math.round(expectedH * 100) / 100
    }
  }
  if (standaloneHeightPx !== null) {
    style.setProperty('--ios-standalone-h', `${standaloneHeightPx}px`)
  } else {
    style.removeProperty('--ios-standalone-h')
  }

  const rootRect = root?.getBoundingClientRect?.()

  if (standalone) {
    clearVvVars()
    if (Math.abs(scale - 1) >= 0.02) {
      setFlag('data-vv-portrait-compact', false)
      setFlag('data-vv-ultra-short', false)
      setFlag('data-vv-short', false)
      setFlag('data-vv-compact-h', false)
      return
    }
    const effW = Math.max(rawW, rootRect?.width ?? 0)
    const effH = standaloneHeightPx ?? Math.max(rawH, rootRect?.height ?? 0)
    setFlag('data-vv-portrait-compact', effH > 0 && effH > effW && effH <= 705)
    setFlag('data-vv-ultra-short', effH > 0 && effH <= 305)
    setFlag('data-vv-short', effH > 0 && effH <= 340)
    setFlag('data-vv-compact-h', effH > 0 && effH <= 480)
    return
  }

  if (!vv || !vv.width || !vv.height || Math.abs(scale - 1) >= 0.02) {
    clearVvVars()
    setFlag('data-vv-portrait-compact', false)
    setFlag('data-vv-ultra-short', false)
    setFlag('data-vv-short', false)
    setFlag('data-vv-compact-h', false)
    return
  }
  const stageW = Math.max(win?.innerWidth ?? 0, rootRect?.width ?? 0)
  const stageH = Math.max(win?.innerHeight ?? 0, rootRect?.height ?? 0)
  const top = Math.max(0, Math.round((vv.offsetTop ?? 0) * 100) / 100)
  const left = Math.max(0, Math.round((vv.offsetLeft ?? 0) * 100) / 100)
  const width = Math.round(vv.width * 100) / 100
  const height = Math.round(vv.height * 100) / 100
  const rightGap =
    stageW > 0 ? Math.max(0, Math.round((stageW - (left + width)) * 100) / 100) : 0
  const bottomGap =
    stageH > 0 ? Math.max(0, Math.round((stageH - (top + height)) * 100) / 100) : 0
  setFlag('data-vv-portrait-compact', height > width && height <= 705)
  setFlag('data-vv-ultra-short', height <= 305)
  setFlag('data-vv-short', height <= 340)
  setFlag('data-vv-compact-h', height <= 480)
  const matchesStage =
    top === 0 &&
    left === 0 &&
    stageW > 0 &&
    stageH > 0 &&
    Math.abs(width - stageW) < 0.5 &&
    Math.abs(height - stageH) < 0.5
  if (matchesStage) {
    clearVvVars()
    return
  }
  style.setProperty('--vv-width', `${width}px`)
  style.setProperty('--vv-height', `${height}px`)
  style.setProperty('--vv-top', `${top}px`)
  style.setProperty('--vv-left', `${left}px`)
  style.setProperty('--vv-right-gap', `${rightGap}px`)
  style.setProperty('--vv-bottom-gap', `${bottomGap}px`)
}

export function createFullscreenController(
  options: FullscreenControllerOptions,
): FullscreenController {
  const doc = defaultDoc(options)
  const win = defaultWin(options)
  const env: FullscreenEnv = {
    ...(options.doc ? { doc: options.doc } : {}),
    ...(options.win ? { win: options.win } : {}),
    ...(options.nav ? { nav: options.nav } : {}),
    ...(options.target ? { target: options.target } : {}),
  }

  let destroyed = false
  let pendingRaf: number | null = null
  const pendingTimers = new Set<number>()

  const scheduleTimer = (cb: () => void, ms: number): number => {
    const fn = win?.setTimeout
      ? (handler: () => void, delay: number) => win.setTimeout!(handler, delay)
      : (handler: () => void, delay: number) => Number(globalThis.setTimeout(handler, delay))
    let id = 0
    id = fn(() => {
      pendingTimers.delete(id)
      if (!destroyed) cb()
    }, ms)
    pendingTimers.add(id)
    return id
  }

  const clearAllTimers = () => {
    const clearFn = win?.clearTimeout
      ? (id: number) => win.clearTimeout!(id)
      : (id: number) => globalThis.clearTimeout(id)
    for (const id of pendingTimers) {
      clearFn(id)
    }
    pendingTimers.clear()
    if (pendingRaf !== null) {
      win?.cancelAnimationFrame?.(pendingRaf)
      pendingRaf = null
    }
  }

  const syncAndResize = () => {
    if (destroyed) return
    syncVisualViewport(env)
    options.onResize()
  }

  const scheduleSettle = (includeDelayedTimers: boolean) => {
    clearAllTimers()
    if (win?.requestAnimationFrame) {
      pendingRaf = win.requestAnimationFrame(() => {
        pendingRaf = null
        syncAndResize()
      })
    }
    if (includeDelayedTimers) {
      scheduleTimer(syncAndResize, 150)
      scheduleTimer(syncAndResize, 400)
    }
  }

  const triggerResize = (withDelayedSettle = false) => {
    if (destroyed) return
    syncVisualViewport(env)
    options.onResize()
    scheduleSettle(withDelayedSettle)
  }

  const onFsChange = () => {
    options.onStateChange?.(isFullscreen(env) || isStandalone(env))
    triggerResize(false)
  }

  const onViewportChange = () => {
    triggerResize(false)
  }

  const onOrientationOrPageShow = () => {
    triggerResize(true)
  }

  syncVisualViewport(env)
  scheduleSettle(true)
  doc?.addEventListener('fullscreenchange', onFsChange)
  doc?.addEventListener('webkitfullscreenchange', onFsChange)
  win?.addEventListener('resize', onViewportChange)
  win?.addEventListener('orientationchange', onOrientationOrPageShow)
  win?.addEventListener('pageshow', onOrientationOrPageShow)
  win?.addEventListener('load', onViewportChange)
  win?.visualViewport?.addEventListener('resize', onViewportChange)
  win?.visualViewport?.addEventListener('scroll', onViewportChange)

  return {
    isSupported: () => isFullscreenSupported(env),
    isFullscreen: () => isFullscreen(env),
    isStandalone: () => isStandalone(env),
    isIOS: () => isIOS(env),
    toggle: () => toggleFullscreen(env),
    destroy() {
      destroyed = true
      clearAllTimers()
      doc?.removeEventListener('fullscreenchange', onFsChange)
      doc?.removeEventListener('webkitfullscreenchange', onFsChange)
      win?.removeEventListener('resize', onViewportChange)
      win?.removeEventListener('orientationchange', onOrientationOrPageShow)
      win?.removeEventListener('pageshow', onOrientationOrPageShow)
      win?.removeEventListener('load', onViewportChange)
      win?.visualViewport?.removeEventListener('resize', onViewportChange)
      win?.visualViewport?.removeEventListener('scroll', onViewportChange)
    },
  }
}
