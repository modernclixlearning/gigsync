/**
 * Suggestions while typing ChordPro: what the editor offers at the cursor.
 *
 * Pure and line-based (the editor only wires it to CodeMirror): given the text of the line and
 * the cursor column it says which stretch of the line a suggestion replaces and what to offer:
 *
 * - `{ti`            → directive names (`title: `)
 * - `[`, `[Am`       → chords (the ones already in the song first, then the key's), `N.C.`, a levare
 *                      and — at the start of a line — section names (`[Verse]`, `[Intro | 4 bars]`)
 * - `[Am:`           → how long the chord lasts, in beats
 * - `[^`             → how long the levare is
 * - `Am | G ` (bars) → chords at the start of a cell, beats after a chord, `x2` after the bars
 */

import { KNOWN_DIRECTIVES } from './parser'
import { NO_CHORD, isNoChord, isValidChord } from './instrumental'
import { NOTES_FLAT, NOTES_SHARP, getTransposedPitchIndex, parseChordString, transposeChord } from './transpose'

export type SuggestionKind = 'chord' | 'beats' | 'section' | 'directive' | 'repeat' | 'levare'

export interface Suggestion {
  /** What the list shows (and what is matched against what was typed). */
  label: string
  /** What replaces the typed stretch (it may close the bracket too). */
  insert: string
  /** A hint next to it: the role of the chord in the key, what the number is… */
  detail?: string
  kind: SuggestionKind
  /** Higher goes first. */
  boost: number
}

export interface SuggestResult {
  /** Columns of the line the suggestion replaces. */
  from: number
  to: number
  options: Suggestion[]
}

export interface SuggestContext {
  /** The song's key (`Cm`, `G`, `F#m`), if it has one. */
  key?: string
  /** Beats in a bar: the durations offered go up to it. */
  beatsPerBar: number
  /** Every chord already written in the song. */
  usedChords: string[]
}

// ============================================================================
// Chords
// ============================================================================

interface Degree {
  semitones: number
  suffix: string
  role: string
}

const MAJOR_DEGREES: Degree[] = [
  { semitones: 0, suffix: '', role: 'I' },
  { semitones: 5, suffix: '', role: 'IV' },
  { semitones: 7, suffix: '', role: 'V' },
  { semitones: 7, suffix: '7', role: 'V7' },
  { semitones: 9, suffix: 'm', role: 'vi' },
  { semitones: 2, suffix: 'm', role: 'ii' },
  { semitones: 4, suffix: 'm', role: 'iii' },
  { semitones: 11, suffix: 'dim', role: 'vii°' },
]

const MINOR_DEGREES: Degree[] = [
  { semitones: 0, suffix: 'm', role: 'i' },
  { semitones: 5, suffix: 'm', role: 'iv' },
  { semitones: 7, suffix: '7', role: 'V7' },
  { semitones: 7, suffix: 'm', role: 'v' },
  { semitones: 3, suffix: '', role: 'III' },
  { semitones: 8, suffix: '', role: 'VI' },
  { semitones: 10, suffix: '', role: 'VII' },
  { semitones: 2, suffix: 'dim', role: 'ii°' },
]

/** Keys that are written with flats when the key itself does not say (F, Bb, Eb, Ab, Db major). */
const FLAT_MAJOR_KEYS = new Set([1, 3, 5, 8, 10])

/** The chords that belong to a key, each with its role (`Cm` → Cm i, Fm iv, G7 V7…). */
export function chordsOfKey(key: string | undefined): { chord: string; role: string }[] {
  const parsed = key ? parseChordString(key.trim()) : null
  if (!parsed) return []
  const minor = /^m(?!aj)/i.test(parsed.suffix) && !/^maj/i.test(parsed.suffix)
  const tonicIndex = getTransposedPitchIndex(`${parsed.root}${parsed.accidental}`, 0)
  const majorIndex = minor ? (tonicIndex + 3) % 12 : tonicIndex
  const useFlats = parsed.accidental === 'b' ? true : parsed.accidental === '#' ? false : FLAT_MAJOR_KEYS.has(majorIndex)
  const tonic = `${parsed.root}${parsed.accidental}`
  return (minor ? MINOR_DEGREES : MAJOR_DEGREES).map((degree) => ({
    chord: transposeChord(tonic, degree.semitones, useFlats) + degree.suffix,
    role: degree.role,
  }))
}

/** What follows a root when the chord typed so far is not one of the key's. */
const COMMON_SUFFIXES = ['', 'm', '7', 'maj7', 'm7', 'sus4', 'dim', '6']

/** Every chord written in the song, in the order of first appearance, without repeats. */
export function collectUsedChords(text: string): string[] {
  const found = new Set<string>()
  for (const line of text.split(/\r\n|[\r\n\u2028\u2029\u0085]/)) {
    if (line.trimStart().startsWith('{')) continue
    const tokens: string[] = []
    if (line.includes('[')) {
      for (const match of line.matchAll(/\[([^\]]*)\]/g)) tokens.push(match[1].split(':')[0].trim())
    } else if (line.includes('|')) {
      for (const cell of line.split('|')) tokens.push(...cell.trim().split(/\s+/))
    }
    for (const token of tokens) if (isValidChord(token)) found.add(token)
  }
  return [...found]
}

function chordOptions(prefix: string, context: SuggestContext, closing: string): Suggestion[] {
  const lower = prefix.toLowerCase()
  const matches = (chord: string) => chord.toLowerCase().startsWith(lower)
  const options = new Map<string, Suggestion>()
  const add = (chord: string, detail: string | undefined, boost: number) => {
    if (options.has(chord) || !matches(chord)) return
    options.set(chord, { label: chord, insert: chord + closing, detail, kind: 'chord', boost })
  }

  const roles = new Map(chordsOfKey(context.key).map((entry) => [entry.chord, entry.role]))
  for (const chord of context.usedChords) add(chord, roles.get(chord) ? `${roles.get(chord)} · en la canción` : 'en la canción', 30)
  for (const [chord, role] of roles) add(chord, `${role} de ${context.key}`, 20)

  // A root typed on its own (`F#`) can take the usual endings, even outside the key.
  const root = prefix.match(/^[A-G][#b]?/)
  if (root && prefix === root[0]) {
    COMMON_SUFFIXES.forEach((suffix, index) => add(root[0] + suffix, undefined, 10 - index))
  } else if (prefix === '') {
    // Nothing typed yet: the key (or the song) is all there is to offer.
  }
  return [...options.values()].filter((option) => option.label !== prefix)
}

// ============================================================================
// Numbers
// ============================================================================

function beatOptions(typed: string, context: SuggestContext, closing: string, unit: 'tiempo' | 'levare'): Suggestion[] {
  const whole = Array.from({ length: Math.max(1, Math.round(context.beatsPerBar)) }, (_, index) => index + 1)
  const values = [...whole, 0.5, 1.5]
  return values
    .map((value) => String(value))
    .filter((value) => value.startsWith(typed))
    .map((value, index) => ({
      label: value,
      insert: value + closing,
      detail: unit === 'levare' ? 'de levare' : Number(value) === 1 ? 'tiempo' : 'tiempos',
      kind: unit === 'levare' ? ('levare' as const) : ('beats' as const),
      boost: 50 - index,
    }))
    .filter((option) => option.label !== typed)
}

// ============================================================================
// Names
// ============================================================================

const SECTIONS: { label: string; insert: string; detail: string }[] = [
  { label: 'Verse', insert: 'Verse', detail: 'estrofa' },
  { label: 'Chorus', insert: 'Chorus', detail: 'estribillo' },
  { label: 'Bridge', insert: 'Bridge', detail: 'puente' },
  { label: 'Intro | 4 bars', insert: 'Intro | 4 bars', detail: 'parte instrumental · cambiá el 4' },
  { label: 'Outro | 4 bars', insert: 'Outro | 4 bars', detail: 'parte instrumental · cambiá el 4' },
  { label: 'Solo | 4 bars', insert: 'Solo | 4 bars', detail: 'parte instrumental · cambiá el 4' },
  { label: 'Instrumental | 4 bars', insert: 'Instrumental | 4 bars', detail: 'parte instrumental · cambiá el 4' },
  { label: 'Interlude | 4 bars', insert: 'Interlude | 4 bars', detail: 'parte instrumental · cambiá el 4' },
]

function sectionOptions(prefix: string, closing: string): Suggestion[] {
  const lower = prefix.toLowerCase()
  return SECTIONS.filter((section) => section.label.toLowerCase().startsWith(lower)).map((section, index) => ({
    label: section.label,
    insert: section.insert + closing,
    detail: section.detail,
    kind: 'section' as const,
    boost: -index,
  }))
}

const DIRECTIVE_VALUE_HINT: Record<string, string> = {
  title: 'título',
  artist: 'artista',
  key: 'tonalidad',
  tempo: 'BPM',
  bpm: 'BPM',
  time: 'compás',
  capo: 'cejilla',
  album: 'álbum',
  year: 'año',
  comment: 'nota que se ve en la partitura',
}

function directiveOptions(prefix: string): Suggestion[] {
  const lower = prefix.toLowerCase()
  return KNOWN_DIRECTIVES.filter((name) => (lower ? name.startsWith(lower) : name.length > 2) && name !== lower).map((name, index) => ({
    label: name,
    insert: `${name}: `,
    detail: DIRECTIVE_VALUE_HINT[name],
    kind: 'directive' as const,
    boost: -index,
  }))
}

// ============================================================================
// Where the cursor is
// ============================================================================

/**
 * What to offer at `column` of `line`, or `null` when there is nothing to suggest there.
 * `column` is where the cursor is: only what is before it decides, and the bracket after it
 * decides whether a suggestion closes the one that is open.
 */
export function suggestAt(line: string, column: number, context: SuggestContext): SuggestResult | null {
  const before = line.slice(0, column)
  const after = line.slice(column)

  // {directive
  const directive = before.match(/^\s*\{([A-Za-z_]*)$/)
  if (directive) {
    const options = directiveOptions(directive[1])
    return options.length ? { from: column - directive[1].length, to: column, options } : null
  }
  if (/^\s*\{/.test(before)) return null

  // [ … an open bracket on a lyric line
  const open = before.match(/\[([^\]\[]*)$/)
  if (open) {
    const inner = open[1]
    const closing = after.startsWith(']') ? '' : ']'
    const innerStart = column - inner.length
    const atLineStart = before.slice(0, before.length - inner.length - 1).trim() === ''

    const duration = inner.match(/^([^:]*):([\d.]*)$/)
    if (duration) {
      const chord = duration[1]
      if (chord !== '' && !isValidChord(chord) && !isNoChord(chord)) return null
      const options = beatOptions(duration[2], context, closing, 'tiempo')
      return options.length ? { from: column - duration[2].length, to: column, options } : null
    }

    const levare = inner.match(/^\^([\d.]*)$/)
    if (levare) {
      const options = beatOptions(levare[1], context, closing, 'levare')
      return options.length ? { from: column - levare[1].length, to: column, options } : null
    }

    if (/^[A-Za-z#b0-9/. |]*$/.test(inner)) {
      const options = chordOptions(inner, context, closing)
      if (NO_CHORD.toLowerCase().startsWith(inner.toLowerCase())) {
        options.push({ label: NO_CHORD, insert: NO_CHORD + closing, detail: 'sin acorde (silencio)', kind: 'chord', boost: 5 })
      }
      if (inner === '') {
        options.push({ label: '^', insert: '^', detail: 'levare: la letra entra antes del acorde', kind: 'levare', boost: 4 })
      }
      if (atLineStart) options.push(...sectionOptions(inner, closing))
      const unique = options.filter((option, index) => options.findIndex((other) => other.label === option.label) === index)
      return unique.length ? { from: innerStart, to: column, options: unique } : null
    }
    return null
  }

  // A line of bars: Am | G 2 | C |
  if (line.includes('|') && !line.includes('[')) {
    const cell = before.slice(before.lastIndexOf('|') + 1)
    const tokens = cell.split(/\s+/)
    const typed = tokens[tokens.length - 1]
    const previous = tokens.slice(0, -1).filter(Boolean).pop()
    const from = column - typed.length

    if (/^x\d*$/i.test(typed) && typed !== '') {
      const options = [2, 3, 4, 8].map((count, index) => ({
        label: `x${count}`,
        insert: `x${count}`,
        detail: `se repite ${count} veces`,
        kind: 'repeat' as const,
        boost: -index,
      }))
      const filtered = options.filter((option) => option.label.startsWith(typed.toLowerCase()) && option.label !== typed)
      return filtered.length ? { from, to: column, options: filtered } : null
    }

    // After a chord comes how long it lasts; after that (or at the start of a cell), a chord.
    if (previous && (isValidChord(previous) || isNoChord(previous)) && /^[\d.]*$/.test(typed)) {
      const options = beatOptions(typed, context, '', 'tiempo')
      return options.length ? { from, to: column, options } : null
    }
    if (/^[A-Za-z#b0-9/.]*$/.test(typed) && !/^\d/.test(typed)) {
      const options = chordOptions(typed, context, '')
      if (NO_CHORD.toLowerCase().startsWith(typed.toLowerCase()) && typed !== NO_CHORD) {
        options.push({ label: NO_CHORD, insert: NO_CHORD, detail: 'sin acorde (silencio)', kind: 'chord', boost: 5 })
      }
      return options.length ? { from, to: column, options } : null
    }
  }
  return null
}
