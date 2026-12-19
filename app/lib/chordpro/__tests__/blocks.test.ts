import { describe, expect, it } from 'vitest'
import { parseChordPro } from '../parser'
import { blockInsertion, type BlockContext, type BlockId } from '../blocks'

const context: BlockContext = { key: 'Cm', beatsPerBar: 4 }

/** Applies a block to `text` at `position` (default: the end) and gives back the new text and the cursor. */
function apply(block: BlockId, text: string, position = text.length, over: Partial<BlockContext> = {}) {
  const result = blockInsertion(block, text, position, { ...context, ...over })
  if (!result) return null
  return { text: text.slice(0, result.from) + result.insert + text.slice(result.to), cursor: result.cursor }
}

describe('blockInsertion — parts', () => {
  it('turns the empty line the cursor is on into the part, with the cursor under it', () => {
    const done = apply('verse', '')
    expect(done).toEqual({ text: '[Verse]\n', cursor: 8 })
    expect(done!.text.slice(done!.cursor)).toBe('')
  })

  it('goes after the line the cursor is on, with a blank line between', () => {
    expect(apply('chorus', '[Am]Hola mundo')?.text).toBe('[Am]Hola mundo\n\n[Chorus]\n')
    expect(apply('bridge', 'uno\ndos\ntres', 5)?.text).toBe('uno\ndos\n\n[Bridge]\n\ntres')
  })

  it('puts the cursor where the lyrics of the new part start', () => {
    const done = apply('verse', 'Hola')!
    expect(done.text.slice(0, done.cursor)).toBe('Hola\n\n[Verse]\n')
  })

  it('writes an instrumental part with four bars on the key', () => {
    expect(apply('instrumental', '')?.text).toBe('[Instrumental | 4 bars]\nCm | Fm | G7 | Cm |\n')
    expect(apply('instrumental', '', 0, { key: 'G' })?.text).toBe('[Instrumental | 4 bars]\nG | C | D | G |\n')
  })

  it('writes a common progression when the song has no key', () => {
    expect(apply('instrumental', '', 0, { key: undefined })?.text).toBe('[Instrumental | 4 bars]\nC | G | Am | F |\n')
  })

  it('leaves the cursor at the end of the bars, to change them', () => {
    const done = apply('instrumental', 'Hola')!
    expect(done.text.slice(0, done.cursor)).toBe('Hola\n\n[Instrumental | 4 bars]\nCm | Fm | G7 | Cm |')
  })

  it('what it writes is understood as an instrumental part with its four bars', () => {
    const song = parseChordPro(apply('instrumental', '')!.text)
    const part = song.lines.find((line) => line.type === 'instrumental')
    expect(part?.type === 'instrumental' && part.section.chordBars.map((bar) => bar.chord)).toEqual(['Cm', 'Fm', 'G7', 'Cm'])
  })
})

describe('blockInsertion — levare', () => {
  it('goes at the start of the line it is on', () => {
    expect(apply('levare', 'Hola mundo', 5)).toEqual({ text: '[^1]Hola mundo', cursor: 4 })
  })
  it('is written as a cell on a line of bars', () => {
    expect(apply('levare', 'Am | G |', 3)?.text).toBe('^1 Am | G |')
  })
  it('does nothing on a line that already has one', () => {
    expect(apply('levare', '[^1.5]Hola')).toBeNull()
    expect(apply('levare', '^2 Am | G |')).toBeNull()
  })
})

describe('blockInsertion — silence', () => {
  it('is half a bar where the cursor is, in a lyric', () => {
    expect(apply('silence', 'Hola mundo', 4)?.text).toBe('Hola[N.C.:2] mundo')
    expect(apply('silence', 'Hola', 4, { beatsPerBar: 3 })?.text).toBe('Hola[N.C.:2]')
    expect(apply('silence', 'Hola', 4, { beatsPerBar: 6 })?.text).toBe('Hola[N.C.:3]')
  })
  it('is a cell among bars', () => {
    expect(apply('silence', 'Am |')?.text).toBe('Am | N.C. | ')
    expect(apply('silence', 'Am | G')?.text).toBe('Am | G N.C. | ')
  })
})
