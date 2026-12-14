import { describe, it, expect } from 'vitest'
import { createSongTimeline } from '../calculator'
import { chordEventAt, chordEvents } from '../chordEvents'

const options = { defaultBarsPerLine: 2, defaultBeatsPerChord: 4, intelligentEstimation: false }

describe('chordEvents', () => {
  it('times every chord like the player: bars, lyric chords and repeats', () => {
    const lyrics = [
      '[Intro | 2 bars]',
      'C | G 2 | D 2 |',
      '',
      '[Verse]',
      '[Am]Hola que [F]tal',
      '[C:2]Uno [G:6]dos',
      '[Coda | 2 bars]',
      'Em | Am | x2',
      '[N.C.]Silencio [D]ya',
    ].join('\n')
    const timeline = createSongTimeline(lyrics, 120, '4/4', options)
    expect(chordEvents(timeline)).toEqual([
      { chord: 'C', startBeat: 0, durationBeats: 4 },
      { chord: 'G', startBeat: 4, durationBeats: 2 },
      { chord: 'D', startBeat: 6, durationBeats: 2 },
      // Lyric line without beats: 2 bars split evenly.
      { chord: 'Am', startBeat: 8, durationBeats: 4 },
      { chord: 'F', startBeat: 12, durationBeats: 4 },
      // Explicit beats.
      { chord: 'C', startBeat: 16, durationBeats: 2 },
      { chord: 'G', startBeat: 18, durationBeats: 6 },
      // ×2 repeat.
      { chord: 'Em', startBeat: 24, durationBeats: 4 },
      { chord: 'Am', startBeat: 28, durationBeats: 4 },
      { chord: 'Em', startBeat: 32, durationBeats: 4 },
      { chord: 'Am', startBeat: 36, durationBeats: 4 },
      // [N.C.] is a cell of silence: the line's 2 bars are split between it and D.
      { chord: 'D', startBeat: 44, durationBeats: 4 },
    ])
  })

  it('is empty without a timeline', () => {
    expect(chordEvents(null)).toEqual([])
  })
})

describe('chordEventAt', () => {
  const events = [
    { chord: 'C', startBeat: 0, durationBeats: 4 },
    { chord: 'G', startBeat: 4, durationBeats: 2 },
  ]

  it('finds the chord sounding at a beat (start inclusive)', () => {
    expect(chordEventAt(events, 0)?.chord).toBe('C')
    expect(chordEventAt(events, 3.9)?.chord).toBe('C')
    expect(chordEventAt(events, 4)?.chord).toBe('G')
    expect(chordEventAt(events, 6)).toBeNull()
  })
})

describe('chordEvents with a tie [:N]', () => {
  const events = (lyrics: string) => chordEvents(createSongTimeline(lyrics, 120, '4/4', options))

  it('the chord before goes on through the tie: played once, for all its beats', () => {
    expect(events('[C:2] [:2]Hola mundo [G:4]que tal')).toEqual([
      { chord: 'C', startBeat: 0, durationBeats: 4 },
      { chord: 'G', startBeat: 4, durationBeats: 4 },
    ])
  })

  it('a line that starts with a tie holds the last chord of the line before', () => {
    expect(events('[C:4]Uno\n[:2]dos [G:2]tres')).toEqual([
      { chord: 'C', startBeat: 0, durationBeats: 6 },
      { chord: 'G', startBeat: 6, durationBeats: 2 },
    ])
  })

  it('several ties in a row add up', () => {
    expect(events('[Am:1] [:1]a [:2]b')).toEqual([{ chord: 'Am', startBeat: 0, durationBeats: 4 }])
  })

  it('a tie with nothing before it is silence', () => {
    expect(events('[:2]Hola [D:2]ya')).toEqual([{ chord: 'D', startBeat: 2, durationBeats: 2 }])
  })

  it('the line lasts the beats of its chords and ties', () => {
    const timeline = createSongTimeline('[C:2] [:2]Hola [G:4]ya\n[D:4]fin', 120, '4/4', options)
    expect(timeline.elements[0].durationBeats).toBe(8)
    expect(timeline.elements[1].startBeat).toBe(8)
  })
})

describe('chordEvents with words ahead of the chord [^N]', () => {
  it('the chords keep their place: C until the bar line, D7 on it', () => {
    const timeline = createSongTimeline("[C:1][:3]to see I've [^0.5]gone[D7:4]", 120, '4/4', options)
    expect(chordEvents(timeline)).toEqual([
      { chord: 'C', startBeat: 0, durationBeats: 4 },
      { chord: 'D7', startBeat: 4, durationBeats: 4 },
    ])
    expect(timeline.elements[0].durationBeats).toBe(8)
  })
})

describe('chordEvents with a cell of no chord (N.C.)', () => {
  const events = (lyrics: string) => chordEvents(createSongTimeline(lyrics, 120, '4/4', options))

  it('an intro that starts with an empty bar: the chords come in at its end', () => {
    const lyrics = '[Intro | 5 bars]\nN.C. 4 | Am | G | F | E |\n\n[Am:4]Hola [G:4]mundo'
    const timeline = createSongTimeline(lyrics, 120, '4/4', options)
    expect(chordEvents(timeline).slice(0, 3)).toEqual([
      { chord: 'Am', startBeat: 4, durationBeats: 4 },
      { chord: 'G', startBeat: 8, durationBeats: 4 },
      { chord: 'F', startBeat: 12, durationBeats: 4 },
    ])
    // 5 bars of intro, then the verse.
    expect(timeline.elements[0].durationBeats).toBe(20)
    expect(timeline.elements[1].startBeat).toBe(20)
  })

  it('the empty bar plays nothing and does not hold the chord before it', () => {
    expect(events('[Intro | 3 bars]\nAm | N.C. | G |')).toEqual([
      { chord: 'Am', startBeat: 0, durationBeats: 4 },
      { chord: 'G', startBeat: 8, durationBeats: 4 },
    ])
  })

  it('a tie after it does not stretch the chord before the silence', () => {
    expect(events('[Intro | 2 bars]\nAm | N.C. |\n[:2]Hola [G:2]mundo')).toEqual([
      { chord: 'Am', startBeat: 0, durationBeats: 4 },
      { chord: 'G', startBeat: 10, durationBeats: 2 },
    ])
  })

  it('is not an anacrusis, even with a short rest: it starts the bar count at the start', () => {
    const timeline = createSongTimeline('[Intro | 2 bars]\nN.C. | Am |', 120, '4/4', options)
    expect(chordEvents(timeline)).toEqual([{ chord: 'Am', startBeat: 4, durationBeats: 4 }])
  })
})

describe('chordEvents with [N.C.] in a lyric line', () => {
  const timelineOf = (lyrics: string) => createSongTimeline(lyrics, 120, '4/4', options)

  it('the rest does not sound, and the line lasts all its beats', () => {
    const timeline = timelineOf('[C:2]Hola [N.C.:2]pausa [G:4]mundo')
    expect(chordEvents(timeline)).toEqual([
      { chord: 'C', startBeat: 0, durationBeats: 2 },
      { chord: 'G', startBeat: 4, durationBeats: 4 },
    ])
    expect(timeline.elements[0].durationBeats).toBe(8)
  })

  it('a tie after the rest does not stretch the chord before it', () => {
    expect(chordEvents(timelineOf('[C:2]Hola [N.C.:1][:1]pausa [G:4]mundo'))).toEqual([
      { chord: 'C', startBeat: 0, durationBeats: 2 },
      { chord: 'G', startBeat: 4, durationBeats: 4 },
    ])
  })

  it('without beats it takes its share of the line, like any chord', () => {
    expect(chordEvents(timelineOf('[C]Hola [N.C.]pausa [G]mundo \n[D]fin'))).toEqual([
      { chord: 'C', startBeat: 0, durationBeats: 8 / 3 },
      { chord: 'G', startBeat: 16 / 3, durationBeats: 8 / 3 },
      { chord: 'D', startBeat: 8, durationBeats: 8 },
    ])
  })
})
