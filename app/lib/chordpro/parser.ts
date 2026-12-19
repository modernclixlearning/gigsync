/**
 * ChordPro Parser
 * Centralized parsing for ChordPro format with extended syntax support
 */

import type {
  AnyParsedLine,
  ChordPosition,
  ChordProDirectives,
  ParsedSong,
  SectionLine,
  InstrumentalLine,
  LyricParsedLine,
  ChordsOnlyLine,
  EmptyLine,
  ChordProSong,
  LyricLine,
  DirectiveLine,
  PickupPart,
} from './types'

import { transposeChord } from './transpose'
import { inferLevares } from './pickup'
import {
  parseSectionHeader, 
  getSectionType, 
  isInstrumentalSectionType,
  parseChordBars,
  isValidChord,
  isNoChord,
  NO_CHORD,
  parseInstrumentalSection,
  createChordsOnlyLine,
} from './instrumental'

// Re-export for convenience
export { isValidChord, transposeChord }

// ============================================================================
// Directive Parsing
// ============================================================================

/** ChordPro directive regex: {directive: value} or {directive} */
const DIRECTIVE_REGEX = /^\{([^:}]+)(?::\s*(.+))?\}$/

/** Map of directive names to their normalized form */
const DIRECTIVE_MAP: Record<string, keyof ChordProDirectives> = {
  'title': 'title',
  't': 'title',
  'artist': 'artist',
  'a': 'artist',
  'key': 'key',
  'tempo': 'tempo',
  'bpm': 'tempo',
  'time': 'timeSignature',
  'capo': 'capo',
  'album': 'album',
  'year': 'year',
  'comment': 'comment',
  'c': 'comment',
}

/** The names a `{directive: value}` may have (the editor suggests the nearest one for a typo). */
export const KNOWN_DIRECTIVES: string[] = Object.keys(DIRECTIVE_MAP)

/**
 * Parse a ChordPro directive line
 * @example "{title: My Song}" → { key: 'title', value: 'My Song' }
 */
export function parseDirective(line: string): { key: keyof ChordProDirectives; value: string } | null {
  const match = line.trim().match(DIRECTIVE_REGEX)
  if (!match) return null
  
  const [, directive, value = ''] = match
  const normalizedKey = DIRECTIVE_MAP[directive.toLowerCase()]
  
  if (!normalizedKey) return null
  
  return { key: normalizedKey, value: value.trim() }
}

// ============================================================================
// Line Parsing
// ============================================================================

/**
 * Parse chords from a line, returning chord positions and clean text
 */
/** Levare marker at the start of a line: `[^1.5]I [E6]love her` (see LyricParsedLine.pickupBeats). */
const PICKUP_MARKER = /^\^(\d+(?:\.\d+)?)$/

export function parseChordPositions(line: string): {
  text: string
  chords: ChordPosition[]
  pickupBeats?: number
  pickupParts?: PickupPart[]
  pickupOff?: boolean
} {
  const chordRegex = /\[([^\]]+)\]/g
  const chords: ChordPosition[] = []
  let cleanText = ''
  let lastIndex = 0
  let match
  let pickupBeats: number | undefined
  let pickupOff = false
  const pickupParts: PickupPart[] = []

  while ((match = chordRegex.exec(line)) !== null) {
    // An invisible character inside a mark (say, between the ^ and the 1 of a levare) is not part of it.
    const bracketContent = match[1].replace(/\p{Cf}/gu, '')

    // Levare marker: only before any text or chord, and only once.
    const pickup = bracketContent.match(PICKUP_MARKER)
    if (pickup && chords.length === 0 && pickupBeats === undefined && !line.slice(0, match.index).trim()) {
      const value = parseFloat(pickup[1])
      if (value > 0) {
        pickupBeats = value
        pickupParts.push({ position: cleanText.length, beats: value })
      } else {
        pickupOff = true
      }
      lastIndex = match.index + match[0].length
      continue
    }

    // `[^0.5]the [^0.5]sun[C:2]`: another mark before the first chord splits the levare —
    // "the" is sung for half a beat, then "sun" for half a beat until the chord.
    if (pickup && chords.length === 0 && pickupBeats !== undefined) {
      const value = parseFloat(pickup[1])
      cleanText += line.slice(lastIndex, match.index)
      if (value > 0) {
        pickupBeats = Math.round((pickupBeats + value) * 1000) / 1000
        pickupParts.push({ position: cleanText.length, beats: value })
      }
      lastIndex = match.index + match[0].length
      continue
    }

    // `[^0.5]gone[D7:4]` after a chord: the words come in half a beat before the next chord,
    // which stays where it was. Those beats are taken from the end of the cell before (which
    // needs its beats written, and more of them) and become a tie that carries the words.
    if (pickup && chords.length > 0) {
      const value = parseFloat(pickup[1])
      const previous = chords[chords.length - 1]
      cleanText += line.slice(lastIndex, match.index)
      if (value > 0 && previous.beats !== undefined && previous.beats > value + 1e-9) {
        previous.beats = Math.round((previous.beats - value) * 1000) / 1000
        chords.push({ chord: '', position: cleanText.length, beats: value, anticipation: true })
      }
      lastIndex = match.index + match[0].length
      continue
    }

    // Support optional beats suffix: [Am:2] or [Am:0.25]
    // Split on the first colon to separate chord name from optional beat count
    const colonIdx = bracketContent.indexOf(':')
    const chordName = colonIdx !== -1 ? bracketContent.slice(0, colonIdx) : bracketContent
    const beatsSuffix = colonIdx !== -1 ? bracketContent.slice(colonIdx + 1) : undefined

    // `[:2]`: a tie — the chord before it goes on for 2 more beats, without being
    // played or shown again (the words can come in later than the chord).
    if (chordName.trim() === '' && beatsSuffix !== undefined) {
      const beatsValue = parseFloat(beatsSuffix)
      if (!isNaN(beatsValue) && beatsValue > 0) {
        cleanText += line.slice(lastIndex, match.index)
        chords.push({ chord: '', position: cleanText.length, beats: beatsValue })
        lastIndex = match.index + match[0].length
      }
      continue
    }

    // `[N.C.:2]`: a cell with no chord — it lasts its beats and is not played (a rest in the
    // middle of a verse). Anything else must be a chord, not a section marker.
    const noChord = isNoChord(chordName)
    if (noChord || isValidChord(chordName)) {
      cleanText += line.slice(lastIndex, match.index)

      const cp: ChordPosition = { chord: noChord ? NO_CHORD : chordName, position: cleanText.length }

      if (beatsSuffix !== undefined) {
        const beatsValue = parseFloat(beatsSuffix)
        if (!isNaN(beatsValue) && beatsValue > 0) {
          cp.beats = beatsValue
        }
      }

      chords.push(cp)
      lastIndex = match.index + match[0].length
    }
  }

  cleanText += line.slice(lastIndex)

  const off = pickupOff ? { pickupOff } : {}
  if (pickupBeats === undefined) return { text: cleanText, chords, ...off }
  return pickupParts.length > 1 ? { text: cleanText, chords, pickupBeats, pickupParts } : { text: cleanText, chords, pickupBeats }
}

/**
 * Splits a lyric into its lines on every kind of line break: LF, CRLF, a lone CR, and the Unicode
 * line / paragraph separators and NEL that come with text pasted from web pages or PDFs. Those
 * last ones look like a line break in the editor, but split on LF alone the two lines stay one,
 * and a mark that must start a line (`[^1]`) ends up in the middle of it.
 */
export function splitLyricLines(text: string): string[] {
  return text.split(/\r\n|[\r\n\u2028\u2029\u0085]/)
}

/**
 * Drops the invisible characters (zero-width space, joiner, bidi marks, BOM…) that come before the
 * first visible one of a line, keeping its spaces. A lyric pasted from a web page often starts
 * with one, and then a mark that has to be at the very start of the line (`[^1]` levare, a
 * `[Section | 4 bars]` header, a `{directive}`) is read as plain text.
 */
export function stripLeadingInvisible(line: string): string {
  return line.replace(/^[\s\p{Cf}]+/u, (run) => run.replace(/\p{Cf}/gu, ''))
}

/**
 * Parse a single line of ChordPro text
 */
export function parseLine(rawLine: string, transpose = 0, forceUseFlats?: boolean): AnyParsedLine {
  const line = stripLeadingInvisible(rawLine)
  const trimmed = line.trim()
  
  // Empty line
  if (trimmed === '') {
    return { type: 'empty', raw: line } as EmptyLine
  }
  
  // Check for ChordPro directive: {title: My Song}
  const directive = parseDirective(trimmed)
  if (directive) {
    return {
      type: 'directive',
      raw: line,
      directive: directive.key,
      value: directive.value
    } as DirectiveLine
  }
  
  // Check for section header (with or without bars)
  const sectionParsed = parseSectionHeader(trimmed)
  if (sectionParsed) {
    // Section with bars count: [Intro | 4 bars]
    if (sectionParsed.bars !== undefined) {
      const instrumental = parseInstrumentalSection(trimmed, [])
      if (instrumental) {
        return {
          type: 'instrumental',
          raw: line,
          section: instrumental
        } as InstrumentalLine
      }
    }
    
    // Simple section header: [Verse]
    return {
      type: 'section',
      raw: line,
      name: sectionParsed.name,
      sectionType: getSectionType(sectionParsed.name)
    } as SectionLine
  }
  
  // Check for chord-only line: Am | G | C | F |
  const chordsOnly = createChordsOnlyLine(trimmed)
  if (chordsOnly) {
    // Apply transpose to chords
    if (transpose !== 0 || forceUseFlats !== undefined) {
      chordsOnly.chordBars = chordsOnly.chordBars.map(bar => ({
        ...bar,
        chord: transposeChord(bar.chord, transpose, forceUseFlats)
      }))
    }
    return chordsOnly
  }

  // Regular lyric line with optional chords
  const { text, chords, pickupBeats, pickupParts, pickupOff } = parseChordPositions(line)

  // Apply transpose
  const transposedChords = chords.map(c => ({
    ...c,
    chord: transposeChord(c.chord, transpose, forceUseFlats)
  }))
  
  return {
    type: 'lyric',
    raw: line,
    text: text || ' ', // Space for chord-only lines
    chords: transposedChords,
    ...(pickupBeats !== undefined && chords.length > 0 ? { pickupBeats } : {}),
    ...(pickupParts && chords.length > 0 ? { pickupParts } : {}),
    ...(pickupOff && chords.length > 0 ? { pickupOff } : {})
  } as LyricParsedLine
}

// ============================================================================
// Full Song Parsing
// ============================================================================

/**
 * Parse a complete ChordPro document
 * @param text - Raw ChordPro text
 * @param transpose - Semitones to transpose (optional)
 * @param forceUseFlats - Override the enharmonic spelling for every
 *   transposed chord (optional; defaults to minimal-accidentals per chord)
 */
export function parseChordPro(text: string, transpose = 0, forceUseFlats?: boolean): ParsedSong {
  const lines = splitLyricLines(text).map(stripLeadingInvisible)
  const directives: ChordProDirectives = {}
  const parsedLines: AnyParsedLine[] = []
  
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    const trimmed = line.trim()
    
    // Check for directive
    const directive = parseDirective(trimmed)
    if (directive) {
      if (directive.key === 'tempo') {
        directives[directive.key] = parseInt(directive.value, 10) || undefined
      } else if (directive.key === 'capo' || directive.key === 'year') {
        directives[directive.key] = parseInt(directive.value, 10) || undefined
      } else {
        (directives as any)[directive.key] = directive.value
      }
      i++
      continue
    }
    
    // Check for section with bars - collect subsequent chord lines
    const sectionParsed = parseSectionHeader(trimmed)
    if (sectionParsed && (sectionParsed.bars !== undefined || isInstrumentalSectionType(sectionParsed.name))) {
      // Look ahead for chord-only lines
      const subsequentLines: string[] = []
      let j = i + 1
      while (j < lines.length) {
        const nextLine = lines[j].trim()
        if (nextLine === '' || parseChordBars(nextLine)) {
          subsequentLines.push(nextLine)
          j++
        } else {
          break
        }
      }
      
      // If we found chord-only lines, create an instrumental section
      const chordLines = subsequentLines.filter(l => parseChordBars(l))
      if (chordLines.length > 0 || sectionParsed.bars !== undefined) {
        const instrumental = parseInstrumentalSection(trimmed, subsequentLines)
        if (instrumental) {
          // Apply transpose
          if (transpose !== 0 || forceUseFlats !== undefined) {
            instrumental.chordBars = instrumental.chordBars.map(bar => ({
              ...bar,
              chord: transposeChord(bar.chord, transpose, forceUseFlats)
            }))
          }
          parsedLines.push({
            type: 'instrumental',
            raw: line,
            section: instrumental
          } as InstrumentalLine)
          
          // Skip processed lines
          i = j
          continue
        }
      }
    }
    
    // Regular line parsing
    parsedLines.push(parseLine(line, transpose, forceUseFlats))
    i++
  }
  
  inferLevares(parsedLines)
  return { directives, lines: parsedLines }
}

/**
 * Parse to legacy ChordProSong format for backward compatibility
 */
export function parseChordProLegacy(text: string): ChordProSong {
  const lines = splitLyricLines(text)
  const result: ChordProSong = {
    title: '',
    artist: '',
    lines: []
  }
  
  for (const line of lines) {
    const trimmed = line.trim()
    
    // Check for directive
    const directive = parseDirective(trimmed)
    if (directive) {
      if (directive.key === 'title') result.title = directive.value
      else if (directive.key === 'artist') result.artist = directive.value
      else if (directive.key === 'key') result.key = directive.value
      else if (directive.key === 'tempo') result.tempo = parseInt(directive.value, 10) || undefined
      else if (directive.key === 'timeSignature') result.timeSignature = directive.value
      continue
    }
    
    // Skip empty lines
    if (trimmed === '') continue
    
    // Skip section headers for legacy format
    if (parseSectionHeader(trimmed)) continue
    
    // Parse lyric line
    const { text, chords } = parseChordPositions(line)
    result.lines.push({ text, chords })
  }
  
  return result
}

/**
 * Strip all chord brackets from text, keeping only lyrics
 */
export function stripChords(text: string): string {
  return text.replace(/\[([^\]]+)\]/g, (match, content) => {
    return isValidChord(content) || isNoChord(String(content).split(':')[0]) ? '' : match
  })
}

/** One chord-anchored run of text within a lyric line. */
export interface LineSegment {
  chord: string
  text: string
}

/**
 * Split a lyric line's text into runs anchored at each chord position, in
 * reading order. Each run's text is everything up to the next chord (or end
 * of line) — used both by the bar-grid editor and the flowing verse renderer
 * so the two stay in sync on how a line breaks around its chords.
 *
 * `line.chords[].chord` is already transposed (parseChordPro applies it
 * before this ever runs) — this only re-slices text around it, it must not
 * transpose again.
 */
export function splitLineIntoSegments(line: LyricParsedLine): LineSegment[] {
  const { text, chords } = line
  const sorted = [...chords].sort((a, b) => a.position - b.position)
  return sorted.map((chordPos, i) => {
    const startPos = chordPos.position
    const endPos = i + 1 < sorted.length ? sorted[i + 1].position : text.length
    const segText = text.slice(startPos, endPos)
    return { chord: chordPos.chord, text: segText }
  })
}

/**
 * Group consecutive sung lyric lines into reading blocks of up to
 * `linesPerBlock` lines each. A block breaks on any non-sung line (section
 * header, instrumental, chords-only, empty) so structure markers never get
 * absorbed into a block. Returns a map of parsed-line-index → block id;
 * lines that don't belong to a block (linesPerBlock <= 1, or non-lyric
 * lines) are simply absent from the map — callers should treat that as
 * "its own block."
 *
 * Kept in sync by construction: the renderer (grouping lines visually) and
 * the playback highlighter (grouping which lines light up together) both
 * call this with the same inputs, so they can never disagree on where a
 * block starts or ends.
 */
export function groupLyricLineIndices(
  lines: AnyParsedLine[],
  linesPerBlock: number
): Map<number, number> {
  const groupOf = new Map<number, number>()
  if (linesPerBlock <= 1) return groupOf

  let groupId = 0
  let count = 0
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]
    const isGroupable = line.type === 'lyric' && (line as LyricParsedLine).chords.length > 0
    if (isGroupable) {
      groupOf.set(index, groupId)
      count++
      if (count >= linesPerBlock) {
        groupId++
        count = 0
      }
    } else if (count > 0) {
      groupId++
      count = 0
    }
  }
  return groupOf
}

/**
 * Extract all unique chords from a song
 */
export function extractChords(text: string): string[] {
  const chordRegex = /\[([A-G][#b]?[^\]]*)\]/g
  const chords = new Set<string>()
  let match
  
  while ((match = chordRegex.exec(text)) !== null) {
    if (isValidChord(match[1])) {
      chords.add(match[1])
    }
  }
  
  return Array.from(chords)
}
