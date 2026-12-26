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
