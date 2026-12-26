# Feedback UX — how competitors present timing/pitch, patterns to steal

Researched 2026-12-26 from official pages/app-store descriptions first, secondary
screenshot/video descriptions where official pages don't describe the UI.
Steal patterns, not assets, names, or exact visual identity.

## The one-line lesson

Nobody shows a grid of "+94 ms" tiles during play. They show **notes moving
toward a hit line, coloured in place**, with a short word (Perfect / Late /
wrong) that fades. Numbers, if any, appear **after** the run as one score.
Our current Timing screen does the opposite: static tiles, ms everywhere,
graph buried. That is why a perfectly-timed run reading 3/14 with every note
+84…+106 ms feels broken — and that pattern is almost certainly a systematic
latency/detection offset (~+95 ms median), not the player dragging. Competitors
absorb this with latency compensation and forgiving windows; we should surface
it as calibration (see §5), which is also a differentiator.

## 1. Yousician — scrolling highway, colour in place, stars after

Official: "listens to you play and gives instant feedback on your accuracy and
timing"; piano has a "color-coded virtual piano" showing where each note is
and which fingers to use (https://yousician.com/Piano).

During play (official promo video + reviews):
- Guitar/bass: coloured note bars scroll across a fretboard diagram (lanes =
  strings, numbers = frets) toward a play position; piano: falling notes /
  "enhanced" notation — coloured bubbles on a staff whose **length = note
  duration**, plus sheet-music view options.
- Feedback is on the note itself: green = correct, red = mistake/miss,
  yellow = timing error (secondary descriptions agree). A short word pops near
  the note: "Perfect!", "Late". No millisecond readout while playing.
- Tempo is a first-class control mid-practice (promo shows 70–125%).

After play (official support,
https://support.yousician.com/hc/en-us/articles/208014795-Song-scoring-and-leaderboards):
- Song end screen: one score top-right, **1 silver → 3 gold stars per part**;
  gold requires "everything right with good timing" (window size undisclosed —
  deliberately forgiving/opaque).
- Actions are the review: **Play again / Practice / Perfect it / Continue**.
- "Your best" combines best per-part results across plays, so partial progress
  is never lost. Leaderboards optional gamification.
- Screenshot descriptions of results screens show note accuracy %, rhythm
  accuracy % and stars as the headline trio — three numbers, not fourteen.

Steal: moving notes + fixed hit line; colour the note, not a tile; transient
word labels; end screen = score + stars + one-tap Practice/Perfect-it;
best-per-bar composite. Don't steal: opaque scoring (our explainability is
the edge), leaderboard pressure.

## 2. tonestro — sheet music that turns green/red, unexplained score

Official app-store description (https://apps.apple.com/in/app/tonestro-music-lessons/id1365630760):
- "Hit the note and it turns green. Miss it and it turns red." Feedback lives
  **on the sheet music / tab itself** while it scrolls with a backing track
  and metronome; zoomable notation, fingering charts, tuner alongside.
- Pitch + rhythm both judged, but the visible signal is binary green/red.
- Post-run: a single feedback score. A store review complains verbatim in
  spirit: score 89 with every note green-checked, no explanation, "doesn't
  show if pitches are high or low or if I came in early or late"; support
  replies that pitch/rhythm accuracy also affect the score. **This is the gap
  our review graph exists to fill** — explainable early/late + pitch deviation.
- Also requested in reviews: loop a particular measure (missing there).

Steal: feedback painted onto the notation the player is already reading;
backing track so first notes "sound like music". Beat them on: early/late
direction, cents, per-bar loop, score that explains itself.

## 3. Simply Piano / Simply Guitar — scrolling staff, blue/yellow/red, hint keyboard

Official help (https://piano-help.hellosimply.com/en/articles/7943490-learning-with-simply-piano-the-basics):
- Listens live; mistakes are guided by **colour-coding the notes** and showing
  a **visual keyboard at the bottom** so you see where the correct key is.
- Colour semantics (official guide via secondary summary): **blue = correct
  without hint, yellow = correct after a visual hint, red = wrong** in moving
  stages. Note yellow means "needed help", not "timing off" — semantics must
  be taught once, then they're glanceable.
- Staff scrolls right→left; you play as notes cross the play position. If you
  don't reach a note in time, a hint pops showing its key, note turns yellow;
  repeated yellows/reds route you into slower practice mode with metronome —
  **adaptive difficulty instead of a fail screen**.
- End of song: notes correct + rhythm/tempo keeping + up to 3 stars
  (secondary description). Simply Guitar mirrors this: video lessons, tabs,
  "know when you are playing correctly or need guidance", progress tracking
  (official store listing).

Steal: hint-on-stall (show target key/fret, mark note "assisted" rather than
failed); auto-suggest slower tempo / practice loop after repeated misses;
visual keyboard/fretboard strip as correction aid. Their blue-for-correct
shows colour choice is brand, not law — pick ours and legend it.

## 4. Soundslice — no mic scoring; best-in-class practice navigation

Official (https://www.soundslice.com/practice-piano/):
- Interactive notation synced to audio/video: **notes light up during
  playback, click any note to jump to that moment**.
- **Drag across notes to loop**, snapping to nearest note/rest/barline.
- **Horizontal notation**: one continuous line so "your eyes stay in the same
  place" — the scrolling-highway idea applied to real notation.
- Pitch names above notes, rhythm counts (beat number) above notes, visual
  keyboard/fretboard lighting up, metronome + count-in, transpose, tempo
  without pitch change, speed training (gradual auto-ramp), focus mode
  (hide all but selected bars, save as clips), waveform view for precise
  loops, wait mode (MIDI: music waits for right notes = our Notes mode).
- No microphone grading at all — it grades nothing; it's a practice player.

Steal: click/drag on the graph to loop exactly those bars (snap to barline);
pitch-name + beat-count labels on target bars; focus mode = weakest-bar loop
with everything else dimmed; speed training ramp after a clean loop.

## 5. Concrete spec for Music Lead Tracker

### During Timing mode (replace tile grid)
1. **Horizontal piano-roll highway**: time → x, pitch → y. Target notes are
   rounded bars, length = duration, labelled with pitch name. Playhead fixed
   ~30% from left; bars scroll right→left into it (eyes stay put, Soundslice
   horizontal principle; Yousician/Simply motion).
2. **Colour the bar in place** when judged: green on-time, amber early/late
   (still right pitch), red wrong pitch, grey hollow missed. Icon/arrow too
   (◀ early, ▶ late, ✕ wrong) — never colour alone.
3. **Played onset dot** lands on/near the bar: left of bar start = early,
   right = late. Spatial offset teaches timing without numbers.
4. **Transient word** near playhead: Perfect / Early / Late / Wrong, fades
   <600 ms. No ms, no running fraction dominating the screen; small streak +
   score top corner only.
5. Live pitch line (thin) tracing what the mic hears across the roll — this
   is the "graph" visible *while* playing, not only after.
6. Stall hint (Simply pattern, Notes mode): after ~2 s no correct note, pulse
   the target key/fret on a mini keyboard/fretboard strip; mark assisted.

### Review screen (graph first, tiles never)
1. **Headline trio**: Pitch % · Timing % · Median offset (e.g. "+95 ms late")
   + stars. One sentence verdict: "Right notes, consistently ~95 ms late —
   likely device latency, calibrate?" (tonestro's unexplained score is the
   anti-pattern.)
2. **The graph, full-width, immediately visible**: target bars (pitch × time),
   played pitch line over them, onset dots coloured as above, barlines +
   bar numbers. Pinch/drag to scrub; tap a bar to hear target vs played.
3. **Timing deviation strip** under the graph: one dot per note on a
   −250…+250 ms axis, green ±60 ms band shaded, median line drawn. A tight
   cluster at +95 screams "calibrate", a wide scatter screams "practice" —
   instantly readable, nobody else shows this.
4. **Per-bar heat strip**: bar scores as coloured segments; tap = loop that
   bar (Soundslice drag-loop, snapped); "Loop weakest bar" primary button,
   then Play again / Slower (−10%) / Continue (Yousician end-screen actions).
5. Detail on demand only: tap a note → "+94 ms, G4, −12 cents". Ms live here,
   not on the main screen.

### Calibration & fairness (fix the 3/14-perfect-run problem)
1. **Auto-detect systematic bias**: if ≥80% of right-pitch notes share a
   median offset >40 ms with low spread, offer one-tap "Apply +95 ms latency
   offset & rescore" — show raw vs calibrated, never silently rewrite.
2. Keep the 8-click calibration, but pre-fill it from the last run's median.
3. **Forgiving beginner window**: ±60 ms is strict at slow tempos; scale
   window with beat length (e.g. max(60 ms, 12% of beat)) and label grades
   Perfect/Good/Late instead of pass/fail. Yousician gold-star opacity works
   because it errs generous.
4. Wrong-pitch vs late-right-pitch must never look alike: red ✕ only for
   wrong/missed; amber ▶ for late-but-right (screenshot's first G "wrong"
   among +95 ms neighbours is likely the same latency eating the window).

### Keep / don't copy
- Keep: locked Keyboard preset, Notes mode wait behaviour, weakest-bar loop,
  explainable ms/cents in drill-down — our differentiation vs tonestro/Yousician.
- Don't copy: their assets, star art, colour identities, song libraries,
  leaderboard/social pressure, opaque single-number scoring.
