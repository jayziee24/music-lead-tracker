// Pitch detection (YIN) + instrument presets + note articulation gates.
//
// Subtle-note tuning (verified on keyboard, 2026-12-26): analyse only the
// newest ~43 ms of audio (2048 samples @ 48 kHz) so soft attacks are not
// diluted by older silence, keep the RMS gate ~4x lower than the first
// prototype (max(0.001, noiseFloor*1.6) at sensitivity 85 instead of
// max(0.004, noiseFloor*2.5)), and lift the input with a software gain stage
// before analysis. Default sensitivity is 85/100.
//
// KEYBOARD PRESET IS LOCKED / VERIFIED: sensitivity 85, 45-1500 Hz, default
// sustain, subtle notes perfect in J's 2026-12-26 test. Do not retune it.
// The other presets are untested starting points, each with its own
// sensitivity / frequency range / strictness / hold / re-hit settings.

export interface PitchReading {
  freq: number | null
  midiFloat: number | null
  cents: number | null
  rms: number
  clarity: number
}

export interface InstrumentPreset {
  id: string
  label: string
  locked?: boolean
  verified?: boolean
  sensitivity: number
  minFreq: number
  maxFreq: number
  clarityThreshold: number
  toleranceCents: number
  holdMs: number
  minIntervalMs: number
  rehitRatio: number
}

export const PRESETS: InstrumentPreset[] = [
  {
    // LOCKED VERIFIED 2026-12-26 — do not retune.
    id: 'keyboard', label: 'Keyboard (locked ✓ verified)', locked: true, verified: true,
    sensitivity: 85, minFreq: 45, maxFreq: 1500,
    clarityThreshold: 0.85, toleranceCents: 50, holdMs: 90, minIntervalMs: 280, rehitRatio: 1.8,
  },
  {
    id: 'electric-guitar', label: 'Electric guitar v2 (untested)',
    sensitivity: 65, minFreq: 70, maxFreq: 1400,
    clarityThreshold: 0.80, toleranceCents: 50, holdMs: 55, minIntervalMs: 170, rehitRatio: 1.5,
  },
  {
    id: 'acoustic-guitar', label: 'Acoustic guitar (untested)',
    sensitivity: 80, minFreq: 65, maxFreq: 1200,
    clarityThreshold: 0.85, toleranceCents: 50, holdMs: 80, minIntervalMs: 240, rehitRatio: 1.7,
  },
  {
    id: 'voice', label: 'Voice / hum (untested)',
    sensitivity: 75, minFreq: 70, maxFreq: 1000,
    clarityThreshold: 0.88, toleranceCents: 60, holdMs: 120, minIntervalMs: 350, rehitRatio: 2.0,
  },
]

export const presetById = (id: string): InstrumentPreset =>
  PRESETS.find((p) => p.id === id) ?? PRESETS[0]

/** Newest-audio analysis window: 2048 samples ≈ 43 ms @ 48 kHz. */
export const ANALYSIS_SAMPLES = 2048

/**
 * RMS gate for a sensitivity slider value (0..100). At the verified default
 * 85 the factor is 1: gate = max(0.001, noiseFloor * 1.6). Higher sensitivity
 * lowers the gate (x0.5 at 100); lower raises it (x~3.8 at 0).
 */
export function gateLevelFor(noiseFloor: number, sensitivity: number): number {
  const factor = (100 - sensitivity + 15) / 30
  return Math.max(0.001, noiseFloor * 1.6) * factor
}

/**
 * YIN pitch detection over the newest ANALYSIS_SAMPLES of `buf`.
 * Noise (e.g. metronome noise clicks) has no periodicity, so it returns
 * freq=null and is never mistaken for a note.
 */
export function detectPitch(
  buf: Float32Array,
  sampleRate: number,
  opts: { minFreq?: number; maxFreq?: number; clarityThreshold?: number } = {},
): PitchReading {
  const minFreq = opts.minFreq ?? 45
  const maxFreq = opts.maxFreq ?? 1500
  const clarityThreshold = opts.clarityThreshold ?? 0.85
  const x = buf.length > ANALYSIS_SAMPLES ? buf.subarray(buf.length - ANALYSIS_SAMPLES) : buf
  const n = x.length
  let sum = 0
  for (let i = 0; i < n; i++) sum += x[i] * x[i]
  const rms = Math.sqrt(sum / Math.max(1, n))
  const empty: PitchReading = { freq: null, midiFloat: null, cents: null, rms, clarity: 0 }
  if (rms < 0.0008 || n < 256) return empty

  const maxLag = Math.min(Math.floor(sampleRate / minFreq), n - 128)
  const minLag = Math.max(2, Math.floor(sampleRate / maxFreq))
  if (maxLag <= minLag) return empty
  const w = Math.min(768, n - maxLag)

  const d = new Float32Array(maxLag + 1)
  for (let lag = 1; lag <= maxLag; lag++) {
    let s = 0
    for (let j = 0; j < w; j++) {
      const diff = x[j] - x[j + lag]
      s += diff * diff
    }
    d[lag] = s
  }
  const dn = new Float32Array(maxLag + 1)
  dn[0] = 1
  let running = 0
  for (let lag = 1; lag <= maxLag; lag++) {
    running += d[lag]
    dn[lag] = running === 0 ? 1 : (d[lag] * lag) / running
  }

  const threshold = 0.15
  let lag = -1
  for (let l = minLag; l <= maxLag; l++) {
    if (dn[l] < threshold) {
      while (l + 1 <= maxLag && dn[l + 1] < dn[l]) l++
      lag = l
      break
    }
  }
  if (lag === -1) {
    let best = 1
    for (let l = minLag; l <= maxLag; l++) best = Math.min(best, dn[l])
    return { ...empty, clarity: Math.max(0, 1 - best) }
  }
  const clarity = Math.max(0, Math.min(1, 1 - dn[lag]))
  if (clarity < clarityThreshold) return { ...empty, clarity }

  let period = lag
  if (lag > 0 && lag < maxLag) {
    const a = dn[lag - 1], b = dn[lag], c = dn[lag + 1]
    const denom = a + c - 2 * b
    if (denom !== 0) period = lag + (a - c) / (2 * denom)
  }
  const freq = sampleRate / period
  if (freq < minFreq || freq > maxFreq) return { ...empty, clarity }
  const midiFloat = 69 + 12 * Math.log2(freq / 440)
  const cents = (midiFloat - Math.round(midiFloat)) * 100
  return { freq, midiFloat, cents, rms, clarity }
}

const pcOf = (midiFloat: number) => ((Math.round(midiFloat) % 12) + 12) % 12

/**
 * Notes-mode gate. A repeated note needs a fresh hit: after acceptance the
 * same pitch class stays locked while it merely rings/sustains, unlocking
 * only on release (gate closes / different pitch) or a clear re-hit (level
 * jumps by the preset rehitRatio over its decayed trough). One ringing C
 * counts once; C C needs the second C actually played.
 */
export class NoteGate {
  private candidateSince: number | null = null
  private lockedPc: number | null = null
  private trough = Infinity
  private lastAcceptAt = -Infinity
  private preset: InstrumentPreset
  constructor(preset: InstrumentPreset = PRESETS[0]) { this.preset = preset }
  setPreset(preset: InstrumentPreset) { this.preset = preset; this.reset() }
  reset() {
    this.candidateSince = null
    this.lockedPc = null
    this.trough = Infinity
    this.lastAcceptAt = -Infinity
  }
  feed(reading: PitchReading, targetPc: number, gateOpen: boolean, now: number): boolean {
    const heardPc = reading.midiFloat === null ? null : pcOf(reading.midiFloat)
    if (this.lockedPc !== null) {
      if (!gateOpen || heardPc === null || heardPc !== this.lockedPc) {
        this.lockedPc = null
        this.trough = Infinity
      } else if (
        reading.rms > this.trough * this.preset.rehitRatio &&
        now - this.lastAcceptAt >= this.preset.minIntervalMs
      ) {
        this.lockedPc = null
        this.trough = Infinity
      } else {
        this.trough = Math.min(this.trough, reading.rms)
      }
    }
    const matches =
      gateOpen &&
      heardPc === targetPc &&
      reading.cents !== null &&
      Math.abs(reading.cents) <= this.preset.toleranceCents &&
      this.lockedPc !== targetPc
    if (!matches) {
      this.candidateSince = null
      return false
    }
    if (this.candidateSince === null) this.candidateSince = now
    if (
      now - this.candidateSince >= this.preset.holdMs &&
      now - this.lastAcceptAt >= this.preset.minIntervalMs
    ) {
      this.lockedPc = targetPc
      this.trough = reading.rms
      this.lastAcceptAt = now
      this.candidateSince = null
      return true
    }
    return false
  }
}

/**
 * Timing/calibration onset detector: one event per fresh hit. New pitch,
 * hit after silence, or level-jump re-hit on the same pitch count; a
 * sustained ring does not retrigger.
 */
export class FreshHitDetector {
  private soundingPc: number | null = null
  private trough = Infinity
  private lastHitAt = -Infinity
  private preset: InstrumentPreset
  constructor(preset: InstrumentPreset = PRESETS[0]) { this.preset = preset }
  setPreset(preset: InstrumentPreset) { this.preset = preset; this.reset() }
  reset() {
    this.soundingPc = null
    this.trough = Infinity
    this.lastHitAt = -Infinity
  }
  feed(
    reading: PitchReading,
    gateOpen: boolean,
    now: number,
  ): { midiFloat: number; rms: number } | null {
    if (!gateOpen || reading.midiFloat === null) {
      this.soundingPc = null
      this.trough = Infinity
      return null
    }
    const pc = pcOf(reading.midiFloat)
    const refractory = Math.min(this.preset.minIntervalMs, 180)
    const fresh =
      pc !== this.soundingPc ||
      (reading.rms > this.trough * this.preset.rehitRatio && now - this.lastHitAt >= refractory)
    if (fresh) {
      this.soundingPc = pc
      this.trough = reading.rms
      this.lastHitAt = now
      return { midiFloat: reading.midiFloat, rms: reading.rms }
    }
    this.trough = Math.min(this.trough, reading.rms)
    return null
  }
}
