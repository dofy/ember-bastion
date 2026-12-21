import type { BattleEvent } from '../battle/events.ts'
import { createAudioEngine } from './engine.ts'
import type {
  AudioChannel,
  AudioEngine,
  AudioStateListener,
  AudioUnlockListener,
  MusicSceneId,
  MusicTrackId,
  SfxDetail,
  SfxId,
} from './types.ts'

export { createAudioEngine } from './engine.ts'
export { computeEffectiveGain, DEFAULT_AUDIO_SETTINGS, loadAudioSettings, saveAudioSettings, STORAGE_KEY } from './storage.ts'
export { eventToSfx } from './synth.ts'
export { mountAudioControl, type AudioControlHandle, type AudioControlOptions } from './ui.ts'
export {
  MUSIC_TRACK_IDS,
  SFX_IDS,
  type AudioChannel,
  type AudioEngine,
  type AudioEngineOptions,
  type AudioSettings,
  type AudioStateListener,
  type AudioUnlockListener,
  type MusicSceneId,
  type MusicTrackId,
  type SfxDetail,
  type SfxId,
  type StorageLike,
} from './types.ts'

let sharedEngine: AudioEngine | null = null

export function getAudioEngine(): AudioEngine {
  if (!sharedEngine) {
    sharedEngine = createAudioEngine()
  }
  return sharedEngine
}

export function play(sfxId: SfxId, detail?: SfxDetail): boolean {
  return getAudioEngine().play(sfxId, detail)
}

export function playMusic(trackId: MusicTrackId | null): void {
  getAudioEngine().playMusic(trackId)
}

export function playSfx(event: BattleEvent): boolean {
  return getAudioEngine().playSfx(event)
}

export function setMusicScene(scene: MusicSceneId): void {
  getAudioEngine().setMusicScene(scene)
}

export function unlock(): boolean {
  return getAudioEngine().unlock()
}

export function setPaused(paused: boolean): void {
  getAudioEngine().setPaused(paused)
}

export function getSettings() {
  return getAudioEngine().getSettings()
}

export function setVolume(channel: AudioChannel, value: number): void {
  getAudioEngine().setVolume(channel, value)
}

export function setMuted(channel: AudioChannel, muted: boolean): void {
  getAudioEngine().setMuted(channel, muted)
}

export function toggleMute(channel: AudioChannel = 'master'): boolean {
  return getAudioEngine().toggleMute(channel)
}

export function subscribe(listener: AudioStateListener): () => void {
  return getAudioEngine().subscribe(listener)
}

export function subscribeUnlock(listener: AudioUnlockListener): () => void {
  return getAudioEngine().subscribeUnlock(listener)
}

export function isUnlocked(): boolean {
  return getAudioEngine().isUnlocked()
}

export function dispose(): void {
  if (!sharedEngine) return
  sharedEngine.dispose()
  sharedEngine = null
}
