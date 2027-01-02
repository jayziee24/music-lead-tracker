// Synthetic checks for pure logic. Run: npm run check
// (Node >=22 type-stripping; imports use .ts extensions for that runner.
 // This file is not imported by the app bundle.)
import {
  buildTargets, scoreRun, scorePercent, starsFor, detectSystematicOffset,
  perBarScores, weakestBar, median, longestCombo,
} from './timing.ts'
import { transcribe } from './transcribe.ts'
import { LEAD_PRESETS, SAX_SHIFTS } from './presets.ts'
import { detectPitch, gateLevelFor, NoteGate, FreshHitDetector, PRESETS, presetById } from './pitch.ts'

let passed = 0
function ok(cond: boolean, label: string) {
  if (!cond) throw new Error(`FAIL: ${label}`)
  passed++
  console.log(`ok - ${label}`)
}
const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol

// --- Keyboard preset locked values ---
const kb = presetById('keyboard')
ok(kb.locked === true && kb.verified === true, 'keyboard preset locked/verified')
ok(kb.sensitivity === 85 && kb.minFreq === 45 && kb.maxFreq === 1500, 'keyboard 85 / 45-1500Hz unchanged')
ok(PRESETS.length === 4 && PRESETS.slice(1).every((p) => !p.verified), 'other presets untested')

// --- Gate ~4x lower than prototype max(0.004, nf*2.5) ---
ok(near(gateLevelFor(0.001, 85), 0.0016, 1e-9), 'gate at sensitivity 85')
ok(gateLevelFor(0.001, 85) < 0.004 / 2, 'gate well below old fixed floor')
ok(gateLevelFor(0.002, 100) < gateLevelFor(0.002, 85), 'higher sensitivity lowers gate')

// --- YIN on synthetic tones (incl. soft + harmonics) ---
function tone(freq: number, amp: number, sr = 48000, n = 4096): Float32Array {
  const b = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const t = i / sr
    b[i] = amp * (Math.sin(2 * Math.PI * freq * t) + 0.4 * Math.sin(4 * Math.PI * freq * t))
  }
  return b
}
for (const f of [65.4, 130.8, 261.6, 440, 987.8]) {
  const r = detectPitch(tone(f, 0.02), 48000, kb) // soft note
  ok(r.freq !== null && near(r.freq, f, f * 0.01), `YIN soft tone ${f}Hz -> ${r.freq?.toFixed(1)}`)
}
// Newest-audio: silence then a soft note only in the last ~43ms still reads.
{
  const b = tone(261.6, 0.02)
  b.fill(0, 0, 2048)
  const r = detectPitch(b, 48000, kb)
  ok(r.freq !== null && near(r.freq, 261.6, 3), 'YIN reads newest ~43ms')
}
// Noise click (metronome) must not read as a pitch.
{
  const b = new Float32Array(4096)
  let seed = 42
  for (let i = 0; i < b.length; i++) { seed = (seed * 1103515245 + 12345) % 2147483648; b[i] = (seed / 2147483648 - 0.5) * 0.2 }
  ok(detectPitch(b, 48000, kb).freq === null, 'noise click -> no pitch')
}
ok(detectPitch(new Float32Array(4096), 48000, kb).freq === null, 'silence -> no pitch')

// --- Repeated note needs a fresh hit ---
{
  const gate = new NoteGate(kb)
  const reading = (rms: number) => ({ freq: 261.6, midiFloat: 60, cents: 0, rms, clarity: 0.99 })
  let accepts = 0
  // One ringing C, decaying, for 2 seconds: counts once.
  for (let t = 0; t <= 2000; t += 16) {
    if (gate.feed(reading(0.1 * Math.exp(-t / 900)), 0, true, t)) accepts++
  }
  ok(accepts === 1, `one ringing C counts once (got ${accepts})`)
  // Re-hit while still ringing (level jumps back up): counts again.
  let second = false
  for (let t = 2016; t <= 2600; t += 16) {
    if (gate.feed(reading(0.1), 0, true, t)) second = true
  }
  ok(second, 're-hit C counts as second C')
}
{
  const det = new FreshHitDetector(kb)
  const reading = (rms: number, midi = 60) => ({ freq: 261.6, midiFloat: midi, cents: 0, rms, clarity: 0.99 })
  let hits = 0
  for (let t = 0; t <= 1000; t += 16) if (det.feed(reading(0.1 * Math.exp(-t / 700)), true, t)) hits++
  ok(hits === 1, 'fresh-hit detector: sustain = 1 hit')
  ok(det.feed(reading(0.12), true, 1100) !== null, 'fresh-hit detector: re-hit fires')
  ok(det.feed(reading(0.1, 62), true, 1300) !== null, 'fresh-hit detector: new pitch fires')
}

// --- Timing scoring windows ---
{
  const notes = [60, 60, 67, 67, 69, 69, 67].map((midi) => ({ midi, beats: 1 }))
  const targets = buildTargets(notes, 60) // 1000ms per beat
  ok(targets[1].startMs === 1000 && targets[4].bar === 2, 'targets schedule + bars')
  const hits = [
    { atMs: 10, midiFloat: 60 },      // perfect
    { atMs: 1050, midiFloat: 60 },    // great (+50)
    { atMs: 1900, midiFloat: 67 },    // early (-100)
    { atMs: 3120, midiFloat: 67 },    // late (+120)
    { atMs: 4005, midiFloat: 65 },    // wrong pitch
    // note 5 missed
    { atMs: 6030, midiFloat: 67 },    // perfect
  ]
  const res = scoreRun(targets, hits, 0)
  ok(res.map((r) => r.grade).join(',') === 'perfect,great,early,late,wrong,missed,perfect',
    `grades: ${res.map((r) => r.grade).join(',')}`)
  ok(longestCombo(res) === 4, 'longest combo')
  ok(perBarScores(res).length === 2 && weakestBar(res)?.bar === 2, 'per-bar + weakest')
  ok(starsFor(95) === 3 && starsFor(80) === 2 && starsFor(60) === 1 && starsFor(40) === 0, 'stars')
}

// --- Auto-offset: tight +95ms cluster re-scores to on-time ---
{
  const notes = Array.from({ length: 8 }, () => ({ midi: 60, beats: 1 }))
  const targets = buildTargets(notes, 60)
  const hits = targets.map((t, i) => ({ atMs: t.startMs + 95 + [0, -6, 8, 3, -11, 5, 0, 9][i], midiFloat: 60 }))
  const raw = scoreRun(targets, hits, 0)
  ok(raw.every((r) => r.grade === 'late'), '+95ms cluster all late before calibration')
  const detected = detectSystematicOffset(raw)
  ok(detected !== null && near(detected.offsetMs, 95, 12), `auto-offset detects ~+95 (got ${detected?.offsetMs})`)
  const rescored = scoreRun(targets, hits, detected!.offsetMs)
  ok(scorePercent(rescored) >= 85, `rescored ${scorePercent(rescored)}% after offset`)
  // Scattered timing is not a systematic offset.
  const scattered = scoreRun(targets, targets.map((t, i) => ({
    atMs: t.startMs + [-180, 40, 210, -60, 150, -220, 90, 0][i], midiFloat: 60,
  })), 0)
  ok(detectSystematicOffset(scattered) === null, 'scattered timing -> no auto-offset')
  ok(median([1, 3, 2]) === 2 && median([1, 2, 3, 4]) === 2.5, 'median')
}

// --- Bar-range targets rebase to range start, keep original bar numbers ---
{
  const notes = Array.from({ length: 12 }, () => ({ midi: 60, beats: 1 }))
  const t = buildTargets(notes, 120, { fromBar: 2, toBar: 3 })
  ok(t.length === 8 && t[0].startMs === 0 && t[0].bar === 2 && t[7].bar === 3, 'bar range loop targets')
}

// --- Fast transcription: 100ms-spaced notes + repeated note onset ---
{
  const sr = 48000, midis = [60, 64, 67, 67, 72], spacing = 0.1
  const buf = new Float32Array(Math.ceil(sr * (midis.length * spacing + 0.15)))
  midis.forEach((m, i) => { const f = 440 * Math.pow(2, (m - 69) / 12)
    for (let j = 0; j < sr * spacing; j++) { const t = j / sr, idx = Math.floor(i * spacing * sr) + j
      buf[idx] += 0.35 * Math.exp(-t * 6) * (Math.sin(2*Math.PI*f*t) + 0.4*Math.sin(4*Math.PI*f*t)) } })
  const found = transcribe(buf, sr, kb, 120)
  ok(JSON.stringify(found.map((n) => n.midi)) === JSON.stringify(midis), `fast transcription ${found.map((n) => n.midi)}`)
}
ok(LEAD_PRESETS.length >= 7 && LEAD_PRESETS.every((x) => x.notes.length >= 8), 'preset leads parse')
ok(SAX_SHIFTS.find((x) => x.id === 'alto')?.semitones === 9 && SAX_SHIFTS.find((x) => x.id === 'tenor')?.semitones === 2, 'sax Eb +9 / Bb +2')
console.log(`\n${passed} synthetic checks passed`)
