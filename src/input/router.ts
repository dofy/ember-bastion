import type { InputAction, InputMode } from './types.ts'

export type InputSceneKey =
  | 'layer:fullscreen'
  | 'layer:audio'
  | 'layer:briefing'
  | 'layer:pause'
  | 'layer:result'
  | 'layer:achievements'
  | 'layer:bestiary'
  | 'layer:skills'
  | 'screen:battle'
  | 'screen:map'
  | 'screen:title'
  | 'screen:intro'
  | 'screen:splash'

export type SceneActionHandler = (action: InputAction, mode: InputMode) => boolean | void

export type SceneActionRouterOptions = {
  resolveScene: () => InputSceneKey
  handlers?: Partial<Record<InputSceneKey, SceneActionHandler>>
  globalHandler?: SceneActionHandler
  fallbackHandler?: SceneActionHandler
}

export type SceneActionRouter = {
  resolveScene(): InputSceneKey
  register(scene: InputSceneKey, handler: SceneActionHandler): () => void
  dispatch(action: InputAction, mode: InputMode): boolean
}

/**
 * Decoupled scene/layer input action router.
 * Routes unified InputActions to the topmost active layer or screen handler,
 * allowing World Map (`screen:map`), Title (`screen:title`), Intro (`screen:intro`),
 * and modal overlays (`layer:*`) to plug in without editing core input drivers.
 */
export function createSceneActionRouter(options: SceneActionRouterOptions): SceneActionRouter {
  const table = new Map<InputSceneKey, SceneActionHandler>()
  if (options.handlers) {
    for (const [key, handler] of Object.entries(options.handlers)) {
      if (handler) table.set(key as InputSceneKey, handler)
    }
  }

  return {
    resolveScene: () => options.resolveScene(),
    register(scene, handler) {
      table.set(scene, handler)
      return () => {
        if (table.get(scene) === handler) table.delete(scene)
      }
    },
    dispatch(action, mode) {
      if (options.globalHandler?.(action, mode) === true) return true
      const scene = options.resolveScene()
      const handler = table.get(scene) ?? options.fallbackHandler
      if (!handler) return false
      return handler(action, mode) !== false
    },
  }
}
