import { describe, it, expect } from 'vitest'
import { NO_CHORD, chordBarBeats, getSectionType, isNoChord, isSilentChord, isValidChord, normalizeTypedChord, parseChordBars, parseInstrumentalSection } from '../instrumental'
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

describe('^N: a chord that comes in part-way into its bar', () => {
  it('reads "^2.5 E7" as E7 coming in 2.5 beats into the bar', () => {
    expect(parseChordBars('^2.5 E7 |')?.bars).toEqual([{ chord: 'E7', pickupAt: 2.5 }])
  })

  it('lasts until the bar ends, whatever the meter: the same as "E7 1.5" in 4/4', () => {
    const [bar] = parseChordBars('^2.5 E7 |')!.bars
    expect(chordBarBeats(bar, 4)).toBe(1.5)
    expect(chordBarBeats(bar, 3)).toBe(0.5)
    // 6/8: a beat is an eighth, so coming in at the 4th eighth leaves three.
    expect(chordBarBeats({ chord: 'E7', pickupAt: 3 }, 6)).toBe(3)
  })

  it('an explicit duration wins, and a bar with neither is a whole bar', () => {
    expect(chordBarBeats({ chord: 'E7', pickupAt: 2.5, beats: 1 }, 4)).toBe(1)
    expect(chordBarBeats({ chord: 'E7' }, 4)).toBe(4)
  })

  it('ignores a point that is not inside the bar', () => {
    expect(chordBarBeats({ chord: 'E7', pickupAt: 4 }, 4)).toBe(4)
    expect(chordBarBeats({ chord: 'E7', pickupAt: 9 }, 4)).toBe(4)
  })

  it('goes with the rest of the cell syntax: more bars, a repeat, a label', () => {
    expect(parseChordBars('^3 E7 | A | D x2')).toEqual({
      bars: [{ chord: 'E7', pickupAt: 3 }, { chord: 'A' }, { chord: 'D' }],
      repeatCount: 2,
    })
    expect(parseChordBars('^2.5 E7 (fill) |')?.bars).toEqual([{ chord: 'E7', pickupAt: 2.5, label: 'fill' }])
  })

  it('is not a chord line without a chord, or with zero beats', () => {
    expect(parseChordBars('^2.5 |')).toBeNull()
    expect(parseChordBars('^0 E7 |')).toBeNull()
    expect(parseChordBars('^ E7 |')).toBeNull()
  })

  it('is read as part of the section, and written back the same', () => {
    const song = parseChordPro('[Intro | 1 bar ]\n^2.5 E7 |\n\n[A]Hola')
    const [first, ...rest] = song.lines
    expect(first.type).toBe('instrumental')
    if (first.type !== 'instrumental') return
    expect(first.section.chordBars).toEqual([{ chord: 'E7', pickupAt: 2.5 }])
    // The line is chords, not plain text.
    expect(rest.some((line) => line.type === 'lyric' && line.raw.includes('^2.5'))).toBe(false)
    const text = serializeInstrumentalLine(first)
    expect(text.split('\n')[1]).toBe('^2.5 E7 |')
    expect(parseChordBars(text.split('\n')[1])?.bars).toEqual(first.section.chordBars)
  })

  it('a levare marker in a lyric line is a different thing and is left alone', () => {
    const song = parseChordPro('[^1]has [A:6]made?')
    expect(song.lines[0].type).toBe('lyric')
  })
})

describe('N.C.: a cell with no chord (a bar of the intro with only the melody)', () => {
  it('reads "N.C. 4" as 4 beats of nothing', () => {
    expect(parseChordBars('N.C. 4 | Am | G |')?.bars).toEqual([
      { chord: NO_CHORD, beats: 4 },
      { chord: 'Am' },
      { chord: 'G' },
    ])
  })

  it('without beats it is a whole bar', () => {
    const [bar] = parseChordBars('N.C. | Am |')!.bars
    expect(bar).toEqual({ chord: 'N.C.' })
    expect(chordBarBeats(bar, 4)).toBe(4)
    expect(chordBarBeats(bar, 3)).toBe(3)
  })

  it('takes the other ways to write it, any case, and halves', () => {
    for (const text of ['N.C. 2', 'N.C 2', 'NC 2', 'n.c. 2', 'nc 2']) {
      expect(parseChordBars(`${text} | Am 2 |`)?.bars[0]).toEqual({ chord: 'N.C.', beats: 2 })
    }
    expect(parseChordBars('N.C. 1.5 | Am |')?.bars[0]).toEqual({ chord: 'N.C.', beats: 1.5 })
  })

  it('goes with the rest of the cell syntax: a repeat, a label, two cells in one', () => {
    expect(parseChordBars('N.C. 4 | Am | G x2')?.repeatCount).toBe(2)
    expect(parseChordBars('N.C. 2 Am 2 | G |')?.bars).toEqual([
      { chord: 'N.C.', beats: 2 },
      { chord: 'Am', beats: 2 },
      { chord: 'G' },
    ])
    // Several in a cell still need their beats.
    expect(parseChordBars('N.C. Am |')).toBeNull()
  })

  it('is told apart from a chord', () => {
    expect(isNoChord('N.C.')).toBe(true)
    expect(isNoChord('Nc')).toBe(true)
    expect(isNoChord('Am')).toBe(false)
    expect(isNoChord('N.C.x')).toBe(false)
    expect(isSilentChord('N.C.')).toBe(true)
    expect(isSilentChord('C')).toBe(false)
    expect(isSilentChord(undefined)).toBe(false)
    expect(isValidChord('N.C.')).toBe(false)
  })

  it('is one intro: an empty bar and then the chords, in the same section', () => {
    const song = parseChordPro('[Intro | 5 bars]\nN.C. 4 | Am | G | F | E |\n\n[Am:4]Hola')
    const [section] = song.lines
    expect(section.type).toBe('instrumental')
    if (section.type !== 'instrumental') return
    expect(section.section.chordBars.map((b) => b.chord)).toEqual(['N.C.', 'Am', 'G', 'F', 'E'])
  })

  it('is written back and read again the same', () => {
    const song = parseChordPro('[Intro | 5 bars]\nN.C. 4 | Am | G | F | E |')
    const line = song.lines[0]
    if (line.type !== 'instrumental') throw new Error('not instrumental')
    const rows = serializeInstrumentalLine(line).split('\n').slice(1)
    // Rows of four bars, as always.
    expect(rows).toEqual(['N.C. 4 | Am | G | F |', 'E |'])
    expect(rows.flatMap((row) => parseChordBars(row)?.bars ?? [])).toEqual(line.section.chordBars)
  })

  it('stays as it is when the song is transposed', () => {
    const song = parseChordPro('[Intro | 2 bars]\nN.C. 4 | Am |', 2)
    const line = song.lines[0]
    if (line.type !== 'instrumental') throw new Error('not instrumental')
    expect(line.section.chordBars.map((b) => b.chord)).toEqual(['N.C.', 'Bm'])
  })
})
