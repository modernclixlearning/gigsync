/**
 * ChordPro Module
 * Centralized parsing, transposition, and utilities for ChordPro format
 */

// Types
export type {
  ChordPosition,
  ChordBar,
  LyricLine,
  SectionType,
  InstrumentalSection,
  ParsedLineType,
  ParsedLine,
  SectionLine,
  InstrumentalLine,
  LyricParsedLine,
  ChordsOnlyLine,
  EmptyLine,
  AnyParsedLine,
  ChordProDirectives,
  ParsedSong,
  ChordProSong,
  NoteName,
  Accidental,
  ChordSuffix,
  ParsedChord,
} from './types'

// Parser functions
export {
  parseChordPro,
  parseChordProLegacy,
  parseLine,
  parseDirective,
  parseChordPositions,
  splitLineIntoSegments,
  groupLyricLineIndices,
  stripChords,
  extractChords,
  isValidChord,
} from './parser'
export type { LineSegment } from './parser'

// Transpose functions
export {
  transposeChord,
  transposeNote,
  transposeLine,
  getTransposedKeyName,
  getTransposedPitchIndex,
  defaultPrefersFlats,
  isAmbiguousPitch,
  displayChordSpelling,
  parseChordString,
  chordToString,
  getInterval,
  NOTES_SHARP,
  NOTES_FLAT,
} from './transpose'

// Instrumental parsing
export {
  parseSectionHeader,
  parseChordBars,
  parseInstrumentalSection,
  createChordsOnlyLine,
  isInstrumentalSectionType,
  getSectionType,
  formatChordBars,
  isChordsOnlyLine,
  normalizeTypedChord,
  chordBarBeats,
  NO_CHORD,
  isNoChord,
  isSilentChord,
} from './instrumental'

// "Chords over lyrics" → ChordPro conversion
export {
  convertChordsOverLyrics,
  parseChordLine,
  mergeChordsIntoLyric,
} from './chordsOverLyrics'
export type { ChordsOverLyricsResult } from './chordsOverLyrics'
