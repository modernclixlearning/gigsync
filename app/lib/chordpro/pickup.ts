/**
 * Levare parts (pure). A levare written with one mark per word or group —
 * `[^0.5]the [^0.5]sun[C:2]` — is sung part by part: "the" for half a beat,
 * then "sun" for half a beat, until the first chord.
 */

import type { LyricParsedLine } from './types'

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
