// Pure timing-mode logic: target schedule, scoring, auto latency-offset
// detection, per-bar scores. No DOM/audio here so it is unit-testable
// (see src/logic.check.ts, run with `npm run check`).
//
// Scoring windows (PRD): on time within ±60 ms (Perfect ≤30, Great 31-60),
// early/late 60-250 ms, missed beyond 250 ms or not played. Wrong pitch in
// the window is graded wrong, never confused with late-but-right.

export interface MelodyNote { midi: number; beats: number }

export interface TargetNote {
  index: number // index in the full melody
  midi: number
  beats: number
  startBeat: number
  startMs: number // relative to run start (after count-in / range start)
  durationMs: number
  bar: number // 1-based
}

export interface Hit {
  atMs: number // detected time relative to run start, before offset correction
  midiFloat: number
}

export type Grade = 'perfect' | 'great' | 'early' | 'late' | 'wrong' | 'missed'

export interface NoteResult {
  index: number
  midi: number
  bar: number
  grade: Grade
  errorMs: number | null // corrected (hit - target - offset); null if missed
  playedMidi: number | null
  cents: number | null
  points: number // 0..100
}

export const ON_TIME_MS = 60
export const PERFECT_MS = 30
export const WINDOW_MS = 250
export const BEATS_PER_BAR = 4

export function buildTargets(
  notes: MelodyNote[],
  tempo: number,
  barRange?: { fromBar: number; toBar: number },
  beatsPerBar = BEATS_PER_BAR,
): TargetNote[] {
  const beatMs = 60000 / tempo
  const all: TargetNote[] = []
  let beat = 0
  notes.forEach((n, index) => {
    all.push({
      index,
      midi: n.midi,
      beats: n.beats,
      startBeat: beat,
      startMs: beat * beatMs,
      durationMs: n.beats * beatMs,
      bar: Math.floor(beat / beatsPerBar) + 1,
    })
    beat += n.beats
  })
  if (!barRange) return all
  const inRange = all.filter((t) => t.bar >= barRange.fromBar && t.bar <= barRange.toBar)
  if (!inRange.length) return inRange
  const baseBeat = (barRange.fromBar - 1) * beatsPerBar
  return inRange.map((t) => ({ ...t, startMs: (t.startBeat - baseBeat) * beatMs }))
}

export const totalBars = (notes: MelodyNote[], beatsPerBar = BEATS_PER_BAR) =>
  Math.max(1, Math.ceil(notes.reduce((s, n) => s + n.beats, 0) / beatsPerBar))

const pc = (midi: number) => ((Math.round(midi) % 12) + 12) % 12

export function gradeFor(errorMs: number): Grade {
  const a = Math.abs(errorMs)
  if (a <= PERFECT_MS) return 'perfect'
  if (a <= ON_TIME_MS) return 'great'
  if (a <= WINDOW_MS) return errorMs < 0 ? 'early' : 'late'
  return 'missed'
}

export function pointsFor(grade: Grade, errorMs: number | null): number {
  switch (grade) {
    case 'perfect': return 100
    case 'great': return 85
    case 'early':
    case 'late': {
      const a = Math.abs(errorMs ?? WINDOW_MS)
      return Math.max(30, Math.round(70 - ((a - ON_TIME_MS) / (WINDOW_MS - ON_TIME_MS)) * 40))
    }
    default: return 0
  }
}

/**
 * Score a run. `offsetMs` is the learned latency offset: positive means hits
 * are detected late, so corrected error = raw error - offsetMs.
 * Each hit is consumed by at most one target; a correct-pitch hit in the
 * window is preferred over a nearer wrong-pitch hit.
 */
export function scoreRun(targets: TargetNote[], hits: Hit[], offsetMs = 0): NoteResult[] {
  const used = new Set<number>()
  return targets.map((t) => {
    let bestCorrect = -1
    let bestCorrectErr = Infinity
    let bestAny = -1
    let bestAnyErr = Infinity
    hits.forEach((h, hi) => {
      if (used.has(hi)) return
      const err = h.atMs - t.startMs - offsetMs
      if (Math.abs(err) > WINDOW_MS) return
      if (Math.abs(err) < Math.abs(bestAnyErr)) { bestAny = hi; bestAnyErr = err }
      if (pc(h.midiFloat) === pc(t.midi) && Math.abs(err) < Math.abs(bestCorrectErr)) {
        bestCorrect = hi
        bestCorrectErr = err
      }
    })
    const pick = bestCorrect !== -1 ? bestCorrect : bestAny
    if (pick === -1) {
      return { index: t.index, midi: t.midi, bar: t.bar, grade: 'missed', errorMs: null, playedMidi: null, cents: null, points: 0 }
    }
    used.add(pick)
    const hit = hits[pick]
    const err = hit.atMs - t.startMs - offsetMs
    const correct = pc(hit.midiFloat) === pc(t.midi)
    const grade: Grade = correct ? gradeFor(err) : 'wrong'
    return {
      index: t.index,
      midi: t.midi,
      bar: t.bar,
      grade,
      errorMs: Math.round(err),
      playedMidi: Math.round(hit.midiFloat),
      cents: Math.round((hit.midiFloat - Math.round(hit.midiFloat)) * 100),
      points: pointsFor(grade, err),
    }
  })
}

export const scorePercent = (results: NoteResult[]): number =>
  results.length ? Math.round(results.reduce((s, r) => s + r.points, 0) / results.length) : 0

export const starsFor = (percent: number): number =>
  percent >= 90 ? 3 : percent >= 75 ? 2 : percent >= 55 ? 1 : 0

/** Longest streak of right-pitch notes (early/late still count). */
export function longestCombo(results: NoteResult[]): number {
  let best = 0
  let cur = 0
  for (const r of results) {
    if (r.grade === 'wrong' || r.grade === 'missed') cur = 0
    else { cur++; best = Math.max(best, cur) }
  }
  return best
}

export function median(values: number[]): number {
  if (!values.length) return 0
  const s = [...values].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}

export interface SystematicOffset {
  offsetMs: number // residual offset to add to the current learned offset
  count: number
  share: number // fraction of right-pitch errors clustered near the median
}

/**
 * Detect a systematic latency bias: at least 4 right-pitch notes, median
 * error at least 40 ms, and >=80% of errors within ±35 ms of that median
 * (e.g. a tight +95 ms cluster = device/detection latency, not dragging).
 * Returns null for genuinely scattered timing.
 */
export function detectSystematicOffset(results: NoteResult[]): SystematicOffset | null {
  const errors = results
    .filter((r) => r.errorMs !== null && r.grade !== 'wrong')
    .map((r) => r.errorMs as number)
  if (errors.length < 4) return null
  const med = median(errors)
  if (Math.abs(med) < 40) return null
  const clustered = errors.filter((e) => Math.abs(e - med) <= 35).length
  const share = clustered / errors.length
  if (share < 0.8) return null
  return { offsetMs: Math.round(med), count: errors.length, share }
}

export interface BarScore { bar: number; score: number; count: number }

export function perBarScores(results: NoteResult[]): BarScore[] {
  const byBar = new Map<number, NoteResult[]>()
  for (const r of results) byBar.set(r.bar, [...(byBar.get(r.bar) ?? []), r])
  return [...byBar.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([bar, rs]) => ({
      bar,
      score: Math.round(rs.reduce((s, r) => s + r.points, 0) / rs.length),
      count: rs.length,
    }))
}

export const weakestBar = (results: NoteResult[]): BarScore | null => {
  const bars = perBarScores(results)
  return bars.length ? bars.reduce((a, b) => (b.score < a.score ? b : a)) : null
}

export interface SessionRecord {
  at: string // ISO date
  melody: string
  tempo: number
  preset: string
  score: number
  stars: number
  offsetMs: number
  bars: BarScore[]
}
