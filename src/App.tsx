import { useEffect, useMemo, useRef, useState } from 'react'
import { TWINKLE, formatMelody, freqOf, noteName, parseMelody, pitchClass, type Note } from './notes'
import { NoteGate, detectPitch, type PitchReading } from './pitch'

const USPS = ['Notes mode (pitch)', 'Timing graph', 'Audio → notes', 'Backing track']
const ROADMAP: [string, string][] = [
  ['Phase 1 — now', 'Note entry, transpose, tempo/metronome, Notes-mode mic practice'],
  ['Phase 2', 'Timing mode, calibration, review graph, loop weakest bars'],
  ['Phase 3', 'Progress history, audio-to-notes (solo/hum)'],
  ['Phase 4', 'Backing track sync, scale conversion'],
]

export default function App() {
  const [notes, setNotes] = useState<Note[]>(TWINKLE)
  const [text, setText] = useState(formatMelody(TWINKLE))
  const [name, setName] = useState('Twinkle Twinkle')
  const [transpose, setTranspose] = useState(0)
  const [tempo, setTempo] = useState(90)
  const [metronome, setMetronome] = useState(true)
  const [loop, setLoop] = useState(false)
  const [playing, setPlaying] = useState(-1)
  const [idx, setIdx] = useState(0)
  const [feedback, setFeedback] = useState('Play the highlighted note — mic or keys.')
  const [micOn, setMicOn] = useState(false)
  const [heard, setHeard] = useState<PitchReading | null>(null)
  const [sensitivity, setSensitivity] = useState(1) // multiplier on adaptive gate
  const [usp, setUsp] = useState(() => localStorage.getItem('mlt-usp') ?? USPS[0])
  const [saved, setSaved] = useState<Record<string, string>>(() =>
    JSON.parse(localStorage.getItem('mlt-melodies') ?? '{}'),
  )
  const [done, setDone] = useState(0)

  const shown = useMemo(
    () => notes.map((n) => ({ ...n, midi: n.midi + transpose })),
    [notes, transpose],
  )
  const target = shown[Math.min(idx, shown.length - 1)]

  const stateRef = useRef({ shown, idx, sensitivity })
  stateRef.current = { shown, idx, sensitivity }
  const gateRef = useRef(new NoteGate())
  const audioRef = useRef<{ ctx: AudioContext; stream: MediaStream } | null>(null)
  const timers = useRef<number[]>([])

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

  // ---- Mic pitch detection -------------------------------------------------
  useEffect(() => {
    if (!micOn) return
    let raf = 0
    let cancelled = false
    let noiseFloor = 0.004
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
      analyser.fftSize = 4096
      src.connect(gain).connect(analyser)
      audioRef.current = { ctx, stream }
      const buf = new Float32Array(analyser.fftSize)
      const tick = () => {
        analyser.getFloatTimeDomainData(buf)
        const reading = detectPitch(buf, ctx.sampleRate)
        // Adaptive gate: a little above the room, not a fixed loud threshold.
        if (reading.freq === null) noiseFloor = noiseFloor * 0.97 + reading.rms * 0.03
        const gateLevel = Math.max(0.004, noiseFloor * 2.5) / stateRef.current.sensitivity
        const gateOpen = reading.rms >= gateLevel && reading.freq !== null
        setHeard(reading)
        const { shown: s, idx: i } = stateRef.current
        const t = s[Math.min(i, s.length - 1)]
        if (t && gateRef.current.feed(reading, pitchClass(t.midi), gateOpen, performance.now())) {
          advanceRef.current('mic')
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
    }
  }, [micOn])

  // ---- Playback + metronome ------------------------------------------------
  const stopPlayback = () => {
    timers.current.forEach(clearTimeout)
    timers.current = []
    setPlaying(-1)
  }
  const play = () => {
    stopPlayback()
    const ctx = new AudioContext()
    const beatMs = 60000 / tempo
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
          if (metronome) {
            const click = ctx.createOscillator()
            const cg = ctx.createGain()
            click.frequency.value = 1800
            cg.gain.setValueAtTime(0.06, ctx.currentTime)
            cg.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.04)
            click.connect(cg).connect(ctx.destination)
            click.start(); click.stop(ctx.currentTime + 0.05)
          }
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
    if (!target) return
    if (pitchClass(midi) === pitchClass(target.midi)) advance('keys')
    else setFeedback(`That was ${noteName(midi)} — target is ${noteName(target.midi)}.`)
  }

  const save = () => {
    const next = { ...saved, [name || 'Untitled']: formatMelody(notes) }
    setSaved(next)
    localStorage.setItem('mlt-melodies', JSON.stringify(next))
    setFeedback(`Saved “${name}”.`)
  }

  const heardName = heard?.midiFloat != null ? noteName(Math.round(heard.midiFloat)) : '—'
  const cents = heard?.cents ?? 0

  return (
    <main>
      <header>
        <h1>🎸 Music Lead Tracker</h1>
        <p>Turn a lead melody into notes, then practise it with live pitch feedback.</p>
        <label>
          Current USP (pivot anytime):{' '}
          <select value={usp} onChange={(e) => { setUsp(e.target.value); localStorage.setItem('mlt-usp', e.target.value) }}>
            {USPS.map((u) => <option key={u}>{u}</option>)}
          </select>
        </label>
      </header>

      <section className="stage">
        <div className="notes">
          {shown.map((n, i) => (
            <span key={i} className={i === idx ? 'note target' : i === playing ? 'note playing' : i < idx ? 'note done' : 'note'}>
              {noteName(n.midi)}
            </span>
          ))}
        </div>
        <p className="feedback">{feedback}</p>
        <div className="heard">
          <span>Target <b>{target ? noteName(target.midi) : '—'}</b></span>
          <span>Heard <b>{heardName}</b></span>
          <span className="needle" title="cents">
            <i style={{ left: `${50 + Math.max(-50, Math.min(50, cents))}%` }} />
          </span>
          <span>{heard?.freq ? `${cents > 0 ? '+' : ''}${cents.toFixed(0)}¢` : ''}</span>
          <span>Level {heard ? Math.min(100, Math.round(heard.rms * 600)) : 0}%</span>
          <span>Completed runs: {done}</span>
        </div>
        <div className="row">
          <button onClick={() => setMicOn((v) => !v)}>{micOn ? 'Stop mic' : '🎤 Start mic practice'}</button>
          <button onClick={() => { setIdx(0); gateRef.current.reset() }}>Restart</button>
          <label>Sensitivity
            <input type="range" min={0.4} max={3} step={0.1} value={sensitivity}
              onChange={(e) => setSensitivity(parseFloat(e.target.value))} />
          </label>
        </div>
        <div className="keys">
          {Array.from({ length: 13 }, (_, i) => 60 + i).map((m) => (
            <button key={m} className={noteName(m).includes('#') ? 'key black' : 'key'} onClick={() => tapKey(m)}>
              {noteName(m)}
            </button>
          ))}
        </div>
      </section>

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
          <label>Transpose {transpose > 0 ? '+' : ''}{transpose} semitones
            <input type="range" min={-11} max={11} value={transpose}
              onChange={(e) => { setTranspose(parseInt(e.target.value)); setIdx(0) }} />
          </label>
          <label>Tempo {tempo} BPM
            <input type="range" min={30} max={240} value={tempo}
              onChange={(e) => setTempo(parseInt(e.target.value))} />
          </label>
          <label><input type="checkbox" checked={metronome} onChange={(e) => setMetronome(e.target.checked)} /> Metronome</label>
          <label><input type="checkbox" checked={loop} onChange={(e) => setLoop(e.target.checked)} /> Loop</label>
          <button onClick={play}>▶ Play</button>
          <button onClick={stopPlayback}>■ Stop</button>
        </div>
      </section>

      <section>
        <h2>Roadmap — pivot anytime</h2>
        <ul>{ROADMAP.map(([p, d]) => <li key={p}><b>{p}:</b> {d}</li>)}</ul>
        <p>Any feature can become the USP based on tester/post response. See <code>docs/PRD.md</code> and <code>docs/PLAN.md</code>.</p>
      </section>
    </main>
  )
}
