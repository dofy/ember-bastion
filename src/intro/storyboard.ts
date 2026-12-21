export const INTRO_DURATION = 20
export const INTRO_SEEN_KEY = 'ember-bastion:intro-seen:v1'

export type IntroActId = 'act-1' | 'act-2' | 'act-3' | 'act-4' | 'act-5'

export type IntroActSpec = {
  readonly id: IntroActId
  readonly title: string
  readonly start: number
  readonly end: number
  readonly subtitle: string
}

/**
 * Exact 5-act 20.0s storyboard matching docs/art-spec.md §8.3.
 * 100% original Aurelia / Ember Bastion copy.
 */
export const INTRO_ACTS: readonly IntroActSpec[] = [
  {
    id: 'act-1',
    title: '盛世余晖',
    start: 0,
    end: 4,
    subtitle: '百年之前，初火盟约点亮奥瑞利亚，四方城邦沐浴在余烬圣冠的辉光之下。',
  },
  {
    id: 'act-2',
    title: '裂隙苏醒',
    start: 4,
    end: 8.5,
    subtitle: '然而，北境黑曜山下的灰烬从未熄灭——烬蚀领主瓦尔科恩再度苏醒。',
  },
  {
    id: 'act-3',
    title: '灰烬大军',
    start: 8.5,
    end: 13,
    subtitle: '灰烬氏族吞噬北境哨站，铁蹄沿古王道直扑最后的火炬防线。',
  },
  {
    id: 'act-4',
    title: '盟约集结',
    start: 13,
    end: 17,
    subtitle: '游侠、骑士、秘术师与熔炉工匠再度结盟，誓死守护余烬堡垒。',
  },
  {
    id: 'act-5',
    title: '余烬再燃',
    start: 17,
    end: 20,
    subtitle: '',
  },
] as const

export type IntroBeat = {
  readonly actIndex: number
  readonly act: IntroActSpec
  readonly time: number
  readonly localTime: number
  readonly localProgress: number
  readonly totalProgress: number
  readonly finished: boolean
}

export function clampIntroTime(timeSec: number): number {
  if (!Number.isFinite(timeSec) || timeSec <= 0) return 0
  if (timeSec >= INTRO_DURATION) return INTRO_DURATION
  return timeSec
}

export function getIntroBeat(timeSec: number): IntroBeat {
  const time = clampIntroTime(timeSec)
  const finished = time >= INTRO_DURATION
  let actIndex = INTRO_ACTS.length - 1
  for (let i = 0; i < INTRO_ACTS.length; i++) {
    const act = INTRO_ACTS[i]!
    if (time < act.end || i === INTRO_ACTS.length - 1) {
      actIndex = i
      break
    }
  }
  const act = INTRO_ACTS[actIndex]!
  const span = Math.max(0.001, act.end - act.start)
  const localTime = Math.max(0, Math.min(span, time - act.start))
  return {
    actIndex,
    act,
    time,
    localTime,
    localProgress: Math.max(0, Math.min(1, localTime / span)),
    totalProgress: time / INTRO_DURATION,
    finished,
  }
}

export type IntroStorageLike = Pick<Storage, 'getItem' | 'setItem'>

function defaultStorage(): IntroStorageLike | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null
  } catch {
    return null
  }
}

export function hasSeenIntro(storage: IntroStorageLike | null = defaultStorage()): boolean {
  if (!storage) return false
  try {
    return storage.getItem(INTRO_SEEN_KEY) === '1'
  } catch {
    return false
  }
}

export function markIntroSeen(storage: IntroStorageLike | null = defaultStorage()): boolean {
  if (!storage) return false
  try {
    storage.setItem(INTRO_SEEN_KEY, '1')
    return true
  } catch {
    return false
  }
}

export type IntroTimelineOptions = {
  storage?: IntroStorageLike | null
  onUpdate?: (beat: IntroBeat) => void
  onFinish?: (reason: 'completed' | 'skipped') => void
}

export type IntroTimeline = {
  start(): void
  advance(dtSec: number): IntroBeat
  pause(): void
  resume(): void
  skip(): boolean
  stop(): void
  getTime(): number
  getBeat(): IntroBeat
  isRunning(): boolean
  isPaused(): boolean
}

export function createIntroTimeline(options: IntroTimelineOptions = {}): IntroTimeline {
  let time = 0
  let running = false
  let paused = false

  function emit() {
    const beat = getIntroBeat(time)
    options.onUpdate?.(beat)
    return beat
  }

  return {
    start() {
      time = 0
      running = true
      paused = false
      emit()
    },
    advance(dtSec: number) {
      if (!running || paused) return getIntroBeat(time)
      const safeDt = Number.isFinite(dtSec) && dtSec > 0 ? Math.min(dtSec, 0.25) : 0
      time = clampIntroTime(time + safeDt)
      const beat = emit()
      if (beat.finished) {
        running = false
        paused = false
        markIntroSeen(options.storage)
        options.onFinish?.('completed')
      }
      return beat
    },
    pause() {
      if (!running) return
      paused = true
    },
    resume() {
      if (!running) return
      paused = false
    },
    skip() {
      if (!running) return false
      running = false
      paused = false
      time = INTRO_DURATION
      markIntroSeen(options.storage)
      options.onFinish?.('skipped')
      return true
    },
    stop() {
      running = false
      paused = false
    },
    getTime: () => time,
    getBeat: () => getIntroBeat(time),
    isRunning: () => running,
    isPaused: () => paused,
  }
}
