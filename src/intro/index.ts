export { renderIntroFrame, renderTitleBackdrop } from './artwork.ts'
export { mountIntroCinematic, type IntroCinematicHandle, type IntroCinematicOptions } from './cinematic.ts'
export {
  createSceneGate,
  type ReturnTarget,
  type SceneGate,
  type SceneGateOptions,
} from './scene-gate.ts'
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
  mountTitleScreen,
  summarizeSaveProgress,
  type TitleProgressSummary,
  type TitleScreenHandle,
  type TitleScreenOptions,
} from './title.ts'
