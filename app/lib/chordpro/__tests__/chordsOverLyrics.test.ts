import { describe, it, expect } from 'vitest'
import {
  convertChordsOverLyrics,
  parseChordLine,
  mergeChordsIntoLyric,
} from '../chordsOverLyrics'
import { parseChordPro } from '../parser'
import { lintChordPro } from '../lint'
import type { LyricParsedLine } from '../types'

describe('parseChordLine', () => {
  it('returns chords with their columns', () => {
    expect(parseChordLine('G     D/F#  Em')).toEqual([
      { chord: 'G', column: 0 },
      { chord: 'D/F#', column: 6 },
      { chord: 'Em', column: 12 },
    ])
  })

  it('returns null for lyric lines', () => {
    expect(parseChordLine('Ella durmió al calor de las masas')).toBeNull()
  })

  it('returns null for a mixed line', () => {
    expect(parseChordLine('G hola D')).toBeNull()
  })

  it('tolerates bar marks and repeat markers', () => {
    expect(parseChordLine('Am  G  | C  x2')).toEqual([
      { chord: 'Am', column: 0 },
      { chord: 'G', column: 4 },
      { chord: 'C', column: 9 },
    ])
  })

  it('returns null for an empty line', () => {
    expect(parseChordLine('   ')).toBeNull()
  })
})

describe('mergeChordsIntoLyric', () => {
  it('inserts chords at their columns', () => {
    expect(
      mergeChordsIntoLyric(
        [
          { chord: 'C', column: 0 },
          { chord: 'G', column: 6 },
        ],
        'Hello world'
      )
    ).toBe('[C]Hello [G]world')
  })

  it('pads the lyric when a chord sits past its end', () => {
    expect(mergeChordsIntoLyric([{ chord: 'D', column: 8 }], 'Hola')).toBe('Hola    [D]')
  })

  it('keeps trailing chords one space apart', () => {
    expect(
      mergeChordsIntoLyric(
        [
          { chord: 'D', column: 6 },
          { chord: 'A', column: 10 },
        ],
        'Hola'
      )
    ).toBe('Hola  [D] [A]')
  })
})

describe('convertChordsOverLyrics', () => {
  it('merges a chord line into the lyric line below it at the right columns', () => {
    const input = [
      'G         D/F#     Em',
      'Ella durmió al calor de las masas',
    ].join('\n')

    const result = convertChordsOverLyrics(input)

    expect(result.chordPro).toBe('[G]Ella durmi[D/F#]ó al calo[Em]r de las masas')
    expect(result.mergedLines).toBe(1)
    expect(result.chordOnlyLines).toBe(0)
  })

  it('places chords on word boundaries when aligned that way', () => {
    const input = ['C      G', 'Hello  world'].join('\n')
    expect(convertChordsOverLyrics(input).chordPro).toBe('[C]Hello  [G]world')
  })

  it('handles slash chords (bass notes)', () => {
    const input = ['G/B    C', 'Paso a paso'].join('\n')
    expect(convertChordsOverLyrics(input).chordPro).toBe('[G/B]Paso a [C]paso')
  })

  it('keeps section headers like [Verse] and [Coro]', () => {
    const input = [
      '[Verse]',
      'Am      F',
      'Primera línea',
      '',
      '[Coro]',
      'C          G',
      'Estribillo aquí',
    ].join('\n')

    expect(convertChordsOverLyrics(input).chordPro).toBe(
      [
        '[Verse]',
        '[Am]Primera [F]línea',
        '',
        '[Coro]',
        '[C]Estribillo [G]aquí',
      ].join('\n')
    )
  })

  it('turns a chord line with no lyric below into a bar line', () => {
    const input = ['[Intro]', 'G   D   Em   C', '', 'G        D', 'Letra'].join('\n')
    const result = convertChordsOverLyrics(input)

    expect(result.chordPro).toBe(
      ['[Intro]', 'G | D | Em | C |', '', '[G]Letra    [D]'].join('\n')
    )
    expect(result.chordOnlyLines).toBe(1)
    expect(result.mergedLines).toBe(1)
  })

  it('treats two chord lines in a row: first becomes a bar line', () => {
    const input = ['Am  G', 'C   F', 'Una letra'].join('\n')
    expect(convertChordsOverLyrics(input).chordPro).toBe(
      ['Am | G |', '[C]Una [F]letra'].join('\n')
    )
  })

  it('keeps a single chord over a lyric merged (not as a bar line)', () => {
    const input = ['    E', 'Ya no'].join('\n')
    expect(convertChordsOverLyrics(input).chordPro).toBe('Ya n[E]o')
  })

  it('keeps existing GigSync bar lines untouched', () => {
    const input = 'Am | G | C | F | x2'
    expect(convertChordsOverLyrics(input).chordPro).toBe('Am | G | C | F | x2')
  })

  it('leaves plain lyrics untouched', () => {
    const input = 'Solo letra\nsin acordes'
    const result = convertChordsOverLyrics(input)
    expect(result.chordPro).toBe(input)
    expect(result.mergedLines).toBe(0)
    expect(result.chordOnlyLines).toBe(0)
  })

  it('normalises CRLF, NBSP and tabs', () => {
    const input = 'C    G\r\nHola mundo\r\n'
    expect(convertChordsOverLyrics(input).chordPro).toBe('[C]Hola [G]mundo')

    const tabbed = 'C\tG\nHola mundo'
    expect(convertChordsOverLyrics(tabbed).chordPro).toBe('[C]Hola[G] mundo')
  })

  it('trims surrounding blank lines and collapses long blank runs', () => {
    const input = '\n\nC\nHola\n\n\n\nD\nChau\n\n'
    expect(convertChordsOverLyrics(input).chordPro).toBe('[C]Hola\n\n[D]Chau')
  })

  it('produces text the ChordPro parser reads with chords at the right positions', () => {
    const input = ['[Verse]', 'G         D/F#', 'Ella durmió al calor'].join('\n')
    const parsed = parseChordPro(convertChordsOverLyrics(input).chordPro)

    const section = parsed.lines.find((l) => l.type === 'section')
    expect(section).toBeDefined()

    const lyric = parsed.lines.find((l) => l.type === 'lyric') as LyricParsedLine
    expect(lyric.text).toBe('Ella durmió al calor')
    expect(lyric.chords.map((c) => [c.chord, c.position])).toEqual([
      ['G', 0],
      ['D/F#', 10],
    ])
  })
})

describe('convertChordsOverLyrics — text copied from a web page', () => {
  const sheet = ['[Verse]', '                   G7', 'que vos eras mi alegría', '                 Cm', 'y mi sueño abrasador,']
  const expected = '[Verse]\nque vos eras mi ale[G7]gría\ny mi sueño abrasa[Cm]dor,'

  it('reads the sheet whatever the line breaks are', () => {
    for (const lineBreak of ['\n', '\r\n', '\r', '\u2028', '\u2029', '\u0085']) {
      const result = convertChordsOverLyrics(sheet.join(lineBreak))
      expect(result.mergedLines).toBe(2)
      expect(result.chordPro).toBe(expected)
    }
  })

  it('ignores zero-width and other invisible characters, in front of a chord or inside the lyric', () => {
    const dirty = ['[\u200BVerse]', '\u200B                   G7', 'que vos eras\u200B mi alegría', '                 C\u200Bm', 'y mi sueño abrasador,']
    const result = convertChordsOverLyrics(dirty.join('\n'))
    expect(result.mergedLines).toBe(2)
    expect(result.chordPro).toBe(expected)
  })

  it('takes non-breaking and other wide spaces for plain ones, so the columns still line up', () => {
    const spaced = sheet.map((line) => line.replace(/ /g, '\u00A0')).join('\n')
    expect(convertChordsOverLyrics(spaced).chordPro).toBe(expected)
  })
})

describe('convertChordsOverLyrics — a repeated turnaround after the chords', () => {
  const verse = ['                  Cm    [G7 // Cm]2x', "pa'olvidarme de tu amor.", '', '                  Cm', 'Cuando voy a mi cotorro'].join('\n')

  it('keeps the chord with the lyric and writes the turnaround as an instrumental part', () => {
    const result = convertChordsOverLyrics(verse)
    expect(result.chordPro).toBe(
      ["pa'olvidarme de tu[Cm] amor.", '[Instrumental]', 'G7 | Cm | x2', '', 'Cuando voy a mi co[Cm]torro'].join('\n')
    )
  })

  it('reads as music: an instrumental part that plays twice, after the verse', () => {
    const song = parseChordPro(convertChordsOverLyrics(verse).chordPro)
    const instrumental = song.lines.find((line) => line.type === 'instrumental')
    expect(instrumental).toBeDefined()
    if (instrumental?.type !== 'instrumental') return
    expect(instrumental.section.chordBars.map((bar) => bar.chord)).toEqual(['G7', 'Cm'])
    expect(instrumental.section.repeatCount).toBe(2)
  })

  it('understands the other ways to write the repeat and the bars', () => {
    expect(convertChordsOverLyrics('G7    [Cm | D7]x3').chordPro).toBe('G7 |\n[Instrumental]\nCm | D7 | x3')
    expect(convertChordsOverLyrics('G7    [Cm // D7]').chordPro).toBe('G7 |\n[Instrumental]\nCm | D7 |')
  })

  it('turns a line that is only the turnaround into the part', () => {
    expect(convertChordsOverLyrics('[G7 // Cm]2x').chordPro).toBe('[Instrumental]\nG7 | Cm | x2')
  })

  it('leaves alone a bracket that is not a repeated turnaround', () => {
    const result = convertChordsOverLyrics('[Am]\n[Verse]\nG   D\nHello world [Am]')
    expect(result.chordPro).toBe('[Am]\n[Verse]\n[G]Hell[D]o world [Am]')
  })
})

describe('convertChordsOverLyrics — the header lines of a cifrado', () => {
  it('turns the key and the capo into directives', () => {
    expect(convertChordsOverLyrics('Tono:  Cm\nCapo: 2\nTonalidad - F#m\nTraste en 3').chordPro).toBe(
      '{key: Cm}\n{capo: 2}\n{key: F#m}\n{capo: 3}'
    )
  })

  it('leaves alone a key that is not a chord, and a lyric that starts like a header', () => {
    expect(convertChordsOverLyrics('Tono: variable').chordPro).toBe('Tono: variable')
    expect(convertChordsOverLyrics('Final feliz de la historia').chordPro).toBe('Final feliz de la historia')
    expect(convertChordsOverLyrics('Intro: la letra empieza acá').chordPro).toBe('Intro: la letra empieza acá')
  })

  it('turns an intro into an instrumental part with a bar for each chord', () => {
    expect(convertChordsOverLyrics('Intro: G7 Cm').chordPro).toBe('[Intro | 2 bars]\nG7 | Cm |')
    expect(convertChordsOverLyrics('Introducción: Am G C F').chordPro).toBe('[Intro | 4 bars]\nAm | G | C | F |')
    expect(convertChordsOverLyrics('Solo - Em D').chordPro).toBe('[Solo | 2 bars]\nEm | D |')
    expect(convertChordsOverLyrics('Final: Cm G7 Cm').chordPro).toBe('[Outro | 3 bars]\nCm | G7 | Cm |')
  })

  it('keeps how many times it is played', () => {
    expect(convertChordsOverLyrics('Intro: G7 Cm x2').chordPro).toBe('[Intro | 2 bars]\nG7 | Cm | x2')
    expect(convertChordsOverLyrics('Interludio: G7 Cm 3x').chordPro).toBe('[Interlude | 2 bars]\nG7 | Cm | x3')
  })

  it('is read as the song it is: a key, an intro of two bars, then the verse', () => {
    const converted = convertChordsOverLyrics(['Tono:  Cm', '', 'Intro: G7 Cm', '', '                   G7', 'Percanta que me amuraste'].join('\n'))
    expect(converted.chordPro).toBe('{key: Cm}\n\n[Intro | 2 bars]\nG7 | Cm |\n\nPercanta que me amu[G7]raste')
    const song = parseChordPro(converted.chordPro)
    expect(song.directives.key).toBe('Cm')
    const intro = song.lines.find((line) => line.type === 'instrumental')
    expect(intro?.type === 'instrumental' && intro.section.chordBars.map((bar) => bar.chord)).toEqual(['G7', 'Cm'])
    expect(lintChordPro(converted.chordPro, { beatsPerBar: 4 })).toEqual([])
  })

  it('does not make a lone header count as a converted sheet', () => {
    expect(convertChordsOverLyrics('Tono: Cm\nIntro: G7 Cm').mergedLines).toBe(0)
  })
})

describe('solfège notation (DO RE MI FA SOL LA SI)', () => {
  it('reads a solfège chord line as the letter chords', () => {
    expect(parseChordLine('RE   FA#7   SIm   SOL#7  DO#m  LA')?.map((c) => c.chord)).toEqual(['D', 'F#7', 'Bm', 'G#7', 'C#m', 'A'])
  })

  it('translates the slash chords and the flats', () => {
    expect(parseChordLine('MI/SOL#  MIm/SOL  MIb  SOL/SI')?.map((c) => c.chord)).toEqual(['E/G#', 'Em/G', 'Eb', 'G/B'])
  })

  it('keeps letter chords as they are, mixed in the same line', () => {
    expect(parseChordLine('RE  G  SIm  D/F#')?.map((c) => c.chord)).toEqual(['D', 'G', 'Bm', 'D/F#'])
  })

  it('takes a bare bass as the last chord over that bass', () => {
    expect(parseChordLine('SI  /MIb  /RE  FA#7')?.map((c) => c.chord)).toEqual(['B', 'B/Eb', 'B/D', 'F#7'])
  })

  it('takes a bare bass from the chord of the line above', () => {
    const converted = convertChordsOverLyrics(['     SI', 'Como recuerdo, barrio', '   /MIb      FA#7', 'aquellos tiempos de mi niñez'].join('\n'))
    expect(converted.chordPro).toBe('Como [B]recuerdo, barrio\naqu[B/Eb]ellos tiem[F#7]pos de mi niñez')
  })

  it('does not take a bare bass when there is no chord before it', () => {
    expect(parseChordLine('/MIb  RE')).toBeNull()
  })

  it('does not take words for chords', () => {
    expect(parseChordLine('Si la mi')).toBeNull()
    expect(parseChordLine('MIRA  SOLO')).toBeNull()
    expect(parseChordLine('SIX  DOS')).toBeNull()
  })

  it('converts a whole sheet in solfège: merged lines, bar lines, turnaround and header', () => {
    const converted = convertChordsOverLyrics(
      [
        'Tono: RE',
        '',
        'RE    FA7       SIm',
        'MIm   SIm  FA#7 SIm',
        '',
        '            SI',
        'Como recuerdo, barrio querido',
        'MI/SOL#       SOL#7',
        'Que triste es recordar',
        'SIm   [FA#7 // SIm]2x',
        'Me duele el corazón',
      ].join('\n')
    )
    expect(converted.chordPro).toBe(
      [
        '{key: D}',
        '',
        'D | F7 | Bm |',
        'Em | Bm | F#7 | Bm |',
        '',
        'Como recuerd[B]o, barrio querido',
        '[E/G#]Que triste es [G#7]recordar',
        '[Bm]Me duele el corazón',
        '[Instrumental]',
        'F#7 | Bm | x2',
      ].join('\n')
    )
    expect(converted.mergedLines).toBe(3)
  })
})
