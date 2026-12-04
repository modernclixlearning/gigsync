import { describe, it, expect } from 'vitest'
import {
  moveLyricCell,
  insertBlankLyricCell,
  mergeLyricCells,
  deleteLyricCells,
  replaceLyricCellText,
  duplicateLyricCells,
  lyricPrefix,
  replaceLyricPrefix,
  sungCellIndex,
} from '../cellOps'
import { parseChordPro } from '../parser'
import { serializeParsedSong } from '../serializer'
import type { LyricParsedLine } from '../types'

function line(src: string): LyricParsedLine {
  return parseChordPro(src).lines[0] as LyricParsedLine
}

function toChordPro(text: string, chords: LyricParsedLine['chords']): string {
  return serializeParsedSong([{ type: 'lyric', text, chords, raw: '' }])
}

describe('moveLyricCell', () => {
  it('moves chord, lyric and beats together', () => {
    const l = line('[D:4]Every night [Bm:2]in my [G:2]dreams')
    const r = moveLyricCell(l.text, l.chords, 2, 0)
    expect(toChordPro(r.text, r.chords)).toBe('[G:2]dreams [D:4]Every night [Bm:2]in my')
  })

  it('moves a cell to the end without leaving a trailing space', () => {
    const l = line('[D:4]Every night [Bm:2]in my [G:2]dreams')
    const r = moveLyricCell(l.text, l.chords, 0, 2)
    expect(toChordPro(r.text, r.chords)).toBe('[Bm:2]in my [G:2]dreams [D:4]Every night')
  })

  it('keeps an empty cell empty', () => {
    const l = line('[D:4]Hola [A:4][G:4]mundo')
    const r = moveLyricCell(l.text, l.chords, 1, 0)
    expect(toChordPro(r.text, r.chords)).toBe('[A:4][D:4]Hola [G:4]mundo')
  })
})

describe('replaceLyricCellText', () => {
  it('keeps the space that separates the cell from the next one', () => {
    const l = line('[D:4]near [G:4]mundo')
    const r = replaceLyricCellText(l.text, l.chords, 0, 'near me now')
    expect(toChordPro(r.text, r.chords)).toBe('[D:4]near me now [G:4]mundo')
  })

  it('does not add a space inside a word split by a chord', () => {
    const l = line('[D:4]dre[G:4]ams')
    const r = replaceLyricCellText(l.text, l.chords, 0, 'drea')
    expect(toChordPro(r.text, r.chords)).toBe('[D:4]drea[G:4]ams')
  })

  it('separates text typed into an inserted blank bar from the next word', () => {
    const l = line('[D:4]Hola [D:4][G:4]mundo')
    const r = replaceLyricCellText(l.text, l.chords, 1, 'que tal')
    expect(toChordPro(r.text, r.chords)).toBe('[D:4]Hola [D:4]que tal [G:4]mundo')
  })

  it('edits the last cell without a trailing space', () => {
    const l = line('[D:4]Hola [G:4]mundo')
    const r = replaceLyricCellText(l.text, l.chords, 1, 'mundo cruel')
    expect(toChordPro(r.text, r.chords)).toBe('[D:4]Hola [G:4]mundo cruel')
  })

  it('clearing a cell leaves it empty', () => {
    const l = line('[D:4]Hola [G:4]mundo')
    const r = replaceLyricCellText(l.text, l.chords, 0, '  ')
    expect(toChordPro(r.text, r.chords)).toBe('[D:4][G:4]mundo')
  })
})

describe('deleteLyricCells', () => {
  it('removes a run of cells with their lyric and beats', () => {
    const l = line('[D:4]Every night [Bm:2]in my [A:2]own [G:4]dreams')
    const r = deleteLyricCells(l.text, l.chords, 1, 2)
    expect(toChordPro(r.text, r.chords)).toBe('[D:4]Every night [G:4]dreams')
  })

  it('removes trailing cells without leaving a trailing space', () => {
    const l = line('[D:4]Hola [G:4]mundo [A:4]cruel')
    const r = deleteLyricCells(l.text, l.chords, 2, 1)
    expect(toChordPro(r.text, r.chords)).toBe('[D:4]Hola')
  })

  it('removes leading cells', () => {
    const l = line('[D:4]Hola [G:4]mundo [A:4]cruel')
    const r = deleteLyricCells(l.text, l.chords, 0, 1)
    expect(toChordPro(r.text, r.chords)).toBe('[A:4]cruel')
  })
})

describe('mergeLyricCells', () => {
  it('undoes a subdivision: one cell, first chord, summed beats, joined lyric', () => {
    const l = line('[D:2]Every [D:2]night [G:4]dreams')
    const merged = mergeLyricCells(l.chords, 0, 1)
    expect(toChordPro(l.text, merged)).toBe('[D:4]Every night [G:4]dreams')
  })

  it('merges a range in either direction', () => {
    const l = line('[C:1]a [D:1]b [E:2]c [F:4]d')
    expect(toChordPro(l.text, mergeLyricCells(l.chords, 2, 0))).toBe('[C:4]a b c [F:4]d')
  })

  it('is a no-op for a single cell', () => {
    const l = line('[C:4]a [D:4]b')
    expect(mergeLyricCells(l.chords, 1, 1)).toBe(l.chords)
  })
})

describe('insertBlankLyricCell', () => {
  it('inserts a blank bar with the same chord right after the cell', () => {
    const l = line('[D:4]Hola [G:4]mundo')
    const r = insertBlankLyricCell(l.text, l.chords, 0, 4)
    expect(toChordPro(r.text, r.chords)).toBe('[D:4]Hola [D:4][G:4]mundo')
  })

  it('inserts after the last cell', () => {
    const l = line('[D:4]Hola [G:4]mundo')
    const r = insertBlankLyricCell(l.text, l.chords, 1, 3)
    expect(r.chords.map((c) => [c.chord, c.position, c.beats])).toEqual([
      ['D', 0, 4],
      ['G', 5, 4],
      ['G', 10, 3],
    ])
    expect(r.text).toBe('Hola mundo')
  })
})

describe('duplicateLyricCells', () => {
  it('inserts an exact copy of the run right after it', () => {
    const l = line('[D:2]Oh [A:2]oh [G:4]dreams')
    const r = duplicateLyricCells(l.text, l.chords, 0, 1)
    expect(toChordPro(r.text, r.chords)).toBe('[D:2]Oh [A:2]oh [D:2]Oh [A:2]oh [G:4]dreams')
  })

  it('duplicates the last cell without gluing the copy onto it', () => {
    const l = line('[D:4]Hola [G:4]mundo')
    const r = duplicateLyricCells(l.text, l.chords, 1, 1)
    expect(toChordPro(r.text, r.chords)).toBe('[D:4]Hola [G:4]mundo [G:4]mundo')
  })
})

describe('lyricPrefix / replaceLyricPrefix', () => {
  it('reads the words before the first chord', () => {
    const l = line('I [E6:4]love her [E6:4]')
    expect(lyricPrefix(l.text, l.chords).trim()).toBe('I')
  })

  it('replaces them and keeps every chord on its own words', () => {
    const l = line('I [E6:4]love her [E6:4]')
    const r = replaceLyricPrefix(l.text, l.chords, 'And I')
    expect(toChordPro(r.text, r.chords)).toBe('And I [E6:4]love her [E6:4]')
  })

  it('clearing it leaves the line starting on the first chord', () => {
    const l = line('I [E6:4]love her [E6:4]')
    const r = replaceLyricPrefix(l.text, l.chords, '  ')
    expect(toChordPro(r.text, r.chords)).toBe('[E6:4]love her [E6:4]')
  })
})

describe('sungCellIndex: the words lit while a cell plays', () => {
  const line = (text: string) => {
    const parsed = parseChordPro(text).lines[0]
    if (parsed.type !== 'lyric') throw new Error('not a lyric line')
    return parsed
  }
  const sung = (text: string, chordIndex: number) => {
    const l = line(text)
    return sungCellIndex(l.text, l.chords, chordIndex)
  }

  it('a chord that comes in under a held syllable keeps that syllable lit', () => {
    // Cells: C (no words) · "to see I've" · "gone" (ahead) · D7 (no words)
    const text = "[C:1][:3]to see I've [^0.5]gone[D7:4]"
    expect(sung(text, 2)).toBe(2)
    expect(sung(text, 3)).toBe(2)
  })

  it('punctuation alone is not words', () => {
    expect(sung("[C:1][:3]to see I've [^0.5]gone[D7:4].", 3)).toBe(2)
  })

  it('a cell with words is its own', () => {
    expect(sung('[C:2]Hola [G:2]mundo', 1)).toBe(1)
    expect(sung('[C:2]Hola [G:2]mundo', 0)).toBe(0)
  })

  it('before anything is sung in the line, it is the playing cell', () => {
    expect(sung("[C:1][:3]to see I've [^0.5]gone[D7:4]", 0)).toBe(0)
  })

  it('a held word goes on over several empty cells', () => {
    expect(sung('[C:2]Hola [D:1][E:1]', 2)).toBe(0)
  })
})
