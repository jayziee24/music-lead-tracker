# Music Lead Tracker PRD (user supplied 2026-12-26, Claude drafted)

Practice app turns lead melody into notes, scores pitch then timing. Users guitarists learning leads by ear. Not scope v1 chords, full mix extraction, bends/vibrato scoring, copyrighted library, lessons/social.
Flow add melody type/play/hum/upload, correct, set key tempo loop, practise, review graph weakest bars.
Modes Notes wait right pitch, Timing metronome pitch+timing, Performance full tempo backing.
Phases 1 note entry transpose tempo notes mode; 2 timing calibration review graph; 3 history audio-to-notes; 4 backing scale change.
Scoring right within 50c, sharp/flat >20c, on time 60ms, early/late 60-250, missed >250.

## Full PRD summary (2026-12-26)
Problem: guitarist learning a lead must work out notes, move key, slow down, judge mistakes.
Users: guitarists learning leads by ear first; later single-note instruments/singers.
Targets: 95%+ correct pitch on clean single notes; timing error <30ms after calibration; <2 min to first practice; 4/10 testers return after a week.
Flow: add melody (type, later play/hum/upload) → correct notes/lengths → set key/tempo/loop → practise → review graph, loop weakest bars.
Modes: Notes (waits, pitch only), Timing (metronome, pitch+timing), Performance (full tempo, backing).
Scoring: right note within 50 cents; sharp/flat >20 cents; on time within 60ms; early/late 60–250ms; missed >250ms. Notes mode advances after right pitch holds ~100ms.

## Implementation status (2026-12-26, synced from tested Space prototype)
- Phase 1 done: melody entry/edit/save, transpose, tempo 30-240, Notes mode.
- Phase 2 done: Timing mode (4-beat count-in, noise-click metronome the mic
  pitch detector cannot mistake for a note, scrolling note highway to a fixed
  hit line, live Perfect/Great/Early/Late/Wrong/Missed + combo), scoring
  on-time ±60ms (Perfect ≤30, Great 31-60), early/late 60-250, missed >250,
  8-click latency calibration + manual offset, auto-detect of systematic
  offset (median cluster, e.g. +95ms) with re-score + learned offset (undoable,
  never silent), score % + stars, review graph (target bars + played pitch
  line + ms errors) and deviation strip per bar, per-bar scores, loop bar
  range / weakest bar, sessions saved to localStorage history.
- Instrument presets: Keyboard LOCKED VERIFIED (sensitivity 85, 45-1500Hz,
  default sustain; subtle notes perfect 2026-12-26 — do not retune).
  Electric guitar / Acoustic / Voice-hum are untested starting tunings, each
  with own sensitivity/freq range/strictness/hold/re-hit. Picker and
  sensitivity slider are remembered; switching preset resets sensitivity to
  that preset's default.
- Subtle notes: YIN pitch detection on the newest ~43ms of audio, RMS gate
  ~4x lower than the first prototype, mic level meter with gate line.
  Repeated note needs a fresh hit (one ringing C counts once); Skip note button.
- Pivot anytime: any feature can become the USP; in-app USP selector records
  the current bet. Competitor + feedback-UX research: docs/COMPETITORS.md,
  docs/FEEDBACK-UX.md. Test observations: docs/OBSERVATIONS.md.
