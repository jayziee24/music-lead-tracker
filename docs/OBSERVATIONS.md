# Observations
- 2026-12-26 J piano/keyboard test: subtle-note fix works perfect. Keyboard
  has default sustain. Lock this as the Keyboard preset: sensitivity 85,
  45-1500Hz, default sustain — LOCKED VERIFIED, do not retune.
- Likely need different audio frequency/sensitivity/gate/hold/retrigger
  settings per instrument (keyboard, electric guitar, acoustic, voice/hum);
  the non-keyboard presets shipped 2026-12-26 are untested starting tunings.
- Timing runs reading uniformly ~+84..+106ms late (median ~+95ms) on an
  otherwise perfectly timed run = systematic device/detection latency, not
  the player dragging. Hence 8-click calibration + auto-offset detection
  with visible re-score (see docs/FEEDBACK-UX.md §5).
- Competitors/feedback research 2026-12-26: docs/COMPETITORS.md,
  docs/FEEDBACK-UX.md. Nobody owns type/hum lead -> notes -> transpose/tempo
  -> mic pitch+timing score -> pitch-line review graph -> loop weakest bars.
