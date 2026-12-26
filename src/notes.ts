export interface Note { midi: number; beats: number }
export const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
export const noteName = (midi: number) => `${NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`
export const pitchClass = (midi: number) => ((midi % 12) + 12) % 12
export const freqOf = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12)

/** Parse "C C4 G#3:2 Eb4:0.5" — octave defaults to 4, beats default to 1. */
export function parseMelody(text: string): Note[] {
  const out: Note[] = []
  for (const tok of text.trim().split(/[\s,]+/).filter(Boolean)) {
    const m = tok.match(/^([A-Ga-g])(#|b)?(-?\d)?(?::([\d.]+))?$/)
    if (!m) continue
    let pc = NAMES.indexOf(m[1].toUpperCase())
    if (m[2] === '#') pc += 1
    if (m[2] === 'b') pc -= 1
    const octave = m[3] ? parseInt(m[3], 10) : 4
    out.push({ midi: (octave + 1) * 12 + pc, beats: m[4] ? parseFloat(m[4]) : 1 })
  }
  return out
}
export const formatMelody = (notes: Note[]) =>
  notes.map((n) => noteName(n.midi) + (n.beats !== 1 ? `:${n.beats}` : '')).join(' ')

export const TWINKLE: Note[] = parseMelody('C4 C4 G4 G4 A4 A4 G4:2 F4 F4 E4 E4 D4 D4 C4:2')
