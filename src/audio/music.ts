import {
  midiToFreq,
  playAnvilStrike,
  playFlute,
  playNoiseBurst,
  playPluck,
  playTone,
  playWarDrum,
  playWarmHorn,
} from './synth.ts'
import type { MusicTrackId } from './types.ts'

type Instrument = 'horn' | 'pluck' | 'flute' | 'pad' | 'drum' | 'anvil' | 'ember'

type NoteEvent = {
  step: number
  inst: Instrument
  midi?: number
  lenSteps?: number
  gain: number
}

type TrackScore = {
  bpm: number
  stepsPerBeat: number
  lengthSteps: number
  loop: boolean
  notes: readonly NoteEvent[]
}

const TRACKS: Record<MusicTrackId, TrackScore> = {
  // Solemn warm hearth & distant bastion horn in D Dorian.
  title: {
    bpm: 78,
    stepsPerBeat: 2,
    lengthSteps: 32,
    loop: true,
    notes: [
      { step: 0, inst: 'pad', midi: 50, lenSteps: 8, gain: 0.2 },
      { step: 0, inst: 'pad', midi: 57, lenSteps: 8, gain: 0.14 },
      { step: 8, inst: 'pad', midi: 48, lenSteps: 8, gain: 0.2 },
      { step: 8, inst: 'pad', midi: 55, lenSteps: 8, gain: 0.14 },
      { step: 16, inst: 'pad', midi: 46, lenSteps: 8, gain: 0.2 },
      { step: 16, inst: 'pad', midi: 53, lenSteps: 8, gain: 0.14 },
      { step: 24, inst: 'pad', midi: 48, lenSteps: 4, gain: 0.19 },
      { step: 28, inst: 'pad', midi: 45, lenSteps: 4, gain: 0.19 },
      // Warm lute arpeggios
      { step: 0, inst: 'pluck', midi: 62, lenSteps: 2, gain: 0.2 },
      { step: 2, inst: 'pluck', midi: 69, lenSteps: 2, gain: 0.17 },
      { step: 4, inst: 'pluck', midi: 65, lenSteps: 2, gain: 0.18 },
      { step: 6, inst: 'pluck', midi: 69, lenSteps: 2, gain: 0.16 },
      { step: 8, inst: 'pluck', midi: 60, lenSteps: 2, gain: 0.2 },
      { step: 10, inst: 'pluck', midi: 67, lenSteps: 2, gain: 0.17 },
      { step: 12, inst: 'pluck', midi: 64, lenSteps: 2, gain: 0.18 },
      { step: 14, inst: 'pluck', midi: 67, lenSteps: 2, gain: 0.16 },
      { step: 16, inst: 'pluck', midi: 58, lenSteps: 2, gain: 0.2 },
      { step: 18, inst: 'pluck', midi: 65, lenSteps: 2, gain: 0.17 },
      { step: 20, inst: 'pluck', midi: 62, lenSteps: 2, gain: 0.18 },
      { step: 22, inst: 'pluck', midi: 65, lenSteps: 2, gain: 0.16 },
      { step: 24, inst: 'pluck', midi: 60, lenSteps: 2, gain: 0.2 },
      { step: 26, inst: 'pluck', midi: 64, lenSteps: 2, gain: 0.18 },
      { step: 28, inst: 'pluck', midi: 57, lenSteps: 4, gain: 0.2 },
      // Noble horn theme
      { step: 4, inst: 'horn', midi: 62, lenSteps: 4, gain: 0.22 },
      { step: 12, inst: 'horn', midi: 64, lenSteps: 4, gain: 0.21 },
      { step: 16, inst: 'horn', midi: 65, lenSteps: 4, gain: 0.23 },
      { step: 20, inst: 'horn', midi: 67, lenSteps: 4, gain: 0.22 },
      { step: 24, inst: 'horn', midi: 69, lenSteps: 4, gain: 0.24 },
      { step: 28, inst: 'horn', midi: 64, lenSteps: 4, gain: 0.2 },
      // Subtle hearth crackle
      { step: 3, inst: 'ember', gain: 0.08 },
      { step: 11, inst: 'ember', gain: 0.07 },
      { step: 21, inst: 'ember', gain: 0.08 },
      { step: 29, inst: 'ember', gain: 0.07 },
    ],
  },

  // Bright adventurous lute & woodwind journey in G Mixolydian.
  map: {
    bpm: 108,
    stepsPerBeat: 2,
    lengthSteps: 32,
    loop: true,
    notes: [
      // Plucked lute rhythm
      { step: 0, inst: 'pluck', midi: 55, lenSteps: 2, gain: 0.22 },
      { step: 2, inst: 'pluck', midi: 62, lenSteps: 2, gain: 0.17 },
      { step: 4, inst: 'pluck', midi: 59, lenSteps: 2, gain: 0.19 },
      { step: 6, inst: 'pluck', midi: 62, lenSteps: 2, gain: 0.16 },
      { step: 8, inst: 'pluck', midi: 53, lenSteps: 2, gain: 0.22 },
      { step: 10, inst: 'pluck', midi: 60, lenSteps: 2, gain: 0.17 },
      { step: 12, inst: 'pluck', midi: 57, lenSteps: 2, gain: 0.19 },
      { step: 14, inst: 'pluck', midi: 60, lenSteps: 2, gain: 0.16 },
      { step: 16, inst: 'pluck', midi: 55, lenSteps: 2, gain: 0.22 },
      { step: 18, inst: 'pluck', midi: 62, lenSteps: 2, gain: 0.17 },
      { step: 20, inst: 'pluck', midi: 59, lenSteps: 2, gain: 0.19 },
      { step: 22, inst: 'pluck', midi: 62, lenSteps: 2, gain: 0.16 },
      { step: 24, inst: 'pluck', midi: 50, lenSteps: 2, gain: 0.22 },
      { step: 26, inst: 'pluck', midi: 57, lenSteps: 2, gain: 0.18 },
      { step: 28, inst: 'pluck', midi: 55, lenSteps: 4, gain: 0.22 },
      // Cheerful flute melody
      { step: 0, inst: 'flute', midi: 71, lenSteps: 2, gain: 0.22 },
      { step: 2, inst: 'flute', midi: 74, lenSteps: 2, gain: 0.23 },
      { step: 4, inst: 'flute', midi: 76, lenSteps: 3, gain: 0.24 },
      { step: 7, inst: 'flute', midi: 74, lenSteps: 1, gain: 0.19 },
      { step: 8, inst: 'flute', midi: 72, lenSteps: 2, gain: 0.22 },
      { step: 10, inst: 'flute', midi: 71, lenSteps: 2, gain: 0.21 },
      { step: 12, inst: 'flute', midi: 69, lenSteps: 4, gain: 0.21 },
      { step: 16, inst: 'flute', midi: 71, lenSteps: 2, gain: 0.22 },
      { step: 18, inst: 'flute', midi: 74, lenSteps: 2, gain: 0.24 },
      { step: 20, inst: 'flute', midi: 79, lenSteps: 3, gain: 0.25 },
      { step: 23, inst: 'flute', midi: 77, lenSteps: 1, gain: 0.2 },
      { step: 24, inst: 'flute', midi: 74, lenSteps: 2, gain: 0.22 },
      { step: 26, inst: 'flute', midi: 72, lenSteps: 2, gain: 0.21 },
      { step: 28, inst: 'flute', midi: 71, lenSteps: 4, gain: 0.22 },
      // Light travel frame drum
      { step: 0, inst: 'drum', midi: 52, gain: 0.2 },
      { step: 6, inst: 'drum', midi: 56, gain: 0.14 },
      { step: 8, inst: 'drum', midi: 52, gain: 0.2 },
      { step: 14, inst: 'drum', midi: 56, gain: 0.14 },
      { step: 16, inst: 'drum', midi: 52, gain: 0.2 },
      { step: 22, inst: 'drum', midi: 56, gain: 0.14 },
      { step: 24, inst: 'drum', midi: 52, gain: 0.2 },
      { step: 28, inst: 'drum', midi: 54, gain: 0.16 },
    ],
  },

  // Tight war-drum & brass/string march in D Minor.
  battle: {
    bpm: 124,
    stepsPerBeat: 2,
    lengthSteps: 32,
    loop: true,
    notes: [
      // Driving war drums
      { step: 0, inst: 'drum', midi: 45, gain: 0.34 },
      { step: 3, inst: 'drum', midi: 49, gain: 0.2 },
      { step: 4, inst: 'drum', midi: 45, gain: 0.3 },
      { step: 6, inst: 'drum', midi: 50, gain: 0.22 },
      { step: 8, inst: 'drum', midi: 45, gain: 0.34 },
      { step: 11, inst: 'drum', midi: 49, gain: 0.2 },
      { step: 12, inst: 'drum', midi: 45, gain: 0.3 },
      { step: 14, inst: 'drum', midi: 50, gain: 0.24 },
      { step: 16, inst: 'drum', midi: 45, gain: 0.34 },
      { step: 19, inst: 'drum', midi: 49, gain: 0.2 },
      { step: 20, inst: 'drum', midi: 45, gain: 0.3 },
      { step: 22, inst: 'drum', midi: 50, gain: 0.22 },
      { step: 24, inst: 'drum', midi: 45, gain: 0.34 },
      { step: 26, inst: 'drum', midi: 49, gain: 0.22 },
      { step: 28, inst: 'drum', midi: 45, gain: 0.32 },
      { step: 30, inst: 'drum', midi: 47, gain: 0.26 },
      // Martial staccato lute/string pulse
      { step: 0, inst: 'pluck', midi: 50, lenSteps: 2, gain: 0.2 },
      { step: 4, inst: 'pluck', midi: 50, lenSteps: 2, gain: 0.18 },
      { step: 8, inst: 'pluck', midi: 46, lenSteps: 2, gain: 0.2 },
      { step: 12, inst: 'pluck', midi: 48, lenSteps: 2, gain: 0.19 },
      { step: 16, inst: 'pluck', midi: 50, lenSteps: 2, gain: 0.2 },
      { step: 20, inst: 'pluck', midi: 53, lenSteps: 2, gain: 0.19 },
      { step: 24, inst: 'pluck', midi: 48, lenSteps: 2, gain: 0.2 },
      { step: 28, inst: 'pluck', midi: 45, lenSteps: 2, gain: 0.21 },
      // Heroic brass march line
      { step: 0, inst: 'horn', midi: 62, lenSteps: 3, gain: 0.25 },
      { step: 3, inst: 'horn', midi: 65, lenSteps: 1, gain: 0.21 },
      { step: 4, inst: 'horn', midi: 69, lenSteps: 4, gain: 0.26 },
      { step: 8, inst: 'horn', midi: 70, lenSteps: 2, gain: 0.25 },
      { step: 10, inst: 'horn', midi: 69, lenSteps: 2, gain: 0.23 },
      { step: 12, inst: 'horn', midi: 67, lenSteps: 4, gain: 0.24 },
      { step: 16, inst: 'horn', midi: 65, lenSteps: 3, gain: 0.25 },
      { step: 19, inst: 'horn', midi: 67, lenSteps: 1, gain: 0.21 },
      { step: 20, inst: 'horn', midi: 69, lenSteps: 4, gain: 0.26 },
      { step: 24, inst: 'horn', midi: 67, lenSteps: 2, gain: 0.24 },
      { step: 26, inst: 'horn', midi: 64, lenSteps: 2, gain: 0.22 },
      { step: 28, inst: 'horn', midi: 62, lenSteps: 4, gain: 0.26 },
    ],
  },

  // Oppressive low brass & forge-iron anvil tension in C Phrygian.
  boss: {
    bpm: 136,
    stepsPerBeat: 2,
    lengthSteps: 32,
    loop: true,
    notes: [
      // Heavy low brass pedal
      { step: 0, inst: 'horn', midi: 36, lenSteps: 6, gain: 0.34 },
      { step: 6, inst: 'horn', midi: 37, lenSteps: 2, gain: 0.3 },
      { step: 8, inst: 'horn', midi: 36, lenSteps: 6, gain: 0.34 },
      { step: 14, inst: 'horn', midi: 43, lenSteps: 2, gain: 0.3 },
      { step: 16, inst: 'horn', midi: 36, lenSteps: 6, gain: 0.34 },
      { step: 22, inst: 'horn', midi: 39, lenSteps: 2, gain: 0.3 },
      { step: 24, inst: 'horn', midi: 37, lenSteps: 4, gain: 0.34 },
      { step: 28, inst: 'horn', midi: 35, lenSteps: 4, gain: 0.34 },
      // Pounding siege drums & forge anvil strikes
      { step: 0, inst: 'drum', midi: 40, gain: 0.38 },
      { step: 2, inst: 'drum', midi: 44, gain: 0.24 },
      { step: 4, inst: 'anvil', midi: 64, gain: 0.24 },
      { step: 6, inst: 'drum', midi: 40, gain: 0.32 },
      { step: 8, inst: 'drum', midi: 40, gain: 0.38 },
      { step: 10, inst: 'drum', midi: 44, gain: 0.24 },
      { step: 12, inst: 'anvil', midi: 62, gain: 0.26 },
      { step: 14, inst: 'drum', midi: 42, gain: 0.32 },
      { step: 16, inst: 'drum', midi: 40, gain: 0.38 },
      { step: 18, inst: 'drum', midi: 44, gain: 0.24 },
      { step: 20, inst: 'anvil', midi: 64, gain: 0.26 },
      { step: 22, inst: 'drum', midi: 40, gain: 0.32 },
      { step: 24, inst: 'drum', midi: 40, gain: 0.38 },
      { step: 26, inst: 'drum', midi: 42, gain: 0.28 },
      { step: 28, inst: 'anvil', midi: 60, gain: 0.28 },
      { step: 30, inst: 'drum', midi: 40, gain: 0.36 },
      // Urgent high brass stabs
      { step: 0, inst: 'horn', midi: 55, lenSteps: 2, gain: 0.24 },
      { step: 6, inst: 'horn', midi: 56, lenSteps: 2, gain: 0.25 },
      { step: 12, inst: 'horn', midi: 55, lenSteps: 2, gain: 0.24 },
      { step: 16, inst: 'horn', midi: 60, lenSteps: 3, gain: 0.26 },
      { step: 20, inst: 'horn', midi: 61, lenSteps: 2, gain: 0.27 },
      { step: 24, inst: 'horn', midi: 60, lenSteps: 3, gain: 0.26 },
      { step: 28, inst: 'horn', midi: 55, lenSteps: 4, gain: 0.26 },
    ],
  },

  // Triumphant brass fanfare resolving into warm celebratory cadence (one-shot).
  victory: {
    bpm: 104,
    stepsPerBeat: 2,
    lengthSteps: 20,
    loop: false,
    notes: [
      { step: 0, inst: 'drum', midi: 48, gain: 0.34 },
      { step: 0, inst: 'horn', midi: 62, lenSteps: 2, gain: 0.28 },
      { step: 2, inst: 'horn', midi: 66, lenSteps: 2, gain: 0.28 },
      { step: 4, inst: 'horn', midi: 69, lenSteps: 3, gain: 0.3 },
      { step: 4, inst: 'drum', midi: 48, gain: 0.3 },
      { step: 7, inst: 'horn', midi: 69, lenSteps: 1, gain: 0.26 },
      { step: 8, inst: 'horn', midi: 74, lenSteps: 4, gain: 0.34 },
      { step: 8, inst: 'horn', midi: 66, lenSteps: 4, gain: 0.24 },
      { step: 8, inst: 'pluck', midi: 74, lenSteps: 3, gain: 0.22 },
      { step: 10, inst: 'pluck', midi: 78, lenSteps: 3, gain: 0.2 },
      { step: 12, inst: 'horn', midi: 73, lenSteps: 2, gain: 0.28 },
      { step: 14, inst: 'horn', midi: 74, lenSteps: 6, gain: 0.34 },
      { step: 14, inst: 'horn', midi: 69, lenSteps: 6, gain: 0.26 },
      { step: 14, inst: 'pad', midi: 50, lenSteps: 6, gain: 0.24 },
      { step: 14, inst: 'flute', midi: 86, lenSteps: 5, gain: 0.2 },
    ],
  },

  // Solemn descending low horn & dying ember fade (one-shot).
  defeat: {
    bpm: 72,
    stepsPerBeat: 2,
    lengthSteps: 20,
    loop: false,
    notes: [
      { step: 0, inst: 'pad', midi: 45, lenSteps: 8, gain: 0.22 },
      { step: 0, inst: 'drum', midi: 41, gain: 0.3 },
      { step: 0, inst: 'horn', midi: 57, lenSteps: 4, gain: 0.28 },
      { step: 4, inst: 'horn', midi: 53, lenSteps: 4, gain: 0.27 },
      { step: 8, inst: 'pad', midi: 41, lenSteps: 8, gain: 0.2 },
      { step: 8, inst: 'horn', midi: 52, lenSteps: 4, gain: 0.26 },
      { step: 12, inst: 'horn', midi: 50, lenSteps: 7, gain: 0.28 },
      { step: 12, inst: 'drum', midi: 38, gain: 0.28 },
      { step: 14, inst: 'ember', gain: 0.11 },
      { step: 17, inst: 'ember', gain: 0.08 },
    ],
  },
}

const LOOKAHEAD_SECONDS = 0.18
const TICK_MS = 65

export class MusicSequencer {
  private ctx: AudioContext | null = null
  private destination: AudioNode | null = null
  private trackGain: GainNode | null = null
  private currentTrack: MusicTrackId | null = null
  private timer: ReturnType<typeof setInterval> | null = null
  private stepIndex = 0
  private nextStepTime = 0
  private finishedOneShot = false

  attach(ctx: AudioContext, destination: AudioNode): void {
    this.ctx = ctx
    this.destination = destination
  }

  getTrack(): MusicTrackId | null {
    return this.currentTrack
  }

  isPlaying(): boolean {
    return this.timer !== null
  }

  play(trackId: MusicTrackId): void {
    this.stop(true)
    this.currentTrack = trackId
    this.stepIndex = 0
    this.finishedOneShot = false
    if (!this.ctx || !this.destination) return

    const gainNode = this.ctx.createGain()
    const now = this.ctx.currentTime
    gainNode.gain.setValueAtTime(0.0001, now)
    gainNode.gain.linearRampToValueAtTime(1, now + 0.18)
    gainNode.connect(this.destination)
    this.trackGain = gainNode
    this.nextStepTime = now + 0.03
    this.scheduleAvailable()
    this.startTimer()
  }

  pause(): void {
    this.clearTimer()
  }

  resume(): void {
    if (!this.ctx || !this.destination || !this.currentTrack || this.finishedOneShot) return
    if (!this.trackGain) {
      this.play(this.currentTrack)
      return
    }
    if (this.timer !== null) return
    this.nextStepTime = this.ctx.currentTime + 0.04
    this.scheduleAvailable()
    this.startTimer()
  }

  stop(fadeOut = true): void {
    this.clearTimer()
    const oldGain = this.trackGain
    const ctx = this.ctx
    this.trackGain = null
    this.currentTrack = null
    this.finishedOneShot = false
    if (oldGain && ctx) {
      try {
        const now = ctx.currentTime
        oldGain.gain.cancelScheduledValues(now)
        if (fadeOut) {
          oldGain.gain.setValueAtTime(Math.max(0.0001, oldGain.gain.value || 0.5), now)
          oldGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14)
        } else {
          oldGain.gain.setValueAtTime(0.0001, now)
        }
      } catch {
        // Ignore teardown errors on closed or mock contexts.
      }
    }
  }

  dispose(): void {
    this.stop(false)
    this.ctx = null
    this.destination = null
  }

  private startTimer(): void {
    this.clearTimer()
    this.timer = setInterval(() => this.scheduleAvailable(), TICK_MS)
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  private scheduleAvailable(): void {
    const ctx = this.ctx
    const gainNode = this.trackGain
    const trackId = this.currentTrack
    if (!ctx || !gainNode || !trackId || this.finishedOneShot) return

    const score = TRACKS[trackId]
    const stepDuration = 60 / score.bpm / score.stepsPerBeat
    const horizon = ctx.currentTime + LOOKAHEAD_SECONDS

    let guard = 0
    while (this.nextStepTime < horizon && guard < 16) {
      guard++
      for (const note of score.notes) {
        if (note.step === this.stepIndex) {
          this.triggerNote(ctx, gainNode, note, this.nextStepTime, stepDuration)
        }
      }
      this.stepIndex++
      this.nextStepTime += stepDuration

      if (this.stepIndex >= score.lengthSteps) {
        if (score.loop) {
          this.stepIndex = 0
        } else {
          this.finishedOneShot = true
          this.clearTimer()
          break
        }
      }
    }
  }

  private triggerNote(
    ctx: AudioContext,
    destination: AudioNode,
    note: NoteEvent,
    start: number,
    stepDuration: number,
  ): void {
    const len = Math.max(0.08, (note.lenSteps ?? 1) * stepDuration * 0.94)
    const freq = note.midi !== undefined ? midiToFreq(note.midi) : 110
    switch (note.inst) {
      case 'horn':
        playWarmHorn(ctx, destination, freq, start, len, note.gain)
        return
      case 'pluck':
        playPluck(ctx, destination, freq, start, len, note.gain)
        return
      case 'flute':
        playFlute(ctx, destination, freq, start, len, note.gain)
        return
      case 'pad':
        playTone(ctx, destination, {
          type: 'triangle',
          freq,
          start,
          attack: Math.min(0.24, len * 0.35),
          decay: len * 0.55,
          sustain: 0.72,
          release: Math.min(0.32, len * 0.35),
          gain: note.gain * 0.65,
          filterType: 'lowpass',
          filterFreq: freq * 2.4,
        })
        playTone(ctx, destination, {
          type: 'sawtooth',
          freq: freq * 1.003,
          start,
          attack: Math.min(0.26, len * 0.35),
          decay: len * 0.55,
          sustain: 0.65,
          release: Math.min(0.32, len * 0.35),
          gain: note.gain * 0.28,
          filterType: 'lowpass',
          filterFreq: freq * 1.9,
        })
        return
      case 'drum':
        playWarDrum(ctx, destination, start, note.gain, Math.min(140, Math.max(60, freq * 0.9)))
        return
      case 'anvil':
        playAnvilStrike(ctx, destination, start, note.gain, Math.min(900, Math.max(280, freq * 1.4)))
        return
      case 'ember':
        playNoiseBurst(ctx, destination, {
          start,
          attack: 0.004,
          duration: 0.045,
          gain: note.gain,
          filterType: 'bandpass',
          filterFreq: 1950,
          filterQ: 3.5,
        })
        return
    }
  }
}
