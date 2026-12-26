# Music Lead Tracker

Practice app that turns a lead melody into notes, then scores how well you play it — pitch first, timing next.

**Pivot rule:** any feature can become the USP at any time, based on tester/post response. The phase order below is a default, not a commitment. The in-app USP selector records the current bet.

## Run

```sh
npm install
npm run dev     # http://localhost:5173 — mic needs localhost or HTTPS
npm run build   # typecheck + production build to dist/
```

## Phase 1 (built)

- Melody entry/editing (`C4 C4 G4:2 …`, octave and beats optional), Twinkle Twinkle preloaded, save/load melodies in localStorage
- Transpose to any key (±11 semitones), tempo 30–240 BPM, metronome + loop playback
- **Notes mode:** microphone pitch detection (autocorrelation, any octave, 50-cent tolerance, cents needle). Waits for the right note, then advances.
  - Soft-note sensitivity: software gain + adaptive noise-floor gate instead of a fixed loud threshold, plus a sensitivity slider — regular soft notes register, not just punched ones.
  - Debounce / no double-count: after a note is accepted, the same pitch can't count again until a release (level drop or different pitch) is seen, so one sustained C doesn't consume the next C in `C C`. Re-articulating the note counts normally.
- On-screen piano keys as a no-mic fallback (wrong notes flagged)

## Roadmap

| Phase | Scope |
|---|---|
| 2 | Timing mode (count-in, metronome, latency calibration, live early/late), review graph, loop weakest bars |
| 3 | Progress history per bar, audio-to-notes (solo recording / humming → editable notes) |
| 4 | Backing track sync, Performance mode, scale conversion (e.g. major → minor) |

Out of scope for v1: chords/polyphony, pulling a lead out of a full song mix, scoring bends/slides/vibrato, copyrighted song library, lessons/social.

Full docs: [`docs/PRD.md`](docs/PRD.md), [`docs/PLAN.md`](docs/PLAN.md).

## Code map

- `src/notes.ts` — note parsing/formatting, Twinkle default
- `src/pitch.ts` — autocorrelation pitch detection + `NoteGate` (hold/debounce/release logic)
- `src/App.tsx` — UI, mic loop, playback/metronome
