import { useCallback, useEffect, useRef, useState } from 'react'
import * as Tone from 'tone'
import { countInBeats } from '~/lib/playback'
import { ACCENT_VELOCITY, beatAccent, beatCountLabel, meterOf } from '~/lib/metronome/beatAccent'

const ACCENT_HZ = 1200
const NORMAL_HZ = 800
/** Small lead so the first click isn't scheduled in the past. */
const LEAD_SECONDS = 0.05

export interface CountInOptions {
  bpm: number
  beatsPerBar: number
  /** The song's meter ("6/8"): 6/8, 9/8 and 12/8 are counted "1 2 3 1 2 3", accenting each group. */
  timeSignature?: string
  bars: number
  /** 0..1, like the player's click. Default 1. */
  volume?: number
  /**
   * The words of a first-line levare are sung over the last `pickupBeats`
   * beats before the song starts, with no accompaniment: `isPickup` is on for
   * that stretch and its beats are counted (the number is shown) but not
   * clicked, so the click does not step on the voice singing alone.
   */
  pickupBeats?: number
  /**
   * The levare split in parts (`[^0.5]the [^0.5]sun`): the beats of each, in order, adding
   * up to `pickupBeats`. `pickupPart` then says which one is being sung.
   */
  pickupParts?: number[]
  /**
   * The song starts this many beats before the end of the count: it begins with an
   * incomplete bar (an intro fill that comes in on the "and" of 3), whose beats are
   * the last of the bar being counted. The count goes on to the end of the bar —
   * "1, 2, 3, 4" — but the clicks stop where the song starts, so it does not
   * click over its own first notes. Whole beats and halves, shorter than a bar.
   */
  songStartsBeforeEnd?: number
  /**
   * Start the song here: on the downbeat right after the last click or, with
   * `songStartsBeforeEnd`, that many beats earlier.
   */
  onDone: () => void
}

export interface UseCountInReturn {
  /** Beat of the bar being counted (1-based), or null when no count-in is running. */
  count: number | null
  isCountingIn: boolean
  /** True while the levare of the first line is being sung (the last `pickupBeats` of the count). */
  isPickup: boolean
  /** The part of the levare being sung, with `pickupParts`; null otherwise. */
  pickupPart: number | null
  start: (options: CountInOptions) => Promise<void>
  cancel: () => void
}

/**
 * Metronome count-in before playback ("Play con precuenta"): whole bars of
 * clicks at the song's tempo, accent on each downbeat (and on each group of
 * three in 6/8, 9/8 and 12/8, which are counted "1 2 3 1 2 3"). The clicks are
 * scheduled on the audio clock, and the UI number and `onDone` are timed
 * against that same clock, so the song starts right on the next downbeat.
 * The last `pickupBeats` beats (a levare) are counted in silence.
 */
export function useCountIn(): UseCountInReturn {
  const [count, setCount] = useState<number | null>(null)
  const [isCountingIn, setIsCountingIn] = useState(false)
  const [isPickup, setIsPickup] = useState(false)
  const [pickupPart, setPickupPart] = useState<number | null>(null)
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([])
  const synthRef = useRef<Tone.Synth | null>(null)

  const cancel = useCallback(() => {
    timersRef.current.forEach(clearTimeout)
    timersRef.current = []
    synthRef.current?.dispose()
    synthRef.current = null
    setCount(null)
    setIsCountingIn(false)
    setIsPickup(false)
    setPickupPart(null)
  }, [])

  const start = useCallback(
    async ({ bpm, beatsPerBar, timeSignature, bars, volume = 1, pickupBeats, pickupParts, songStartsBeforeEnd, onDone }: CountInOptions) => {
      cancel()
      if (Tone.context.state !== 'running') await Tone.start()

      const synth = new Tone.Synth({
        oscillator: { type: 'sine' },
        envelope: { attack: 0.001, decay: 0.1, sustain: 0, release: 0.1 },
      }).toDestination()
      synth.volume.value = Tone.gainToDb(Math.max(0.0001, volume))
      synthRef.current = synth
      setIsCountingIn(true)

      const perBar = Math.max(1, Math.round(beatsPerBar))
      // Whole bars, and never shorter than the levare that is sung at the end of it.
      const total = Math.max(countInBeats(perBar, bars), Math.ceil((pickupBeats ?? 0) / perBar) * perBar)
      const interval = 60 / Math.max(1, bpm)
      const { unit } = meterOf(timeSignature ?? '4/4')
      const t0 = Tone.now() + LEAD_SECONDS
      const msUntil = (audioTime: number) => Math.max(0, (audioTime - Tone.now()) * 1000)

      // From this beat on the levare is sung: counted, but not clicked.
      const pickupFrom = pickupBeats && pickupBeats > 0 ? Math.max(0, total - pickupBeats) : total
      // From this beat on the song itself is playing (an incomplete first bar over the end of the count).
      const headStart = songStartsBeforeEnd && songStartsBeforeEnd > 0 && songStartsBeforeEnd < total ? songStartsBeforeEnd : 0
      const songStartsAt = total - headStart
      const clickUntil = Math.min(pickupFrom, songStartsAt)
      for (let i = 0; i < total; i++) {
        const at = t0 + i * interval
        const beatInBar = i % perBar
        const number = beatCountLabel(beatInBar, perBar, unit)
        if (i < clickUntil - 1e-9) {
          const accent = beatAccent(beatInBar, perBar, unit)
          synth.triggerAttackRelease(accent === 'normal' ? NORMAL_HZ : ACCENT_HZ, '32n', at, ACCENT_VELOCITY[accent])
        }
        timersRef.current.push(setTimeout(() => setCount(number), msUntil(at)))
      }
      if (pickupFrom < total) {
        timersRef.current.push(setTimeout(() => setIsPickup(true), msUntil(t0 + pickupFrom * interval)))
        // Each part of a split levare lights up on its own beat.
        if (pickupParts && pickupParts.length > 1) {
          let at = pickupFrom
          pickupParts.forEach((beats, part) => {
            timersRef.current.push(setTimeout(() => setPickupPart(part), msUntil(t0 + at * interval)))
            at += beats
          })
        }
      }
      // The song comes in before the count is over: start it there, and let the count run out.
      if (headStart > 0) {
        timersRef.current.push(setTimeout(onDone, msUntil(t0 + songStartsAt * interval)))
      }
      timersRef.current.push(
        setTimeout(() => {
          timersRef.current = []
          // Let the last click ring out before freeing the synth.
          const done = synthRef.current
          synthRef.current = null
          setTimeout(() => done?.dispose(), 300)
          setCount(null)
          setIsCountingIn(false)
          setIsPickup(false)
          setPickupPart(null)
          if (headStart === 0) onDone()
        }, msUntil(t0 + total * interval))
      )
    },
    [cancel]
  )

  useEffect(() => cancel, [cancel])

  return { count, isCountingIn, isPickup, pickupPart, start, cancel }
}
