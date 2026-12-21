import type { Screen, Scenes } from '../campaign/scene.ts'
import type { MusicSceneId } from '../audio/types.ts'

export type ReturnTarget = 'title' | 'map' | 'pause' | 'result'

export type SceneGateOptions = {
  scenes: Scenes
  onEnterSplash?: () => void
  onLeaveSplash?: (next: Screen) => void
  onEnterIntro: () => void
  onLeaveIntro: () => void
  onEnterTitle: () => void
  onLeaveTitle: () => void
  onEnterBattle: () => void
  /**
   * Optional World Map hook (e.g. PR #10 `showMap()`).
   * Return `true` if a mounted World Map handled `'map'`; otherwise gracefully
   * falls back to entering `'battle'` via `onMapFallback`.
   */
  onEnterMap?: (returnTo: ReturnTarget) => boolean
  onMapFallback?: () => void
  onMusicScene: (scene: MusicSceneId) => void
  onSyncClock: () => void
  onSceneChanged?: (scene: Screen) => void
}

export function resolveInitialScene(seenIntro: boolean): 'splash' | 'title' {
  return seenIntro ? 'title' : 'splash'
}

export type SceneGate = {
  setScene(next: Screen): Screen
  onStart(): Screen
  getScene(): Screen
  getReturnTarget(): ReturnTarget | null
  setReturnTarget(target: ReturnTarget | null): void
}

/**
 * Decoupled scene state gate controlling transitions across:
 * `'intro' | 'title' | 'map' | 'battle'`.
 *
 * - Strictly keeps battle clock & battle input gated during `'intro'` and `'title'`.
 * - Tracks explicit return targets (`'title' | 'map' | 'pause' | 'result'`) for overlays
 *   like Briefing and World Map so cancelling never falls through into battle.
 * - Routes `'map'` to `onEnterMap` when available, or gracefully falls back to `'battle'`.
 * - Maps `'intro'` and `'title'` idempotently to `audio.setMusicScene('title')`.
 */
export function createSceneGate(options: SceneGateOptions): SceneGate {
  let returnTarget: ReturnTarget | null = null

  function setScene(requested: Screen): Screen {
    const prev = options.scenes.screen
    const prevBase = options.scenes.baseScreen

    if (requested === 'map') {
      const origin: ReturnTarget =
        prevBase === 'title' || prev === 'title'
          ? 'title'
          : options.scenes.top === 'result'
            ? 'result'
            : 'pause'
      if (options.onEnterMap?.(origin)) {
        returnTarget = origin
        options.onSyncClock()
        return 'map'
      }
    }

    const resolved: Screen = requested === 'map' ? 'battle' : requested

    if ((prev === 'splash' || prevBase === 'splash') && resolved !== 'splash') {
      options.onLeaveSplash?.(resolved)
    }
    if ((prev === 'intro' || prevBase === 'intro') && resolved !== 'intro') {
      options.onLeaveIntro()
    }
    if ((prev === 'title' || prevBase === 'title') && resolved !== 'title') {
      options.onLeaveTitle()
    }

    if (requested === 'map') {
      options.onMapFallback?.()
    }

    returnTarget = null
    options.scenes.enter(resolved)

    if (resolved === 'splash') {
      options.onEnterSplash?.()
    } else if (resolved === 'intro') {
      options.onMusicScene('title')
      options.onEnterIntro()
    } else if (resolved === 'title') {
      options.onMusicScene('title')
      options.onEnterTitle()
    } else {
      options.onMusicScene('battle')
      options.onEnterBattle()
    }

    options.onSyncClock()
    options.onSceneChanged?.(resolved)
    return resolved
  }

  return {
    setScene,
    onStart() {
      return setScene('map')
    },
    getScene: () => options.scenes.screen,
    getReturnTarget: () => returnTarget,
    setReturnTarget(target) {
      returnTarget = target
    },
  }
}
