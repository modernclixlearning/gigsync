/**
 * ChordPro Serializer
 * Converts parsed song data back to raw ChordPro text.
 * Used by the chord editor to persist changes made via drag-and-drop.
 */

import type {
  AnyParsedLine,
  ChordBar,
  ChordsOnlyLine,
  InstrumentalLine,
  LyricParsedLine,
} from './types'

// ============================================================================
// Per-line serializers
// ============================================================================

function serializeChordBar(bar: ChordBar): string {
  let s = bar.pickupAt !== undefined ? `^${bar.pickupAt} ${bar.chord}` : bar.chord
  if (bar.beats !== undefined) {
    // Use integer if whole number, decimal otherwise (e.g. 0.5, 1.5)
    s += ` ${Number.isInteger(bar.beats) ? bar.beats : bar.beats}`
  }
  if (bar.label) {
    s += ` (${bar.label})`
  }
  return s
}

export function serializeChordsOnlyLine(line: ChordsOnlyLine): string {
  const parts = line.chordBars.map(serializeChordBar)
  let raw = parts.join(' | ') + ' |'
  if (line.repeatCount && line.repeatCount > 1) {
    raw += ` x${line.repeatCount}`
  }
  return raw
}

export function serializeInstrumentalLine(line: InstrumentalLine): string {
  const { section } = line
  // Header
  const barCount = section.bars
  const header = `[${section.name} | ${barCount} bars]`

  if (section.chordBars.length === 0) return header

  // Chord bars — group into rows of 4
  const rows: string[] = []
  const barsPerRow = 4
  for (let i = 0; i < section.chordBars.length; i += barsPerRow) {
    const slice = section.chordBars.slice(i, i + barsPerRow)
    let row = slice.map(serializeChordBar).join(' | ') + ' |'
    // Add repeat marker to last row
    if (
      i + barsPerRow >= section.chordBars.length &&
      section.repeatCount &&
      section.repeatCount > 1
    ) {
      row += ` x${section.repeatCount}`
    }
    rows.push(row)
  }

  return [header, ...rows].join('\n')
}

export function serializeLyricLine(line: LyricParsedLine): string {
  // Re-insert [Chord] markers at their character positions
  const { text, chords } = line
  if (chords.length === 0) return text

  // Levare marker only makes sense with words before the first chord.
  const firstChordPos = Math.min(...chords.map((c) => c.position))
  const hasPrefix = text.slice(0, firstChordPos).trim() !== ''
  let result = ''
  let lastPos = 0
  if (line.pickupOff && hasPrefix && !line.pickupBeats) {
    // Said to be no levare: kept, or it would be guessed again.
    result += '[^0]'
  } else if (line.pickupBeats && hasPrefix && !line.pickupAuto) {
    // One mark per part of the levare, where it was typed; otherwise one mark for all of it.
    const parts = line.pickupParts && line.pickupParts.length > 1 ? line.pickupParts : [{ position: 0, beats: line.pickupBeats }]
    for (const part of parts) {
      const at = Math.min(part.position, firstChordPos)
      result += text.slice(lastPos, at) + `[^${part.beats}]`
      lastPos = at
    }
  }
  chords.forEach((cp, i) => {
    result += text.slice(lastPos, cp.position)
    lastPos = cp.position
    // Words that come in ahead of the next chord are written as typed: `[^0.5]`, with
    // their beats given back to the cell before.
    if (cp.anticipation && cp.beats !== undefined) {
      result += `[^${cp.beats}]`
      return
    }
    const next = chords[i + 1]
    const beats =
      cp.beats !== undefined && next?.anticipation && next.beats !== undefined
        ? Math.round((cp.beats + next.beats) * 1000) / 1000
        : cp.beats
    result += `[${cp.chord}${beats !== undefined ? `:${beats}` : ''}]`
  })
  result += text.slice(lastPos)
  return result
}

/**
 * Serialize a single parsed line back to ChordPro text.
 */
export function serializeLine(line: AnyParsedLine): string {
  switch (line.type) {
    case 'empty':
      return ''
    case 'directive':
      return `{${line.directive}: ${line.value}}`
    case 'section':
      return `[${line.name}]`
    case 'chords-only':
      return serializeChordsOnlyLine(line)
    case 'instrumental':
      return serializeInstrumentalLine(line)
    case 'lyric':
      return serializeLyricLine(line)
  }
}

// ============================================================================
// Full-song serializer
// ============================================================================

/**
 * Rebuild the full ChordPro text from an array of parsed lines.
 * The `lineMap` maps original line indices (in `parsedLines`) to their
 * replacement. Lines not in the map are serialized as-is.
 *
 * NOTE: Instrumental sections occupy multiple raw lines (header + chord rows).
 * Those extra raw lines must be skipped; `rawLineCount` on the line object
 * is used for that (see the parser — instrumental lines store their raw span
 * via the raw string which we use as fallback).
 */
export function serializeParsedSong(lines: AnyParsedLine[]): string {
  return lines.map(serializeLine).join('\n')
}
