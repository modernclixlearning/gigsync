import { describe, it, expect } from 'vitest'
import {
  parseChordPro,
  parseChordProLegacy,
  parseLine,
  stripLeadingInvisible,
  splitLyricLines,
  stripChords,
  extractChords,
} from '../parser'
import { parseSectionHeader, parseChordBars, parseInstrumentalSection } from '../instrumental'
import { transposeChord, parseChordString, getInterval, displayChordSpelling } from '../transpose'

describe('ChordPro Parser', () => {
  describe('parseLine', () => {
    it('should parse a plain text line as lyric', () => {
      const result = parseLine('Just some lyrics')
      expect(result.type).toBe('lyric')
      if (result.type === 'lyric') {
        expect(result.text).toBe('Just some lyrics')
        expect(result.chords).toEqual([])
      }
    })

    it('should parse a line with chords', () => {
      const result = parseLine('[Am]Hello [G]World')
      expect(result.type).toBe('lyric')
      if (result.type === 'lyric') {
        expect(result.text).toBe('Hello World')
        expect(result.chords).toEqual([
          { chord: 'Am', position: 0 },
          { chord: 'G', position: 6 },
        ])
      }
    })

    it('should parse standard section markers', () => {
      expect(parseLine('[Verse]').type).toBe('section')
      expect(parseLine('[Chorus]').type).toBe('section')
      expect(parseLine('[Bridge]').type).toBe('section')
      expect(parseLine('[Intro]').type).toBe('section')
      expect(parseLine('[Outro]').type).toBe('section')
      expect(parseLine('[Pre-Chorus]').type).toBe('section')
      expect(parseLine('[Solo]').type).toBe('section')
    })

    it('should parse numbered sections', () => {
      const result = parseLine('[Verse 2]')
      expect(result.type).toBe('section')
      if (result.type === 'section') {
        expect(result.name).toBe('Verse 2')
      }
    })

    it('should parse ChordPro directive comments', () => {
      const result = parseLine('{comment: This is a note}')
      expect(result.type).toBe('directive')
      if (result.type === 'directive') {
        expect(result.directive).toBe('comment')
        expect(result.value).toBe('This is a note')
      }
    })

    it('should parse title directive', () => {
      const result = parseLine('{title: My Song}')
      expect(result.type).toBe('directive')
      if (result.type === 'directive') {
        expect(result.directive).toBe('title')
        expect(result.value).toBe('My Song')
      }
    })

    it('should parse capo directive', () => {
      const result = parseLine('{capo: 2}')
      expect(result.type).toBe('directive')
      if (result.type === 'directive') {
        expect(result.directive).toBe('capo')
        expect(result.value).toBe('2')
      }
    })

    it('should parse empty lines', () => {
      const result = parseLine('')
      expect(result.type).toBe('empty')
    })
  })

  describe('parseChordPro', () => {
    it('should parse a complete song', () => {
      const input = `{title: Test Song}
{artist: Test Artist}

[Verse 1]
[Am]This is the [G]first line
[C]Second [F]line here

[Chorus]
[G]Sing a[C]long`

      const result = parseChordPro(input)
      
      expect(result.directives.title).toBe('Test Song')
      expect(result.directives.artist).toBe('Test Artist')
      expect(result.lines.length).toBeGreaterThan(0)
      
      // Check sections
      const sections = result.lines.filter(l => l.type === 'section')
      expect(sections.length).toBe(2)
    })

    it('should extract metadata from directives', () => {
      const input = `{title: Amazing Grace}
{artist: John Newton}
{key: G}
{tempo: 80}
{capo: 2}`

      const result = parseChordPro(input)
      
      expect(result.directives.title).toBe('Amazing Grace')
      expect(result.directives.artist).toBe('John Newton')
      expect(result.directives.key).toBe('G')
      expect(result.directives.tempo).toBe(80)
      expect(result.directives.capo).toBe(2)
    })
  })

  describe('parseChordProLegacy', () => {
    it('should return ChordProSong object', () => {
      const input = `{title: My Song}
{artist: Someone}
[Verse]
[Am]Hello [G]World`

      const result = parseChordProLegacy(input)
      
      expect(result.title).toBe('My Song')
      expect(result.artist).toBe('Someone')
      expect(result.lines.length).toBe(1)
      expect(result.lines[0].text).toBe('Hello World')
      expect(result.lines[0].chords).toHaveLength(2)
    })
  })

  describe('stripChords', () => {
    it('should remove all chord markers from text', () => {
      expect(stripChords('[Am]Hello [G]World')).toBe('Hello World')
      expect(stripChords('[C]No [F]chords [G]left')).toBe('No chords left')
      expect(stripChords('Plain text')).toBe('Plain text')
    })

    it('should handle complex chord names', () => {
      expect(stripChords('[Am7]Test [Cmaj7]Line')).toBe('Test Line')
      expect(stripChords('[F#m]Sharp [Bb]Flat')).toBe('Sharp Flat')
    })
  })

  describe('extractChords', () => {
    it('should extract all chords from text', () => {
      const chords = extractChords('[Am]Hello [G]World [C]!')
      expect(chords).toEqual(['Am', 'G', 'C'])
    })

    it('should return empty array if no chords', () => {
      expect(extractChords('No chords here')).toEqual([])
    })
  })
})

describe('Instrumental Section Parser', () => {
  describe('parseSectionHeader', () => {
    it('should parse section with bar count', () => {
      const result = parseSectionHeader('[Intro | 4 bars]')
      expect(result).not.toBeNull()
      expect(result?.name).toBe('Intro')
      expect(result?.bars).toBe(4)
    })

    it('should parse section with bar count (singular)', () => {
      const result = parseSectionHeader('[Solo | 1 bar]')
      expect(result).not.toBeNull()
      expect(result?.name).toBe('Solo')
      expect(result?.bars).toBe(1)
    })

    it('should handle different section types', () => {
      const intro = parseSectionHeader('[Intro | 8 bars]')
      expect(intro?.name).toBe('Intro')
      expect(intro?.bars).toBe(8)
      
      const outro = parseSectionHeader('[Outro | 4 bars]')
      expect(outro?.name).toBe('Outro')
      expect(outro?.bars).toBe(4)
      
      const solo = parseSectionHeader('[Solo | 16 bars]')
      expect(solo?.name).toBe('Solo')
      expect(solo?.bars).toBe(16)
    })

    it('should parse simple sections without bars', () => {
      const verse = parseSectionHeader('[Verse]')
      expect(verse?.name).toBe('Verse')
      expect(verse?.bars).toBeUndefined()
      
      const chorus = parseSectionHeader('[Chorus]')
      expect(chorus?.name).toBe('Chorus')
      expect(chorus?.bars).toBeUndefined()
    })
  })

  describe('parseChordBars', () => {
    it('should parse simple chord progression', () => {
      const result = parseChordBars('Am | G | C | F |')
      expect(result).not.toBeNull()
      expect(result?.bars).toHaveLength(4)
      expect(result?.bars[0].chord).toBe('Am')
      expect(result?.bars[1].chord).toBe('G')
      expect(result?.bars[2].chord).toBe('C')
      expect(result?.bars[3].chord).toBe('F')
    })

    it('should handle bars without trailing separator', () => {
      const result = parseChordBars('Am | G | C | F')
      expect(result?.bars).toHaveLength(4)
    })

    it('should handle repeat markers', () => {
      const result = parseChordBars('Am | G | x4')
      expect(result?.bars).toHaveLength(2)
      expect(result?.repeatCount).toBe(4)
    })

    it('should return null for non-chord lines', () => {
      const result = parseChordBars('This is just lyrics')
      expect(result).toBeNull()
    })
  })

  describe('parseInstrumentalSection', () => {
    it('should parse complete instrumental section', () => {
      const result = parseInstrumentalSection('[Intro | 4 bars]', ['Am | G | C | F |'])
      
      expect(result).not.toBeNull()
      expect(result?.name).toBe('Intro')
      expect(result?.bars).toBe(4)
      expect(result?.chordBars).toHaveLength(4)
    })

    it('should parse section with multiple chord lines', () => {
      const result = parseInstrumentalSection(
        '[Solo | 8 bars]',
        ['Am | G | C | F |', 'Dm | Am | E | Am |']
      )
      
      expect(result?.chordBars).toHaveLength(8)
    })

    it('should return null for non-instrumental sections', () => {
      const result = parseInstrumentalSection('plaintext', ['[Am]Hello World'])
      expect(result).toBeNull()
    })
  })
})

describe('Transpose Utilities', () => {
  describe('parseChordString', () => {
    it('should extract root from simple chords', () => {
      const am = parseChordString('Am')
      expect(am?.root).toBe('A')
      expect(am?.accidental).toBe('')
      expect(am?.suffix).toBe('m')
      
      const c = parseChordString('C')
      expect(c?.root).toBe('C')
      
      const g7 = parseChordString('G7')
      expect(g7?.root).toBe('G')
      expect(g7?.suffix).toBe('7')
    })

    it('should handle sharps and flats', () => {
      const fsharp = parseChordString('F#m')
      expect(fsharp?.root).toBe('F')
      expect(fsharp?.accidental).toBe('#')
      
      const bb = parseChordString('Bb')
      expect(bb?.root).toBe('B')
      expect(bb?.accidental).toBe('b')
    })
  })

  describe('getInterval', () => {
    it('should calculate semitones between keys', () => {
      expect(getInterval('C', 'D')).toBe(2)
      expect(getInterval('C', 'G')).toBe(7)
      expect(getInterval('G', 'C')).toBe(5)
      expect(getInterval('A', 'A')).toBe(0)
    })
  })

  describe('transposeChord', () => {
    it('should transpose up by semitones', () => {
      expect(transposeChord('C', 2)).toBe('D')
      expect(transposeChord('Am', 2)).toBe('Bm')
      expect(transposeChord('G', 5)).toBe('C')
    })

    it('should transpose down (negative semitones)', () => {
      expect(transposeChord('D', -2)).toBe('C')
      expect(transposeChord('C', -1)).toBe('B')
    })

    it('should handle wrap-around', () => {
      expect(transposeChord('B', 1)).toBe('C')
      expect(transposeChord('C', -1)).toBe('B')
    })

    it('should preserve chord quality', () => {
      expect(transposeChord('Am7', 2)).toBe('Bm7')
      expect(transposeChord('Cmaj7', 2)).toBe('Dmaj7')
      expect(transposeChord('Gdim', 5)).toBe('Cdim')
    })

    it('should handle sharps and flats', () => {
      // F#(6) + 2 = G#/Ab(8) — Ab has fewer accidentals (4 flats vs 8 sharps), so it's the default.
      expect(transposeChord('F#m', 2)).toBe('Abm')
      expect(transposeChord('Bb', 2)).toBe('C')
    })

    it('should respect an explicit enharmonic override', () => {
      expect(transposeChord('F#m', 2, false)).toBe('G#m')
      expect(transposeChord('F#m', 2, true)).toBe('Abm')
    })

    it('should return original chord for 0 semitones', () => {
      expect(transposeChord('Am', 0)).toBe('Am')
      expect(transposeChord('G7', 0)).toBe('G7')
    })
  })
})

import { parseChordPositions } from '../parser'
import { serializeLyricLine, serializeParsedSong } from '../serializer'
import type { LyricParsedLine } from '../types'

describe('ChordPosition beats syntax', () => {
  describe('parseChordPositions', () => {
    it('parses [Am:2] as chord Am with beats 2', () => {
      const { chords, text } = parseChordPositions('[Am:2]texto')
      expect(chords).toHaveLength(1)
      expect(chords[0].chord).toBe('Am')
      expect(chords[0].beats).toBe(2)
      expect(text).toBe('texto')
    })

    it('parses [Am:0.25] as chord Am with beats 0.25', () => {
      const { chords } = parseChordPositions('[Am:0.25]')
      expect(chords[0].chord).toBe('Am')
      expect(chords[0].beats).toBe(0.25)
    })

    it('parses plain [Am] without beats field', () => {
      const { chords } = parseChordPositions('[Am]texto')
      expect(chords[0].chord).toBe('Am')
      expect(chords[0].beats).toBeUndefined()
    })

    it('parses mixed: [Am:2] with beats and [G] without', () => {
      const { chords } = parseChordPositions('[Am:2]hello [G]world')
      expect(chords).toHaveLength(2)
      expect(chords[0].beats).toBe(2)
      expect(chords[1].beats).toBeUndefined()
    })

    it('ignores invalid beats (zero, negative, NaN)', () => {
      expect(parseChordPositions('[Am:0]').chords[0].beats).toBeUndefined()
      expect(parseChordPositions('[Am:-1]').chords[0].beats).toBeUndefined()
      expect(parseChordPositions('[Am:abc]').chords[0].beats).toBeUndefined()
    })
  })

  describe('serializeLyricLine round-trip', () => {
    it('serializes beats back as [chord:N]', () => {
      const line: LyricParsedLine = {
        type: 'lyric', raw: '',
        text: 'texto',
        chords: [{ chord: 'Am', position: 0, beats: 2 }]
      }
      expect(serializeLyricLine(line)).toBe('[Am:2]texto')
    })

    it('serializes decimal beats as [chord:N.N]', () => {
      const line: LyricParsedLine = {
        type: 'lyric', raw: '',
        text: '',
        chords: [{ chord: 'G', position: 0, beats: 0.25 }]
      }
      expect(serializeLyricLine(line)).toBe('[G:0.25]')
    })

    it('omits beats suffix when beats is undefined', () => {
      const line: LyricParsedLine = {
        type: 'lyric', raw: '',
        text: 'texto',
        chords: [{ chord: 'Am', position: 0 }]
      }
      expect(serializeLyricLine(line)).toBe('[Am]texto')
    })

    it('round-trips [Am:2]texto through parse→serialize', () => {
      const input = '[Am:2]texto lírico'
      const { text, chords } = parseChordPositions(input)
      const line: LyricParsedLine = { type: 'lyric', raw: input, text, chords }
      expect(serializeLyricLine(line)).toBe(input)
    })

    it('round-trips plain [Am]texto through parse→serialize', () => {
      const input = '[Am]texto'
      const { text, chords } = parseChordPositions(input)
      const line: LyricParsedLine = { type: 'lyric', raw: input, text, chords }
      expect(serializeLyricLine(line)).toBe(input)
    })
  })
})

describe('levare marker [^N]', () => {
  it('reads the pickup length and keeps the words before the first chord', () => {
    const line = parseChordPro('[^1.5]I [E6]love her [E6]').lines[0] as LyricParsedLine
    expect(line.pickupBeats).toBe(1.5)
    expect(line.text.startsWith('I ')).toBe(true)
    expect(line.chords.map((c) => c.chord)).toEqual(['E6', 'E6'])
    expect(line.text).not.toContain('^')
  })

  it('round-trips through the serializer', () => {
    const src = '[^1.5]I [E6:4]love her [E6:4]'
    expect(serializeParsedSong(parseChordPro(src).lines)).toBe(src)
  })

  it('is only a levare at the start of the line', () => {
    const line = parseChordPro('I [E6]love [^1]her').lines[0] as LyricParsedLine
    expect(line.pickupBeats).toBeUndefined()
  })

  it('lines without it are unchanged', () => {
    const line = parseChordPro('I [E6]love her').lines[0] as LyricParsedLine
    expect(line.pickupBeats).toBeUndefined()
  })
})

describe('displayChordSpelling — keep chords as written', () => {
  const SOLO = '[Guitar Solo | 8 bars]\nGm | Dm | Gm | Dm |\nGm | Dm | Bb | C7 |\nF6 | F6 |'
  const chordsOf = (forceUseFlats: boolean | undefined) =>
    parseChordPro(SOLO, 0, forceUseFlats).lines.flatMap((l) =>
      l.type === 'instrumental' ? l.section.chordBars.map((b) => b.chord) : []
    )

  it('untransposed, a Bb stays Bb even when the key spells with sharps', () => {
    expect(displayChordSpelling(0, null, false)).toBeUndefined()
    expect(chordsOf(displayChordSpelling(0, null, false))).toContain('Bb')
    expect(chordsOf(displayChordSpelling(0, null, false))).not.toContain('A#')
  })

  it('transposed, the target key spelling applies', () => {
    expect(displayChordSpelling(2, null, false)).toBe(false)
    expect(displayChordSpelling(-3, null, true)).toBe(true)
  })

  it('an explicit ♯/♭ choice applies even untransposed', () => {
    expect(displayChordSpelling(0, false, false)).toBe(false)
    expect(chordsOf(displayChordSpelling(0, false, false))).toContain('A#')
  })
})

describe('tie [:N]: the chord goes on, the words come in later (headless bar)', () => {
  const lyric = (text: string) => {
    const line = parseChordPro(text).lines[0]
    if (line.type !== 'lyric') throw new Error('not a lyric line')
    return line
  }

  it('reads "[C:2] [:2]Hola" as C, then 2 more beats of it where the words start', () => {
    const line = lyric('[C:2] [:2]Hola mundo [G:4]que tal')
    expect(line.text).toBe(' Hola mundo que tal')
    expect(line.chords).toEqual([
      { chord: 'C', position: 0, beats: 2 },
      { chord: '', position: 1, beats: 2 },
      { chord: 'G', position: 12, beats: 4 },
    ])
  })

  it('can start a line, holding the chord of the line before', () => {
    expect(lyric('[:2]Hola [D:2]ya').chords[0]).toEqual({ chord: '', position: 0, beats: 2 })
  })

  it('needs its beats: "[:]" and "[:0]" are dropped, and an empty "[]" too', () => {
    expect(lyric('[C:4][:]Hola').chords).toEqual([{ chord: 'C', position: 0, beats: 4 }])
    expect(lyric('[C:4][:0]Hola').chords).toEqual([{ chord: 'C', position: 0, beats: 4 }])
  })

  it('takes halves, and leaves section headers and the levare alone', () => {
    expect(lyric('[C:1.5] [:2.5]Hola').chords[1]).toEqual({ chord: '', position: 1, beats: 2.5 })
    expect(parseChordPro('[Verse]').lines[0].type).not.toBe('lyric')
    expect(lyric('[^2]Ya [C:4]sé').pickupBeats).toBe(2)
  })

  it('is written back as it was typed', () => {
    const text = '[C:2] [:2]Hola mundo [G:4]que tal'
    expect(serializeLyricLine(lyric(text))).toBe(text)
  })

  it('keeps no chord name when transposed', () => {
    const line = parseChordPro('[C:2] [:2]Hola', 2).lines[0]
    if (line.type !== 'lyric') throw new Error('not a lyric line')
    expect(line.chords.map((c) => c.chord)).toEqual(['D', ''])
  })
})

describe('[^N] in the middle of a line: the words come in ahead of the chord, the chord stays', () => {
  const lyric = (text: string) => {
    const line = parseChordPro(text).lines[0]
    if (line.type !== 'lyric') throw new Error('not a lyric line')
    return line
  }
  const starts = (chords: { beats?: number }[]) => {
    let beat = 0
    return chords.map((c) => {
      const at = beat
      beat += c.beats ?? 0
      return at
    })
  }

  it('"gone" comes in half a beat before D7, and D7 is still on the bar', () => {
    const line = lyric("[C:1][:3]to see I've [^0.5]gone[D7:4]")
    expect(line.text).toBe("to see I've gone")
    expect(line.chords).toEqual([
      { chord: 'C', position: 0, beats: 1 },
      { chord: '', position: 0, beats: 2.5 },
      { chord: '', position: 12, beats: 0.5, anticipation: true },
      { chord: 'D7', position: 16, beats: 4 },
    ])
    // The line still lasts 8 beats; "gone" at 3.5, D7 at 4.
    expect(starts(line.chords)).toEqual([0, 1, 3.5, 4])
  })

  it('takes the beats from a chord, not only from a tie', () => {
    const line = lyric('[C:4]Hola [^1]mun[G:4]do')
    expect(line.chords.map((c) => [c.chord, c.beats])).toEqual([['C', 3], ['', 1], ['G', 4]])
    expect(starts(line.chords)).toEqual([0, 3, 4])
  })

  it('is written back the way it was typed', () => {
    for (const text of ["[C:1][:3]to see I've [^0.5]gone[D7:4]", '[C:4]Hola [^1]mun[G:4]do']) {
      expect(serializeLyricLine(lyric(text))).toBe(text)
    }
  })

  it('needs the beats of the cell before, and more of them; otherwise it is just dropped from the words', () => {
    expect(lyric('[C]to see [^0.5]gone[D7]').chords.map((c) => c.chord)).toEqual(['C', 'D7'])
    expect(lyric('[C]to see [^0.5]gone[D7]').text).toBe('to see gone')
    expect(lyric('[C:0.5]a [^1]gone[D7:4]').chords.map((c) => [c.chord, c.beats])).toEqual([['C', 0.5], ['D7', 4]])
  })

  it('at the start of the line it is still the levare over the line before', () => {
    const line = lyric('[^2]Ya me [C:4]voy')
    expect(line.pickupBeats).toBe(2)
    expect(line.chords).toEqual([{ chord: 'C', position: 6, beats: 4 }])
  })
})

describe('[N.C.] in a lyric line: a rest in the middle of a verse', () => {
  const lyric = (text: string, transpose = 0) => {
    const line = parseChordPro(text, transpose).lines[0]
    if (line.type !== 'lyric') throw new Error('not a lyric line')
    return line
  }

  it('"[N.C.:2]pausa" is a cell of 2 beats with no chord, and the words stay in the text', () => {
    const line = lyric('[C:2]Hola [N.C.:2]pausa [G:4]mundo')
    expect(line.text).toBe('Hola pausa mundo')
    expect(line.chords).toEqual([
      { chord: 'C', position: 0, beats: 2 },
      { chord: 'N.C.', position: 5, beats: 2 },
      { chord: 'G', position: 11, beats: 4 },
    ])
  })

  it('takes the other ways to write it, and no beats', () => {
    for (const mark of ['[N.C.]', '[NC]', '[n.c.]', '[N.C]']) {
      const line = lyric(`[C]Hola ${mark}pausa [G]mundo`)
      expect(line.text).toBe('Hola pausa mundo')
      expect(line.chords.map((c) => c.chord)).toEqual(['C', 'N.C.', 'G'])
    }
    expect(lyric('[C:2]Hola [NC:1.5]pausa').chords[1]).toEqual({ chord: 'N.C.', position: 5, beats: 1.5 })
  })

  it('is written back as N.C. with its beats', () => {
    const text = '[C:2]Hola [N.C.:2]pausa [G:4]mundo'
    expect(serializeLyricLine(lyric(text))).toBe(text)
    expect(serializeLyricLine(lyric('[C]Hola [NC]pausa'))).toBe('[C]Hola [N.C.]pausa')
  })

  it('stays as it is when the song is transposed', () => {
    expect(lyric('[C:2]Hola [N.C.:2]pausa [G:4]mundo', 2).chords.map((c) => c.chord)).toEqual(['D', 'N.C.', 'A'])
  })

  it('is taken out with the other chord marks, and is not listed as a chord', () => {
    expect(stripChords('[C:2]Hola [N.C.:2]pausa [N.C.]y')).toBe('[C:2]Hola pausa y')
    expect(extractChords('[C]Hola [N.C.]pausa [G]mundo')).toEqual(['C', 'G'])
  })

  it('goes with a tie and with words ahead of the chord', () => {
    expect(lyric('[C:2]Hola [N.C.:1][:1]pausa [G:4]mundo').chords.map((c) => [c.chord, c.beats])).toEqual([
      ['C', 2], ['N.C.', 1], ['', 1], ['G', 4],
    ])
    const ahead = lyric('[N.C.:4]a [^1]sol [G:4]mundo')
    expect(ahead.chords.map((c) => [c.chord, c.beats])).toEqual([['N.C.', 3], ['', 1], ['G', 4]])
  })

  it('a section header is still a section', () => {
    expect(parseChordPro('[Verse]').lines[0].type).not.toBe('lyric')
  })
})

describe('invisible characters at the start of a line', () => {
  const ZWSP = '\u200B'
  const INVISIBLES = ['\u200B', '\u200C', '\u200D', '\u2060', '\uFEFF', '\u200E', '\u200F', '\u00AD']
  const lyric = (text: string) => {
    const line = parseChordPro(text).lines[0]
    if (line.type !== 'lyric') throw new Error('not a lyric line')
    return line
  }

  it('do not stop "[^1]" from being the levare, whichever it is', () => {
    for (const invisible of INVISIBLES) {
      const line = lyric(`${invisible}[^1]es[Ab7:4]pina en el cora[G7:4]zón`)
      expect(line.pickupBeats).toBe(1)
      expect(line.text).toBe('espina en el corazón')
    }
  })

  it('the pasted line reads exactly as the clean one', () => {
    const clean = 'de[Bb7:2]jándome [Bb7/Ab:2]el alma he[Eb/G:4]rida\n[^1]es[Ab7:4]pina en el cora[G7:4]zón'
    const pasted = clean.replace('\n', '\n' + ZWSP)
    const strip = (song: ReturnType<typeof parseChordPro>) =>
      song.lines.map((l) => (l.type === 'lyric' ? { text: l.text, chords: l.chords, pickupBeats: l.pickupBeats } : l.type))
    expect(strip(parseChordPro(pasted))).toEqual(strip(parseChordPro(clean)))
  })

  it('also in front of a section header, a directive and a chord line', () => {
    expect(parseChordPro(`${ZWSP}[Intro | 4 bars]`).lines[0].type).toBe('instrumental')
    expect(parseChordPro(`${ZWSP}{title: Mi canción}`).directives.title).toBe('Mi canción')
    const chords = parseChordPro(`${ZWSP}Am | G | C |`).lines[0]
    expect(chords.type).toBe('chords-only')
  })

  it('a line with only invisible characters is an empty line', () => {
    expect(parseChordPro(ZWSP).lines[0].type).toBe('empty')
    expect(parseLine(`${ZWSP}${ZWSP}`).type).toBe('empty')
  })

  it('keeps the spaces and anything invisible in the middle of the line', () => {
    expect(stripLeadingInvisible(`  ${ZWSP}  hola`)).toBe('    hola')
    expect(stripLeadingInvisible(`ho${ZWSP}la`)).toBe(`ho${ZWSP}la`)
    expect(stripLeadingInvisible('[C]hola')).toBe('[C]hola')
  })
})

describe('line breaks that are not LF, and invisible characters inside a mark', () => {
  const PAIR = 'de[Bb7:2]jándome [Bb7/Ab:2]el alma he[Eb/G:4]rida@@BREAK[^1]es[Ab7:4]pina en el cora[G7:4]zón,'
  const read = (text: string) =>
    parseChordPro(text).lines.map((l) =>
      l.type === 'lyric' ? { text: l.text, chords: l.chords.map((c) => c.chord), pickupBeats: l.pickupBeats } : l.type
    )
  const reference = read(PAIR.replace('@@BREAK', '\n'))

  it('the reference reads as two lines, the second one with its levare', () => {
    expect(reference).toHaveLength(2)
    expect(reference[1]).toMatchObject({ text: 'espina en el corazón,', pickupBeats: 1 })
  })

  it.each([
    ['CRLF', '\r\n'],
    ['a lone CR', '\r'],
    ['the Unicode line separator', '\u2028'],
    ['the Unicode paragraph separator', '\u2029'],
    ['NEL', '\u0085'],
  ])('%s breaks the line, so "[^1]" starts the second one', (_name, brk) => {
    expect(read(PAIR.replace('@@BREAK', brk))).toEqual(reference)
  })

  it('combines them with a hidden character at the start of the second line', () => {
    expect(read(PAIR.replace('@@BREAK', '\u2028\u200B\u200B'))).toEqual(reference)
  })

  it('an invisible character inside the mark is not part of it', () => {
    for (const mark of ['[\u200B^1]', '[^\u200B1]', '[^1\u200B]']) {
      expect(read(PAIR.replace('[^1]', mark).replace('@@BREAK', '\n'))).toEqual(reference)
    }
    expect(parseChordPro('[Ab7\u200B:4]pina').lines[0]).toMatchObject({ chords: [{ chord: 'Ab7', beats: 4 }] })
  })

  it('splitLyricLines splits on all of them and nothing else', () => {
    expect(splitLyricLines('a\nb\r\nc\rd\u2028e\u2029f\u0085g')).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g'])
    expect(splitLyricLines('sin saltos')).toEqual(['sin saltos'])
    expect(splitLyricLines('a\n\nb')).toEqual(['a', '', 'b'])
  })
})

describe('a song pasted with zero-width spaces (as in the real case)', () => {
  const ZW = '\u200B'
  const text = [
    `[${ZW}Intro]`,
    'N.C. 4 | G7 | G7 | Cm 3 G 1',
    '',
    `${ZW}Percanta que me amu[G7:4]raste`,
    `${ZW}[G7:4]en lo mejor de mi [Cm:4]vida,`,
    `${ZW}de[Bb7:2]jándome [Bb7/Ab:2]el alma he[Eb/G:4]rida`,
    `${ZW}[^1]es[Ab7:4]pina en el cora[G7:4]zón,`,
  ].join('\r\n')
  const lines = parseChordPro(text).lines

  it('the section is called Intro, without the hidden character', () => {
    const section = lines.find((l) => l.type === 'instrumental')
    if (!section || section.type !== 'instrumental') throw new Error('no section')
    expect(section.section.name).toBe('Intro')
    expect(section.section.chordBars.length).toBeGreaterThan(0)
  })

  it('the lyric lines come out clean and the levare is read', () => {
    const lyrics = lines.filter((l) => l.type === 'lyric')
    expect(lyrics.map((l) => (l.type === 'lyric' ? l.text : ''))).toEqual([
      'Percanta que me amuraste',
      'en lo mejor de mi vida,',
      'dejándome el alma herida',
      'espina en el corazón,',
    ])
    const last = lyrics[lyrics.length - 1]
    expect(last.type === 'lyric' && last.pickupBeats).toBe(1)
  })
})
