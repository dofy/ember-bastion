export type SwUpdateState = {
  visible: boolean
  hasWaiting: boolean
  inBattle: boolean
  postBattleReminder: boolean
}

export type ServiceWorkerLike = {
  state: string
  postMessage(message: unknown): void
  addEventListener(type: string, listener: () => void): void
  removeEventListener?(type: string, listener: () => void): void
}

export type ServiceWorkerRegistrationLike = {
  installing: ServiceWorkerLike | null
  waiting: ServiceWorkerLike | null
  active: ServiceWorkerLike | null
  update(): Promise<void>
  addEventListener(type: string, listener: () => void): void
  removeEventListener?(type: string, listener: () => void): void
}

export type ServiceWorkerContainerLike = {
  controller: ServiceWorkerLike | null
  register(scriptUrl: string, options?: { scope?: string }): Promise<ServiceWorkerRegistrationLike>
  addEventListener(type: string, listener: () => void): void
  removeEventListener?(type: string, listener: () => void): void
}

export type LocationLike = {
  protocol: string
  href: string
  origin: string
  reload(): void
}

export type RegisterSwOptions = {
  isBattleActive: () => boolean
  onUpdateStateChange: (state: SwUpdateState) => void
  swUrl?: string
  baseUrl?: string
  serviceWorker?: ServiceWorkerContainerLike | null
  locationLike?: LocationLike
  reload?: () => void
}

export type SwRegisterHandle = {
  readonly registered: boolean
  readonly ready: Promise<ServiceWorkerRegistrationLike | null>
  hasUpdate(): boolean
  applyUpdate(): boolean
  dismissUpdate(): void
  notifyBattleStateChange(): void
  checkForUpdate(): Promise<void>
  destroy(): void
}

export function shouldRegisterServiceWorker(protocol: string): boolean {
  return protocol === 'http:' || protocol === 'https:'
}

export function resolveSwUrl(locationLike: Pick<LocationLike, 'href' | 'origin'>, baseUrl?: string): string {
  if (baseUrl) {
    const normalized = baseUrl.endsWith('/') ? baseUrl : baseUrl + '/'
    return new URL('sw.js', new URL(normalized, locationLike.origin)).href
  }
  return new URL('./sw.js', locationLike.href).href
}

export function registerServiceWorker(options: RegisterSwOptions): SwRegisterHandle {
  const loc: LocationLike | undefined =
    options.locationLike ?? (typeof window !== 'undefined' ? window.location : undefined)
  const swContainer: ServiceWorkerContainerLike | null | undefined =
    options.serviceWorker !== undefined
      ? options.serviceWorker
      : typeof navigator !== 'undefined' && 'serviceWorker' in navigator
        ? (navigator.serviceWorker as unknown as ServiceWorkerContainerLike)
        : null

  const reloadFn = options.reload ?? (() => loc?.reload())

  const state: SwUpdateState = {
    visible: false,
    hasWaiting: false,
    inBattle: false,
    postBattleReminder: false,
  }

  let registration: ServiceWorkerRegistrationLike | null = null
  let waitingWorker: ServiceWorkerLike | null = null
  let deferredDuringBattle = false
  let pendingReload = false
  let hasReloaded = false
  let destroyed = false
  const cleanups: (() => void)[] = []

  const emit = () => {
    if (destroyed) return
    options.onUpdateStateChange({ ...state })
  }

  if (!loc || !shouldRegisterServiceWorker(loc.protocol) || !swContainer) {
    return {
      registered: false,
      ready: Promise.resolve(null),
      hasUpdate: () => false,
      applyUpdate: () => false,
      dismissUpdate: () => {},
      notifyBattleStateChange: () => {},
      checkForUpdate: async () => {},
      destroy: () => {
        destroyed = true
      },
    }
  }

  const onControllerChange = () => {
    if (destroyed || !pendingReload || hasReloaded) return
    hasReloaded = true
    reloadFn()
  }
  swContainer.addEventListener('controllerchange', onControllerChange)
  cleanups.push(() => swContainer.removeEventListener?.('controllerchange', onControllerChange))

  const markWaiting = (worker: ServiceWorkerLike) => {
    if (destroyed) return
    waitingWorker = worker
    deferredDuringBattle = false
    state.hasWaiting = true
    state.inBattle = options.isBattleActive()
    state.visible = true
    state.postBattleReminder = false
    emit()
  }

  const attachInstalling = (worker: ServiceWorkerLike) => {
    const onStateChange = () => {
      if (destroyed) return
      if (worker.state === 'installed' && swContainer.controller) {
        markWaiting(registration?.waiting ?? worker)
      }
    }
    worker.addEventListener('statechange', onStateChange)
    cleanups.push(() => worker.removeEventListener?.('statechange', onStateChange))
  }

  const scriptUrl = options.swUrl ?? resolveSwUrl(loc, options.baseUrl)

  const ready = swContainer
    .register(scriptUrl)
    .then((reg) => {
      if (destroyed) return null
      registration = reg
      if (reg.waiting && swContainer.controller) {
        markWaiting(reg.waiting)
      }
      if (reg.installing) {
        attachInstalling(reg.installing)
      }
      const onUpdateFound = () => {
        if (destroyed || !reg.installing) return
        attachInstalling(reg.installing)
      }
      reg.addEventListener('updatefound', onUpdateFound)
      cleanups.push(() => reg.removeEventListener?.('updatefound', onUpdateFound))
      return reg
    })
    .catch(() => null)

  return {
    registered: true,
    ready,
    hasUpdate: () => waitingWorker !== null,
    applyUpdate() {
      const worker = registration?.waiting ?? waitingWorker
      if (!worker || destroyed) return false
      pendingReload = true
      worker.postMessage({ type: 'SKIP_WAITING' })
      return true
    },
    dismissUpdate() {
      if (!waitingWorker || destroyed) return
      deferredDuringBattle = options.isBattleActive()
      state.visible = false
      state.postBattleReminder = false
      emit()
    },
    notifyBattleStateChange() {
      if (!waitingWorker || destroyed) return
      const inBattle = options.isBattleActive()
      if (!state.visible && deferredDuringBattle && !inBattle) {
        deferredDuringBattle = false
        state.inBattle = false
        state.visible = true
        state.postBattleReminder = true
        emit()
        return
      }
      if (state.visible && state.inBattle !== inBattle) {
        state.inBattle = inBattle
        if (!inBattle) state.postBattleReminder = true
        emit()
      }
    },
    async checkForUpdate() {
      const reg = registration ?? (await ready)
      if (!reg || destroyed) return
      await reg.update().catch(() => {})
    },
    destroy() {
      destroyed = true
      for (const fn of cleanups.splice(0)) fn()
    },
  }
}
