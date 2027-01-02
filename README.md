# Music Lead Tracker

Practice app that turns a lead melody into notes, then scores how well you play it — pitch first, timing next.

**Pivot rule:** any feature can become the USP at any time, based on tester/post response. The phase order below is a default, not a commitment. The in-app USP selector records the current bet.

## Run

```sh
npm install
npm run dev     # http://localhost:5173 — mic needs localhost or HTTPS
npm run build   # typecheck + production build to dist/
npm run check   # synthetic unit checks for pitch/timing logic (Node >= 22)
```

## Phase 1 (built)

- Melody entry/editing (`C4 C4 G4:2 …`, octave and beats optional), Twinkle Twinkle preloaded, save/load melodies in localStorage
- Transpose to any key (±11 semitones), tempo 30–240 BPM, metronome + loop playback
- **Notes mode:** microphone pitch detection (YIN, any octave, cents needle). Waits for the right note, then advances. **Skip note** button if you're stuck.
  - **Subtle notes:** analysis uses only the newest ~43 ms of audio, the RMS gate is ~4× lower than the first prototype (`max(0.001, noiseFloor×1.6)` at the default sensitivity 85), plus a software gain stage — soft notes register, not just punched ones. Mic level meter shows the gate line; the sensitivity slider (0–100, default 85) is remembered.
  - **Repeated note needs a fresh hit:** after a note is accepted, the same pitch stays locked while it merely rings/sustains, unlocking on release or a clear re-hit (level jump). One ringing C counts once; `C C` needs the second C actually played.
- **Instrument presets** (picker remembered; switching resets sensitivity to the preset default):
  - **Keyboard — LOCKED ✓ VERIFIED, do not retune:** sensitivity 85, 45–1500 Hz, default sustain. Subtle notes tested perfect 2026-12-26.
  - Electric guitar / Acoustic guitar / Voice-hum — **untested starting tunings**, each with its own sensitivity, frequency range, strictness (YIN clarity), hold and re-hit settings.
- On-screen piano keys as a no-mic fallback (wrong notes flagged; keys also work in Timing mode and calibration)

## Phase 2 (built)

- **Timing mode:** 4-beat count-in, then a scrolling note highway (notes move right→left into a fixed hit line). Metronome is a filtered **noise click** — no periodicity, so the mic pitch detector never mistakes it for a note.
- Live judgement on the note itself: **Perfect / Great / ◀ Early / Late ▶ / ✕ Wrong / Missed**, plus combo. Scoring: on time within ±60 ms (Perfect ≤30 ms, Great 31–60 ms), early/late 60–250 ms, missed >250 ms.
- **Latency calibration:** 8 clicks — play/tap on each, median becomes the learned offset. Manual offset slider too (−200…+400 ms), remembered.
- **Auto-offset:** if right-pitch notes cluster tightly around a median offset ≥40 ms (e.g. the observed +95 ms cluster), it's applied, the run is re-scored, and the offset is learned — shown in a banner with raw vs calibrated score and an Undo, never silently.
- **Review:** score % + stars (★ at 55/75/90%), graph with target bars per bar, played pitch line, onset dots and per-note ms errors, a −250…+250 ms deviation strip with median line, and per-bar scores.
- **Loop** a bar range or one tap on **Loop weakest bar** (per-bar buttons loop that bar too).
- **Sessions** saved to localStorage history (melody, tempo, preset, score, stars, offset, per-bar scores).

## Roadmap

| Phase | Scope |
|---|---|
| 1 | ✅ Note entry, transpose, tempo, Notes mode, instrument presets |
| 2 | ✅ Timing mode, calibration, review graph, loop weakest bars, session history |
| 3 | ✅ Hum/play/upload-to-notes + correction preview, fast-note transcription, progress history per bar (heatmap/trend), electric guitar preset v2 checklist (untested), shareable result card |
| 4 | ✅ Performance mode (full tempo, no waiting, backing metronome + soft root pad, final score/review), preset public-domain leads/hymns, Big Notes, sax written-note transposition (alto Eb +9, tenor Bb +2), onboarding |
| 5 | Backing-track upload sync, scale conversion (e.g. major → minor) |

Out of scope for v1: chords/polyphony, pulling a lead out of a full song mix, scoring bends/slides/vibrato, copyrighted song library, lessons/social.

Docs: [`docs/PRD.md`](docs/PRD.md), [`docs/PLAN.md`](docs/PLAN.md), [`docs/OBSERVATIONS.md`](docs/OBSERVATIONS.md), [`docs/COMPETITORS.md`](docs/COMPETITORS.md), [`docs/FEEDBACK-UX.md`](docs/FEEDBACK-UX.md).

## Code map

- `src/notes.ts` — note parsing/formatting, Twinkle default
- `src/pitch.ts` — YIN pitch detection, instrument presets (Keyboard locked), `NoteGate` (fresh-hit/release logic), `FreshHitDetector` (timing onsets), gate maths
- `src/timing.ts` — pure timing logic: target schedule/bars, scoring windows, auto-offset detection, per-bar scores (unit-testable)
- `src/logic.check.ts` — synthetic checks (`npm run check`): YIN on soft tones, noise-click rejection, ringing-vs-re-hit, scoring grades, +95 ms auto-offset re-score
- `src/presets.ts` — public-domain preset leads + sax transposition shifts
- `src/App.tsx` — UI, mic loop, Notes/Timing/Performance modes, highway, calibration, review graph
