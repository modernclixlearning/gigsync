import { describe, it, expect } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useCarriedBarToggles } from '../useCarriedBarToggles'
import { useSongPlayer } from '../useSongs'

describe('useCarriedBarToggles', () => {
  it('starts with nothing, so the first song uses the defaults', () => {
    const { result } = renderHook(() => useCarriedBarToggles())
    expect(result.current.toggles).toBeUndefined()
  })

  it('keeps what the song reports, to hand to the next one', () => {
    const { result } = renderHook(() => useCarriedBarToggles())
    act(() => result.current.onChange({ showChords: false, isAutoScrollEnabled: true, metronomeSoundEnabled: true, chordSoundEnabled: true }))
    expect(result.current.toggles).toEqual({ showChords: false, isAutoScrollEnabled: true, metronomeSoundEnabled: true, chordSoundEnabled: true })
  })

  it('does not change (nor re-render the setlist) when the song reports the same buttons again', () => {
    const { result } = renderHook(() => useCarriedBarToggles())
    act(() => result.current.onChange({ showChords: true, isAutoScrollEnabled: true, metronomeSoundEnabled: true, chordSoundEnabled: false }))
    const first = result.current.toggles
    act(() => result.current.onChange({ showChords: true, isAutoScrollEnabled: true, metronomeSoundEnabled: true, chordSoundEnabled: false }))
    expect(result.current.toggles).toBe(first)
  })

  it('follows each change', () => {
    const { result } = renderHook(() => useCarriedBarToggles())
    act(() => result.current.onChange({ showChords: true, isAutoScrollEnabled: true, metronomeSoundEnabled: true, chordSoundEnabled: true }))
    act(() => result.current.onChange({ showChords: true, isAutoScrollEnabled: true, metronomeSoundEnabled: false, chordSoundEnabled: true }))
    expect(result.current.toggles?.metronomeSoundEnabled).toBe(false)
    expect(result.current.toggles?.chordSoundEnabled).toBe(true)
  })

  it('the next song opens with the buttons the last one left (the setlist flow)', () => {
    const carried = renderHook(() => useCarriedBarToggles())
    const first = renderHook(() => useSongPlayer(carried.result.current.toggles))
    // First song: defaults. The user turns the metronome and the chord sound on and hides the chords.
    expect(first.result.current.state).toMatchObject({ showChords: true, isAutoScrollEnabled: false, metronomeSoundEnabled: false, chordSoundEnabled: false })
    act(() => {
      first.result.current.toggleAutoScroll()
      first.result.current.toggleMetronomeSound()
      first.result.current.toggleChordSound()
      first.result.current.toggleChords()
    })
    const { showChords, isAutoScrollEnabled, metronomeSoundEnabled, chordSoundEnabled } = first.result.current.state
    act(() => carried.result.current.onChange({ showChords, isAutoScrollEnabled, metronomeSoundEnabled, chordSoundEnabled }))
    first.unmount()

    // Next song: a fresh player, started from what was carried.
    const second = renderHook(() => useSongPlayer(carried.result.current.toggles))
    expect(second.result.current.state).toMatchObject({
      showChords: false,
      isAutoScrollEnabled: true,
      metronomeSoundEnabled: true,
      chordSoundEnabled: true,
    })
  })
})

describe('useSongPlayer initial buttons', () => {
  it('defaults when nothing is carried over', () => {
    const { result } = renderHook(() => useSongPlayer())
    expect(result.current.state).toMatchObject({ showChords: true, isAutoScrollEnabled: false, metronomeSoundEnabled: false, chordSoundEnabled: false })
  })

  it('takes just the ones given, leaving the rest as they were', () => {
    const { result } = renderHook(() => useSongPlayer({ metronomeSoundEnabled: true }))
    expect(result.current.state).toMatchObject({ showChords: true, isAutoScrollEnabled: false, metronomeSoundEnabled: true, chordSoundEnabled: false })
  })

  it('the buttons still toggle after starting from carried values', () => {
    const { result } = renderHook(() => useSongPlayer({ metronomeSoundEnabled: true }))
    act(() => result.current.toggleMetronomeSound())
    expect(result.current.state.metronomeSoundEnabled).toBe(false)
  })
})
