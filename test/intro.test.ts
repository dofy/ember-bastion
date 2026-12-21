import { deepEqual, equal, ok } from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { createAudioEngine } from '../src/audio/index.ts'
import { Battle } from '../src/battle/game.ts'
import { Scenes } from '../src/campaign/scene.ts'
import { formatHintsText } from '../src/input/hints.ts'
import { createSceneActionRouter } from '../src/input/router.ts'
import {
  createIntroTimeline,
  createSceneGate,
  createSplashController,
  createSplashGestureGuard,
  createSplashKeyGuard,
  formatTitleBuildFooter,
  getIntroBeat,
  hasSeenIntro,
  INTRO_ACTS,
  INTRO_DURATION,
  INTRO_SEEN_KEY,
  isShortLandscapeViewport,
  isSplashActivatingKey,
  markIntroSeen,
  resolveInitialScene,
  resolveTitleBuildInfo,
  SHORT_LANDSCAPE_CASTLE_SHIFT_PX,
  SPLASH_CLICK_SWALLOW_MS,
  SPLASH_FADE_MS,
  SPLASH_ID_SWALLOW_MS,
  summarizeSaveProgress,
  TITLE_COPYRIGHT,
  type IntroStorageLike,
} from '../src/intro/index.ts'
import { fresh } from '../src/save/schema.ts'

class MemoryStorage implements IntroStorageLike {
  data = new Map<string, string>()
  getItem(key: string) {
    return this.data.get(key) ?? null
  }
  setItem(key: string, value: string) {
    this.data.set(key, value)
  }
}

test('20s intro storyboard matches art-spec §8.3 5-act timeline and completes automatically at 20.0s', () => {
  equal(INTRO_DURATION, 20)
  equal(INTRO_ACTS.length, 5)
  deepEqual(
    INTRO_ACTS.map((a) => [a.id, a.start, a.end, a.title]),
    [
      ['act-1', 0, 4, '盛世余晖'],
      ['act-2', 4, 8.5, '裂隙苏醒'],
      ['act-3', 8.5, 13, '灰烬大军'],
      ['act-4', 13, 17, '盟约集结'],
      ['act-5', 17, 20, '余烬再燃'],
    ],
  )

  // Key sampling checkpoints: 2s / 7s / 11s / 15s / 18.5s
  equal(getIntroBeat(0).act.id, 'act-1')
  ok(getIntroBeat(2).act.subtitle.includes('奥瑞利亚'))
  equal(getIntroBeat(7).act.id, 'act-2')
  ok(getIntroBeat(7).act.subtitle.includes('瓦尔科恩'))
  equal(getIntroBeat(11).act.id, 'act-3')
  ok(getIntroBeat(11).act.subtitle.includes('灰烬氏族'))
  equal(getIntroBeat(15).act.id, 'act-4')
  ok(getIntroBeat(15).act.subtitle.includes('余烬堡垒'))
  equal(getIntroBeat(18.5).act.id, 'act-5')
  equal(getIntroBeat(18.5).act.subtitle, '')
  equal(getIntroBeat(19.9).finished, false)
  equal(getIntroBeat(20).finished, true)

  // Timeline auto-completes at 20.0s and marks seen in storage
  const storage = new MemoryStorage()
  const finished: string[] = []
  const timeline = createIntroTimeline({
    storage,
    onFinish: (reason) => finished.push(reason),
  })

  equal(hasSeenIntro(storage), false)
  timeline.start()
  equal(timeline.isRunning(), true)

  for (let i = 0; i < 199; i++) {
    timeline.advance(0.1)
  }
  equal(timeline.isRunning(), true)
  equal(finished.length, 0)

  timeline.advance(0.15)
  equal(timeline.isRunning(), false)
  equal(timeline.getTime(), INTRO_DURATION)
  deepEqual(finished, ['completed'])
  equal(hasSeenIntro(storage), true)
  equal(storage.getItem(INTRO_SEEN_KEY), '1')
})

test('intro supports skipping at any time, pause/resume on hidden tab, replay, and storage fault tolerance', () => {
  const storage = new MemoryStorage()
  const finished: string[] = []
  const timeline = createIntroTimeline({
    storage,
    onFinish: (reason) => finished.push(reason),
  })

  // Pause (document.hidden) freezes progression; resume continues smoothly
  timeline.start()
  timeline.advance(0.2)
  const beforePause = timeline.getTime()
  timeline.pause()
  equal(timeline.isPaused(), true)
  timeline.advance(0.2)
  timeline.advance(0.2)
  equal(timeline.getTime(), beforePause)

  timeline.resume()
  equal(timeline.isPaused(), false)
  timeline.advance(0.2)
  ok(timeline.getTime() > beforePause)

  // Skip immediately completes, records seen flag, and ignores duplicate skips
  equal(timeline.skip(), true)
  equal(timeline.skip(), false)
  equal(timeline.isRunning(), false)
  deepEqual(finished, ['skipped'])
  equal(hasSeenIntro(storage), true)

  // Replay restarts cleanly from t = 0 even after seen
  timeline.start()
  equal(timeline.isRunning(), true)
  equal(timeline.getTime(), 0)
  timeline.advance(0.25)
  equal(timeline.getTime(), 0.25)

  // Throwing / unavailable storage never throws
  const brokenStorage: IntroStorageLike = {
    getItem() {
      throw new Error('SecurityError')
    },
    setItem() {
      throw new Error('QuotaExceededError')
    },
  }
  equal(hasSeenIntro(null), false)
  equal(hasSeenIntro(brokenStorage), false)
  equal(markIntroSeen(null), false)
  equal(markIntroSeen(brokenStorage), false)
})

test('setScene gates battle clock and battle input during intro/title and falls back map -> battle cleanly', () => {
  const scenes = new Scenes()
  const battle = new Battle()
  const log: string[] = []
  let clockRunning = false
  let introActive = false
  let titleActive = false

  const gate = createSceneGate({
    scenes,
    onEnterIntro: () => {
      introActive = true
      log.push('enter:intro')
    },
    onLeaveIntro: () => {
      introActive = false
      log.push('leave:intro')
    },
    onEnterTitle: () => {
      titleActive = true
      log.push('enter:title')
    },
    onLeaveTitle: () => {
      titleActive = false
      log.push('leave:title')
    },
    onEnterBattle: () => {
      log.push('enter:battle')
    },
    onMapFallback: () => {
      log.push('fallback:map->battle')
    },
    onMusicScene: (scene) => {
      log.push('music:' + scene)
    },
    onSyncClock: () => {
      clockRunning = scenes.fighting
    },
  })

  // Route input via SceneActionRouter to verify battle actions are isolated during intro/title
  let battleActionCount = 0
  let introSkipCount = 0
  let titleActionCount = 0
  const router = createSceneActionRouter({
    resolveScene: () => `screen:${scenes.screen}`,
    handlers: {
      'screen:intro': (action) => {
        if (action.type === 'confirm' || action.type === 'cancel') {
          introSkipCount++
          return true
        }
        return false
      },
      'screen:title': (action) => {
        if (action.type === 'focus.move' || action.type === 'confirm') {
          titleActionCount++
          return true
        }
        return false
      },
      'screen:battle': () => {
        battleActionCount++
        return true
      },
    },
  })

  // 1. Enter intro -> battle clock strictly stopped, battle input isolated
  equal(gate.setScene('intro'), 'intro')
  equal(scenes.screen, 'intro')
  equal(scenes.fighting, false)
  equal(clockRunning, false)
  equal(introActive, true)
  equal(titleActive, false)
  equal(battle.time, 0)
  router.dispatch({ type: 'tower.choose', slot: 1 }, 'keys')
  router.dispatch({ type: 'wave.launch' }, 'keys')
  equal(battleActionCount, 0)
  router.dispatch({ type: 'cancel', source: 'gamepad' }, 'gamepad')
  equal(introSkipCount, 1)

  // 2. Transition to title -> battle clock still stopped, battle input isolated
  equal(gate.setScene('title'), 'title')
  equal(scenes.screen, 'title')
  equal(scenes.fighting, false)
  equal(clockRunning, false)
  equal(introActive, false)
  equal(titleActive, true)
  equal(battle.time, 0)
  router.dispatch({ type: 'tower.choose', slot: 2 }, 'keys')
  router.dispatch({ type: 'speed.toggle' }, 'gamepad')
  equal(battleActionCount, 0)
  router.dispatch({ type: 'focus.move', dx: 0, dy: 1, source: 'gamepad' }, 'gamepad')
  equal(titleActionCount, 1)

  // 3. onStart() ('map' fallback) -> enters battle and starts battle clock
  equal(gate.onStart(), 'battle')
  equal(scenes.screen, 'battle')
  equal(scenes.fighting, true)
  equal(clockRunning, true)
  equal(introActive, false)
  equal(titleActive, false)
  router.dispatch({ type: 'wave.launch' }, 'keys')
  equal(battleActionCount, 1)

  deepEqual(log, [
    'music:title',
    'enter:intro',
    'leave:intro',
    'music:title',
    'enter:title',
    'leave:title',
    'fallback:map->battle',
    'music:battle',
    'enter:battle',
  ])

  // 4. When a World Map handler (PR #10 showMap) is wired, onStart() from title hands off with explicit returnTarget='title'
  // and layered back navigation (title -> map -> briefing -> map -> title) keeps battle clock frozen.
  const layeredScenes = new Scenes()
  let mapOrigin: string | null = null
  const gateWithMap = createSceneGate({
    scenes: layeredScenes,
    onEnterIntro: () => {},
    onLeaveIntro: () => {},
    onEnterTitle: () => {},
    onLeaveTitle: () => {},
    onEnterBattle: () => {},
    onEnterMap: (returnTo) => {
      mapOrigin = returnTo
      layeredScenes.open('map')
      return true
    },
    onMusicScene: () => {},
    onSyncClock: () => {},
  })
  gateWithMap.setScene('title')
  equal(gateWithMap.onStart(), 'map')
  equal(mapOrigin, 'title')
  equal(gateWithMap.getReturnTarget(), 'title')
  equal(layeredScenes.screen, 'map')
  equal(layeredScenes.baseScreen, 'title')
  equal(layeredScenes.fighting, false)

  layeredScenes.open('briefing')
  equal(layeredScenes.top, 'briefing')
  equal(layeredScenes.fighting, false)
  layeredScenes.back()
  equal(layeredScenes.top, 'map')
  equal(layeredScenes.screen, 'map')
  equal(layeredScenes.fighting, false)
  layeredScenes.back()
  equal(layeredScenes.top, undefined)
  equal(layeredScenes.screen, 'title')
  equal(layeredScenes.fighting, false)
})

test('title progress summary switches CTA between 开始守卫 and 继续征程 with star/badge readout', () => {
  const empty = fresh()
  const freshSummary = summarizeSaveProgress(empty)
  equal(freshSummary.hasProgress, false)
  equal(freshSummary.ctaLabel, '开始守卫')
  equal(freshSummary.badgeText, '')

  const progressed = fresh()
  progressed.campaignStars['stage-01'] = 3
  progressed.challengeBadges.heroic.push('stage-01')
  progressed.challengeBadges.iron.push('stage-01')
  const savedSummary = summarizeSaveProgress(progressed)
  equal(savedSummary.hasProgress, true)
  equal(savedSummary.ctaLabel, '继续征程')
  equal(savedSummary.totalStars, 3)
  ok(savedSummary.badgeText.includes('3 / 36'))
  ok(savedSummary.badgeText.includes('银翼 1'))
  ok(savedSummary.badgeText.includes('钢铁 1'))
})

test('first-visit splash flow: mute does not embark, valid gesture unlocks audio & fades 260ms without re-entry, return visit skips splash, replay goes straight to Act 1', () => {
  const storage = new MemoryStorage()
  const scenes = new Scenes()
  const battle = new Battle()

  // Minimal fake AudioContext to verify synchronous unlock & title track start on embark
  class MiniGain {
    gain = {
      value: 1,
      cancelScheduledValues() {},
      setTargetAtTime(v: number) {
        this.value = v
      },
      setValueAtTime(v: number) {
        this.value = v
      },
      linearRampToValueAtTime(v: number) {
        this.value = v
      },
      exponentialRampToValueAtTime(v: number) {
        this.value = v
      },
    }
    connect() {
      return this
    }
    disconnect() {}
  }
  class MiniCtx {
    state: AudioContextState = 'suspended'
    currentTime = 0
    sampleRate = 44100
    destination = new MiniGain()
    createGain() {
      return new MiniGain() as unknown as GainNode
    }
    createOscillator() {
      return {
        type: 'sine',
        frequency: new MiniGain().gain,
        detune: new MiniGain().gain,
        connect() {
          return this
        },
        start() {},
        stop() {},
      } as unknown as OscillatorNode
    }
    createBiquadFilter() {
      return {
        type: 'lowpass',
        frequency: new MiniGain().gain,
        Q: new MiniGain().gain,
        connect() {
          return this
        },
      } as unknown as BiquadFilterNode
    }
    createBuffer() {
      return { getChannelData: () => new Float32Array(1) } as unknown as AudioBuffer
    }
    createBufferSource() {
      return {
        buffer: null,
        connect() {
          return this
        },
        start() {},
        stop() {},
      } as unknown as AudioBufferSourceNode
    }
    resume() {
      this.state = 'running'
      this.currentTime += 0.05
      return Promise.resolve()
    }
    suspend() {
      this.state = 'suspended'
      return Promise.resolve()
    }
    close() {
      this.state = 'closed'
      return Promise.resolve()
    }
    addEventListener() {}
    removeEventListener() {}
  }

  let createdCtx: MiniCtx | null = null
  const audio = createAudioEngine({
    autoAttach: false,
    window: null,
    document: null,
    storage: null,
    createContext: () => {
      createdCtx = new MiniCtx()
      return createdCtx as unknown as AudioContext
    },
  })

  // Fake timer queue to deterministically test the 260ms fade-out
  let timerId = 0
  const timers = new Map<number, { fn: () => void; ms: number }>()
  let embarkCount = 0
  let exitCompleted = 0
  let splashShows = 0
  let introStarts = 0
  let titleEnters = 0

  const timeline = createIntroTimeline({
    storage,
    onFinish: () => {
      gate.setScene('title')
    },
  })

  const splash = createSplashController({
    fadeDurationMs: SPLASH_FADE_MS,
    setTimer(fn, ms) {
      const id = ++timerId
      timers.set(id, { fn, ms })
      return id
    },
    clearTimer(id) {
      timers.delete(id)
    },
    onShow() {
      splashShows++
    },
    onEmbark(source) {
      embarkCount++
      if (source !== 'gamepad') audio.unlock()
      gate.setScene('intro')
    },
    onExitComplete() {
      exitCompleted++
    },
  })

  const gate = createSceneGate({
    scenes,
    onEnterSplash: () => splash.show(),
    onLeaveSplash: (next) => {
      if (next === 'intro') splash.leave()
      else splash.hideImmediate()
    },
    onEnterIntro: () => {
      introStarts++
      timeline.start()
    },
    onLeaveIntro: () => {
      splash.hideImmediate()
      timeline.stop()
    },
    onEnterTitle: () => {
      titleEnters++
    },
    onLeaveTitle: () => {},
    onEnterBattle: () => {},
    onMusicScene: (scene) => audio.setMusicScene(scene),
    onSyncClock: () => {},
  })

  // 1. First visit -> enters splash, audio untouched, battle clock frozen (game.time === 0)
  equal(resolveInitialScene(hasSeenIntro(storage)), 'splash')
  equal(gate.setScene(resolveInitialScene(hasSeenIntro(storage))), 'splash')
  equal(scenes.screen, 'splash')
  equal(scenes.fighting, false)
  equal(battle.time, 0)
  equal(splash.isVisible(), true)
  equal(splash.isExiting(), false)
  equal(splashShows, 1)
  equal(audio.isUnlocked(), false)
  equal(audio.getContextState(), 'uninitialized')
  equal(audio.getActiveTrack(), null)

  // 2. Top-right mute button toggles master mute and NEVER triggers embark
  equal(audio.getSettings().muted.master, false)
  audio.toggleMute('master')
  equal(audio.getSettings().muted.master, true)
  equal(splash.handleSurfaceClick({ isTrusted: true }, true), false)
  equal(splash.handleKeyDown({ key: 'Enter', isTrusted: true }, true), false)
  equal(splash.handleKeyDown({ key: ' ', isTrusted: true }, true), false)
  equal(embarkCount, 0)
  equal(scenes.screen, 'splash')
  equal(splash.isVisible(), true)
  // Unmute back for audible intro
  audio.toggleMute('master')
  equal(audio.getSettings().muted.master, false)

  // 3. Non-activating keys & untrusted events never embark
  for (const key of [
    'Escape',
    'Shift',
    'Control',
    'Alt',
    'Meta',
    'Tab',
    'ArrowUp',
    'ArrowDown',
    'ArrowLeft',
    'ArrowRight',
    'm',
    'M',
  ]) {
    equal(isSplashActivatingKey({ key, isTrusted: true }), false, `${key} must not activate splash`)
    equal(splash.handleKeyDown({ key, isTrusted: true }), false)
  }
  equal(isSplashActivatingKey({ key: 'Enter', isTrusted: false }), false)
  equal(isSplashActivatingKey({ key: 'a', isTrusted: true, repeat: true }), false)
  equal(isSplashActivatingKey({ key: 'a', isTrusted: true, ctrlKey: true }), false)
  equal(isSplashActivatingKey({ key: 'f', isTrusted: true, altKey: true }), false)
  equal(splash.handleSurfaceClick({ isTrusted: false }, false), false)
  equal(embarkCount, 0)
  equal(scenes.screen, 'splash')
  equal(battle.time, 0)

  // 4. Valid surface click embarks: unlocks audio synchronously, starts 'title' track, enters intro Act 1, schedules 260ms fade
  equal(splash.handleSurfaceClick({ isTrusted: true }, false), true)
  equal(embarkCount, 1)
  equal(introStarts, 1)
  equal(scenes.screen, 'intro')
  equal(scenes.fighting, false)
  equal(battle.time, 0)
  equal(timeline.getBeat().act.id, 'act-1')
  equal(audio.isUnlocked(), true)
  equal(audio.getContextState(), 'running')
  equal(audio.getActiveTrack(), 'title')
  ok(createdCtx !== null)
  ok(audio.getCurrentTime() > 0)

  // 5. During 260ms fade-out, re-entry clicks / keys / embark are ignored
  equal(splash.isVisible(), true)
  equal(splash.isExiting(), true)
  equal(timers.size, 1)
  const [scheduledTimer] = Array.from(timers.values())
  equal(scheduledTimer?.ms, 260)
  equal(splash.handleSurfaceClick({ isTrusted: true }, false), false)
  equal(splash.handleKeyDown({ key: ' ', isTrusted: true }), false)
  equal(splash.embark('keys'), false)
  equal(embarkCount, 1)
  equal(introStarts, 1)

  // Complete 260ms fade-out
  scheduledTimer?.fn()
  equal(splash.isVisible(), false)
  equal(splash.isExiting(), false)
  equal(exitCompleted, 1)

  // 6. Skip intro -> writes seen flag -> enters title; return visit goes straight to title (no splash)
  equal(timeline.skip(), true)
  equal(hasSeenIntro(storage), true)
  equal(scenes.screen, 'title')
  equal(titleEnters, 1)
  equal(resolveInitialScene(hasSeenIntro(storage)), 'title')

  // Simulate reload on return visit
  equal(gate.setScene(resolveInitialScene(hasSeenIntro(storage))), 'title')
  equal(scenes.screen, 'title')
  equal(splashShows, 1)
  equal(splash.isVisible(), false)

  // 7. Replay intro from title goes directly to Act 1 without re-showing splash
  equal(gate.setScene('intro'), 'intro')
  equal(scenes.screen, 'intro')
  equal(timeline.getBeat().act.id, 'act-1')
  equal(timeline.getTime(), 0)
  equal(splashShows, 1)
  equal(splash.isVisible(), false)
  equal(introStarts, 2)

  // 8. Activating keyboard key ('a', ' ', 'Enter') embarks cleanly on a fresh splash visit
  equal(isSplashActivatingKey({ key: 'a', isTrusted: true }), true)
  equal(isSplashActivatingKey({ key: ' ', isTrusted: true }), true)
  equal(isSplashActivatingKey({ key: 'Enter', isTrusted: true }), true)
  equal(gate.setScene('splash'), 'splash')
  equal(splashShows, 2)
  equal(splash.handleKeyDown({ key: ' ', isTrusted: true }), true)
  equal(embarkCount, 2)
  equal(scenes.screen, 'intro')

  // 9. Gamepad splash hint (default & mute-focused) & short-landscape castle shift helper
  const padHintLocked = formatHintsText('gamepad', 'splash', true)
  ok(padHintLocked.includes('A 确认'))
  ok(padHintLocked.includes('Start 启程'))
  ok(padHintLocked.includes('X 静音'))
  ok(padHintLocked.includes('开启声音'))
  const padHintMuteFocus = formatHintsText('gamepad', 'splash', {
    audioLocked: true,
    splashMuteFocused: true,
  })
  ok(padHintMuteFocus.includes('A 切换静音'))
  ok(padHintMuteFocus.includes('Start 启程'))
  ok(padHintMuteFocus.includes('X 静音'))
  const keyHintMuteFocus = formatHintsText('keys', 'splash', { splashMuteFocused: true })
  ok(keyHintMuteFocus.includes('切换静音'))
  equal(SHORT_LANDSCAPE_CASTLE_SHIFT_PX, -12)
  equal(isShortLandscapeViewport(844, 390), true)
  equal(isShortLandscapeViewport(568, 320), true)
  equal(isShortLandscapeViewport(1280, 720), false)
  equal(isShortLandscapeViewport(390, 844), false)
  equal(isShortLandscapeViewport(320, 568), false)

  // 10. 260ms fade-out gates ALL follow-up inputs (skip, double-tap, same-frame A+Start, mute) and never writes intro-seen early
  const storage2 = new MemoryStorage()
  const scenes2 = new Scenes()
  const timers2 = new Map<number, () => void>()
  let timerSeq2 = 0
  let introInert = false
  let skipAttempts = 0
  let muteCount = 0
  let muteFocused = false

  const timeline2 = createIntroTimeline({
    storage: storage2,
    onFinish: () => gate2.setScene('title'),
  })
  const splash2 = createSplashController({
    fadeDurationMs: SPLASH_FADE_MS,
    setTimer(fn) {
      const id = ++timerSeq2
      timers2.set(id, fn)
      return id
    },
    clearTimer(id) {
      timers2.delete(id)
    },
    onExitStart() {
      introInert = true
    },
    onEmbark() {
      gate2.setScene('intro')
    },
    onExitComplete() {
      introInert = false
    },
  })
  const gate2 = createSceneGate({
    scenes: scenes2,
    onEnterSplash: () => splash2.show(),
    onLeaveSplash: (next) => {
      if (next === 'intro') splash2.leave()
      else splash2.hideImmediate()
    },
    onEnterIntro: () => timeline2.start(),
    onLeaveIntro: () => {
      splash2.hideImmediate()
      timeline2.stop()
    },
    onEnterTitle: () => {},
    onLeaveTitle: () => {},
    onEnterBattle: () => {},
    onMusicScene: () => {},
    onSyncClock: () => {},
  })

  const router2 = createSceneActionRouter({
    resolveScene: () => (splash2.isExiting() ? 'screen:splash' : `screen:${scenes2.screen}`),
    globalHandler: () => (splash2.isExiting() ? true : false),
    handlers: {
      'screen:splash': (action, mode) => {
        if (splash2.isExiting()) return true
        if (action.type === 'focus.move') {
          muteFocused = !muteFocused
          return true
        }
        if (action.type === 'context.secondary') {
          muteCount++
          return true
        }
        if (mode === 'gamepad' && action.type === 'confirm') {
          if (muteFocused) {
            muteCount++
            return true
          }
          splash2.embark('gamepad')
          return true
        }
        if (mode === 'gamepad' && action.type === 'pause.toggle') {
          splash2.embark('gamepad')
          return true
        }
        return true
      },
      'screen:intro': (action) => {
        if (action.type === 'confirm' || action.type === 'cancel' || action.type === 'pause.toggle') {
          skipAttempts++
          if (!splash2.isExiting()) timeline2.skip()
          return true
        }
        return false
      },
    },
  })

  gate2.setScene('splash')
  // Pure gamepad: X toggles mute without embarking
  router2.dispatch({ type: 'context.secondary' }, 'gamepad')
  equal(muteCount, 1)
  equal(scenes2.screen, 'splash')
  // Direction moves focus onto mute button -> A toggles mute without embarking!
  router2.dispatch({ type: 'focus.move', dx: 1, dy: 0, source: 'gamepad' }, 'gamepad')
  equal(muteFocused, true)
  router2.dispatch({ type: 'confirm', source: 'gamepad' }, 'gamepad')
  equal(muteCount, 2)
  equal(scenes2.screen, 'splash')
  // Start embarks unconditionally even while mute button is focused
  router2.dispatch({ type: 'pause.toggle' }, 'gamepad')
  equal(scenes2.screen, 'intro')
  equal(splash2.isExiting(), true)
  equal(introInert, true)
  // During 260ms exit fade, follow-up A / Start / Cancel / X / surface clicks are ALL swallowed
  router2.dispatch({ type: 'confirm', source: 'gamepad' }, 'gamepad')
  router2.dispatch({ type: 'cancel', source: 'gamepad' }, 'gamepad')
  router2.dispatch({ type: 'pause.toggle' }, 'gamepad')
  router2.dispatch({ type: 'context.secondary' }, 'gamepad')
  equal(skipAttempts, 0)
  equal(muteCount, 2)
  equal(scenes2.screen, 'intro')
  equal(hasSeenIntro(storage2), false)
  // After 260ms exit finishes, inert lifts and intro skip works cleanly
  for (const fn of timers2.values()) fn()
  equal(splash2.isExiting(), false)
  equal(introInert, false)
  router2.dispatch({ type: 'confirm', source: 'gamepad' }, 'gamepad')
  equal(skipAttempts, 1)
  equal(scenes2.screen, 'title')
  equal(hasSeenIntro(storage2), true)

  // 11. master === 0 keeps muted.master independent
  audio.setVolume('master', 0)
  equal(audio.getSettings().master, 0)
  equal(audio.getSettings().muted.master, false)
  audio.toggleMute('master')
  equal(audio.getSettings().muted.master, true)
  audio.toggleMute('master')
  equal(audio.getSettings().muted.master, false)
  equal(audio.getSettings().master, 0)

  audio.dispose()
  splash.dispose()
  splash2.dispose()
})

test('splash gesture guard blocks cross-boundary fade/mute-hold clicks, handles cancel/expiry/pointerId reuse and MouseEvent fallback', () => {
  let nowMs = 1000
  let timerSeq = 0
  const timers = new Map<number, { fn: () => void; at: number }>()
  const makeGuard = () =>
    createSplashGestureGuard({
      swallowTimeoutMs: SPLASH_CLICK_SWALLOW_MS,
      now: () => nowMs,
      setTimer(fn, ms) {
        const id = ++timerSeq
        timers.set(id, { fn, at: nowMs + ms })
        return id
      },
      clearTimer(id) {
        timers.delete(id)
      },
    })

  const guard = makeGuard()

  // 1. Normal first tap on splash -> NOT swallowed (allows synchronous AudioContext unlock & embark)
  guard.onPointerDown(
    { pointerId: 2, clientX: 760, clientY: 30 },
    { visible: true, exiting: false, targetIsMute: false },
  )
  equal(
    guard.onPointerUp(
      { pointerId: 2, clientX: 760, clientY: 30 },
      { visible: true, exiting: false, targetIsMute: false },
    ),
    false,
  )
  equal(guard.shouldSwallowClick({ pointerId: 2, clientX: 760, clientY: 30, detail: 1 }), false)
  equal(guard.getActivePointerCount(), 0)
  equal(guard.getPendingSwallowCount(), 0)

  // 2. Cross-boundary fade touch: pointerdown during exiting -> splash hides -> pointerup -> compat mousedown/mouseup/click ALL swallowed
  guard.onPointerDown(
    { pointerId: 3, clientX: 760, clientY: 30 },
    { visible: true, exiting: true, targetIsMute: false },
  )
  equal(guard.getActivePointerCount(), 1)
  // Splash finishes hiding (visible=false, exiting=false); finger lifts after hide
  nowMs += 150
  equal(
    guard.onPointerUp(
      { pointerId: 3, clientX: 760, clientY: 30 },
      { visible: false, exiting: false, targetIsMute: false },
    ),
    true,
  )
  // Compat mousedown -> mouseup -> click sequence is intercepted before focusin can steal focus!
  equal(guard.shouldSwallowCompatMouse({ clientX: 760, clientY: 30, detail: 1 }, 'mousedown'), true)
  // Second mousedown at same coords is not double-consumed by same entry
  equal(guard.shouldSwallowCompatMouse({ clientX: 760, clientY: 30, detail: 1 }, 'mousedown'), false)
  equal(guard.shouldSwallowCompatMouse({ clientX: 760, clientY: 30, detail: 1 }, 'mouseup'), true)
  equal(guard.shouldSwallowClick({ pointerId: 3, clientX: 760, clientY: 30, detail: 1 }), true)
  // Already consumed -> duplicate click not swallowed & timers cleaned up
  equal(guard.shouldSwallowClick({ pointerId: 3, clientX: 760, clientY: 30, detail: 1 }), false)
  equal(guard.getPendingSwallowCount(), 0)
  equal(timers.size, 0)

  // 3. Hold mute button + Start/Enter embark -> splash hides -> lift finger -> compat mousedown/mouseup/click swallowed
  guard.onPointerDown(
    { pointerId: 4, clientX: 810, clientY: 30 },
    { visible: true, exiting: false, targetIsMute: true },
  )
  // Mixed-input embark transitions splash to hidden while pointer 4 is still held
  nowMs += 300
  equal(
    guard.onPointerUp(
      { pointerId: 4, clientX: 810, clientY: 30 },
      { visible: false, exiting: false, targetIsMute: false },
    ),
    true,
  )
  // Distant fresh finger press at (120, 220) must NOT wipe pointer 4's compat entry at (810, 30)
  guard.onPointerDown(
    { pointerId: 40, clientX: 120, clientY: 220 },
    { visible: false, exiting: false, targetIsMute: false },
  )
  equal(guard.shouldSwallowCompatMouse({ clientX: 810, clientY: 30, detail: 1 }, 'mousedown'), true)
  equal(guard.shouldSwallowCompatMouse({ clientX: 810, clientY: 30, detail: 1 }, 'mouseup'), true)
  equal(guard.shouldSwallowClick({ pointerId: 4, clientX: 810, clientY: 30, detail: 1 }), true)
  equal(guard.getPendingSwallowCount(), 0)

  // 4. Mute press drag-out (still visible) -> swallowed; direct mute tap -> NOT swallowed
  guard.onPointerDown(
    { pointerId: 5, clientX: 810, clientY: 30 },
    { visible: true, exiting: false, targetIsMute: true },
  )
  equal(
    guard.onPointerUp(
      { pointerId: 5, clientX: 790, clientY: 30 },
      { visible: true, exiting: false, targetIsMute: false },
    ),
    true,
  )
  equal(guard.shouldSwallowClick({ pointerId: 5, clientX: 790, clientY: 30, detail: 1 }), true)

  guard.onPointerDown(
    { pointerId: 6, clientX: 810, clientY: 30 },
    { visible: true, exiting: false, targetIsMute: true },
  )
  equal(
    guard.onPointerUp(
      { pointerId: 6, clientX: 810, clientY: 30 },
      { visible: true, exiting: false, targetIsMute: true },
    ),
    false,
  )
  equal(guard.shouldSwallowClick({ pointerId: 6, clientX: 810, clientY: 30, detail: 1 }), false)

  // 5. pointercancel drops active pointer WITHOUT registering click swallow
  guard.onPointerDown(
    { pointerId: 7, clientX: 760, clientY: 30 },
    { visible: true, exiting: true, targetIsMute: false },
  )
  guard.onPointerCancel({ pointerId: 7 })
  equal(guard.getActivePointerCount(), 0)
  equal(guard.getPendingSwallowCount(), 0)
  equal(guard.shouldSwallowClick({ pointerId: 7, clientX: 760, clientY: 30, detail: 1 }), false)

  // 6. Coord fallback expires at 450ms while reliable pointerId survives a 535ms main-thread stall and expires cleanly at SPLASH_ID_SWALLOW_MS
  guard.onPointerDown(
    { pointerId: 8, clientX: 760, clientY: 30 },
    { visible: true, exiting: true, targetIsMute: false },
  )
  equal(
    guard.onPointerUp(
      { pointerId: 8, clientX: 760, clientY: 30 },
      { visible: false, exiting: false, targetIsMute: false },
    ),
    true,
  )
  ok(timers.size > 0)
  nowMs += SPLASH_CLICK_SWALLOW_MS + 85 // +535ms
  for (const [id, entry] of Array.from(timers.entries())) {
    if (entry.at <= nowMs) {
      timers.delete(id)
      entry.fn()
    }
  }
  // Coord compat window expired at 450ms, but reliable same-ID click at +535ms is still caught!
  equal(guard.shouldSwallowCompatMouse({ clientX: 760, clientY: 30, detail: 1 }, 'mousedown'), false)
  equal(guard.shouldSwallowClick({ pointerId: 8, clientX: 760, clientY: 30, detail: 1 }), true)
  equal(guard.getPendingSwallowCount(), 0)

  // And without click, even reliable ID expires cleanly after SPLASH_ID_SWALLOW_MS
  guard.onPointerDown(
    { pointerId: 88, clientX: 760, clientY: 30 },
    { visible: true, exiting: true, targetIsMute: false },
  )
  guard.onPointerUp(
    { pointerId: 88, clientX: 760, clientY: 30 },
    { visible: false, exiting: false, targetIsMute: false },
  )
  nowMs += SPLASH_ID_SWALLOW_MS + 10
  for (const [id, entry] of Array.from(timers.entries())) {
    if (entry.at <= nowMs) {
      timers.delete(id)
      entry.fn()
    }
  }
  equal(guard.getPendingSwallowCount(), 0)
  equal(guard.shouldSwallowClick({ pointerId: 88, clientX: 760, clientY: 30, detail: 1 }), false)

  // 7. pointerId reuse right after splash hides: new pointerdown clears stale swallow so new click & mousedown pass through immediately!
  guard.onPointerDown(
    { pointerId: 1, clientX: 760, clientY: 30 },
    { visible: true, exiting: true, targetIsMute: false },
  )
  equal(
    guard.onPointerUp(
      { pointerId: 1, clientX: 760, clientY: 30 },
      { visible: false, exiting: false, targetIsMute: false },
    ),
    true,
  )
  // Suppose no click fired for previous lift, and 20ms later user starts a fresh mouse press (pointerId=1 reused)
  nowMs += 20
  guard.onPointerDown(
    { pointerId: 1, clientX: 760, clientY: 30 },
    { visible: false, exiting: false, targetIsMute: false },
  )
  equal(guard.getPendingSwallowCount(), 0)
  equal(guard.shouldSwallowCompatMouse({ clientX: 760, clientY: 30, detail: 1 }, 'mousedown'), false)
  equal(
    guard.onPointerUp(
      { pointerId: 1, clientX: 760, clientY: 30 },
      { visible: false, exiting: false, targetIsMute: false },
    ),
    false,
  )
  equal(guard.shouldSwallowClick({ pointerId: 1, clientX: 760, clientY: 30, detail: 1 }), false)

  // 8. Browser MouseEvent click fallback (no valid pointerId): swallows detail>0 within 24px, never swallows keyboard detail===0
  guard.onPointerDown(
    { pointerId: 9, clientX: 760, clientY: 30 },
    { visible: true, exiting: true, targetIsMute: false },
  )
  equal(
    guard.onPointerUp(
      { pointerId: 9, clientX: 760, clientY: 30 },
      { visible: false, exiting: false, targetIsMute: false },
    ),
    true,
  )
  // Keyboard synthesized click (detail === 0) must NEVER be swallowed
  equal(guard.shouldSwallowClick({ clientX: 760, clientY: 30, detail: 0 }), false)
  // Far-away pointer click (> 24px) must NOT match
  equal(guard.shouldSwallowClick({ clientX: 500, clientY: 30, detail: 1 }), false)
  // Nearby MouseEvent click without pointerId (within 24px, detail === 1) IS swallowed
  equal(guard.shouldSwallowClick({ clientX: 764, clientY: 33, detail: 1 }), true)
  equal(guard.getPendingSwallowCount(), 0)

  // 9. Repeated replay/dispose cycles leave zero active timers or state
  guard.dispose()
  for (let i = 0; i < 5; i++) {
    const g = makeGuard()
    g.onPointerDown(
      { pointerId: 10 + i, clientX: 760, clientY: 30 },
      { visible: true, exiting: true, targetIsMute: false },
    )
    g.onPointerUp(
      { pointerId: 10 + i, clientX: 760, clientY: 30 },
      { visible: false, exiting: false, targetIsMute: false },
    )
    g.dispose()
  }
  equal(timers.size, 0)
})

test('splash key guard quarantines splash/exiting keys across repeat keydown & post-hide keyup and resets on blur/hidden', () => {
  const keyGuard = createSplashKeyGuard()

  // 1. Key pressed while splash is visible (e.g. Space to embark) is quarantined
  equal(keyGuard.onKeyDown({ code: 'Space', key: ' ', isTrusted: true, repeat: false }, { visible: true, exiting: false }), 'pass')
  equal(keyGuard.getQuarantinedCount(), 1)

  // Repeat keydowns during exiting AND after splash hides are ALL swallowed
  equal(keyGuard.onKeyDown({ code: 'Space', key: ' ', isTrusted: true, repeat: true }, { visible: true, exiting: true }), 'swallow')
  equal(keyGuard.onKeyDown({ code: 'Space', key: ' ', isTrusted: true, repeat: true }, { visible: false, exiting: false }), 'swallow')

  // Keyup after splash hides releases quarantine AND is swallowed (prevents native Space button activation)
  equal(keyGuard.onKeyUp({ code: 'Space', key: ' ', isTrusted: true }, { visible: false, exiting: false }), 'swallow')
  equal(keyGuard.getQuarantinedCount(), 0)

  // Fresh independent Space keydown after release passes straight through!
  equal(keyGuard.onKeyDown({ code: 'Space', key: ' ', isTrusted: true, repeat: false }, { visible: false, exiting: false }), 'pass')
  equal(keyGuard.onKeyUp({ code: 'Space', key: ' ', isTrusted: true }, { visible: false, exiting: false }), 'pass')

  // 2. Held Enter on splash (with repeated keydowns after hide) is swallowed until keyup
  equal(keyGuard.onKeyDown({ code: 'Enter', key: 'Enter', isTrusted: true, repeat: false }, { visible: true, exiting: false }), 'pass')
  equal(keyGuard.onKeyDown({ code: 'Enter', key: 'Enter', isTrusted: true, repeat: true }, { visible: false, exiting: false }), 'swallow')
  equal(keyGuard.onKeyDown({ code: 'Enter', key: 'Enter', isTrusted: true, repeat: true }, { visible: false, exiting: false }), 'swallow')
  equal(keyGuard.onKeyUp({ code: 'Enter', key: 'Enter', isTrusted: true }, { visible: false, exiting: false }), 'swallow')
  equal(keyGuard.onKeyDown({ code: 'Enter', key: 'Enter', isTrusted: true, repeat: false }, { visible: false, exiting: false }), 'pass')

  // 3. Key pressed during exiting is also quarantined until released after hide
  equal(keyGuard.onKeyDown({ code: 'KeyA', key: 'a', isTrusted: true, repeat: false }, { visible: true, exiting: true }), 'swallow')
  equal(keyGuard.getQuarantinedCount(), 1)
  equal(keyGuard.onKeyDown({ code: 'KeyA', key: 'a', isTrusted: true, repeat: true }, { visible: false, exiting: false }), 'swallow')
  equal(keyGuard.onKeyUp({ code: 'KeyA', key: 'a', isTrusted: true }, { visible: false, exiting: false }), 'swallow')
  equal(keyGuard.getQuarantinedCount(), 0)

  // 4. Space pressed & released while splash is STILL active (not exiting, e.g. toggling #splash-mute) passes keyup cleanly
  equal(keyGuard.onKeyDown({ code: 'Space', key: ' ', isTrusted: true, repeat: false }, { visible: true, exiting: false }), 'pass')
  equal(keyGuard.onKeyUp({ code: 'Space', key: ' ', isTrusted: true }, { visible: true, exiting: false }), 'pass')
  equal(keyGuard.getQuarantinedCount(), 0)

  // 5. Window blur / document.hidden clears quarantine so keys can never get stuck
  keyGuard.onKeyDown({ code: 'Enter', key: 'Enter', isTrusted: true, repeat: false }, { visible: true, exiting: false })
  equal(keyGuard.getQuarantinedCount(), 1)
  keyGuard.clear()
  equal(keyGuard.getQuarantinedCount(), 0)
  equal(keyGuard.onKeyDown({ code: 'Enter', key: 'Enter', isTrusted: true, repeat: false }, { visible: false, exiting: false }), 'pass')

  // 6. Untrusted synthetic events never mutate quarantine
  equal(keyGuard.onKeyDown({ code: 'Enter', key: 'Enter', isTrusted: false }, { visible: true, exiting: false }), 'pass')
  equal(keyGuard.getQuarantinedCount(), 0)
})

test('formatTitleBuildFooter formats version + short SHA + copyright and degrades cleanly without SHA', () => {
  equal(TITLE_COPYRIGHT, '© 2026 Ember Bastion')
  equal(formatTitleBuildFooter('0.0.0', 'c9faf6f'), 'v0.0.0 · c9faf6f · © 2026 Ember Bastion')
  equal(
    formatTitleBuildFooter('v1.2.3', 'C9FAF6FC73BA9C802F5F12BA315652899005D899'),
    'v1.2.3 · c9faf6f · © 2026 Ember Bastion',
  )
  equal(formatTitleBuildFooter('0.0.0'), 'v0.0.0 · © 2026 Ember Bastion')
  equal(formatTitleBuildFooter('0.0.0', ''), 'v0.0.0 · © 2026 Ember Bastion')
  equal(formatTitleBuildFooter('0.0.0', '   '), 'v0.0.0 · © 2026 Ember Bastion')
  equal(formatTitleBuildFooter('0.0.0', 'not-a-sha'), 'v0.0.0 · © 2026 Ember Bastion')
  equal(formatTitleBuildFooter(''), 'v0.0.0 · © 2026 Ember Bastion')

  // Safe fallback when executed directly in Node without Vite define
  const info = resolveTitleBuildInfo()
  ok(info.version.length > 0)
  equal(typeof info.buildSha, 'string')
})

test('originality guard: src/intro contains zero Tolkien names or external media requests', async () => {
  const files = await readdir('src/intro')
  const banned = [
    /frodo/i,
    /gandalf/i,
    /sauron/i,
    /mordor/i,
    /gondor/i,
    /rohan/i,
    /aragorn/i,
    /legolas/i,
    /gimli/i,
    /shire/i,
    /tolkien/i,
    /middle-earth/i,
    /https?:\/\//i,
  ]
  for (const file of files) {
    const content = await readFile(join('src/intro', file), 'utf8')
    for (const pattern of banned) {
      equal(pattern.test(content), false, `${file} must not match ${pattern}`)
    }
  }
})
