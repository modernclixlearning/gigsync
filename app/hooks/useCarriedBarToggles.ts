import { useCallback, useState } from 'react'
import type { PlayerBarToggles } from '~/hooks/useSongs'

/**
 * Remembers the controls-bar buttons (show chords, metronome sound, chord
 * sound) as the song being played left them, so the next song of a setlist
 * opens with the same ones on or off. `toggles` is undefined until the first
 * song reports, so that one starts with the defaults.
 */
export function useCarriedBarToggles(): {
  toggles: PlayerBarToggles | undefined
  onChange: (next: PlayerBarToggles) => void
} {
  const [toggles, setToggles] = useState<PlayerBarToggles | undefined>(undefined)

  const onChange = useCallback((next: PlayerBarToggles) => {
    setToggles((prev) =>
      prev &&
      prev.showChords === next.showChords &&
      prev.isAutoScrollEnabled === next.isAutoScrollEnabled &&
      prev.metronomeSoundEnabled === next.metronomeSoundEnabled &&
      prev.chordSoundEnabled === next.chordSoundEnabled
        ? prev
        : next
    )
  }, [])

  return { toggles, onChange }
}
