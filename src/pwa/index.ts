export {
  createFullscreenController,
  isFullscreen,
  isFullscreenSupported,
  isIOS,
  isStandalone,
  syncVisualViewport,
  toggleFullscreen,
  type FullscreenController,
  type FullscreenControllerOptions,
  type FullscreenDocumentLike,
  type FullscreenElementLike,
  type FullscreenEnv,
  type FullscreenNavigatorLike,
  type FullscreenToggleOutcome,
  type FullscreenWindowLike,
} from './fullscreen.ts'
export {
  buildCacheName,
  CACHE_PREFIX,
  renderServiceWorkerSource,
  selectObsoleteCaches,
  shouldInterceptRequest,
} from './sw-core.ts'
export {
  registerServiceWorker,
  resolveSwUrl,
  shouldRegisterServiceWorker,
  type LocationLike,
  type RegisterSwOptions,
  type ServiceWorkerContainerLike,
  type ServiceWorkerLike,
  type ServiceWorkerRegistrationLike,
  type SwRegisterHandle,
  type SwUpdateState,
} from './sw-register.ts'
export { mountPwaControls, type PwaUiHandle, type PwaUiOptions } from './ui.ts'
