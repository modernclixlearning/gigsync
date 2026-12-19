/**
 * Levare parts (pure). A levare written with one mark per word or group —
 * `[^0.5]the [^0.5]sun[C:2]` — is sung part by part: "the" for half a beat,
 * then "sun" for half a beat, until the first chord.
 */

import type { AnyParsedLine, LyricParsedLine } from './types'

type PickupLine = Pick<LyricParsedLine, 'text' | 'chords' | 'pickupBeats' | 'pickupParts'>

/** The words before the line's first chord, cut into the parts of its levare (one part without marks). */
export function pickupSegments(line: PickupLine): string[] {
  const firstChordPos = line.chords.length > 0 ? Math.min(...line.chords.map((c) => c.position)) : line.text.length
  const prefix = line.text.slice(0, firstChordPos)
  const parts = line.pickupParts
  if (!parts || parts.length < 2) return prefix ? [prefix] : []
  return parts.map((part, i) => {
    const from = i === 0 ? 0 : Math.min(part.position, firstChordPos)
    const to = i + 1 < parts.length ? Math.min(parts[i + 1].position, firstChordPos) : firstChordPos
    return prefix.slice(from, to)
  })
}

/** The part being sung `elapsed` beats after the levare started (past the end: the last one). */
export function pickupPartAt(line: PickupLine, elapsed: number): number {
  const parts = line.pickupParts
  if (!parts || parts.length < 2) return 0
  let end = 0
  for (let i = 0; i < parts.length; i++) {
    end += parts[i].beats
    if (elapsed < end - 1e-9) return i
  }
  return parts.length - 1
}

/** Index of the last part of the levare (0 when it is not split). */
export function lastPickupPart(line: PickupLine): number {
  return line.pickupParts && line.pickupParts.length > 1 ? line.pickupParts.length - 1 : 0
}

// ============================================================================
// A levare nobody wrote
// ============================================================================

/** Syllables of a stretch of lyrics: groups of vowels (a diphthong counts once). */
export function countSyllables(text: string): number {
  return (text.match(/[aeiouáéíóúüàèìòùâêîôûy]+/gi) ?? []).length
}

/** Longest levare that is guessed, in beats: a bar of 4/4. */
const MAX_GUESSED_LEVARE = 4

/**
 * How long the words before the first chord are sung, guessed from how many there are: two
 * syllables to the beat, in halves of a beat, and never longer than the chord they overlap.
 */
export function estimateLevareBeats(prefix: string, previousChordBeats?: number): number {
  const guess = Math.round(countSyllables(prefix)) / 2
  const halves = Math.round(guess * 2) / 2
  const longest = previousChordBeats && previousChordBeats > 0 ? Math.min(MAX_GUESSED_LEVARE, previousChordBeats) : MAX_GUESSED_LEVARE
  return Math.max(0.5, Math.min(halves, longest))
}

/**
 * Gives a levare to the lines that have one without saying so: a line with chords that comes
 * right after another line with chords and whose first chord enters mid-verse (`que vos eras mi
 * ale[G7:4]gría`) starts with words that are sung before that chord, over the end of the line
 * before. `[^N]` says how long, and `[^0]` says there is none; otherwise it is guessed and marked
 * `pickupAuto`, so it is shown and played but not written back into the text.
 */
export function inferLevares(lines: AnyParsedLine[]): void {
  for (let index = 1; index < lines.length; index++) {
    const line = lines[index]
    const previous = lines[index - 1]
    if (line.type !== 'lyric' || previous.type !== 'lyric') continue
    if (line.pickupBeats !== undefined || line.pickupOff || line.chords.length === 0) continue
    if (!previous.chords.some((chord) => chord.chord !== '')) continue

    const firstChordPosition = Math.min(...line.chords.map((chord) => chord.position))
    const prefix = line.text.slice(0, firstChordPosition)
    if (prefix.trim() === '') continue

    const lastPreviousChord = previous.chords[previous.chords.length - 1]
    line.pickupBeats = estimateLevareBeats(prefix, lastPreviousChord.beats)
    line.pickupAuto = true
  }
}
