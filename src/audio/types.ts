import type { BattleEvent, DamageSource, TowerKind } from '../battle/events.ts'

export type AudioChannel = 'master' | 'music' | 'sfx'

export const MUSIC_TRACK_IDS = ['title', 'map', 'battle', 'boss', 'victory', 'defeat'] as const
export type MusicTrackId = (typeof MUSIC_TRACK_IDS)[number]

export type MusicSceneId = 'intro' | MusicTrackId

export const SFX_IDS = [
  'tower.build',
  'tower.upgrade',
  'tower.sell',
  'tower.rally',
  'tower.fire.bow',
  'tower.fire.camp',
  'tower.fire.magic',
  'tower.fire.mortar',
  'enemy.hit.bow',
  'enemy.hit.camp',
  'enemy.hit.magic',
  'enemy.hit.mortar',
  'enemy.hit.hero',
  'enemy.hit.spell',
  'enemy.death',
  'enemy.leak',
  'wave.start',
  'wave.boss',
  'battle.win',
  'battle.lose',
  'hero.move',
  'hero.skill',
  'spell.cast',
  'ui.click',
  'ui.cancel',
  'ui.deny',
] as const
export type SfxId = (typeof SFX_IDS)[number]

export type SfxDetail = {
  skillId?: string
  towerKind?: TowerKind
  sourceKind?: DamageSource
  isBoss?: boolean
  wave?: number
  level?: number
  gain?: number
}

export type AudioSettings = {
  master: number
  music: number
  sfx: number
  muted: {
    master: boolean
    music: boolean
    sfx: boolean
  }
}

export type AudioStateListener = (settings: AudioSettings) => void
export type AudioUnlockListener = (unlocked: boolean) => void

export type StorageLike = Pick<Storage, 'getItem' | 'setItem'>

export type AudioEngineOptions = {
  createContext?: () => AudioContext
  storage?: StorageLike | null
  window?: Window | null
  document?: Document | null
  now?: () => number
  random?: () => number
  autoAttach?: boolean
}

export type AudioEngine = {
  play(sfxId: SfxId, detail?: SfxDetail): boolean
  playMusic(trackId: MusicTrackId | null): void
  playSfx(event: BattleEvent): boolean
  setMusicScene(scene: MusicSceneId): void
  unlock(): boolean
  setPaused(paused: boolean): void
  getSettings(): AudioSettings
  setVolume(channel: AudioChannel, value: number): void
  setMuted(channel: AudioChannel, muted: boolean): void
  toggleMute(channel?: AudioChannel): boolean
  subscribe(listener: AudioStateListener): () => void
  subscribeUnlock(listener: AudioUnlockListener): () => void
  getActiveTrack(): MusicTrackId | null
  getContextState(): AudioContextState | 'uninitialized' | 'interrupted'
  getCurrentTime(): number
  isMusicPlaying(): boolean
  isUnlocked(): boolean
  isPaused(): boolean
  dispose(): void
}
