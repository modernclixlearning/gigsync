/**
 * Instrumental Section Parser
 * Parse extended syntax for instrumental passages:
 * - [Intro | 4 bars]
 * - Am | G | C | F |
 * - C | G | Am | F | x4
 */

import type { 
  ChordBar, 
  InstrumentalSection, 
  SectionType,
  ChordsOnlyLine 
} from './types'

// ============================================================================
// Constants
// ============================================================================

/** Known section types that are typically instrumental */
const INSTRUMENTAL_SECTION_TYPES: SectionType[] = [
  'intro', 'outro', 'solo', 'instrumental', 'interlude', 'break'
]

/** Regex patterns */
const PATTERNS = {
  /** Section with bars: [Intro | 4 bars] */
  sectionWithBars: /^\[([^|]+)\s*\|\s*(\d+)\s*bars?\s*\]$/i,
  
  /** Simple section: [Intro] */
  simpleSection: /^\[([^\]]+)\]$/,
  
  /** Chord bar separator */
  barSeparator: /\s*\|\s*/,
  
  /** Repeat marker at end: x4, x2, etc. */
  repeatMarker: /\s*x(\d+)\s*$/i,
  
  /** Valid chord pattern: Am7, Cmaj7, Bm7b5, Bø, E°, C7#9, C/E… */
  chord: /^[A-G][#b]?(?:m(?:aj|in)?|maj|M|dim|aug|\+|sus[24]?|add[249]?|[#b](?:5|9|11|13)|[ø°º]|[0-9]+)*(?:\/[A-G][#b]?)?$/,
}

// ============================================================================
// Parsing Functions
// ============================================================================

/**
 * Parse a section header with optional bar count
 * @example "[Intro | 4 bars]" → { name: "Intro", bars: 4 }
 * @example "[Solo]" → { name: "Solo", bars: undefined }
 */
export function parseSectionHeader(line: string): { name: string; bars?: number } | null {
  // Invisible characters (zero-width space…) pasted into the header are not part of its name.
  const trimmed = line.replace(/\p{Cf}/gu, '').trim()
  
  // Try extended syntax first: [Section | N bars]
  const extendedMatch = trimmed.match(PATTERNS.sectionWithBars)
  if (extendedMatch) {
    return {
      name: extendedMatch[1].trim(),
      bars: parseInt(extendedMatch[2], 10)
    }
  }
  
  // Try simple section: [Section]
  const simpleMatch = trimmed.match(PATTERNS.simpleSection)
  if (simpleMatch) {
    const content = simpleMatch[1].trim()
    // Don't match if it looks like a chord
    if (!isValidChord(content)) {
      return { name: content }
    }
  }
  
  return null
}

/**
 * Determine if a section name is typically instrumental
 */
export function isInstrumentalSectionType(name: string): boolean {
  const normalized = name.toLowerCase().trim()
  return INSTRUMENTAL_SECTION_TYPES.some(type => 
    normalized.includes(type)
  )
}

/**
 * Get the section type from a section name
 */
export function getSectionType(name: string): SectionType {
  const normalized = name.toLowerCase().trim()
  
  if (normalized.includes('verse') || normalized.includes('estrofa')) return 'verse'
  if (normalized.includes('chorus') || normalized.includes('estribillo')) return 'chorus'
  if (normalized.includes('bridge') || normalized.includes('puente')) return 'bridge'
  if (normalized.includes('intro')) return 'intro'
  if (normalized.includes('outro') || normalized.includes('ending')) return 'outro'
  if (normalized.includes('solo')) return 'solo'
  if (normalized.includes('instrumental')) return 'instrumental'
  if (normalized.includes('interlude') || normalized.includes('interludio')) return 'interlude'
  if (normalized.includes('pre-chorus') || normalized.includes('pre chorus')) return 'pre-chorus'
  if (normalized.includes('post-chorus') || normalized.includes('post chorus')) return 'post-chorus'
  if (normalized.includes('break')) return 'break'
  
  return 'other'
}

/**
 * Check if a string is a valid chord
 */
export function isValidChord(text: string): boolean {
  return PATTERNS.chord.test(text.trim())
}

/** "No chord": a cell of an instrumental part that is not played (a bar of the intro with only the melody). */
export const NO_CHORD = 'N.C.'

/** N.C., N.C, NC (any case): the written forms of "no chord". */
export function isNoChord(text: string): boolean {
  return /^n\.?c\.?$/i.test(text.trim())
}

/** A chord cell's text that is silence (it is not a chord to play). */
export function isSilentChord(chord: string | undefined): boolean {
  return !!chord && isNoChord(chord)
}

/**
 * Chord typed straight into a cell ("cmaj7", "dmin7", "bb", "f#m7/c#"):
 * the root and a slash bass get their capital letter, the quality is kept
 * as typed ("m" and "M" mean different things). Returns null if the result
 * isn't a chord the instrumental grid can parse back.
 */
export function normalizeTypedChord(text: string): string | null {
  const t = text.trim()
  if (!t) return null
  const chord = (t[0].toUpperCase() + t.slice(1)).replace(/\/([a-g])/, (_, n: string) => `/${n.toUpperCase()}`)
  return isValidChord(chord) ? chord : null
}

/**
 * Beats a chord bar lasts: its explicit `beats`, else what is left of the bar
 * when it comes in part-way (`^2.5 E7`), else a full bar.
 */
export function chordBarBeats(bar: ChordBar, beatsPerBar: number): number {
  if (bar.beats !== undefined) return bar.beats
  if (bar.pickupAt !== undefined && bar.pickupAt > 0 && bar.pickupAt < beatsPerBar) return beatsPerBar - bar.pickupAt
  return beatsPerBar
}

/** A beats token: a pure number ("2", "0.5", "1.5"). */
function parseBeats(token: string): number | null {
  const n = parseFloat(token)
  return !isNaN(n) && String(n) === token ? n : null
}

/**
 * Parse one segment between bar lines into its chords.
 *
 * Accepted formats:
 *   "Am"              → Am
 *   "F 3"             → F for 3 beats
 *   "F 3 (It's the)"  → F for 3 beats, with a pickup label
 *   "A 3 D 3"         → A for 3 beats, then D for 3 beats (the same as "A 3 | D 3")
 *   "^2.5 E7"         → E7 coming in 2.5 beats into the bar, until the bar ends
 *   "N.C. 4"          → no chord for 4 beats (a bar with only the melody)
 *
 * Several chords in one segment must each say their beats, since otherwise
 * there is no telling how the bar is split. Returns null if the segment is not
 * made of chords.
 */
function parseChordBarPart(part: string): ChordBar[] | null {
  let s = part.trim()
  if (!s) return null

  // Extract optional (label) at the end
  let label: string | undefined
  const labelMatch = s.match(/\(([^)]+)\)\s*$/)
  if (labelMatch) {
    label = labelMatch[1].trim()
    s = s.slice(0, labelMatch.index).trim()
  }

  // Tokens: [^N] chord [beats] chord [beats] …
  const tokens = s.split(/\s+/).filter(Boolean)
  if (tokens.length === 0) return null

  // `^2.5`: the first chord comes in that many beats into its bar.
  let pickupAt: number | undefined
  const pickupMatch = tokens[0].match(/^\^(\d+(?:\.\d+)?)$/)
  if (pickupMatch) {
    pickupAt = parseFloat(pickupMatch[1])
    if (!(pickupAt > 0)) return null
    tokens.shift()
    if (tokens.length === 0) return null
  }

  const bars: ChordBar[] = []
  let i = 0
  const isChordToken = (t: string) => isValidChord(t) || isNoChord(t)
  while (i < tokens.length) {
    const token = tokens[i]
    if (!isChordToken(token)) return null
    const chord = isNoChord(token) ? NO_CHORD : token
    i++
    let beats: number | undefined
    if (i < tokens.length && !isChordToken(tokens[i])) {
      const n = parseBeats(tokens[i])
      // Unexpected token that is neither a chord nor a number: not a chord bar
      if (n === null) return null
      beats = n
      i++
    }
    bars.push({ chord, ...(beats !== undefined && { beats }) })
  }

  // Several chords in one segment: each needs its beats to know how the bar is split.
  if (bars.length > 1 && bars.some((bar) => bar.beats === undefined)) return null

  if (pickupAt !== undefined) bars[0].pickupAt = pickupAt
  if (label) bars[bars.length - 1].label = label
  return bars
}

/**
 * Parse a line of chord bars: "Am | G | C | F |" or "Am | G | C | F | x4"
 * Supports partial-bar syntax: "F 3" (F for 3 beats), several chords in one bar: "A 3 D 3", and pickup labels: "F 3 (It's the)"
 * @returns Array of chord bars and optional repeat count
 */
export function parseChordBars(line: string): { bars: ChordBar[]; repeatCount?: number } | null {
  let trimmed = line.trim()
  let repeatCount: number | undefined

  // Check for repeat marker at end
  const repeatMatch = trimmed.match(PATTERNS.repeatMarker)
  if (repeatMatch) {
    repeatCount = parseInt(repeatMatch[1], 10)
    trimmed = trimmed.replace(PATTERNS.repeatMarker, '').trim()
  }

  // Remove trailing bar separator if present
  if (trimmed.endsWith('|')) {
    trimmed = trimmed.slice(0, -1).trim()
  }

  // Split by bar separator
  const parts = trimmed.split(PATTERNS.barSeparator).filter(Boolean)

  if (parts.length === 0) return null

  // Parse each part as a chord bar (with optional beats/label)
  const bars: ChordBar[] = []
  for (const part of parts) {
    const partBars = parseChordBarPart(part)
    if (partBars) {
      bars.push(...partBars)
    } else if (part.trim()) {
      // Non-empty part that doesn't parse → not a chord-only line
      return null
    }
  }

  if (bars.length === 0) return null

  return { bars, repeatCount }
}

/**
 * Check if a line is a chord-only line (no lyrics, just chords separated by |)
 */
export function isChordsOnlyLine(line: string): boolean {
  const result = parseChordBars(line)
  return result !== null && result.bars.length > 0
}

/**
 * Parse a complete instrumental section from multiple lines
 * @param header - The section header line (e.g., "[Intro | 4 bars]")
 * @param subsequentLines - Lines following the header until next section
 */
export function parseInstrumentalSection(
  header: string, 
  subsequentLines: string[]
): InstrumentalSection | null {
  const headerParsed = parseSectionHeader(header)
  if (!headerParsed) return null
  
  const allChordBars: ChordBar[] = []
  let totalRepeat = 1
  
  // Parse subsequent chord-only lines
  for (const line of subsequentLines) {
    const parsed = parseChordBars(line)
    if (parsed) {
      // Store base chords without expanding repeats.
      // Expansion is handled at display/timeline level using repeatCount.
      allChordBars.push(...parsed.bars)
      if (parsed.repeatCount) {
        totalRepeat = parsed.repeatCount
      }
    } else if (line.trim()) {
      // Non-empty line that's not chord-only means end of instrumental section
      break
    }
  }
  
  return {
    name: headerParsed.name,
    type: getSectionType(headerParsed.name),
    bars: headerParsed.bars || allChordBars.length,
    chordBars: allChordBars,
    repeatCount: totalRepeat > 1 ? totalRepeat : undefined
  }
}

/**
 * Create a ChordsOnlyLine from parsed chord bars
 */
export function createChordsOnlyLine(line: string): ChordsOnlyLine | null {
  const parsed = parseChordBars(line)
  if (!parsed) return null
  
  return {
    type: 'chords-only',
    raw: line,
    chordBars: parsed.bars,
    repeatCount: parsed.repeatCount
  }
}

/**
 * Format chord bars back to string for display
 * @param bars - Array of chord bars
 * @param repeatCount - Optional repeat count
 * @param barsPerLine - How many bars per line (default: 4)
 */
export function formatChordBars(
  bars: ChordBar[], 
  repeatCount?: number,
  barsPerLine = 4
): string[] {
  const lines: string[] = []
  
  for (let i = 0; i < bars.length; i += barsPerLine) {
    const slice = bars.slice(i, i + barsPerLine)
    let line = slice.map(b => b.chord).join(' | ') + ' |'
    
    // Add repeat marker to last line if applicable
    if (i + barsPerLine >= bars.length && repeatCount && repeatCount > 1) {
      line += ` x${repeatCount}`
    }
    
    lines.push(line)
  }
  
  return lines
}
