import { describe, it, expect } from 'vitest'
import { lintChordPro, type ChordProDiagnostic } from '../lint'
import { highlightLine } from '../highlight'

/** The text once the diagnostic's first fix is applied. */
const applyFirstFix = (text: string, diagnostic: ChordProDiagnostic) => {
  const fix = diagnostic.fixes[0]
  return text.slice(0, fix.from) + fix.insert + text.slice(fix.to)
}

const only = (text: string, beatsPerBar?: number) => {
  const found = lintChordPro(text, { beatsPerBar })
  expect(found).toHaveLength(1)
  return found[0]
}

describe('lintChordPro — text the parser reads fine', () => {
  it('says nothing about a clean song', () => {
    const song = [
      '{title: Yesterday}',
      '{tempo: 96}',
      '[Intro | 4 bars]',
      'Am | G 2 | C | F |',
      '',
      '[Verse]',
      '[^1]Yes[F:3]terday [Em:2]all my troubles',
      'de[Bb7:2]jándome [Bb7/Ab:2]el alma he[Eb/G:4]rida',
      '[N.C.:2] [:2][Am]',
      '',
      '[^1]es[Ab7:4]pina en el cora[G7:4]zón',
    ].join('\n')
    expect(lintChordPro(song)).toEqual([])
  })

  it('leaves plain lyrics, blank lines and a pipe in a sentence alone', () => {
    expect(lintChordPro('Hello world\n\nsomething | else\nthe sun [is] up')).toEqual([])
  })

  it('ignores invisible characters inside a mark', () => {
    expect(lintChordPro('\u200B[^1]es[Ab7:4]pina\n[\u200BIntro | 4 bars]')).toEqual([])
  })
})

describe('lintChordPro — bars', () => {
  it('explains a cell with two chords and no beats, and offers to split the bar', () => {
    const text = 'G#m | F# | E | B/D# |\nC#m | G#m | A#7 D#7 | G# |'
    const diagnostic = only(text)
    expect(diagnostic.severity).toBe('error')
    expect(diagnostic.message).toContain('A#7 D#7')
    expect(text.slice(diagnostic.from, diagnostic.to)).toBe('A#7 D#7')
    expect(applyFirstFix(text, diagnostic)).toBe('G#m | F# | E | B/D# |\nC#m | G#m | A#7 2 D#7 2 | G# |')
  })

  it('splits the bar by the meter of the song', () => {
    const text = 'Am | G C F |'
    expect(applyFirstFix(text, only(text, 6))).toBe('Am | G 2 C 2 F 2 |')
    expect(applyFirstFix(text, only(text, 4))).toBe('Am | G 2 C 1 F 1 |')
  })

  it('keeps the beats already written and shares what is left', () => {
    const text = 'Am | A 3 D |'
    expect(applyFirstFix(text, only(text))).toBe('Am | A 3 D 1 |')
  })

  it('offers no split when the bar has fewer beats than chords', () => {
    const text = 'Am | A B C D E |'
    expect(only(text).fixes).toEqual([])
  })

  it('suggests the capital letter of a chord written in lower case', () => {
    const text = 'am | G | C |'
    const diagnostic = only(text)
    expect(diagnostic.message).toContain('«Am»')
    expect(applyFirstFix(text, diagnostic)).toBe('Am | G | C |')
  })

  it('points at a token that is neither a chord nor beats', () => {
    const text = 'Am | G 2x | C |'
    const diagnostic = only(text)
    expect(text.slice(diagnostic.from, diagnostic.to)).toBe('2x')
    expect(diagnostic.message).toContain('después de «G»')
  })

  it('fixes beats written with a comma or a trailing zero', () => {
    const comma = 'Am | G 1,5 C 2.5 |'
    expect(applyFirstFix(comma, only(comma))).toBe('Am | G 1.5 C 2.5 |')
    const zero = 'Am | G 2.0 |'
    expect(applyFirstFix(zero, only(zero))).toBe('Am | G 2 |')
  })

  it('flags a beats number that is too many', () => {
    const text = 'Am | G 2 3 |'
    const diagnostic = only(text)
    expect(text.slice(diagnostic.from, diagnostic.to)).toBe('3')
    expect(applyFirstFix(text, diagnostic)).toBe('Am | G 2  |')
  })

  it('asks to close a label', () => {
    const text = 'Am | F 3 (It is the |'
    const diagnostic = only(text)
    expect(diagnostic.message).toContain('paréntesis')
  })

  it('does not touch a line of bars the parser reads', () => {
    expect(lintChordPro('Am | G 2 D 2 | ^2.5 E7 | N.C. 4 | F 3 (It is) | x4')).toEqual([])
  })

  it('offers bars for chords written side by side', () => {
    const text = 'Am G C F'
    const diagnostic = only(text)
    expect(diagnostic.severity).toBe('info')
    expect(applyFirstFix(text, diagnostic)).toBe('Am | G | C | F |')
  })
})

describe('lintChordPro — lyric lines', () => {
  it('asks to close a bracket', () => {
    const text = 'Hello [Am world'
    const diagnostic = only(text)
    expect(diagnostic.message).toContain('corchete')
    expect(applyFirstFix(text, diagnostic)).toBe('Hello [Am] world')
  })

  it('suggests the capital letter inside a bracket', () => {
    const text = 'Hello [am]world'
    expect(applyFirstFix(text, only(text))).toBe('Hello [Am]world')
  })

  it('remarks on a mark that is not a chord, without making a fuss', () => {
    const diagnostic = only('sing [Cx] now')
    expect(diagnostic.severity).toBe('info')
  })

  it('stays quiet about brackets that are clearly not chords', () => {
    expect(lintChordPro('sing [x2] and [bis a bis] now')).toEqual([])
  })

  it('removes beats that are not a number', () => {
    const text = '[Am:x]Hello'
    expect(applyFirstFix(text, only(text))).toBe('[Am]Hello')
  })

  it('fixes a comma in the beats of a chord', () => {
    const text = '[Am:1,5]Hello'
    expect(applyFirstFix(text, only(text))).toBe('[Am:1.5]Hello')
  })

  it('says a levare has to start the line', () => {
    const diagnostic = only('Hello [^1]world')
    expect(diagnostic.message).toContain('principio de la línea')
  })

  it('accepts a split levare before the first chord', () => {
    expect(lintChordPro('[^0.5]the [^0.5]sun[C:2]')).toEqual([])
  })

  it('wants the chord before an anticipation to say its beats', () => {
    expect(only('[Am]Hello [^1]world').message).toContain('tiempos')
    expect(lintChordPro('[Am:4]Hello [^1]world')).toEqual([])
    expect(only('[Am:1]Hello [^1]world').message).toContain('durar más')
  })

  it('flags a tie without a number', () => {
    expect(only('[Am:2]Hello [:x]').message).toContain('ligadura')
  })
})

describe('lintChordPro — sections and directives', () => {
  it('fixes a header with bars written loosely', () => {
    const text = '[Intro | 4]'
    expect(applyFirstFix(text, only(text))).toBe('[Intro | 4 bars]')
  })

  it('suggests the directive for a typo', () => {
    const text = '{titel: Yesterday}'
    expect(applyFirstFix(text, only(text))).toBe('{title: Yesterday}')
  })

  it('translates the standard ChordPro part directives into headers', () => {
    const text = '{start_of_chorus}'
    const diagnostic = only(text)
    expect(diagnostic.message).toContain('encabezado')
    expect(applyFirstFix(text, diagnostic)).toBe('[Chorus]')
    expect(applyFirstFix('{eoc}', only('{eoc}'))).toBe('')
  })

  it('asks to close a brace', () => {
    const text = '{title: Yesterday'
    expect(applyFirstFix(text, only(text))).toBe('{title: Yesterday}')
  })

  it('does not complain about the directives it knows', () => {
    expect(lintChordPro('{t: x}\n{key: Am}\n{capo: 2}\n{c: nota}')).toEqual([])
  })
})

describe('lintChordPro — offsets', () => {
  it('works with any line break, and with invisible characters in the way', () => {
    const text = 'Hello\r\nC#m | A#7 D#7 |\u2028[\u200Bam]x'
    const found = lintChordPro(text)
    expect(found).toHaveLength(2)
    expect(text.slice(found[0].from, found[0].to)).toBe('A#7 D#7')
    expect(applyFirstFix(text, found[1])).toBe('Hello\r\nC#m | A#7 D#7 |\u2028[\u200BAm]x')
  })
})

describe('highlightLine', () => {
  const kinds = (line: string) => highlightLine(line).map((s) => `${s.kind}:${line.slice(s.from, s.to)}`)

  it('colours the chord, its beats and the brackets of a lyric', () => {
    expect(kinds('[Am:2]Hello')).toEqual(['bracket:[', 'chord:Am', 'beats::2', 'bracket:]'])
  })

  it('colours a levare, a tie and a silence', () => {
    expect(kinds('[^1]a[:2][N.C.:2]')).toEqual(['pickup:[^1]', 'beats:[:2]', 'bracket:[', 'nochord:N.C.', 'beats::2', 'bracket:]'])
  })

  it('colours the cells of a line of bars', () => {
    expect(kinds('Am | G 2 (x) | ^2.5 E7 | x4')).toEqual([
      'chord:Am',
      'bar:|',
      'chord:G',
      'beats:2',
      'label:(x)',
      'bar:|',
      'pickup:^2.5',
      'chord:E7',
      'bar:|',
      'repeat:x4',
    ])
  })

  it('colours headers and directives as a whole line', () => {
    expect(kinds('  [Intro | 4 bars]')).toEqual(['section:[Intro | 4 bars]'])
    expect(kinds('{title: x}')).toEqual(['directive:{title: x}'])
  })

  it('leaves what is not a chord uncoloured', () => {
    expect(kinds('sing [Cx] now')).toEqual([])
  })

  it('gives spans in order', () => {
    const spans = highlightLine('[Am:2]a [G:1]b [^1]')
    for (let i = 1; i < spans.length; i++) expect(spans[i].from).toBeGreaterThanOrEqual(spans[i - 1].to)
  })
})
