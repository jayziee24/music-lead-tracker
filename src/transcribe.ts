import type { Note } from './notes.ts'
import { detectPitch, type InstrumentPreset } from './pitch.ts'

export interface TranscribedNote extends Note { startMs: number; endMs: number; confidence: number }

/**
 * Offline audio-to-notes for a clean single-note lead (hum / play / upload).
 * Frames hop ~10 ms; a new note starts on a pitch change held for 2 frames
 * OR an energy-flux onset (level jump over the decaying sustain tail), so
 * fast repeated/sustained keyboard notes split instead of smearing into one.
 * Known limit: real-keyboard fast playing with sustain on is still awaiting
 * J's test; synthetic tests are exact down to 100 ms spacing (logic.check).
 */
export function transcribe(samples: Float32Array, sampleRate: number, preset: InstrumentPreset, tempo = 90): TranscribedNote[] {
  const hop = 512, win = 2048
  const frames: { t: number; midi: number | null; rms: number; clarity: number }[] = []
  for (let start = 0; start + win <= samples.length; start += hop) {
    const r = detectPitch(samples.subarray(start, start + win), sampleRate, preset)
    frames.push({ t: (start / sampleRate) * 1000, midi: r.midiFloat === null ? null : Math.round(r.midiFloat), rms: r.rms, clarity: r.clarity })
  }
  const peak = Math.max(0.001, ...frames.map((f) => f.rms))
  const gate = Math.max(0.004, peak * 0.08)
  const out: TranscribedNote[] = []
  let cur: { midi: number; start: number; conf: number[] } | null = null
  let trough = Infinity, pending: { midi: number; since: number } | null = null
  const close = (end: number) => {
    if (!cur) return
    const dur = Math.max(60, end - cur.start)
    if (dur >= 70) out.push({ midi: cur.midi, startMs: Math.round(cur.start), endMs: Math.round(end),
      beats: Math.max(0.5, Math.round((dur / (60000 / tempo)) * 2) / 2),
      confidence: cur.conf.reduce((a, b) => a + b, 0) / Math.max(1, cur.conf.length) })
    cur = null
  }
  for (const f of frames) {
    const sounding = f.midi !== null && f.rms >= gate
    if (!sounding) { if (cur && f.t - cur.start > 90) close(f.t); pending = null; trough = Infinity; continue }
    const onsetJump = cur !== null && f.midi === cur.midi && trough !== Infinity && f.rms > trough * 1.9 && f.t - cur.start >= 90
    if (cur && onsetJump) { close(f.t); cur = { midi: f.midi!, start: f.t, conf: [f.clarity] }; trough = f.rms; continue }
    if (!cur) { cur = { midi: f.midi!, start: f.t, conf: [f.clarity] }; trough = f.rms; continue }
    if (f.midi === cur.midi) { cur.conf.push(f.clarity); trough = Math.min(trough, f.rms); pending = null; continue }
    // pitch change: require 2 consecutive frames to reject flicker
    const pend: { midi: number; since: number } | null = pending; if (pend && pend.midi === f.midi) { close(pend.since); cur = { midi: f.midi!, start: pend.since, conf: [f.clarity] }; trough = f.rms; pending = null }
    else pending = { midi: f.midi!, since: f.t }
  }
  close(frames.length ? frames[frames.length - 1].t : 0)
  return out
}

export async function decodeAudioFile(file: File | Blob): Promise<{ samples: Float32Array; sampleRate: number }> {
  const ctx = new AudioContext()
  try {
    const buf = await ctx.decodeAudioData(await file.arrayBuffer())
    const ch0 = buf.getChannelData(0)
    if (buf.numberOfChannels === 1) return { samples: new Float32Array(ch0), sampleRate: buf.sampleRate }
    const ch1 = buf.getChannelData(1), mix = new Float32Array(ch0.length)
    for (let i = 0; i < mix.length; i++) mix[i] = (ch0[i] + ch1[i]) / 2
    return { samples: mix, sampleRate: buf.sampleRate }
  } finally { ctx.close().catch(() => {}) }
}
