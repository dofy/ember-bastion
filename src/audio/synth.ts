import type { BattleEvent } from '../battle/events.ts'
import type { SfxDetail, SfxId } from './types.ts'

const noiseCache = new WeakMap<AudioContext, AudioBuffer>()

export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12)
}

export function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  const cached = noiseCache.get(ctx)
  if (cached) return cached
  const sampleRate = ctx.sampleRate || 44100
  const length = Math.max(1024, Math.floor(sampleRate * 1.1))
  const buffer = ctx.createBuffer(1, length, sampleRate)
  const data = buffer.getChannelData(0)
  // Deterministic soft pink-tilted noise (zero external files, warmer than harsh white static).
  let seed = 0x51a7c3d9
  let b0 = 0
  let b1 = 0
  let b2 = 0
  for (let i = 0; i < length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    const white = (seed / 0xffffffff) * 2 - 1
    b0 = 0.99 * b0 + white * 0.055
    b1 = 0.96 * b1 + white * 0.1
    b2 = 0.72 * b2 + white * 0.25
    data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.22) * 0.75))
  }
  noiseCache.set(ctx, buffer)
  return buffer
}

export type ToneOptions = {
  type: OscillatorType
  freq: number
  endFreq?: number
  start: number
  attack: number
  decay: number
  sustain?: number
  release?: number
  gain: number
  filterType?: BiquadFilterType
  filterFreq?: number
  filterEndFreq?: number
  filterQ?: number
  detune?: number
}

export function playTone(ctx: AudioContext, destination: AudioNode, opt: ToneOptions): void {
  const osc = ctx.createOscillator()
  const env = ctx.createGain()
  const t0 = opt.start
  const attack = Math.max(0.002, opt.attack)
  const decay = Math.max(0.01, opt.decay)
  const release = Math.max(0.01, opt.release ?? 0.04)
  const peak = Math.max(0.0001, opt.gain)
  const sustain = Math.max(0.0001, peak * (opt.sustain ?? 0.001))

  osc.type = opt.type
  osc.frequency.setValueAtTime(Math.max(20, opt.freq), t0)
  if (opt.endFreq !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, opt.endFreq), t0 + attack + decay)
  }
  if (opt.detune) {
    osc.detune.setValueAtTime(opt.detune, t0)
  }

  env.gain.setValueAtTime(0.0001, t0)
  env.gain.linearRampToValueAtTime(peak, t0 + attack)
  if (opt.sustain !== undefined && opt.sustain > 0.02) {
    env.gain.exponentialRampToValueAtTime(sustain, t0 + attack + decay)
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + decay + release)
  } else {
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + decay + release)
  }

  if (opt.filterType && opt.filterFreq !== undefined) {
    const filter = ctx.createBiquadFilter()
    filter.type = opt.filterType
    filter.frequency.setValueAtTime(Math.max(40, opt.filterFreq), t0)
    if (opt.filterEndFreq !== undefined) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, opt.filterEndFreq), t0 + attack + decay)
    }
    if (opt.filterQ !== undefined) {
      filter.Q.setValueAtTime(opt.filterQ, t0)
    }
    osc.connect(filter)
    filter.connect(env)
  } else {
    osc.connect(env)
  }

  env.connect(destination)
  osc.start(t0)
  osc.stop(t0 + attack + decay + release + 0.03)
}

export type NoiseBurstOptions = {
  start: number
  attack: number
  duration: number
  gain: number
  filterType: BiquadFilterType
  filterFreq: number
  filterEndFreq?: number
  filterQ?: number
}

export function playNoiseBurst(ctx: AudioContext, destination: AudioNode, opt: NoiseBurstOptions): void {
  const src = ctx.createBufferSource()
  src.buffer = getNoiseBuffer(ctx)

  const filter = ctx.createBiquadFilter()
  filter.type = opt.filterType
  filter.frequency.setValueAtTime(Math.max(40, opt.filterFreq), opt.start)
  if (opt.filterEndFreq !== undefined) {
    filter.frequency.exponentialRampToValueAtTime(
      Math.max(40, opt.filterEndFreq),
      opt.start + Math.max(0.01, opt.duration),
    )
  }
  if (opt.filterQ !== undefined) {
    filter.Q.setValueAtTime(opt.filterQ, opt.start)
  }

  const env = ctx.createGain()
  const peak = Math.max(0.0001, opt.gain)
  const attack = Math.max(0.002, opt.attack)
  const end = opt.start + Math.max(attack + 0.01, opt.duration)
  env.gain.setValueAtTime(0.0001, opt.start)
  env.gain.linearRampToValueAtTime(peak, opt.start + attack)
  env.gain.exponentialRampToValueAtTime(0.0001, end)

  src.connect(filter)
  filter.connect(env)
  env.connect(destination)
  src.start(opt.start)
  src.stop(end + 0.03)
}

export function playWarmHorn(
  ctx: AudioContext,
  destination: AudioNode,
  freq: number,
  start: number,
  duration: number,
  gain: number,
): void {
  const attack = Math.min(0.065, duration * 0.25)
  const decay = Math.max(0.06, duration * 0.55)
  const release = Math.max(0.08, duration * 0.35)
  playTone(ctx, destination, {
    type: 'sawtooth',
    freq,
    start,
    attack,
    decay,
    sustain: 0.65,
    release,
    gain: gain * 0.52,
    filterType: 'lowpass',
    filterFreq: freq * 2.1,
    filterEndFreq: freq * 3.4,
    filterQ: 1.1,
    detune: -5,
  })
  playTone(ctx, destination, {
    type: 'triangle',
    freq: freq * 0.998,
    start,
    attack: attack * 1.1,
    decay,
    sustain: 0.72,
    release,
    gain: gain * 0.58,
    filterType: 'lowpass',
    filterFreq: freq * 2.6,
    detune: 5,
  })
}

export function playPluck(
  ctx: AudioContext,
  destination: AudioNode,
  freq: number,
  start: number,
  duration: number,
  gain: number,
): void {
  playTone(ctx, destination, {
    type: 'triangle',
    freq,
    start,
    attack: 0.004,
    decay: duration,
    release: 0.05,
    gain: gain * 0.75,
    filterType: 'lowpass',
    filterFreq: Math.min(3400, freq * 5.2),
    filterEndFreq: Math.max(240, freq * 1.3),
    filterQ: 0.9,
  })
  playTone(ctx, destination, {
    type: 'sawtooth',
    freq: freq * 2,
    start,
    attack: 0.003,
    decay: duration * 0.45,
    release: 0.03,
    gain: gain * 0.16,
    filterType: 'lowpass',
    filterFreq: Math.min(2800, freq * 3.5),
    filterEndFreq: freq * 1.2,
  })
}

export function playFlute(
  ctx: AudioContext,
  destination: AudioNode,
  freq: number,
  start: number,
  duration: number,
  gain: number,
): void {
  playTone(ctx, destination, {
    type: 'sine',
    freq,
    start,
    attack: 0.03,
    decay: duration * 0.65,
    sustain: 0.58,
    release: Math.max(0.06, duration * 0.35),
    gain: gain * 0.72,
  })
  playTone(ctx, destination, {
    type: 'triangle',
    freq: freq * 2,
    start,
    attack: 0.04,
    decay: duration * 0.5,
    release: 0.05,
    gain: gain * 0.14,
    filterType: 'lowpass',
    filterFreq: freq * 3.2,
  })
  playNoiseBurst(ctx, destination, {
    start,
    attack: 0.015,
    duration: Math.min(0.09, duration * 0.4),
    gain: gain * 0.1,
    filterType: 'bandpass',
    filterFreq: Math.min(3200, freq * 2.4),
    filterQ: 4.5,
  })
}

export function playWarDrum(
  ctx: AudioContext,
  destination: AudioNode,
  start: number,
  gain: number,
  baseFreq = 108,
): void {
  playTone(ctx, destination, {
    type: 'sine',
    freq: baseFreq * 1.45,
    endFreq: baseFreq * 0.56,
    start,
    attack: 0.004,
    decay: 0.19,
    release: 0.08,
    gain: gain * 0.88,
  })
  playNoiseBurst(ctx, destination, {
    start,
    attack: 0.003,
    duration: 0.075,
    gain: gain * 0.34,
    filterType: 'lowpass',
    filterFreq: 520,
    filterEndFreq: 160,
  })
}

export function playAnvilStrike(
  ctx: AudioContext,
  destination: AudioNode,
  start: number,
  gain: number,
  baseFreq = 520,
): void {
  const ratios = [1, 2.74, 4.18]
  ratios.forEach((ratio, idx) => {
    playTone(ctx, destination, {
      type: idx === 0 ? 'triangle' : 'sine',
      freq: baseFreq * ratio,
      start,
      attack: 0.002,
      decay: 0.24 / (idx + 1),
      release: 0.08,
      gain: gain * (idx === 0 ? 0.42 : 0.2 / idx),
      filterType: 'bandpass',
      filterFreq: baseFreq * ratio,
      filterQ: 5,
    })
  })
  playNoiseBurst(ctx, destination, {
    start,
    attack: 0.002,
    duration: 0.04,
    gain: gain * 0.22,
    filterType: 'highpass',
    filterFreq: 1800,
  })
}

export function eventToSfx(event: BattleEvent): { id: SfxId; detail?: SfxDetail } | null {
  switch (event.type) {
    case 'enemy.enter':
      return null
    case 'tower.build':
      return { id: 'tower.build', detail: { towerKind: event.towerKind } }
    case 'tower.upgrade':
      return {
        id: 'tower.upgrade',
        detail: {
          towerKind: event.towerKind,
          ...(event.level !== undefined ? { level: event.level } : {}),
        },
      }
    case 'tower.sell':
      return { id: 'tower.sell', detail: { towerKind: event.towerKind } }
    case 'tower.rally':
      return { id: 'tower.rally', detail: { towerKind: 'camp' } }
    case 'tower.fire':
      return { id: `tower.fire.${event.towerKind}`, detail: { towerKind: event.towerKind } }
    case 'enemy.hit':
      return { id: `enemy.hit.${event.sourceKind}`, detail: { sourceKind: event.sourceKind } }
    case 'enemy.death':
      return event.sourceKind !== undefined
        ? { id: 'enemy.death', detail: { sourceKind: event.sourceKind } }
        : { id: 'enemy.death' }
    case 'enemy.leak':
      return { id: 'enemy.leak' }
    case 'wave.start':
      return {
        id: event.isBoss ? 'wave.boss' : 'wave.start',
        detail: {
          wave: event.wave,
          ...(event.isBoss !== undefined ? { isBoss: event.isBoss } : {}),
        },
      }
    case 'battle.win':
      return { id: 'battle.win' }
    case 'battle.lose':
      return { id: 'battle.lose' }
    case 'hero.move':
      return { id: 'hero.move' }
    case 'hero.skill':
      if (event.skillId && event.skillId !== 'slash' && event.skillId !== 'horn')
        return { id: 'hero.skill', detail: { skillId: event.skillId } }
      return { id: 'hero.skill' }
    case 'spell.cast':
      return { id: 'spell.cast' }
    case 'ui.click':
      return { id: 'ui.click' }
    case 'ui.cancel':
      return { id: 'ui.cancel' }
    case 'ui.deny':
      return { id: 'ui.deny' }
    default: {
      const exhaustive: never = event
      return exhaustive
    }
  }
}

export function playSynthesizedSfx(
  ctx: AudioContext,
  destination: AudioNode,
  id: SfxId,
  detail: SfxDetail | undefined,
  random: () => number,
): void {
  const t = ctx.currentTime + 0.002
  const scale = detail?.gain ?? 1
  const jitter = (spread: number) => 1 + (random() - 0.5) * spread

  switch (id) {
    case 'tower.build': {
      const kind = detail?.towerKind ?? 'bow'
      // Solid masonry/timber placement thud + class-tinted flourish.
      playWarDrum(ctx, destination, t, 0.34 * scale, kind === 'mortar' ? 86 : 112)
      playNoiseBurst(ctx, destination, {
        start: t,
        attack: 0.003,
        duration: 0.09,
        gain: 0.18 * scale,
        filterType: 'bandpass',
        filterFreq: 680,
        filterEndFreq: 260,
        filterQ: 1.2,
      })
      if (kind === 'bow') {
        playPluck(ctx, destination, 392, t + 0.05, 0.18, 0.28 * scale)
        playPluck(ctx, destination, 587.3, t + 0.1, 0.22, 0.24 * scale)
      } else if (kind === 'camp') {
        playAnvilStrike(ctx, destination, t + 0.04, 0.28 * scale, 460)
        playWarmHorn(ctx, destination, 293.7, t + 0.08, 0.2, 0.22 * scale)
      } else if (kind === 'magic') {
        playTone(ctx, destination, {
          type: 'sine',
          freq: 523.25,
          endFreq: 783.99,
          start: t + 0.03,
          attack: 0.015,
          decay: 0.22,
          release: 0.09,
          gain: 0.24 * scale,
        })
        playTone(ctx, destination, {
          type: 'triangle',
          freq: 1046.5,
          start: t + 0.08,
          attack: 0.01,
          decay: 0.18,
          release: 0.08,
          gain: 0.14 * scale,
        })
      } else {
        playAnvilStrike(ctx, destination, t + 0.03, 0.34 * scale, 340)
        playWarDrum(ctx, destination, t + 0.09, 0.32 * scale, 76)
      }
      return
    }
    case 'tower.upgrade': {
      const levelBoost = Math.min(3, Math.max(0, (detail?.level ?? 2) - 2)) * 2
      playAnvilStrike(ctx, destination, t, 0.32 * scale, 560)
      const notes = [62 + levelBoost, 69 + levelBoost, 74 + levelBoost]
      notes.forEach((midi, i) => {
        playPluck(ctx, destination, midiToFreq(midi), t + 0.05 + i * 0.065, 0.24, 0.26 * scale)
      })
      playWarmHorn(ctx, destination, midiToFreq(69 + levelBoost), t + 0.14, 0.28, 0.22 * scale)
      return
    }
    case 'tower.sell': {
      // Cascading gilded coin resonance.
      const chimes = [1318.5, 1760, 2093]
      chimes.forEach((freq, i) => {
        playTone(ctx, destination, {
          type: 'sine',
          freq: freq * jitter(0.02),
          start: t + i * 0.052,
          attack: 0.002,
          decay: 0.16,
          release: 0.09,
          gain: (0.24 - i * 0.03) * scale,
        })
        playTone(ctx, destination, {
          type: 'triangle',
          freq: freq * 1.5,
          start: t + i * 0.052,
          attack: 0.002,
          decay: 0.09,
          release: 0.04,
          gain: 0.08 * scale,
        })
      })
      return
    }
    case 'tower.rally': {
      // Crisp two-note barracks muster horn (D4 -> A4).
      playWarmHorn(ctx, destination, midiToFreq(62), t, 0.14, 0.32 * scale)
      playWarmHorn(ctx, destination, midiToFreq(69), t + 0.12, 0.26, 0.36 * scale)
      return
    }
    case 'tower.fire.bow': {
      const p = jitter(0.08)
      playTone(ctx, destination, {
        type: 'triangle',
        freq: 360 * p,
        endFreq: 135 * p,
        start: t,
        attack: 0.003,
        decay: 0.065,
        release: 0.02,
        gain: 0.22 * scale,
        filterType: 'lowpass',
        filterFreq: 1900,
      })
      playNoiseBurst(ctx, destination, {
        start: t + 0.006,
        attack: 0.003,
        duration: 0.065,
        gain: 0.14 * scale,
        filterType: 'highpass',
        filterFreq: 2100,
      })
      return
    }
    case 'tower.fire.camp': {
      const p = jitter(0.09)
      playNoiseBurst(ctx, destination, {
        start: t,
        attack: 0.003,
        duration: 0.07,
        gain: 0.16 * scale,
        filterType: 'bandpass',
        filterFreq: 1650 * p,
        filterEndFreq: 950,
        filterQ: 2.2,
      })
      playTone(ctx, destination, {
        type: 'triangle',
        freq: 250 * p,
        endFreq: 120,
        start: t,
        attack: 0.004,
        decay: 0.05,
        release: 0.02,
        gain: 0.14 * scale,
      })
      return
    }
    case 'tower.fire.magic': {
      const p = jitter(0.07)
      playTone(ctx, destination, {
        type: 'sine',
        freq: 640 * p,
        endFreq: 980 * p,
        start: t,
        attack: 0.008,
        decay: 0.13,
        release: 0.05,
        gain: 0.2 * scale,
      })
      playTone(ctx, destination, {
        type: 'triangle',
        freq: 1280 * p,
        endFreq: 880 * p,
        start: t + 0.01,
        attack: 0.005,
        decay: 0.1,
        release: 0.04,
        gain: 0.11 * scale,
        filterType: 'bandpass',
        filterFreq: 1800,
        filterQ: 2.4,
      })
      return
    }
    case 'tower.fire.mortar': {
      const p = jitter(0.06)
      playTone(ctx, destination, {
        type: 'sine',
        freq: 132 * p,
        endFreq: 42,
        start: t,
        attack: 0.004,
        decay: 0.22,
        release: 0.09,
        gain: 0.42 * scale,
      })
      playNoiseBurst(ctx, destination, {
        start: t,
        attack: 0.004,
        duration: 0.2,
        gain: 0.28 * scale,
        filterType: 'lowpass',
        filterFreq: 640,
        filterEndFreq: 140,
      })
      return
    }
    case 'enemy.hit.bow': {
      const p = jitter(0.1)
      playTone(ctx, destination, {
        type: 'triangle',
        freq: 220 * p,
        endFreq: 88,
        start: t,
        attack: 0.002,
        decay: 0.055,
        release: 0.02,
        gain: 0.18 * scale,
      })
      playNoiseBurst(ctx, destination, {
        start: t,
        attack: 0.002,
        duration: 0.045,
        gain: 0.14 * scale,
        filterType: 'bandpass',
        filterFreq: 1150 * p,
        filterQ: 1.5,
      })
      return
    }
    case 'enemy.hit.camp': {
      const p = jitter(0.1)
      playAnvilStrike(ctx, destination, t, 0.2 * scale, 690 * p)
      return
    }
    case 'enemy.hit.magic': {
      const p = jitter(0.08)
      playTone(ctx, destination, {
        type: 'sine',
        freq: 920 * p,
        endFreq: 520 * p,
        start: t,
        attack: 0.004,
        decay: 0.11,
        release: 0.05,
        gain: 0.19 * scale,
      })
      playNoiseBurst(ctx, destination, {
        start: t,
        attack: 0.003,
        duration: 0.08,
        gain: 0.12 * scale,
        filterType: 'bandpass',
        filterFreq: 2600 * p,
        filterEndFreq: 1200,
        filterQ: 2.6,
      })
      return
    }
    case 'enemy.hit.mortar': {
      const p = jitter(0.07)
      playTone(ctx, destination, {
        type: 'sine',
        freq: 98 * p,
        endFreq: 34,
        start: t,
        attack: 0.004,
        decay: 0.28,
        release: 0.12,
        gain: 0.44 * scale,
      })
      playNoiseBurst(ctx, destination, {
        start: t,
        attack: 0.004,
        duration: 0.3,
        gain: 0.34 * scale,
        filterType: 'lowpass',
        filterFreq: 780,
        filterEndFreq: 110,
      })
      return
    }
    case 'enemy.hit.hero': {
      const p = jitter(0.08)
      playAnvilStrike(ctx, destination, t, 0.28 * scale, 580 * p)
      playWarDrum(ctx, destination, t, 0.22 * scale, 118 * p)
      return
    }
    case 'enemy.hit.spell': {
      const p = jitter(0.08)
      playTone(ctx, destination, {
        type: 'sawtooth',
        freq: 380 * p,
        endFreq: 110,
        start: t,
        attack: 0.005,
        decay: 0.2,
        release: 0.08,
        gain: 0.22 * scale,
        filterType: 'lowpass',
        filterFreq: 1600,
        filterEndFreq: 260,
      })
      playNoiseBurst(ctx, destination, {
        start: t,
        attack: 0.003,
        duration: 0.18,
        gain: 0.22 * scale,
        filterType: 'bandpass',
        filterFreq: 1200,
        filterEndFreq: 300,
        filterQ: 1.1,
      })
      return
    }
    case 'enemy.death': {
      const p = jitter(0.14)
      playTone(ctx, destination, {
        type: 'triangle',
        freq: 215 * p,
        endFreq: 68 * p,
        start: t,
        attack: 0.005,
        decay: 0.16,
        release: 0.06,
        gain: 0.23 * scale,
        filterType: 'lowpass',
        filterFreq: 680,
      })
      playNoiseBurst(ctx, destination, {
        start: t + 0.015,
        attack: 0.005,
        duration: 0.11,
        gain: 0.14 * scale,
        filterType: 'bandpass',
        filterFreq: 540 * p,
        filterEndFreq: 220,
        filterQ: 1.4,
      })
      return
    }
    case 'enemy.leak': {
      // Urgent fortress gate alarm: tense low minor-second horn pulse.
      playWarmHorn(ctx, destination, midiToFreq(50), t, 0.22, 0.34 * scale)
      playWarmHorn(ctx, destination, midiToFreq(51), t + 0.04, 0.24, 0.28 * scale)
      playWarDrum(ctx, destination, t, 0.32 * scale, 82)
      return
    }
    case 'wave.start': {
      // Stirring watchtower horn + double war drum.
      playWarDrum(ctx, destination, t, 0.34 * scale, 98)
      playWarDrum(ctx, destination, t + 0.18, 0.38 * scale, 92)
      playWarmHorn(ctx, destination, midiToFreq(57), t + 0.04, 0.24, 0.32 * scale)
      playWarmHorn(ctx, destination, midiToFreq(64), t + 0.24, 0.42, 0.38 * scale)
      return
    }
    case 'wave.boss': {
      // Heavy volcanic forge anvil + deep ominous brass triad.
      playAnvilStrike(ctx, destination, t, 0.42 * scale, 360)
      playWarDrum(ctx, destination, t, 0.45 * scale, 68)
      playWarDrum(ctx, destination, t + 0.22, 0.45 * scale, 64)
      playWarmHorn(ctx, destination, midiToFreq(45), t + 0.04, 0.65, 0.36 * scale)
      playWarmHorn(ctx, destination, midiToFreq(48), t + 0.12, 0.62, 0.3 * scale)
      playWarmHorn(ctx, destination, midiToFreq(52), t + 0.2, 0.6, 0.28 * scale)
      return
    }
    case 'battle.win': {
      // Triumphant brass fanfare + gilded bells.
      const phrase = [
        { midi: 62, at: 0, dur: 0.16 },
        { midi: 66, at: 0.15, dur: 0.16 },
        { midi: 69, at: 0.3, dur: 0.2 },
        { midi: 74, at: 0.48, dur: 0.56 },
      ]
      for (const note of phrase) {
        playWarmHorn(ctx, destination, midiToFreq(note.midi), t + note.at, note.dur, 0.34 * scale)
        playPluck(ctx, destination, midiToFreq(note.midi + 12), t + note.at, 0.28, 0.14 * scale)
      }
      playWarmHorn(ctx, destination, midiToFreq(69), t + 0.48, 0.54, 0.24 * scale)
      return
    }
    case 'battle.lose': {
      // Solemn descending minor horn cadence.
      playWarmHorn(ctx, destination, midiToFreq(57), t, 0.26, 0.32 * scale)
      playWarmHorn(ctx, destination, midiToFreq(53), t + 0.24, 0.28, 0.32 * scale)
      playWarmHorn(ctx, destination, midiToFreq(50), t + 0.5, 0.58, 0.36 * scale)
      playWarDrum(ctx, destination, t + 0.5, 0.32 * scale, 70)
      return
    }
    case 'hero.move': {
      playPluck(ctx, destination, midiToFreq(69), t, 0.14, 0.22 * scale)
      playFlute(ctx, destination, midiToFreq(74), t + 0.05, 0.14, 0.18 * scale)
      return
    }
    case 'hero.skill': {
      switch (detail?.skillId) {
        case 'starfall':
          for (const [i, pitch] of [88, 83, 76].entries())
            playPluck(ctx, destination, midiToFreq(pitch), t + i * 0.08, 0.38, 0.26 * scale)
          return
        case 'roots':
          playFlute(ctx, destination, midiToFreq(74), t, 0.27, 0.25 * scale)
          playFlute(ctx, destination, midiToFreq(81), t + 0.1, 0.4, 0.22 * scale)
          return
        case 'quake':
          playAnvilStrike(ctx, destination, t, 0.3 * scale, 350)
          playWarDrum(ctx, destination, t + 0.03, 0.5 * scale, 62)
          return
        case 'bulwark':
          playAnvilStrike(ctx, destination, t, 0.26 * scale, 470)
          playAnvilStrike(ctx, destination, t + 0.14, 0.2 * scale, 710)
          return
      }
      playWarmHorn(ctx, destination, midiToFreq(62), t, 0.2, 0.3 * scale)
      playWarmHorn(ctx, destination, midiToFreq(74), t + 0.09, 0.32, 0.34 * scale)
      playAnvilStrike(ctx, destination, t + 0.06, 0.26 * scale, 640)
      return
    }
    case 'spell.cast': {
      playNoiseBurst(ctx, destination, {
        start: t,
        attack: 0.02,
        duration: 0.28,
        gain: 0.24 * scale,
        filterType: 'bandpass',
        filterFreq: 420,
        filterEndFreq: 2400,
        filterQ: 2,
      })
      playTone(ctx, destination, {
        type: 'sine',
        freq: 330,
        endFreq: 990,
        start: t,
        attack: 0.02,
        decay: 0.24,
        release: 0.12,
        gain: 0.26 * scale,
      })
      return
    }
    case 'ui.click': {
      playTone(ctx, destination, {
        type: 'triangle',
        freq: 520,
        endFreq: 380,
        start: t,
        attack: 0.002,
        decay: 0.042,
        release: 0.015,
        gain: 0.22 * scale,
        filterType: 'lowpass',
        filterFreq: 1800,
      })
      playTone(ctx, destination, {
        type: 'sine',
        freq: 1040,
        start: t,
        attack: 0.002,
        decay: 0.028,
        release: 0.01,
        gain: 0.09 * scale,
      })
      return
    }
    case 'ui.cancel': {
      playTone(ctx, destination, {
        type: 'triangle',
        freq: 420,
        endFreq: 260,
        start: t,
        attack: 0.002,
        decay: 0.06,
        release: 0.02,
        gain: 0.2 * scale,
        filterType: 'lowpass',
        filterFreq: 1400,
      })
      return
    }
    case 'ui.deny': {
      // Soft double wooden thud: unmistakable refusal without harsh buzzing.
      for (const offset of [0, 0.095]) {
        playTone(ctx, destination, {
          type: 'triangle',
          freq: 185,
          endFreq: 122,
          start: t + offset,
          attack: 0.003,
          decay: 0.07,
          release: 0.025,
          gain: 0.26 * scale,
          filterType: 'lowpass',
          filterFreq: 520,
        })
      }
      return
    }
    default: {
      const exhaustive: never = id
      return exhaustive
    }
  }
}
