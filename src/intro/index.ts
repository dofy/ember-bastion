export { renderIntroFrame, renderTitleBackdrop } from './artwork.ts'
export { mountIntroCinematic, type IntroCinematicHandle, type IntroCinematicOptions } from './cinematic.ts'
export {
  createSceneGate,
  resolveInitialScene,
  type ReturnTarget,
  type SceneGate,
  type SceneGateOptions,
} from './scene-gate.ts'
export {
  createSplashController,
  isShortLandscapeViewport,
  isSplashActivatingKey,
  mountIntroSplash,
  SHORT_LANDSCAPE_CASTLE_SHIFT_PX,
  SHORT_LANDSCAPE_MAX_HEIGHT,
  SPLASH_FADE_MS,
  SPLASH_NON_ACTIVATING_KEYS,
  type IntroSplashHandle,
  type IntroSplashOptions,
  type SplashController,
  type SplashControllerOptions,
  type SplashEmbarkSource,
  type SplashKeyEventLike,
  type SplashPointerEventLike,
} from './splash.ts'
export {
  clampIntroTime,
  createIntroTimeline,
  getIntroBeat,
  hasSeenIntro,
  INTRO_ACTS,
  INTRO_DURATION,
  INTRO_SEEN_KEY,
  markIntroSeen,
  type IntroActId,
  type IntroActSpec,
  type IntroBeat,
  type IntroStorageLike,
  type IntroTimeline,
  type IntroTimelineOptions,
} from './storyboard.ts'
export {
  buildCrestSvg,
  mountTitleScreen,
  summarizeSaveProgress,
  type TitleProgressSummary,
  type TitleScreenHandle,
  type TitleScreenOptions,
} from './title.ts'
