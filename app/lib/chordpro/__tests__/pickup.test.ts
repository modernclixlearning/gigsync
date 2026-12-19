import { describe, it, expect } from 'vitest'
import { parseChordPro } from '../parser'
import { serializeLyricLine, serializeParsedSong } from '../serializer'
import type { LyricParsedLine } from '../types'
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

describe('an unwritten levare (inferLevares)', () => {
  const lines = (src: string) => parseChordPro(src).lines.filter((l): l is LyricParsedLine => l.type === 'lyric')

  it('takes the words before a first chord that enters mid-verse as a levare, after a line with chords', () => {
    const [first, second] = lines('sabiendo que te que[Cm:4]ría,\nque vos eras mi ale[G7:4]gría')
    expect(first.pickupBeats).toBeUndefined()
    // 7 syllables, two to the beat, but the chord it overlaps lasts 4.
    expect(second).toMatchObject({ pickupBeats: 3.5, pickupAuto: true })
  })

  it('is as long as the words are, but never longer than the chord before it', () => {
    expect(lines('x [Am:2]y\nque vos eras mi ale[G7:4]gría')[1].pickupBeats).toBe(2)
    expect(lines('x [Am:8]y\nque vos eras mi ale[G7:4]gría')[1].pickupBeats).toBe(3.5)
    expect(lines('x [Am:4]y\nque vos eras mi ale mi ale mi ale mi ale[G7:4]gría')[1].pickupBeats).toBe(4)
    expect(lines('x [Am:4]y\nHey [G7:4]you')[1].pickupBeats).toBe(0.5)
  })

  it('leaves alone a line that starts on its chord, one with a levare written, and the first line', () => {
    expect(lines('x [Am:4]y\n[G7:4]que vos')[1].pickupBeats).toBeUndefined()
    expect(lines('x [Am:4]y\n[^1]que vos [G7:4]eras')[1]).toMatchObject({ pickupBeats: 1 })
    expect(lines('x [Am:4]y\n[^1]que vos [G7:4]eras')[1].pickupAuto).toBeUndefined()
    expect(lines('que vos eras mi ale[G7:4]gría')[0].pickupBeats).toBeUndefined()
  })

  it('needs the line before to have chords, in the same run of lyrics', () => {
    expect(lines('solo letra\nque vos [G7:4]eras')[1].pickupBeats).toBeUndefined()
    expect(lines('x [Am:4]y\n\nque vos [G7:4]eras')[1].pickupBeats).toBeUndefined()
  })

  it('is turned off with [^0], and that is what the text keeps', () => {
    const [, second] = lines('x [Am:4]y\n[^0]que vos [G7:4]eras')
    expect(second.pickupBeats).toBeUndefined()
    expect(second.pickupOff).toBe(true)
    expect(second.text).toBe('que vos eras')
    const src = 'x [Am:4]y\n[^0]que vos [G7:4]eras'
    expect(serializeParsedSong(parseChordPro(src).lines)).toBe(src)
  })

  it('is not written back into the text', () => {
    const src = 'sabiendo que te que[Cm:4]ría,\nque vos eras mi ale[G7:4]gría'
    expect(serializeParsedSong(parseChordPro(src).lines)).toBe(src)
  })

  it('becomes a written levare once it is set by hand, and a [^0] once it is turned off', () => {
    const song = parseChordPro('x [Am:4]y\nque vos [G7:4]eras').lines
    const line = song[1] as LyricParsedLine
    const written = serializeParsedSong([song[0], { ...line, pickupBeats: 1, pickupAuto: undefined }])
    expect(written).toBe('x [Am:4]y\n[^1]que vos [G7:4]eras')
    const off = serializeParsedSong([song[0], { ...line, pickupBeats: undefined, pickupAuto: undefined, pickupOff: true }])
    expect(off).toBe('x [Am:4]y\n[^0]que vos [G7:4]eras')
  })
})
