import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useState, useCallback, useEffect } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { useSetlist } from '~/hooks/useSetlist'
import { SongPlayerContent } from '~/components/player/SongPlayerContent'
import { useCarriedBarToggles } from '~/hooks/useCarriedBarToggles'
import { routeHelpers } from '~/lib/routes'
import { PLAYER_PANEL_TABS, type PlayerPanelTab } from '~/components/player/PlayerSidePanel'

export const Route = createFileRoute('/setlists/$setlistId/play')({
  /** `?index=N` opens that song; `?panel=edit` opens its side panel on that tab (once). */
  validateSearch: (search: Record<string, unknown>): { index?: number; panel?: PlayerPanelTab } => {
    const result: { index?: number; panel?: PlayerPanelTab } = {}
    const index = search?.index
    if (typeof index === 'string') {
      const parsed = parseInt(index, 10)
      if (!Number.isNaN(parsed) && parsed >= 0) result.index = parsed
    } else if (typeof index === 'number' && index >= 0) {
      result.index = index
    }
    if (PLAYER_PANEL_TABS.some((tab) => tab.id === search?.panel)) result.panel = search.panel as PlayerPanelTab
    return result
  },
  component: SetlistPlayPage
})

function SetlistPlayPage() {
  const { setlistId } = Route.useParams()
  const { index: searchIndex, panel: searchPanel } = Route.useSearch()
  const navigate = useNavigate()
  const { setlist, songs, isLoading } = useSetlist(setlistId)

  const initialIndex =
    typeof searchIndex === 'number' && searchIndex < songs.length
      ? searchIndex
      : 0

  const [currentIndex, setCurrentIndex] = useState(initialIndex)
  /** Index reached by auto-advance — that song starts by itself. */
  const [autoStartIndex, setAutoStartIndex] = useState<number | null>(null)
  // The bar buttons (show chords, metronome and chord sound) carry over from song to song.
  const barToggles = useCarriedBarToggles()

  // Sync currentIndex when search param changes (e.g. direct navigation)
  useEffect(() => {
    if (typeof searchIndex === 'number' && searchIndex >= 0 && searchIndex < songs.length) {
      setCurrentIndex(searchIndex)
    }
  }, [searchIndex, songs.length])

  // The panel is opened once, on the song the address points at; the address then goes
  // back to the plain one so a reload or a shared link doesn't reopen it.
  const [panelForIndex, setPanelForIndex] = useState(() => (searchPanel ? { index: searchIndex ?? 0, panel: searchPanel } : null))
  useEffect(() => {
    if (searchPanel && songs.length > 0) {
      void navigate({
        ...routeHelpers.setlistPlay(setlistId, searchIndex),
        replace: true,
      })
    }
  }, [searchPanel, songs.length, searchIndex, setlistId, navigate])

  const currentSong = songs[currentIndex]
  const nextSong = songs[currentIndex + 1]

  const handlePrevious = useCallback(() => {
    if (currentIndex > 0) {
      setPanelForIndex(null)
      setCurrentIndex(currentIndex - 1)
      setAutoStartIndex(null)
    }
  }, [currentIndex])

  const handleNext = useCallback(
    (options?: { autoStart?: boolean }) => {
      if (currentIndex < songs.length - 1) {
        setPanelForIndex(null)
        setCurrentIndex(currentIndex + 1)
        setAutoStartIndex(options?.autoStart ? currentIndex + 1 : null)
      }
    },
    [currentIndex, songs.length]
  )

  const handleExit = useCallback(() => {
    navigate(routeHelpers.setlist(setlistId))
  }, [navigate, setlistId])

  if (isLoading) {
    return (
      <div className="min-h-screen bg-[#05060b] flex items-center justify-center">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
      </div>
    )
  }

  if (!setlist || songs.length === 0) {
    return (
      <div className="min-h-screen bg-[#05060b] flex items-center justify-center text-white">
        <div className="text-center">
          <p className="text-xl mb-4">No songs in this setlist</p>
          <button
            onClick={handleExit}
            className="px-4 py-2 bg-primary text-white rounded-xl"
          >
            Go Back
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-[#05060b] text-white">
      <AnimatePresence mode="wait">
        <motion.div
          key={currentSong.id}
          initial={{ opacity: 0, x: 20 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -20 }}
          transition={{ duration: 0.25 }}
        >
          <SongPlayerContent
            song={currentSong}
            initialPanelTab={panelForIndex && panelForIndex.index === currentIndex ? panelForIndex.panel : undefined}
            setlistContext={{
              setlistId,
              setlistName: setlist.name,
              currentIndex,
              totalSongs: songs.length,
              nextSong,
              onPrevious: handlePrevious,
              onNext: handleNext,
              onExit: handleExit,
              autoStart: autoStartIndex === currentIndex,
              barToggles: barToggles.toggles,
              onBarTogglesChange: barToggles.onChange
            }}
          />
        </motion.div>
      </AnimatePresence>

      {/* Keyboard hint */}
      <div className="fixed bottom-4 left-4 text-xs text-slate-600 z-10">
        <span>Espacio: play/pausa • ← →: canción anterior/siguiente • ESC: salir</span>
      </div>
    </div>
  )
}
