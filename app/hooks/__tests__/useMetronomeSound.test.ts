/**
 * Tests for useMetronomeSound: clicks are scheduled at the Transport loop's
 * audio time (not "now" from a React effect), with the accent on downbeats.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook } from '@testing-library/react'

const tone = vi.hoisted(() => {
  const synths: { triggerAttackRelease: ReturnType<typeof vi.fn>; dispose: ReturnType<typeof vi.fn> }[] = []
  const loops: { callback: (time: number) => void; interval: string; start: ReturnType<typeof vi.fn>; dispose: ReturnType<typeof vi.fn> }[] = []
  const transport = {
    PPQ: 192,
    timeSignature: 4,
    getTicksAtTime: vi.fn((time: number) => time * 192),
  }
  return { synths, loops, transport }
})

vi.mock('tone', () => ({
  Synth: vi.fn().mockImplementation(() => {
    const synth = {
      volume: { value: 0 },
      toDestination() {
        return synth
      },
      triggerAttackRelease: vi.fn(),
      dispose: vi.fn(),
    }
    tone.synths.push(synth)
    return synth
  }),
  Loop: vi.fn().mockImplementation((callback: (time: number) => void, interval: string) => {
    const loop = { callback, interval, start: vi.fn(), dispose: vi.fn() }
    tone.loops.push(loop)
    return loop
  }),
  getTransport: vi.fn(() => tone.transport),
  gainToDb: vi.fn((gain: number) => 20 * Math.log10(gain)),
  now: vi.fn(() => 999),
}))

import { beatInBarAt, clickPhaseBeats, isDownbeat, useMetronomeSound } from '../useMetronomeSound'

describe('isDownbeat', () => {
  it('accents the first quarter of each 4/4 bar', () => {
    expect([0, 1, 2, 3, 4, 5].map((q) => isDownbeat(q * 192, 192, 4))).toEqual([
      true, false, false, false, true, false,
    ])
  })

  it('uses Tone measure length in quarters (6/8 = 3)', () => {
    expect([0, 1, 2, 3].map((q) => isDownbeat(q * 192, 192, 3))).toEqual([true, false, false, true])
  })

  it('an anacrusis moves the bar lines: with two beats of pickup the 1 falls on beat 2, then 6', () => {
    expect([0, 1, 2, 3, 4, 5, 6].map((q) => isDownbeat(q * 192, 192, 4, 2))).toEqual([
      false, false, true, false, false, false, true,
    ])
    // One beat of pickup in 3/4: the 1 falls on beat 2.
    expect([0, 1, 2, 3].map((q) => isDownbeat(q * 192, 192, 3, 1))).toEqual([false, false, true, false])
  })

  it('tolerates tick rounding around the bar line', () => {
    expect(isDownbeat(4 * 192 - 1, 192, 4)).toBe(true)
    expect(isDownbeat(4 * 192 + 1, 192, 4)).toBe(true)
  })
})

describe('clickPhaseBeats', () => {
  it('is 0 when the bar lines fall on whole beats', () => {
    expect([0, 1, 2, 3, 4].map(clickPhaseBeats)).toEqual([0, 0, 0, 0, 0])
  })

  it('puts the grid half a beat in for an offset of 2.5 (a fill that comes in on the "and" of 3)', () => {
    expect(clickPhaseBeats(2.5)).toBe(0.5)
    expect(clickPhaseBeats(0.5)).toBe(0.5)
    expect(clickPhaseBeats(1.25)).toBe(0.75)
    expect(clickPhaseBeats(2.75)).toBe(0.25)
  })

  it('shrugs off float noise', () => {
    expect(clickPhaseBeats(2.0000001)).toBe(0)
    expect(clickPhaseBeats(2.9999999)).toBe(0)
  })
})

describe('beatInBarAt', () => {
  it('counts the quarter within the bar', () => {
    expect([0, 1, 2, 3, 4, 5].map((q) => beatInBarAt(q * 192, 192, 3))).toEqual([0, 1, 2, 0, 1, 2])
    expect(beatInBarAt(6 * 192 - 1, 192, 6)).toBe(0)
    expect(beatInBarAt(3 * 192 + 1, 192, 6)).toBe(3)
  })
})

describe('useMetronomeSound', () => {
  beforeEach(() => {
    tone.synths.length = 0
    tone.loops.length = 0
  })

  it('does nothing while disabled', () => {
    renderHook(() => useMetronomeSound({ enabled: false, isPlaying: true }))
    expect(tone.loops).toHaveLength(0)
  })

  it('clicks at the volume it is given; 0 is silent rather than broken', () => {
    const { rerender } = renderHook(({ volume }) => useMetronomeSound({ enabled: true, isPlaying: true, volume }), {
      initialProps: { volume: 0.1 },
    })
    const synth = tone.synths[0] as unknown as { volume: { value: number } }
    expect(synth.volume.value).toBeCloseTo(-20, 1)
    rerender({ volume: 0 })
    expect(Number.isFinite(synth.volume.value)).toBe(true)
    expect(synth.volume.value).toBeLessThan(-60)
  })

  it('schedules each click at the loop audio time, accenting downbeats', () => {
    renderHook(() => useMetronomeSound({ enabled: true, isPlaying: true }))
    expect(tone.loops).toHaveLength(1)
    const [loop] = tone.loops
    expect(loop.interval).toBe('4n')
    expect(loop.start).toHaveBeenCalledWith(0)

    // Ticks = time * PPQ in the mock, so time N is quarter N.
    loop.callback(4)
    loop.callback(5)

    const synth = tone.synths[0]
    expect(synth.triggerAttackRelease).toHaveBeenNthCalledWith(1, 1200, '32n', 4, 1)
    expect(synth.triggerAttackRelease).toHaveBeenNthCalledWith(2, 800, '32n', 5, 1)
  })

  it('accents the 1st and 4th beat of a 6/8 song (Tone measures it as 6 quarters)', () => {
    tone.transport.timeSignature = 6
    try {
      renderHook(() => useMetronomeSound({ enabled: true, isPlaying: true, timeSignature: '6/8' }))
      const [loop] = tone.loops
      for (let q = 6; q < 12; q++) loop.callback(q)
      const calls = tone.synths[0].triggerAttackRelease.mock.calls
      expect(calls.map((call) => call[0])).toEqual([1200, 800, 800, 1200, 800, 800])
      expect(calls.map((call) => call[3])).toEqual([1, 1, 1, 0.75, 1, 1])
    } finally {
      tone.transport.timeSignature = 4
    }
  })

  it('counts the groups of a 6/8 song from the first full bar when it starts with a pickup', () => {
    tone.transport.timeSignature = 6
    try {
      renderHook(() => useMetronomeSound({ enabled: true, isPlaying: true, timeSignature: '6/8', barOffsetBeats: 2 }))
      // With an offset of 2 the bar line falls on beat 4; the groups start on beats 1, 4 (bar line) and 7.
      for (let q = 0; q < 9; q++) tone.loops[0].callback(q)
      const calls = tone.synths[0].triggerAttackRelease.mock.calls
      expect(calls.map((call) => call[0])).toEqual([800, 1200, 800, 800, 1200, 800, 800, 1200, 800])
      expect(calls[4][3]).toBe(1)
      expect(calls[1][3]).toBe(0.75)
      expect(calls[7][3]).toBe(0.75)
    } finally {
      tone.transport.timeSignature = 4
    }
  })

  it('keeps only the first beat of a 6/4 bar accented', () => {
    tone.transport.timeSignature = 6
    try {
      renderHook(() => useMetronomeSound({ enabled: true, isPlaying: true, timeSignature: '6/4' }))
      for (let q = 6; q < 12; q++) tone.loops[0].callback(q)
      expect(tone.synths[0].triggerAttackRelease.mock.calls.map((call) => call[0])).toEqual([
        1200, 800, 800, 800, 800, 800,
      ])
    } finally {
      tone.transport.timeSignature = 4
    }
  })

  it('accents the 1 of the first complete bar when the song starts with an incomplete one', () => {
    renderHook(() => useMetronomeSound({ enabled: true, isPlaying: true, barOffsetBeats: 2 }))
    const [loop] = tone.loops
    // Time N is quarter N: beats 0 and 1 are the pickup, the 1 is beat 2.
    loop.callback(0)
    loop.callback(1)
    loop.callback(2)
    loop.callback(3)
    const synth = tone.synths[0]
    expect(synth.triggerAttackRelease.mock.calls.map((call: unknown[]) => call[0])).toEqual([800, 800, 1200, 800])
  })

  it('starts its quarter-note loop on the beats of the bar: half a beat in after a fill on the "and" of 3', () => {
    renderHook(() => useMetronomeSound({ enabled: true, isPlaying: true, barOffsetBeats: 2.5 }))
    // PPQ is 192 in the mock: half a beat is 96 ticks.
    expect(tone.loops[0].start).toHaveBeenCalledWith('96i')
  })

  it('re-places the loop when the incomplete first bar changes, and leaves it alone otherwise', () => {
    const { rerender } = renderHook(
      (props: { barOffsetBeats: number; volume: number }) => useMetronomeSound({ enabled: true, isPlaying: true, ...props }),
      { initialProps: { barOffsetBeats: 2, volume: 0.5 } }
    )
    expect(tone.loops).toHaveLength(1)
    expect(tone.loops[0].start).toHaveBeenCalledWith(0)
    // Another whole-beat offset or a volume change does not rebuild the loop.
    rerender({ barOffsetBeats: 3, volume: 0.7 })
    expect(tone.loops).toHaveLength(1)
    // A half-beat offset does.
    rerender({ barOffsetBeats: 2.5, volume: 0.7 })
    expect(tone.loops).toHaveLength(2)
    expect(tone.loops[1].start).toHaveBeenCalledWith('96i')
    expect(tone.loops[0].dispose).toHaveBeenCalled()
  })

  it('stays silent while not playing or with the silent sound', () => {
    const { rerender } = renderHook((props: { isPlaying: boolean; sound?: 'classic' | 'silent' }) =>
      useMetronomeSound({ enabled: true, ...props }), {
      initialProps: { isPlaying: false } as { isPlaying: boolean; sound?: 'classic' | 'silent' },
    })
    tone.loops[0].callback(0)

    rerender({ isPlaying: true, sound: 'silent' })
    tone.loops[0].callback(1)

    expect(tone.synths[0].triggerAttackRelease).not.toHaveBeenCalled()
  })

  it('disposes the loop and synth when disabled', () => {
    const { rerender } = renderHook((props: { enabled: boolean }) =>
      useMetronomeSound({ enabled: props.enabled, isPlaying: true }), { initialProps: { enabled: true } })
    rerender({ enabled: false })
    expect(tone.loops[0].dispose).toHaveBeenCalled()
    expect(tone.synths[0].dispose).toHaveBeenCalled()
  })
})
