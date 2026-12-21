import { deepEqual, equal, ok } from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { Battle } from '../src/battle/game.ts'
import { Scenes } from '../src/campaign/scene.ts'
import { createSceneActionRouter } from '../src/input/router.ts'
import {
  createIntroTimeline,
  createSceneGate,
  getIntroBeat,
  hasSeenIntro,
  INTRO_ACTS,
  INTRO_DURATION,
  INTRO_SEEN_KEY,
  markIntroSeen,
  summarizeSaveProgress,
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
