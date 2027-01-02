import { parseMelody, type Note } from './notes.ts'

export interface LeadPreset { name: string; source: string; tempo: number; notes: Note[]; text: string }
const p = (name: string, source: string, tempo: number, text: string): LeadPreset =>
  ({ name, source, tempo, text, notes: parseMelody(text) })

/** Public-domain leads only — safe to ship, practise and share. */
export const LEAD_PRESETS: LeadPreset[] = [
  p('Twinkle Twinkle', 'Traditional', 90, 'C4 C4 G4 G4 A4 A4 G4:2 F4 F4 E4 E4 D4 D4 C4:2'),
  p('Amazing Grace', 'Hymn, 1779', 80, 'G3:1 C4:2 E4:0.5 C4:0.5 E4:2 D4:2 C4:2 A3:1 G3:1 G3:1 C4:2 E4:0.5 C4:0.5 E4:2 D4:3'),
  p('Ode to Joy', 'Beethoven, 1824', 100, 'E4 E4 F4 G4 G4 F4 E4 D4 C4 C4 D4 E4 E4:1.5 D4:0.5 D4:2'),
  p('Lightly Row', 'Traditional folk', 100, 'C4 E4 G4 G4 E4 E4:2 D4 E4 F4 F4 D4 D4:2'),
  p('Au Clair de la Lune', 'French folk', 90, 'C4 C4 C4 D4 E4:2 D4:2 C4 E4 D4 D4 C4:4'),
  p('When the Saints', 'Traditional hymn', 110, 'C4 E4 F4 G4:2 C4 E4 F4 G4:2 C4 E4 F4 G4:2 E4 C4 D4 E4:2'),
  p('Scarborough Fair', 'Traditional folk', 90, 'D4 D4 A4 A4 E5 F5 E5:2 D5:2 A4 D5 C5 B4 A4:2'),
  p('Sax warm-up scale', 'Practice', 80, 'C4 D4 E4 F4 G4 A4 B4 C5:2 B4 A4 G4 F4 E4 D4 C4:2'),
]
/** Written-note shift so a transposing sax reads in concert key.
 *  Alto in Eb: written a major sixth (+9) above concert.
 *  Tenor in Bb: written a major second (+2) above concert (octave ignored). */
export const SAX_SHIFTS = [
  { id: 'concert', label: 'Concert / keyboard / guitar', semitones: 0 },
  { id: 'alto', label: 'Alto sax (Eb) +9', semitones: 9 },
  { id: 'tenor', label: 'Tenor sax (Bb) +2', semitones: 2 },
] as const
