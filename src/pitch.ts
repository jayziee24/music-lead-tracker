// Autocorrelation pitch detection tuned for soft single notes.
//
// Sensitivity: the RMS gate is deliberately low and adaptive — it tracks the
// room's noise floor and only asks for a little above it, instead of a fixed
// loud threshold that only "punched" notes clear. A software gain stage also
// lifts quiet input before analysis.
//
// Debounce / no double-count: see NoteGate below. After a note is accepted,
// the same pitch cannot be accepted again until a release is seen (level drops
// near the noise floor, or a clearly different pitch sounds). That stops one
// sustained C from counting as the next C, while still allowing C C when the
// player actually re-articulates.

export interface PitchReading {
  freq: number | null
  midiFloat: number | null
  cents: number | null // deviation from nearest note, -50..50
  rms: number
  clarity: number // 0..1 normalised autocorrelation peak
}

export function detectPitch(buf: Float32Array, sampleRate: number): PitchReading {
  let sum = 0
  for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i]
  const rms = Math.sqrt(sum / buf.length)
  const empty: PitchReading = { freq: null, midiFloat: null, cents: null, rms, clarity: 0 }
  if (rms < 0.002) return empty

  // Trim quiet edges, then autocorrelate (ACF2+ style).
  // Threshold is relative to peak amplitude — an absolute threshold would
  // erase soft notes entirely (the original "only punched notes register" bug).
  let peak = 0
  for (let i = 0; i < buf.length; i++) peak = Math.max(peak, Math.abs(buf[i]))
  let r1 = 0
  let r2 = buf.length - 1
  const th = peak * 0.2
  for (let i = 0; i < buf.length / 2; i++) if (Math.abs(buf[i]) < th) r1 = i; else break
  for (let i = 1; i < buf.length / 2; i++) if (Math.abs(buf[buf.length - i]) < th) r2 = buf.length - i; else break
  const b = buf.slice(r1, r2)
  const n = b.length
  if (n < 64) return empty
  const c = new Float32Array(n)
  for (let lag = 0; lag < n; lag++) {
    let s = 0
    for (let i = 0; i < n - lag; i++) s += b[i] * b[i + lag]
    c[lag] = s
  }
  let d = 0
  while (d < n - 1 && c[d] > c[d + 1]) d++
  let maxVal = -1
  let maxPos = -1
  for (let i = d; i < n; i++) if (c[i] > maxVal) { maxVal = c[i]; maxPos = i }
  if (maxPos <= 0 || c[0] === 0) return empty
  const clarity = maxVal / c[0]
  if (clarity < 0.85) return { ...empty, clarity }

  // Parabolic interpolation around the peak for sub-sample accuracy.
  let period = maxPos
  if (maxPos > 0 && maxPos < n - 1) {
    const [x1, x2, x3] = [c[maxPos - 1], c[maxPos], c[maxPos + 1]]
    const a = (x1 + x3 - 2 * x2) / 2
    const bb = (x3 - x1) / 2
    if (a) period = maxPos - bb / (2 * a)
  }
  const freq = sampleRate / period
  if (freq < 50 || freq > 2000) return { ...empty, clarity }
  const midiFloat = 69 + 12 * Math.log2(freq / 440)
  const cents = (midiFloat - Math.round(midiFloat)) * 100
  return { freq, midiFloat, cents, rms, clarity }
}

/**
 * Turns a stream of pitch readings into discrete accepted notes.
 * - A pitch must hold within `toleranceCents` of the target pitch class
 *   (any octave) for `holdMs` before it counts.
 * - After acceptance the gate locks: the same pitch class won't count again
 *   until a release (quiet frame, or a different pitch class) is seen, and
 *   at least `minIntervalMs` has passed. One long C != two C's.
 */
export class NoteGate {
  private candidateSince: number | null = null
  private lockedPitchClass: number | null = null
  private lastAcceptAt = -Infinity
  private holdMs: number
  private minIntervalMs: number
  private toleranceCents: number
  constructor(holdMs = 90, minIntervalMs = 280, toleranceCents = 50) {
    this.holdMs = holdMs
    this.minIntervalMs = minIntervalMs
    this.toleranceCents = toleranceCents
  }
  reset() {
    this.candidateSince = null
    this.lockedPitchClass = null
    this.lastAcceptAt = -Infinity
  }
  /** Returns true exactly once when the target note is accepted. */
  feed(reading: PitchReading, targetPitchClass: number, gateOpen: boolean, now: number): boolean {
    const heardPc =
      reading.midiFloat === null ? null : ((Math.round(reading.midiFloat) % 12) + 12) % 12
    // Release detection unlocks re-articulation of the same note.
    if (!gateOpen || heardPc === null || heardPc !== this.lockedPitchClass) {
      if (!gateOpen || heardPc !== this.lockedPitchClass) this.lockedPitchClass = null
    }
    const matches =
      gateOpen &&
      heardPc === targetPitchClass &&
      reading.cents !== null &&
      Math.abs(reading.cents) <= this.toleranceCents &&
      this.lockedPitchClass !== targetPitchClass
    if (!matches) {
      this.candidateSince = null
      return false
    }
    if (this.candidateSince === null) this.candidateSince = now
    if (now - this.candidateSince >= this.holdMs && now - this.lastAcceptAt >= this.minIntervalMs) {
      this.lockedPitchClass = targetPitchClass
      this.lastAcceptAt = now
      this.candidateSince = null
      return true
    }
    return false
  }
}
