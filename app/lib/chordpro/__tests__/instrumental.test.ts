import { describe, it, expect } from 'vitest'
import { getSectionType, isValidChord, normalizeTypedChord, parseChordBars, parseInstrumentalSection } from '../instrumental'
import { parseChordPro } from '../parser'
import { serializeInstrumentalLine } from '../serializer'

describe('getSectionType (gs#20)', () => {
  it('recognizes "estrofa" as a synonym for the "verse" section type', () => {
    expect(getSectionType('Estrofa')).toBe('verse')
    expect(getSectionType('Estrofa 2')).toBe('verse')
  })

  it('still recognizes the existing English/Spanish synonyms', () => {
    expect(getSectionType('Verse 1')).toBe('verse')
    expect(getSectionType('Estribillo')).toBe('chorus')
  })

  it('falls back to "other" for unrecognized section names', () => {
    expect(getSectionType('Coda final')).toBe('other')
  })
})

describe('isValidChord', () => {
  it.each(['Em', 'Cmaj7', 'Bm7b5', 'Bø', 'Bø7', 'E°', 'Eº7', 'C7#9', 'G7b9', 'C/E', 'F#m7b5/C'])('accepts %s', (chord) => {
    expect(isValidChord(chord)).toBe(true)
  })

  it.each(['H', 'Cxyz', 'C/H', 'hola'])('rejects %s', (chord) => {
    expect(isValidChord(chord)).toBe(false)
  })
})

describe('normalizeTypedChord', () => {
  it('capitalizes the root and keeps the quality as typed', () => {
    expect(normalizeTypedChord('cmaj7')).toBe('Cmaj7')
    expect(normalizeTypedChord('dmin7')).toBe('Dmin7')
    expect(normalizeTypedChord('bb')).toBe('Bb')
    expect(normalizeTypedChord('f#m7/c#')).toBe('F#m7/C#')
  })

  it('rejects text that is not a chord', () => {
    expect(normalizeTypedChord('cxyz')).toBeNull()
    expect(normalizeTypedChord('  ')).toBeNull()
  })
})

describe('several chords in one cell', () => {
  it('reads "A 3 D 3" as A for 3 beats and then D for 3 beats, like "A 3 | D 3"', () => {
    const together = parseChordBars('A 3 D 3 | A 6 |')
    const apart = parseChordBars('A 3 | D 3 | A 6 |')
    expect(together?.bars).toEqual([
      { chord: 'A', beats: 3 },
      { chord: 'D', beats: 3 },
      { chord: 'A', beats: 6 },
    ])
    expect(together?.bars).toEqual(apart?.bars)
  })

  it('takes a decimal beat count, a repeat marker and a pickup label', () => {
    expect(parseChordBars('C 1.5 G 0.5 | Am 2 F 2 x2')).toEqual({
      bars: [
        { chord: 'C', beats: 1.5 },
        { chord: 'G', beats: 0.5 },
        { chord: 'Am', beats: 2 },
        { chord: 'F', beats: 2 },
      ],
      repeatCount: 2,
    })
    expect(parseChordBars('F 2 D 2 (It is the) |')?.bars).toEqual([
      { chord: 'F', beats: 2 },
      { chord: 'D', beats: 2, label: 'It is the' },
    ])
  })

  it('needs the beats of every chord, otherwise the line is not a chord line (as before)', () => {
    expect(parseChordBars('F D |')).toBeNull()
    expect(parseChordBars('A 3 D |')).toBeNull()
    expect(parseChordBars('A 3 D 3 hola |')).toBeNull()
  })

  it('does not change a cell with one chord', () => {
    expect(parseChordBars('Am | G 2 | C |')?.bars).toEqual([
      { chord: 'Am' },
      { chord: 'G', beats: 2 },
      { chord: 'C' },
    ])
    expect(parseChordBars('F 3 2')).toBeNull()
  })

  it('a solo written with two chords in a bar is one instrumental section, not a lyric line in the middle', () => {
    const song = parseChordPro(`[Guitar solo | 6 bars]
A 6 | E7 6 |
D7 6 | E7 6 |
A 3 D 3 | A 6 |

[F#m:6]Oh, how`)
    const [section, ...rest] = song.lines
    expect(section.type).toBe('instrumental')
    if (section.type !== 'instrumental') return
    expect(section.section.chordBars.map((b) => `${b.chord}${b.beats}`)).toEqual([
      'A6', 'E76', 'D76', 'E76', 'A3', 'D3', 'A6',
    ])
    // 6 bars of 6 beats: what the header says.
    expect(section.section.chordBars.reduce((sum, b) => sum + (b.beats ?? 0), 0)).toBe(36)
    // The line is no longer left over as plain text.
    expect(rest.some((line) => line.type === 'lyric' && line.raw.includes('A 3 D 3'))).toBe(false)
  })

  it('parseInstrumentalSection keeps reading the lines after one with two chords per bar', () => {
    const section = parseInstrumentalSection('[Solo | 3 bars]', ['A 3 D 3 | A 6 |', 'E7 6 |'])
    expect(section?.chordBars).toHaveLength(4)
    expect(section?.chordBars.at(-1)).toEqual({ chord: 'E7', beats: 6 })
  })

  it('writes back one chord per cell, which reads the same', () => {
    const song = parseChordPro('[Solo | 2 bars]\nA 3 D 3 | A 6 |')
    const line = song.lines[0]
    if (line.type !== 'instrumental') throw new Error('not instrumental')
    const text = serializeInstrumentalLine(line)
    expect(parseChordBars(text.split('\n')[1])?.bars).toEqual(line.section.chordBars)
  })
})
