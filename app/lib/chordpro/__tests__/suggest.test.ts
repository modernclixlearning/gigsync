import { describe, expect, it } from 'vitest'
import { chordsOfKey, collectUsedChords, suggestAt, type SuggestContext } from '../suggest'

const context = (over: Partial<SuggestContext> = {}): SuggestContext => ({ key: 'Cm', beatsPerBar: 4, usedChords: [], ...over })
const at = (text: string, over: Partial<SuggestContext> = {}) => suggestAt(text, text.length, context(over))
const labels = (text: string, over: Partial<SuggestContext> = {}) => at(text, over)?.options.map((option) => option.label) ?? []

describe('chordsOfKey', () => {
  it('spells a minor key with its own flats', () => {
    expect(chordsOfKey('Cm').map((entry) => entry.chord)).toEqual(['Cm', 'Fm', 'G7', 'Gm', 'Eb', 'Ab', 'Bb', 'Ddim'])
  })
  it('spells a major key', () => {
    expect(chordsOfKey('G').map((entry) => entry.chord)).toEqual(['G', 'C', 'D', 'D7', 'Em', 'Am', 'Bm', 'F#dim'])
    expect(chordsOfKey('F')[1]).toEqual({ chord: 'Bb', role: 'IV' })
  })
  it('follows the accidental written in the key', () => {
    expect(chordsOfKey('F#m')[1].chord).toBe('Bm')
    expect(chordsOfKey('Bbm')[0].chord).toBe('Bbm')
  })
  it('has nothing for a key it cannot read', () => {
    expect(chordsOfKey('')).toEqual([])
    expect(chordsOfKey(undefined)).toEqual([])
    expect(chordsOfKey('???')).toEqual([])
  })
})

describe('collectUsedChords', () => {
  it('reads chords from lyric lines and bar lines, once each, skipping directives', () => {
    const text = ['{key: Am}', 'Hello [Am:2]world [G]', '[Intro | 2 bars]', 'Am | C 2 G 2 | N.C. |', '[Verse]'].join('\n')
    expect(collectUsedChords(text)).toEqual(['Am', 'G', 'C'])
  })
})

describe('suggestAt — a chord in brackets', () => {
  it('offers the song chords first, then the key, as soon as a bracket opens', () => {
    const result = at('Hello [', { usedChords: ['Am'] })
    expect(result?.options.map((option) => option.label).slice(0, 3)).toEqual(['Am', 'Cm', 'Fm'])
    expect(result?.options.find((option) => option.label === 'Am')?.detail).toBe('en la canción')
    expect(result?.options.find((option) => option.label === 'G7')?.detail).toBe('V7 de Cm')
  })

  it('filters by what was typed and closes the bracket', () => {
    const result = at('Hello [F')
    expect(result?.from).toBe('Hello ['.length)
    expect(result?.options[0]).toMatchObject({ label: 'Fm', insert: 'Fm]' })
    expect(labels('Hello [F')).toContain('F7')
  })

  it('does not close a bracket that is already closed', () => {
    const line = 'Hello []'
    expect(suggestAt(line, line.length - 1, context())?.options[0].insert).not.toMatch(/\]$/)
  })

  it('offers the usual endings of a root outside the key', () => {
    expect(labels('x [F#')).toEqual(expect.arrayContaining(['F#m', 'F#7', 'F#maj7']))
  })

  it('offers N.C. and the levare', () => {
    expect(labels('x [N')).toContain('N.C.')
    expect(labels('x [')).toEqual(expect.arrayContaining(['N.C.', '^']))
  })

  it('offers section names only at the start of a line', () => {
    expect(labels('[V')).toContain('Verse')
    expect(labels('[Intro')).toEqual(['Intro | 4 bars'])
    expect(labels('Hello [V')).not.toContain('Verse')
    // A name that is already complete still offers to close the bracket.
    expect(at('[Verse')?.options[0]).toMatchObject({ label: 'Verse', insert: 'Verse]' })
  })

  it('has nothing for a bracket that is not about chords', () => {
    expect(at('x [Am:2x')).toBeNull()
    expect(labels('x [zzz')).toEqual([])
  })
})

describe('suggestAt — durations', () => {
  it('offers beats after the colon, up to the bar', () => {
    const result = at('x [Am:')
    expect(result?.options.map((option) => option.label)).toEqual(['1', '2', '3', '4', '0.5', '1.5'])
    expect(result?.options[1]).toMatchObject({ insert: '2]', detail: 'tiempos' })
    expect(result?.options[0].detail).toBe('tiempo')
  })
  it('follows the meter', () => {
    expect(labels('x [Am:', { beatsPerBar: 3 })).toEqual(['1', '2', '3', '0.5', '1.5'])
  })
  it('narrows by what was typed', () => {
    expect(labels('x [Am:1')).toEqual(['1.5'])
    expect(labels('x [Am:2')).toEqual([])
  })
  it('also for a tie and for N.C.', () => {
    expect(labels('x [:')).toHaveLength(6)
    expect(labels('x [N.C.:')).toHaveLength(6)
    expect(labels('x [Zz:')).toEqual([])
  })
})

describe('suggestAt — levare', () => {
  it('offers its length', () => {
    expect(labels('[^')).toEqual(['1', '2', '3', '4', '0.5', '1.5'])
    expect(at('[^')?.options[0].kind).toBe('levare')
  })
})

describe('suggestAt — a line of bars', () => {
  it('offers chords at the start of a cell', () => {
    expect(labels('Am | ', { usedChords: ['Am'] }).slice(0, 2)).toEqual(['Am', 'Cm'])
    expect(labels('Am | F')).toContain('Fm')
    expect(at('Am | F')?.options[0].insert).toBe('Fm')
  })
  it('offers beats after a chord', () => {
    expect(labels('Am | G ')).toEqual(['1', '2', '3', '4', '0.5', '1.5'])
    expect(labels('Am | G 1')).toEqual(['1.5'])
  })
  it('offers a chord again after the beats', () => {
    expect(labels('Am | G 2 ')).toContain('Cm')
  })
  it('offers the repeat after the bars', () => {
    expect(labels('Am | G | x')).toEqual(['x2', 'x3', 'x4', 'x8'])
    expect(labels('Am | G | x2')).toEqual([])
  })
  it('stays quiet in a line of lyrics', () => {
    expect(at('just some words')).toBeNull()
  })
})

describe('suggestAt — directives', () => {
  it('offers the names, with their value to type', () => {
    const result = at('{ti')
    expect(result?.options.map((option) => option.label)).toEqual(['title', 'time'])
    expect(result?.options[0]).toMatchObject({ insert: 'title: ', detail: 'título' })
    expect(labels('{k')).toEqual(['key'])
  })
  it('lists the full names when nothing is typed, and nothing once the name is over', () => {
    expect(labels('{')).toEqual(expect.arrayContaining(['title', 'artist', 'key', 'tempo']))
    expect(at('{title: ')).toBeNull()
  })
})
