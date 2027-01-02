import { useEffect, useMemo, useRef, useState } from 'react'
import { TWINKLE, formatMelody, freqOf, noteName, parseMelody, pitchClass, type Note } from './notes'
import {
  FreshHitDetector, NoteGate, PRESETS, detectPitch, gateLevelFor, presetById,
  type PitchReading,
} from './pitch'
import {
  buildTargets, detectSystematicOffset, longestCombo, median, perBarScores,
  scorePercent, scoreRun, starsFor, totalBars, weakestBar,
  type Grade, type Hit, type NoteResult, type SessionRecord, type TargetNote,
} from './timing'
import { decodeAudioFile, transcribe, type TranscribedNote } from './transcribe'
import { LEAD_PRESETS, SAX_SHIFTS } from './presets'

const USPS = ['Notes mode (pitch)', 'Timing graph', 'Audio → notes', 'Performance mode']
const ROADMAP: [string, string][] = [
  ['Phase 1 — done', 'Note entry/edit/save, transpose, tempo 30–240, Notes-mode mic practice, instrument presets (Keyboard locked/verified)'],
  ['Phase 2 — done', 'Timing mode: count-in, noise-click metronome, scrolling highway, calibration + auto-offset, review graph, loop bar range / weakest bar, session history'],
  ['Phase 3 — done', 'Hum/play/upload-to-notes with correction preview, fast-note transcription, progress history per bar, guitar preset v2 checklist, shareable result card'],
  ['Phase 4 — done', 'Performance mode: full tempo, no waiting, backing metronome + root pad, final score/review; preset public-domain leads; Big Notes + sax transposition'],
  ['Phase 5', 'Scale conversion, backing-track upload sync'],
]
const GRADE_LABEL: Record<Grade, string> = {
  perfect: 'Perfect', great: 'Great', early: '◀ Early', late: 'Late ▶', wrong: '✕ Wrong', missed: 'Missed',
}
const load = <T,>(key: string, fallback: T): T => {
  try { const v = localStorage.getItem(key); return v === null ? fallback : (JSON.parse(v) as T) }
  catch { return fallback }
}
const store = (key: string, value: unknown) => localStorage.setItem(key, JSON.stringify(value))

/** Short filtered-noise click: no periodicity, so the mic pitch detector
 *  never mistakes the metronome for a played note. */
function noiseClick(ctx: AudioContext, when: number, accent = false) {
  const dur = 0.035
  const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * dur), ctx.sampleRate)
  const data = buf.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length)
  const src = ctx.createBufferSource()
  src.buffer = buf
  const filter = ctx.createBiquadFilter()
  filter.type = 'bandpass'
  filter.frequency.value = accent ? 3200 : 2200
  filter.Q.value = 1.2
  const g = ctx.createGain()
  g.gain.value = accent ? 0.5 : 0.3
  src.connect(filter).connect(g).connect(ctx.destination)
  src.start(when)
}

/** Soft root+fifth pad for Performance backing. Headphones recommended so
 *  the mic hears you, not the pad. */
function padChord(ctx: AudioContext, when: number, rootMidi: number, durSec: number) {
  for (const m of [rootMidi - 12, rootMidi - 5]) {
    const osc = ctx.createOscillator(); const g = ctx.createGain()
    osc.type = 'sine'; osc.frequency.value = freqOf(m)
    g.gain.setValueAtTime(0.0001, when)
    g.gain.exponentialRampToValueAtTime(0.045, when + 0.08)
    g.gain.exponentialRampToValueAtTime(0.0001, when + durSec)
    osc.connect(g).connect(ctx.destination); osc.start(when); osc.stop(when + durSec + 0.05)
  }
}
interface RunState {
  active: boolean
  startPerf: number
  targets: TargetNote[]
  hits: Hit[]
  endMs: number
  range: { fromBar: number; toBar: number } | null
}

export default function App() {
  const [notes, setNotes] = useState<Note[]>(TWINKLE)
  const [text, setText] = useState(formatMelody(TWINKLE))
  const [name, setName] = useState('Twinkle Twinkle')
  const [transpose, setTranspose] = useState(0)
  const [tempo, setTempo] = useState(90)
  const [metronome, setMetronome] = useState(true)
  const [loop, setLoop] = useState(false)
  const [playing, setPlaying] = useState(-1)
  const [mode, setMode] = useState<'notes' | 'timing' | 'performance'>('notes')
  const [bigNotes, setBigNotes] = useState(() => load('mlt-big-notes', false))
  const [backing, setBacking] = useState(() => load('mlt-backing', true))
  const [showIntro, setShowIntro] = useState(() => load('mlt-intro', true))
  const [idx, setIdx] = useState(0)
  const [feedback, setFeedback] = useState('Play the highlighted note — mic or keys.')
  const [micOn, setMicOn] = useState(false)
  const [heard, setHeard] = useState<PitchReading | null>(null)
  const [gateLevel, setGateLevel] = useState(0.001)
  const [presetId, setPresetId] = useState(() => load('mlt-preset', 'keyboard'))
  const preset = presetById(presetId)
  const [sensitivity, setSensitivity] = useState(() =>
    load<number | null>('mlt-sensitivity', null) ?? presetById(load('mlt-preset', 'keyboard')).sensitivity)
  const [usp, setUsp] = useState(() => localStorage.getItem('mlt-usp') ?? USPS[0])
  const [saved, setSaved] = useState<Record<string, string>>(() => load('mlt-melodies', {}))
  const [done, setDone] = useState(0)
  const [offsetMs, setOffsetMs] = useState(() => load('mlt-latency-offset', 0))
  const [running, setRunning] = useState(false)
  const [nowMs, setNowMs] = useState(0)
  const [liveResults, setLiveResults] = useState<NoteResult[]>([])
  const [combo, setCombo] = useState(0)
  const [liveWord, setLiveWord] = useState('')
  const [finalResults, setFinalResults] = useState<NoteResult[] | null>(null)
  const [finalTargets, setFinalTargets] = useState<TargetNote[]>([])
  const [trace, setTrace] = useState<{ t: number; midi: number }[]>([])
  const [autoBanner, setAutoBanner] = useState<
    { residual: number; rawScore: number; newScore: number; prevOffset: number } | null>(null)
  const [fromBar, setFromBar] = useState(1)
  const [toBar, setToBar] = useState(1)
  const [loopRange, setLoopRange] = useState(false)
  const [calib, setCalib] = useState<{ active: boolean; count: number }>({ active: false, count: 0 })
  const [transcribed, setTranscribed] = useState<TranscribedNote[] | null>(null)
  const [recording, setRecording] = useState(false)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const [guitarChecks, setGuitarChecks] = useState<boolean[]>(() => load('mlt-guitar-checks', Array(9).fill(false)))
  const [sessions, setSessions] = useState<SessionRecord[]>(() => load('mlt-sessions', []))

  const shown = useMemo(() => notes.map((n) => ({ ...n, midi: n.midi + transpose })), [notes, transpose])
  const target = shown[Math.min(idx, shown.length - 1)]
  const bars = totalBars(shown)
  const beatMs = 60000 / tempo

  const stateRef = useRef({ shown, idx, mode, preset, sensitivity })
  stateRef.current = { shown, idx, mode, preset, sensitivity }
  const gateRef = useRef(new NoteGate(preset))
  const detectorRef = useRef(new FreshHitDetector(preset))
  const audioRef = useRef<{ ctx: AudioContext; stream: MediaStream } | null>(null)
  const clickCtxRef = useRef<AudioContext | null>(null)
  const timers = useRef<number[]>([])
  const runRef = useRef<RunState>({ active: false, startPerf: 0, targets: [], hits: [], endMs: 0, range: null })
  const lastRunRef = useRef<{ targets: TargetNote[]; hits: Hit[] }>({ targets: [], hits: [] })
  const judgedRef = useRef(new Map<number, Grade>())
  const traceRef = useRef<{ t: number; midi: number }[]>([])
  const offsetRef = useRef(offsetMs)
  const calibRef = useRef<{ active: boolean; clicks: number[]; matched: Set<number>; diffs: number[] }>(
    { active: false, clicks: [], matched: new Set(), diffs: [] })
  const loopRangeRef = useRef(loopRange)
  loopRangeRef.current = loopRange

  const applyOffset = (v: number) => {
    const clamped = Math.max(-200, Math.min(400, Math.round(v)))
    offsetRef.current = clamped
    setOffsetMs(clamped)
    store('mlt-latency-offset', clamped)
  }
  const switchPreset = (id: string) => {
    const p = presetById(id)
    setPresetId(id)
    store('mlt-preset', id)
    setSensitivity(p.sensitivity) // switching resets to the preset default
    store('mlt-sensitivity', p.sensitivity)
    gateRef.current.setPreset(p)
    detectorRef.current.setPreset(p)
    setFeedback(p.verified
      ? 'Keyboard preset — locked, verified 2026-12-26 (sensitivity 85, 45–1500 Hz).'
      : `${p.label}: untested starting tuning, sensitivity reset to ${p.sensitivity}.`)
  }
  const changeSensitivity = (v: number) => { setSensitivity(v); store('mlt-sensitivity', v) }

  const advance = (via: string) => {
    const { shown: s, idx: i } = stateRef.current
    if (i >= s.length - 1) {
      setFeedback(`Done — full melody played (${via}). Restart to go again.`)
      setDone((d) => d + 1)
      setIdx(0)
    } else {
      setFeedback(`Right note (${via}).`)
      setIdx(i + 1)
    }
  }
  const advanceRef = useRef(advance)
  advanceRef.current = advance
  const skipNote = () => {
    gateRef.current.reset()
    if (idx >= shown.length - 1) { setIdx(0); setFeedback('Skipped — back to the start.') }
    else { setIdx(idx + 1); setFeedback(`Skipped to ${noteName(shown[idx + 1].midi)}.`) }
  }

  // ---- Timing run ----------------------------------------------------------
  const refreshJudged = () => {
    const run = runRef.current
    if (!run.targets.length) return
    const now = performance.now() - run.startPerf
    const all = scoreRun(run.targets, run.hits, offsetRef.current)
    const judged = all.filter((r, i) =>
      r.grade !== 'missed' || now > run.targets[i].startMs + 250 + offsetRef.current)
    let streak = 0
    for (const r of judged) {
      if (judgedRef.current.get(r.index) !== r.grade) {
        judgedRef.current.set(r.index, r.grade)
        setLiveWord(GRADE_LABEL[r.grade])
      }
      streak = r.grade === 'wrong' || r.grade === 'missed' ? 0 : streak + 1
    }
    setCombo(streak)
    setLiveResults((prev) =>
      JSON.stringify(prev) === JSON.stringify(judged) ? prev : judged)
  }
  const refreshRef = useRef(refreshJudged)
  refreshRef.current = refreshJudged

  const finishRun = () => {
    const run = runRef.current
    if (!run.active) return
    run.active = false
    setRunning(false)
    lastRunRef.current = { targets: run.targets, hits: [...run.hits] }
    const raw = scoreRun(run.targets, run.hits, offsetRef.current)
    let final = raw
    const detected = detectSystematicOffset(raw)
    if (detected) {
      const prevOffset = offsetRef.current
      const newOffset = prevOffset + detected.offsetMs
      final = scoreRun(run.targets, run.hits, newOffset)
      applyOffset(newOffset)
      setAutoBanner({
        residual: detected.offsetMs, rawScore: scorePercent(raw),
        newScore: scorePercent(final), prevOffset,
      })
    } else setAutoBanner(null)
    setFinalTargets(run.targets)
    setFinalResults(final)
    setTrace([...traceRef.current])
    const pct = scorePercent(final)
    setFeedback(`${mode === 'performance' ? 'Performance' : 'Timing'} run: ${pct}% — ${'★'.repeat(starsFor(pct))}${'☆'.repeat(3 - starsFor(pct))} · best combo ${longestCombo(final)}`)
    const record: SessionRecord = {
      at: new Date().toISOString(), melody: name, tempo, preset: presetId,
      score: pct, stars: starsFor(pct), offsetMs: offsetRef.current, bars: perBarScores(final),
    }
    setSessions((prev) => {
      const next = [record, ...prev].slice(0, 50)
      store('mlt-sessions', next)
      return next
    })
    if (loopRangeRef.current && run.range) {
      const range = run.range
      timers.current.push(window.setTimeout(() => startTimingRef.current(range), 1400))
    }
  }
  const finishRef = useRef(finishRun)
  finishRef.current = finishRun

  const startTiming = (range: { fromBar: number; toBar: number } | null = null, isPerf = false) => {
    const targets = buildTargets(shown, tempo, range ?? undefined)
    if (!targets.length) { setFeedback('No notes in that bar range.'); return }
    clickCtxRef.current?.close().catch(() => {})
    const ctx = new AudioContext()
    clickCtxRef.current = ctx
    const endMs = Math.max(...targets.map((t) => t.startMs + t.durationMs))
    const startCtx = ctx.currentTime + 0.2 + 4 * (beatMs / 1000) // 4-beat count-in
    for (let b = -4; b * beatMs <= endMs; b++) {
      if (metronome || isPerf || b < 0) noiseClick(ctx, startCtx + (b * beatMs) / 1000, b % 4 === 0)
    }
    if (isPerf && backing) {
      // One soft pad per bar, rooted on that bar's first note.
      const seen = new Set<number>()
      for (const t of targets) if (!seen.has(t.bar)) { seen.add(t.bar); padChord(ctx, startCtx + t.startMs / 1000, t.midi, (4 * beatMs) / 1000) }
    }
    runRef.current = {
      active: true,
      startPerf: performance.now() + (startCtx - ctx.currentTime) * 1000,
      targets, hits: [], endMs, range,
    }
    judgedRef.current.clear()
    traceRef.current = []
    detectorRef.current.reset()
    setLiveResults([])
    setCombo(0)
    setLiveWord('Count-in…')
    setFinalResults(null)
    setAutoBanner(null)
    setNowMs(-4 * beatMs)
    setMode(isPerf ? 'performance' : 'timing')
    setRunning(true)
    setFeedback(isPerf
      ? 'Performance — full tempo, no waiting. Keep going even if you miss one. Headphones help the mic hear only you.'
      : range
        ? `Looping bars ${range.fromBar}–${range.toBar} — 4-beat count-in.`
        : 'Timing mode — 4-beat count-in, play as notes cross the line.')
  }
  const startTimingRef = useRef(startTiming)
  startTimingRef.current = startTiming
  const stopTiming = () => {
    runRef.current.active = false
    setRunning(false)
    clickCtxRef.current?.close().catch(() => {})
    clickCtxRef.current = null
  }

  useEffect(() => {
    if (!running) return
    let raf = 0
    const tick = () => {
      const run = runRef.current
      const now = performance.now() - run.startPerf
      setNowMs(now)
      refreshRef.current()
      if (run.active && now > run.endMs + 350) { finishRef.current(); return }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [running])

  // ---- Calibration: 8 clicks, play/tap on each -----------------------------
  const finishCalibration = () => {
    const c = calibRef.current
    c.active = false
    setCalib({ active: false, count: c.diffs.length })
    if (c.diffs.length >= 4) {
      const off = Math.round(median(c.diffs))
      applyOffset(off)
      setFeedback(`Calibrated from ${c.diffs.length} taps: latency offset ${off > 0 ? '+' : ''}${off} ms.`)
    } else {
      setFeedback(`Calibration got only ${c.diffs.length} taps — need at least 4. Offset unchanged.`)
    }
  }
  const startCalibration = () => {
    clickCtxRef.current?.close().catch(() => {})
    const ctx = new AudioContext()
    clickCtxRef.current = ctx
    const interval = Math.max(400, beatMs)
    const firstCtx = ctx.currentTime + 0.7
    const clicks: number[] = []
    for (let i = 0; i < 8; i++) {
      noiseClick(ctx, firstCtx + (i * interval) / 1000, i === 0)
      clicks.push(performance.now() + (firstCtx + (i * interval) / 1000 - ctx.currentTime) * 1000)
    }
    calibRef.current = { active: true, clicks, matched: new Set(), diffs: [] }
    setCalib({ active: true, count: 0 })
    setFeedback('Calibration: play a note (or tap) exactly on each of the 8 clicks.')
    timers.current.push(window.setTimeout(() => {
      if (calibRef.current.active) finishCalibration()
    }, (firstCtx - ctx.currentTime) * 1000 + 8 * interval + 600))
  }
  const recordTap = (now: number) => {
    const c = calibRef.current
    let best = -1
    let bestDiff = Infinity
    c.clicks.forEach((click, i) => {
      if (c.matched.has(i)) return
      const diff = now - click
      if (Math.abs(diff) < Math.abs(bestDiff)) { best = i; bestDiff = diff }
    })
    if (best !== -1 && Math.abs(bestDiff) < 450) {
      c.matched.add(best)
      c.diffs.push(bestDiff)
      setCalib({ active: true, count: c.diffs.length })
      if (c.diffs.length >= 8) finishCalibration()
    }
  }
  const recordHit = (midiFloat: number, now: number) => {
    if (calibRef.current.active) { recordTap(now); return }
    const run = runRef.current
    if (!run.active) return
    const atMs = now - run.startPerf
    if (atMs < -300) return
    run.hits.push({ atMs, midiFloat })
    refreshRef.current()
  }
  const recordHitRef = useRef(recordHit)
  recordHitRef.current = recordHit

  // ---- Mic -----------------------------------------------------------------
  useEffect(() => {
    if (!micOn) return
    let raf = 0
    let cancelled = false
    let noiseFloor = 0.001
    ;(async () => {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      })
      if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return }
      const ctx = new AudioContext()
      const src = ctx.createMediaStreamSource(stream)
      const gain = ctx.createGain()
      gain.gain.value = 3 // lift soft notes before analysis
      const analyser = ctx.createAnalyser()
      analyser.fftSize = 4096 // detectPitch uses only the newest ~43 ms
      src.connect(gain).connect(analyser)
      audioRef.current = { ctx, stream }
      const buf = new Float32Array(analyser.fftSize)
      const tick = () => {
        analyser.getFloatTimeDomainData(buf)
        const s = stateRef.current
        const reading = detectPitch(buf, ctx.sampleRate, s.preset)
        if (reading.freq === null && reading.rms < 0.02) {
          noiseFloor = noiseFloor * 0.97 + reading.rms * 0.03
        }
        const gate = gateLevelFor(noiseFloor, s.sensitivity)
        const gateOpen = reading.rms >= gate && reading.freq !== null
        setHeard(reading)
        setGateLevel(gate)
        const now = performance.now()
        const hit = detectorRef.current.feed(reading, gateOpen, now)
        if (hit) recordHitRef.current(hit.midiFloat, now)
        const run = runRef.current
        if (run.active && gateOpen && reading.midiFloat !== null && traceRef.current.length < 4000) {
          traceRef.current.push({ t: now - run.startPerf, midi: reading.midiFloat })
        }
        if (s.mode === 'notes') {
          const t = s.shown[Math.min(s.idx, s.shown.length - 1)]
          if (t && gateRef.current.feed(reading, pitchClass(t.midi), gateOpen, now)) {
            advanceRef.current('mic')
          }
        }
        raf = requestAnimationFrame(tick)
      }
      tick()
    })().catch(() => { setFeedback('Mic blocked — allow microphone access, or use the keys.'); setMicOn(false) })
    return () => {
      cancelled = true
      cancelAnimationFrame(raf)
      audioRef.current?.stream.getTracks().forEach((t) => t.stop())
      audioRef.current?.ctx.close()
      audioRef.current = null
      gateRef.current.reset()
      detectorRef.current.reset()
    }
  }, [micOn])

  // ---- Playback --------------------------------------------------------------
  const stopPlayback = () => {
    timers.current.forEach(clearTimeout)
    timers.current = []
    setPlaying(-1)
  }
  const play = () => {
    stopPlayback()
    const ctx = new AudioContext()
    let at = 0
    const schedule = () => {
      shown.forEach((n, i) => {
        const start = at
        timers.current.push(window.setTimeout(() => {
          setPlaying(i)
          const osc = ctx.createOscillator()
          const g = ctx.createGain()
          osc.frequency.value = freqOf(n.midi)
          g.gain.setValueAtTime(0.18, ctx.currentTime)
          g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + (n.beats * beatMs) / 1000)
          osc.connect(g).connect(ctx.destination)
          osc.start(); osc.stop(ctx.currentTime + (n.beats * beatMs) / 1000)
          if (metronome) noiseClick(ctx, ctx.currentTime, i % 4 === 0)
        }, start))
        at += n.beats * beatMs
      })
      timers.current.push(window.setTimeout(() => {
        setPlaying(-1)
        if (loop) { at = 0; schedule() }
      }, at))
    }
    schedule()
  }
  useEffect(() => stopPlayback, [])

  const tapKey = (midi: number) => {
    if (calibRef.current.active || (mode !== 'notes' && running)) {
      recordHit(midi, performance.now())
      return
    }
    if (!target) return
    if (pitchClass(midi) === pitchClass(target.midi)) advance('keys')
    else setFeedback(`That was ${noteName(midi)} — target is ${noteName(target.midi)}.`)
  }
  const save = () => {
    const next = { ...saved, [name || 'Untitled']: formatMelody(notes) }
    setSaved(next)
    store('mlt-melodies', next)
    setFeedback(`Saved “${name}”.`)
  }
  const undoAutoOffset = () => {
    if (!autoBanner) return
    applyOffset(autoBanner.prevOffset)
    setFinalResults(scoreRun(lastRunRef.current.targets, lastRunRef.current.hits, autoBanner.prevOffset))
    setAutoBanner(null)
    setFeedback('Auto-offset undone — back to the previous latency offset.')
  }
  const loopWeakest = () => {
    if (!finalResults) return
    const w = weakestBar(finalResults)
    if (!w) return
    setFromBar(w.bar); setToBar(w.bar); setLoopRange(true); loopRangeRef.current = true
    startTiming({ fromBar: w.bar, toBar: w.bar })
  }

  const runTranscription = async (blob: Blob, label: string) => {
    try {
      const { samples, sampleRate } = await decodeAudioFile(blob)
      const found = transcribe(samples, sampleRate, preset, tempo)
      setTranscribed(found)
      setFeedback(found.length ? `${label}: found ${found.length} notes — check the preview, fix anything, then use it.` : `${label}: no clear single notes found. Play/hum one note at a time, closer to the mic.`)
    } catch { setFeedback('Could not decode that audio — try WAV/MP3/M4A.') }
  }
  const toggleRecording = async () => {
    if (recording) { recorderRef.current?.stop(); return }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const rec = new MediaRecorder(stream); const chunks: Blob[] = []
      rec.ondataavailable = (e) => chunks.push(e.data)
      rec.onstop = () => { stream.getTracks().forEach((t) => t.stop()); setRecording(false); runTranscription(new Blob(chunks), 'Recording') }
      recorderRef.current = rec; rec.start(); setRecording(true)
      setFeedback('Recording… hum or play the lead, one note at a time. Tap Stop when done.')
    } catch { setFeedback('Mic blocked for recording.') }
  }
  const useTranscribed = () => {
    if (!transcribed?.length) return
    const melody = transcribed.map(({ midi, beats }) => ({ midi, beats }))
    setNotes(melody); setText(formatMelody(melody)); setName('Transcribed lead'); setIdx(0); setTranspose(0)
    setFeedback('Transcribed melody loaded — edit notes above if any are wrong, then practise.')
  }
  const resultCaption = () => finalResults ? `Music Lead Tracker — ${name}: ${finalPct}% ${'★'.repeat(starsFor(finalPct))}, best combo ×${longestCombo(finalResults)} at ${tempo} BPM` : ''
  const downloadResultCard = async (share = false) => {
    if (!finalResults) return
    const c = document.createElement('canvas'); c.width = 1080; c.height = 1080
    const g = c.getContext('2d')!; g.fillStyle = '#101014'; g.fillRect(0, 0, 1080, 1080)
    g.fillStyle = '#f59e0b'; g.font = '800 64px system-ui'; g.fillText('Music Lead Tracker', 70, 130)
    g.fillStyle = '#fff'; g.font = '700 52px system-ui'; g.fillText(name, 70, 230)
    g.font = '900 220px system-ui'; g.fillText(`${finalPct}%`, 70, 500)
    g.fillStyle = '#f59e0b'; g.font = '90px system-ui'; g.fillText('★'.repeat(starsFor(finalPct)) + '☆'.repeat(3 - starsFor(finalPct)), 70, 630)
    g.fillStyle = '#d4d4d8'; g.font = '44px system-ui'
    g.fillText(`Best combo ×${longestCombo(finalResults)} · ${tempo} BPM`, 70, 730)
    perBarScores(finalResults).forEach((b, i) => { g.fillStyle = b.score >= 80 ? '#4ade80' : b.score >= 50 ? '#fbbf24' : '#f87171'; g.fillRect(70 + i * 90, 900 - b.score * 1.2, 64, b.score * 1.2) })
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png')); if (!blob) return
    const file = new File([blob], 'music-lead-tracker-result.png', { type: 'image/png' })
    if (share && navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], text: resultCaption() }).catch(() => {}); return }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file.name; a.click(); URL.revokeObjectURL(a.href)
  }
  const loadPreset = (i: number) => { const pr = LEAD_PRESETS[i]; setNotes(pr.notes); setText(pr.text); setName(pr.name); setTempo(pr.tempo); setTranspose(0); setIdx(0); setFeedback(`${pr.name} loaded (${pr.source}) at ${pr.tempo} BPM. Start mic, then Notes, Timing or Performance.`) }
  const heardName = heard?.midiFloat != null ? noteName(Math.round(heard.midiFloat)) : '—'
  const cents = heard?.cents ?? 0
  const meterPct = (rms: number) => Math.min(100, Math.sqrt(Math.max(0, rms)) * 220)
  const liveByIndex = new Map(liveResults.map((r) => [r.index, r]))
  const highwayTargets = running || liveResults.length
    ? runRef.current.targets
    : buildTargets(shown, tempo)
  const midiRange = highwayTargets.length
    ? [Math.min(...highwayTargets.map((t) => t.midi)) - 1, Math.max(...highwayTargets.map((t) => t.midi)) + 1]
    : [59, 70]
  const finalPct = finalResults ? scorePercent(finalResults) : 0

  return (
    <main>
      <header>
        <h1>🎸 Music Lead Tracker</h1>
        <p>Turn a lead melody into notes, then practise pitch and timing with live mic feedback.</p>
        <label>
          Current USP (pivot anytime):{' '}
          <select value={usp} onChange={(e) => { setUsp(e.target.value); localStorage.setItem('mlt-usp', e.target.value) }}>
            {USPS.map((u) => <option key={u}>{u}</option>)}
          </select>
        </label>
      </header>

      {showIntro && (
        <section className="banner intro">
          <p><b>Start in 30 seconds:</b> 1) Pick a lead below (or type your own) · 2) Start mic ·
          3) <b>Notes</b> waits for the right pitch, <b>Timing</b> grades rhythm, <b>Performance</b> is full-tempo, no waiting.</p>
          <button onClick={() => { setShowIntro(false); store('mlt-intro', false) }}>Got it</button>
        </section>
      )}
      <section>
        <h2>Preset leads</h2>
        <div className="row">
          {LEAD_PRESETS.map((pr, i) => (
            <button key={pr.name} onClick={() => loadPreset(i)}>{pr.name} <span className="hint">{pr.source}</span></button>
          ))}
        </div>
        <div className="row">
          <button className={bigNotes ? 'tab active' : 'tab'} onClick={() => { setBigNotes(!bigNotes); store('mlt-big-notes', !bigNotes) }}>
            {bigNotes ? '✓ Big Notes on' : 'Big Notes (easy to read)'}
          </button>
          <span>For sax, show written notes:</span>
          {SAX_SHIFTS.map((sh) => (
            <button key={sh.id} className={transpose === sh.semitones ? 'tab active' : 'tab'}
              onClick={() => { setTranspose(sh.semitones); setIdx(0); setFeedback(sh.semitones ? `${sh.label}: notes shown are what to finger/read; they sound in concert key.` : 'Concert pitch — notes as they sound.') }}>
              {sh.label}
            </button>
          ))}
        </div>
      </section>

      <section className="stage">
        <div className="row">
          <button className={mode === 'notes' ? 'tab active' : 'tab'} onClick={() => setMode('notes')}>Notes mode</button>
          <button className={mode === 'timing' ? 'tab active' : 'tab'} onClick={() => setMode('timing')}>Timing mode</button>
          <button className={mode === 'performance' ? 'tab active' : 'tab'} onClick={() => setMode('performance')}>★ Performance</button>
          <label>Instrument{' '}
            <select value={presetId} onChange={(e) => switchPreset(e.target.value)}>
              {PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
          </label>
          <span className="hint">{preset.minFreq}–{preset.maxFreq} Hz · hold {preset.holdMs} ms
            {preset.locked ? ' · locked, do not retune' : ' · untested starting tuning'}</span>
        </div>

        {mode === 'notes' ? (
          <div className={bigNotes ? 'notes big' : 'notes'}>
            {shown.map((n, i) => (
              <span key={i} className={i === idx ? 'note target' : i === playing ? 'note playing' : i < idx ? 'note done' : 'note'}>
                {noteName(n.midi)}
              </span>
            ))}
          </div>
        ) : (
          <>
            <div className="highway" aria-label="Scrolling note highway">
              <div className="hitline" />
              {nowMs < 0 && running && (
                <div className="countin">{Math.ceil(-nowMs / beatMs)}</div>
              )}
              {highwayTargets.map((t) => {
                const x = (t.startMs - nowMs) * 0.22
                if (x < -260 || x > 760) return null
                const r = liveByIndex.get(t.index)
                const top = 8 + (1 - (t.midi - midiRange[0]) / Math.max(1, midiRange[1] - midiRange[0])) * 128
                return (
                  <div key={t.index} className={`hw-note ${r ? r.grade : ''}`}
                    style={{ left: `calc(30% + ${x}px)`, width: Math.max(34, t.durationMs * 0.22 - 4), top }}>
                    {noteName(t.midi)}{r?.grade === 'early' ? ' ◀' : r?.grade === 'late' ? ' ▶' : r?.grade === 'wrong' ? ' ✕' : ''}
                  </div>
                )
              })}
            </div>
            <div className="row">
              <span className="liveword">{liveWord}</span>
              <span>Combo ×{combo}</span>
              <span>{liveResults.length}/{highwayTargets.length} judged</span>
              <span>Latency offset {offsetMs > 0 ? '+' : ''}{offsetMs} ms</span>
            </div>
          </>
        )}

        <p className="feedback">{feedback}</p>
        <div className="heard">
          <span>Target <b>{target ? noteName(target.midi) : '—'}</b></span>
          <span>Heard <b>{heardName}</b></span>
          <span className="needle" title="cents">
            <i style={{ left: `${50 + Math.max(-50, Math.min(50, cents))}%` }} />
          </span>
          <span>{heard?.freq ? `${cents > 0 ? '+' : ''}${cents.toFixed(0)}¢` : ''}</span>
          <span>Completed runs: {done}</span>
        </div>
        <div className="meter" title="Mic level; line = gate">
          <div className="meter-fill" style={{ width: `${meterPct(heard?.rms ?? 0)}%` }} />
          <div className="meter-gate" style={{ left: `${meterPct(gateLevel)}%` }} />
        </div>
        <div className="row">
          <button onClick={() => setMicOn((v) => !v)}>{micOn ? 'Stop mic' : '🎤 Start mic'}</button>
          {mode === 'notes' && (
            <>
              <button onClick={() => { setIdx(0); gateRef.current.reset() }}>Restart</button>
              <button onClick={skipNote}>Skip note ⏭</button>
            </>
          )}
          {mode === 'timing' && !running && (
            <button onClick={() => startTiming(loopRange ? { fromBar, toBar } : null)}>▶ Start timing run</button>
          )}
          {mode === 'performance' && !running && (
            <>
              <button className="tab active" onClick={() => startTiming(null, true)}>★ Start performance</button>
              <label><input type="checkbox" checked={backing} onChange={(e) => { setBacking(e.target.checked); store('mlt-backing', e.target.checked) }} /> Backing pad + metronome</label>
            </>
          )}
          {mode !== 'notes' && running && <button onClick={stopTiming}>■ Stop run</button>}
          <label>Sensitivity {sensitivity}
            <input type="range" min={0} max={100} step={1} value={sensitivity}
              onChange={(e) => changeSensitivity(parseInt(e.target.value))} />
          </label>
        </div>
        {mode === 'timing' && (
          <>
            <div className="row">
              <label>Loop bars{' '}
                <input type="number" min={1} max={bars} value={fromBar} className="small-num"
                  onChange={(e) => setFromBar(Math.max(1, Math.min(bars, parseInt(e.target.value) || 1)))} />
                {' – '}
                <input type="number" min={1} max={bars} value={toBar} className="small-num"
                  onChange={(e) => setToBar(Math.max(1, Math.min(bars, parseInt(e.target.value) || 1)))} />
                {' '}of {bars}
              </label>
              <label><input type="checkbox" checked={loopRange}
                onChange={(e) => setLoopRange(e.target.checked)} /> Loop this range</label>
              <button disabled={running} onClick={() => startTiming({ fromBar: Math.min(fromBar, toBar), toBar: Math.max(fromBar, toBar) })}>
                ▶ Play bar range
              </button>
              {finalResults && <button disabled={running} onClick={loopWeakest}>Loop weakest bar</button>}
            </div>
            <div className="row">
              <button disabled={calib.active || running} onClick={startCalibration}>
                {calib.active ? `Calibrating… ${calib.count}/8 taps` : '🎯 Calibrate latency (8 clicks)'}
              </button>
              {calib.active && <button onClick={() => recordTap(performance.now())}>Tap</button>}
              <label>Manual offset {offsetMs > 0 ? '+' : ''}{offsetMs} ms
                <input type="range" min={-200} max={400} step={5} value={offsetMs}
                  onChange={(e) => applyOffset(parseInt(e.target.value))} />
              </label>
            </div>
          </>
        )}
        <div className="keys">
          {Array.from({ length: 13 }, (_, i) => 60 + i).map((m) => (
            <button key={m} className={noteName(m).includes('#') ? 'key black' : 'key'} onClick={() => tapKey(m)}>
              {noteName(m)}
            </button>
          ))}
        </div>
      </section>

      {autoBanner && (
        <section className="banner">
          <p>Systematic offset detected: right notes clustered around{' '}
            <b>{autoBanner.residual > 0 ? '+' : ''}{autoBanner.residual} ms</b> — likely device/detection
            latency, not dragging. Applied and re-scored: {autoBanner.rawScore}% → <b>{autoBanner.newScore}%</b>.
            Learned offset is now {offsetMs > 0 ? '+' : ''}{offsetMs} ms.</p>
          <button onClick={undoAutoOffset}>Undo auto-offset</button>
        </section>
      )}

      {finalResults && (
        <section>
          <h2>Review — {finalPct}% {'★'.repeat(starsFor(finalPct))}{'☆'.repeat(3 - starsFor(finalPct))}</h2>
          <ReviewGraph targets={finalTargets} results={finalResults} trace={trace} />
          <DeviationStrip results={finalResults} />
          <div className="row">
            <span>Per-bar scores (tap to loop):</span>
            {perBarScores(finalResults).map((b) => (
              <button key={b.bar} disabled={running}
                onClick={() => { setFromBar(b.bar); setToBar(b.bar); setLoopRange(true); loopRangeRef.current = true; startTiming({ fromBar: b.bar, toBar: b.bar }) }}>
                Bar {b.bar}: {b.score}%
              </button>
            ))}
            <button disabled={running} onClick={() => startTiming(null)}>Play again</button>
            <button onClick={() => downloadResultCard(true)}>Share result card</button>
            <button onClick={() => downloadResultCard(false)}>Download PNG</button>
            <button onClick={() => navigator.clipboard?.writeText(resultCaption())}>Copy caption</button>
          </div>
          <p className="hint">Grades: Perfect ≤30 ms · Great ≤60 ms · Early/Late 60–250 ms · Missed &gt;250 ms · Wrong = wrong pitch in window.</p>
        </section>
      )}


      <section>
        <h2>Audio → notes</h2>
        <p className="hint">Hum it, play it, or upload a clean single-note recording. Fast-note splitting is built in; real-keyboard sustain test still pending. Hum is parked as a focus — keyboard/guitar first.</p>
        <div className="row">
          <button onClick={toggleRecording}>{recording ? '■ Stop & transcribe' : '🎤 Record hum / play'}</button>
          <label>Upload audio <input type="file" accept="audio/*" onChange={(e) => { const f = e.target.files?.[0]; if (f) runTranscription(f, f.name) }} /></label>
        </div>
        {transcribed && (
          <>
            <div className="notes">{transcribed.map((n, i) => <span key={i} className="note" title={`${n.startMs}–${n.endMs}ms`}>{noteName(n.midi)}{n.beats !== 1 ? `:${n.beats}` : ''}</span>)}</div>
            <div className="row"><button disabled={!transcribed.length} onClick={useTranscribed}>Use as melody</button>
            <button onClick={() => setTranscribed(null)}>Discard</button></div>
          </>
        )}
      </section>

      {presetId === 'electric-guitar' && (
        <section>
          <h2>Electric guitar preset v2 — test checklist (untested)</h2>
          <p className="hint">Keyboard preset stays locked; this only tunes guitar. Tick as you test on the real guitar in Bengaluru.</p>
          {['Soft single notes register','Hard-picked notes do not double-count','Repeated same note counts each hit','Sustained note counts once','Low E/A strings read correctly','High strings read correctly','Bends do not flicker to wrong notes','Timing run scores a steady playthrough fairly','Fast picked run keeps up'].map((label, i) => (
            <label key={label} className="check"><input type="checkbox" checked={!!guitarChecks[i]} onChange={(e) => { const next = [...guitarChecks]; next[i] = e.target.checked; setGuitarChecks(next); store('mlt-guitar-checks', next) }} /> {label}</label>
          ))}
        </section>
      )}

      <section>
        <h2>Melody</h2>
        <div className="row">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" />
          <button onClick={save}>Save</button>
          {Object.keys(saved).map((k) => (
            <button key={k} onClick={() => { setName(k); setText(saved[k]); setNotes(parseMelody(saved[k])); setIdx(0) }}>{k}</button>
          ))}
        </div>
        <textarea value={text} rows={3} onChange={(e) => setText(e.target.value)}
          placeholder="C4 C4 G4 G4 A4 A4 G4:2  (octave optional, :beats optional)" />
        <button onClick={() => { const p = parseMelody(text); if (p.length) { setNotes(p); setIdx(0) } }}>Use this melody</button>
      </section>

      <section>
        <h2>Key &amp; tempo</h2>
        <div className="row">
          <button onClick={() => { setTranspose(Math.max(-11, transpose - 1)); setIdx(0) }}>− key</button>
          <button onClick={() => { setTranspose(Math.min(11, transpose + 1)); setIdx(0) }}>+ key</button>
          <button onClick={() => { setTranspose(0); setIdx(0) }}>Reset key</button>
          <label>Transpose {transpose > 0 ? '+' : ''}{transpose} semitones
            <input type="range" min={-11} max={11} value={transpose}
              onChange={(e) => { setTranspose(parseInt(e.target.value)); setIdx(0) }} />
          </label>
          <label>Tempo {tempo} BPM
            <input type="range" min={30} max={240} value={tempo}
              onChange={(e) => setTempo(parseInt(e.target.value))} />
          </label>
          <label><input type="checkbox" checked={metronome} onChange={(e) => setMetronome(e.target.checked)} /> Metronome</label>
          <label><input type="checkbox" checked={loop} onChange={(e) => setLoop(e.target.checked)} /> Loop playback</label>
          <button onClick={play}>▶ Play</button>
          <button onClick={stopPlayback}>■ Stop</button>
        </div>
      </section>

      {sessions.length > 0 && (
        <section>
          <h2>Session history</h2>
          <ul className="sessions">
            {sessions.slice(0, 10).map((s, i) => (
              <li key={i}>{new Date(s.at).toLocaleString()} — {s.melody}, {s.tempo} BPM, {s.preset}:{' '}
                <b>{s.score}%</b> {'★'.repeat(s.stars)} (offset {s.offsetMs > 0 ? '+' : ''}{s.offsetMs} ms;
                bars {s.bars.map((b) => `${b.bar}:${b.score}%`).join(' ')})</li>
            ))}
          </ul>
          {(() => { const barsSeen = [...new Set(sessions.flatMap((x) => x.bars.map((b) => b.bar)))].sort((a, b) => a - b)
              return barsSeen.length ? <><h3>Progress per bar</h3><div className="heatmap">{barsSeen.map((bar) => { const vals = sessions.map((x) => x.bars.find((b) => b.bar === bar)?.score).filter((v): v is number => v !== undefined); const latest = vals[0], avg = Math.round(vals.reduce((a, b) => a + b, 0) / vals.length); return <button key={bar} className={latest >= 80 ? 'heat good' : latest >= 50 ? 'heat mid' : 'heat bad'} disabled={running} onClick={() => { setFromBar(bar); setToBar(bar); setLoopRange(true); loopRangeRef.current = true; startTiming({ fromBar: bar, toBar: bar }) }}>Bar {bar}<br />{latest}% latest · {avg}% avg<br />{vals.slice(0, 6).join(' → ')}</button> })}</div><p className="hint">Tap a bar to loop your weakest spot. Trend: {sessions.slice(0, 8).map((x) => `${x.score}%`).join(' → ')}</p></> : null })()}
          <button onClick={() => { setSessions([]); store('mlt-sessions', []) }}>Clear history</button>
        </section>
      )}

      <section>
        <h2>Roadmap — pivot anytime</h2>
        <ul>{ROADMAP.map(([p, d]) => <li key={p}><b>{p}:</b> {d}</li>)}</ul>
        <p>Any feature can become the USP based on tester/post response. See <code>docs/PRD.md</code>,{' '}
          <code>docs/PLAN.md</code>, <code>docs/OBSERVATIONS.md</code>.</p>
      </section>
    </main>
  )
}

const GRADE_FILL: Record<Grade, string> = {
  perfect: '#4ade80', great: '#a3e635', early: '#fbbf24', late: '#fb923c', wrong: '#f87171', missed: '#52525b',
}

/** Review graph: target bars (pitch × time), played pitch line over them,
 *  onset dots, barlines + bar numbers, ms error under each note. */
function ReviewGraph({ targets, results, trace }: {
  targets: TargetNote[]; results: NoteResult[]; trace: { t: number; midi: number }[]
}) {
  if (!targets.length) return null
  const W = 840, H = 230, padL = 44, padR = 12, padT = 22, padB = 34
  const endMs = Math.max(...targets.map((t) => t.startMs + t.durationMs))
  const lo = Math.min(...targets.map((t) => t.midi), ...trace.map((p) => p.midi)) - 1.5
  const hi = Math.max(...targets.map((t) => t.midi), ...trace.map((p) => p.midi)) + 1.5
  const x = (ms: number) => padL + (ms / Math.max(1, endMs)) * (W - padL - padR)
  const y = (midi: number) => padT + (1 - (midi - lo) / Math.max(1, hi - lo)) * (H - padT - padB)
  const byIndex = new Map(results.map((r) => [r.index, r]))
  const barStarts = [...new Map(targets.map((t) => [t.bar, t.startMs])).entries()]
  const line = trace.filter((p) => p.t >= -250 && p.t <= endMs + 250)
    .map((p) => `${x(Math.max(0, p.t)).toFixed(1)},${y(p.midi).toFixed(1)}`).join(' ')
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="graph" role="img" aria-label="Review graph">
      {barStarts.map(([bar, ms]) => (
        <g key={bar}>
          <line x1={x(ms)} y1={padT - 8} x2={x(ms)} y2={H - padB} stroke="#3a3a48" />
          <text x={x(ms) + 3} y={padT - 10} fill="#a1a1aa" fontSize="11">bar {bar}</text>
        </g>
      ))}
      {targets.map((t) => {
        const r = byIndex.get(t.index)
        return (
          <g key={t.index}>
            <rect x={x(t.startMs)} y={y(t.midi) - 8}
              width={Math.max(6, x(t.startMs + t.durationMs) - x(t.startMs) - 2)} height={16} rx={4}
              fill={r ? GRADE_FILL[r.grade] : '#3a3a48'} opacity={r?.grade === 'missed' ? 0.45 : 0.9} />
            <text x={x(t.startMs) + 3} y={y(t.midi) + 4} fontSize="10" fill="#111" fontWeight="700">
              {noteName(t.midi)}
            </text>
            <text x={x(t.startMs)} y={H - padB + 16} fontSize="10" fill="#a1a1aa">
              {r?.errorMs !== null && r?.errorMs !== undefined
                ? `${r.errorMs > 0 ? '+' : ''}${r.errorMs}ms`
                : r?.grade ?? ''}
            </text>
            {r && r.errorMs !== null && r.playedMidi !== null && (
              <circle cx={x(t.startMs + r.errorMs)} cy={y(r.playedMidi)} r={4}
                fill="#fff" stroke="#111" strokeWidth={1.5} />
            )}
          </g>
        )
      })}
      {line && <polyline points={line} fill="none" stroke="#38bdf8" strokeWidth={1.6} opacity={0.85} />}
      <text x={padL} y={H - 4} fill="#71717a" fontSize="10">
        bars = target notes · blue line = played pitch · white dot = your onset · ms = timing error
      </text>
    </svg>
  )
}

/** Timing deviation strip: one dot per note on a −250…+250 ms axis,
 *  green ±60 ms band, median line. A tight off-centre cluster = latency. */
function DeviationStrip({ results }: { results: NoteResult[] }) {
  const errors = results.filter((r) => r.errorMs !== null)
  if (!errors.length) return null
  const W = 840, H = 76, pad = 44
  const x = (ms: number) => pad + ((ms + 250) / 500) * (W - pad * 2)
  const med = median(errors.map((r) => r.errorMs as number))
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="graph" role="img" aria-label="Timing deviation strip">
      <rect x={x(-60)} y={14} width={x(60) - x(-60)} height={34} fill="#14532d" opacity={0.7} />
      <line x1={x(0)} y1={10} x2={x(0)} y2={52} stroke="#4ade80" />
      <line x1={x(med)} y1={10} x2={x(med)} y2={52} stroke="#f59e0b" strokeDasharray="4 3" />
      {errors.map((r, i) => (
        <circle key={i} cx={x(Math.max(-250, Math.min(250, r.errorMs as number)))}
          cy={31 + ((i % 3) - 1) * 9} r={4.5} fill={GRADE_FILL[r.grade]} />
      ))}
      <text x={x(-250)} y={68} fill="#a1a1aa" fontSize="10">−250ms early</text>
      <text x={x(0) - 14} y={68} fill="#a1a1aa" fontSize="10">on time</text>
      <text x={x(250) - 62} y={68} fill="#a1a1aa" fontSize="10">+250ms late</text>
      <text x={x(med) + 5} y={12} fill="#f59e0b" fontSize="10">median {med > 0 ? '+' : ''}{Math.round(med)}ms</text>
    </svg>
  )
}
