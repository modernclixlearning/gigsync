import { describe, it, expect } from 'vitest'
import { parseChordPro } from '../parser'
import { serializeLyricLine } from '../serializer'
import { lastPickupPart, pickupPartAt, pickupSegments } from '../pickup'
import { lastSungCellIndex } from '../cellOps'

const lyric = (text: string) => {
  const line = parseChordPro(text).lines[0]
  if (line.type !== 'lyric') throw new Error('not a lyric line')
  return line
}

describe('a levare split in parts: [^0.5]the [^0.5]sun[C:2]', () => {
  const text = '[^0.5]the [^0.5]sun[C:2] [Csus9:2] [F:2] [C:2]'

  it('is one levare of 1 beat, in two parts of half a beat', () => {
    const line = lyric(text)
    expect(line.text.startsWith('the sun')).toBe(true)
    expect(line.pickupBeats).toBe(1)
    expect(line.pickupParts).toEqual([
      { position: 0, beats: 0.5 },
      { position: 4, beats: 0.5 },
    ])
    // The chords keep their beats: the levare only times the words.
    expect(line.chords.map((c) => [c.chord, c.beats])).toEqual([['C', 2], ['Csus9', 2], ['F', 2], ['C', 2]])
  })

  it('cuts the words into its parts', () => {
    expect(pickupSegments(lyric(text))).toEqual(['the ', 'sun'])
  })

  it('sings "the" for the first half beat and "sun" for the second', () => {
    const line = lyric(text)
    expect(pickupPartAt(line, 0)).toBe(0)
    expect(pickupPartAt(line, 0.49)).toBe(0)
    expect(pickupPartAt(line, 0.5)).toBe(1)
    expect(pickupPartAt(line, 0.99)).toBe(1)
    expect(pickupPartAt(line, 3)).toBe(1)
    expect(lastPickupPart(line)).toBe(1)
  })

  it('is written back the way it was typed', () => {
    expect(serializeLyricLine(lyric(text))).toBe(text)
    expect(serializeLyricLine(lyric('[^1]Oh [^0.5]my [^1.5]love [G:4]yes'))).toBe('[^1]Oh [^0.5]my [^1.5]love [G:4]yes')
  })

  it('a single mark is the levare as before: no parts', () => {
    const line = lyric('[^1.5]I [E6:4]love her')
    expect(line.pickupBeats).toBe(1.5)
    expect(line.pickupParts).toBeUndefined()
    expect(pickupSegments(line)).toEqual(['I '])
    expect(pickupPartAt(line, 1)).toBe(0)
    expect(serializeLyricLine(line)).toBe('[^1.5]I [E6:4]love her')
  })
})

describe('held or not: what is under the first chord decides', () => {
  it('no words under the chords: nothing of the line is sung, so the levare stays lit', () => {
    const line = lyric('[^0.5]the [^0.5]sun[C:2] [Csus9:2] [F:2] [C:2]')
    for (const i of [0, 1, 2, 3]) expect(lastSungCellIndex(line.text, line.chords, i)).toBeNull()
  })

  it('words under the chord: they take over as soon as it comes in', () => {
    const line = lyric('[^0.5]the [^0.5]sun[C:2]shines [F:2]bright')
    expect(lastSungCellIndex(line.text, line.chords, 0)).toBe(0)
  })

  it('held for part of the chord, with a tie: [C:1][:1]shines', () => {
    const line = lyric('[^0.5]the [^0.5]sun[C:1][:1]shines [F:2]bright')
    expect(lastSungCellIndex(line.text, line.chords, 0)).toBeNull()
    expect(lastSungCellIndex(line.text, line.chords, 1)).toBe(1)
  })
})
