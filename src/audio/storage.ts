import type { AudioSettings, StorageLike } from './types.ts'

export const STORAGE_KEY = 'ember-bastion:audio:v1'

export const DEFAULT_AUDIO_SETTINGS: Readonly<AudioSettings> = {
  master: 0.8,
  music: 0.55,
  sfx: 0.85,
  muted: {
    master: false,
    music: false,
    sfx: false,
  },
}

export function clampVolume(value: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  if (value <= 0) return 0
  if (value >= 1) return 1
  return Math.round(value * 1000) / 1000
}

export function cloneSettings(settings: AudioSettings): AudioSettings {
  return {
    master: settings.master,
    music: settings.music,
    sfx: settings.sfx,
    muted: {
      master: settings.muted.master,
      music: settings.muted.music,
      sfx: settings.muted.sfx,
    },
  }
}

export function computeEffectiveGain(settings: AudioSettings, channel: 'music' | 'sfx'): number {
  if (settings.muted.master || settings.muted[channel]) return 0
  return clampVolume(settings.master * settings[channel], 0)
}

function getDefaultStorage(): StorageLike | null {
  try {
    return typeof globalThis.localStorage !== 'undefined' ? globalThis.localStorage : null
  } catch {
    return null
  }
}

export function loadAudioSettings(storage: StorageLike | null | undefined = undefined): AudioSettings {
  const defaults = cloneSettings(DEFAULT_AUDIO_SETTINGS)
  const target = storage === undefined ? getDefaultStorage() : storage
  if (!target) return defaults
  try {
    const raw = target.getItem(STORAGE_KEY)
    if (!raw) return defaults
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return defaults
    const record = parsed as Record<string, unknown>
    const mutedRecord =
      record.muted && typeof record.muted === 'object' && !Array.isArray(record.muted)
        ? (record.muted as Record<string, unknown>)
        : {}
    return {
      master: clampVolume(record.master as number, defaults.master),
      music: clampVolume(record.music as number, defaults.music),
      sfx: clampVolume(record.sfx as number, defaults.sfx),
      muted: {
        master: typeof mutedRecord.master === 'boolean' ? mutedRecord.master : defaults.muted.master,
        music: typeof mutedRecord.music === 'boolean' ? mutedRecord.music : defaults.muted.music,
        sfx: typeof mutedRecord.sfx === 'boolean' ? mutedRecord.sfx : defaults.muted.sfx,
      },
    }
  } catch {
    return defaults
  }
}

export function saveAudioSettings(
  settings: AudioSettings,
  storage: StorageLike | null | undefined = undefined,
): void {
  const target = storage === undefined ? getDefaultStorage() : storage
  if (!target) return
  try {
    target.setItem(STORAGE_KEY, JSON.stringify(settings))
  } catch {
    // Ignore storage errors in private mode or restricted file:// origins.
  }
}
