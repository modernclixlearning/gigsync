import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, FilePenLine, Gauge, Timer } from 'lucide-react'
import { motion, AnimatePresence } from 'framer-motion'
import { cn } from '~/lib/utils'
import {
  parseChordPro,
  groupLyricLineIndices,
  getTransposedKeyName,
  getTransposedPitchIndex,
  defaultPrefersFlats,
  isAmbiguousPitch,
  displayChordSpelling,
  transposeChord,
} from '~/lib/chordpro'
import { useSong, useSongPlayer, type PlayerBarToggles } from '~/hooks/useSongs'
import { useSetlist } from '~/hooks/useSetlist'
import { useSmartAutoScroll } from '~/hooks/useSmartAutoScroll'
import { useMIDITransportSync } from '~/hooks/useMIDITransportSync'
import { useMetronomeSound } from '~/hooks/useMetronomeSound'
import { useChordPlayback } from '~/hooks/useChordPlayback'
import { useDrumPlayback } from '~/hooks/useDrumPlayback'
import { useTrackPlayback } from '~/hooks/useTrackPlayback'
import { DEFAULT_TRACK_VOICE, activeTakeNotes, isTrackRole, trackVolume, type BandRole, type TrackNote } from '~/lib/audio/bandTracks'
import { bandRoleNotes, withBandRoleNotes } from '~/lib/audio/bandPatterns'
import { TrackEditor } from '~/components/player/TrackEditor'
import { TunerDialog } from '~/components/tuner/TunerDialog'
import { MetronomeDialog } from '~/components/metronome/MetronomeDialog'
import { barPositionAt } from '~/lib/timeline/anacrusis'
import { useLiveMonitor } from '~/hooks/useLiveMonitor'
import { useMIDIAccess } from '~/hooks/useMIDIAccess'
import { loadLiveMonitorPrefs, saveLiveMonitorPrefs, type LiveMonitorPrefs, type MonitorRole } from '~/lib/midi/liveMonitor'
import { BASS_VOICE_LABELS } from '~/lib/audio/bandSound'
import { TRACK_VOICE_LABELS } from '~/lib/audio/bandTracks'
import { defaultKeyboardInput } from '~/components/songs/MIDIRecordPanel'
import { chordEvents } from '~/lib/timeline/chordEvents'
import { useAutoScroll } from '~/components/player/AutoScroll'
import { LyricsDisplay } from '~/components/player/LyricsDisplay'
import { ChordOverlay } from '~/components/player/ChordOverlay'
import { PlayerControls } from '~/components/player/PlayerControls'
import { PlayerAdjustments } from '~/components/player/PlayerAdjustments'
import {
  PlayerSidePanel,
  PLAYER_SIDE_PANEL_OFFSET_CLASS,
  PLAYER_SIDE_PANEL_WIDE_OFFSET_CLASS,
  PLAYER_SIDE_PANEL_SHEET_OFFSET_CLASS,
  type PlayerPanelTab
} from '~/components/player/PlayerSidePanel'
import { SongLiveEditor } from '~/components/player/SongLiveEditor'
import { PlayerSoundSettings } from '~/components/player/PlayerSoundSettings'
import type { SaveTier } from '~/components/profile/SettingsSection'
import { VisualBeat } from '~/components/metronome/VisualBeat'
import { useSettings } from '~/hooks/useSettings'
import { BeatIndicator } from '~/components/player/BeatIndicator'
import { YouTubePlayAlong } from '~/components/player/YouTubePlayAlong'
import { normalizeStartSeconds, parseYouTubeUrl } from '~/lib/youtube'
import type { Song, PlayerOverrideKey, PlayerOverrideValue, PlayerOverrides } from '~/types'
import { DEFAULT_MIDI_CLOCK_SYNC } from '~/types/profile'
import { useCountIn } from '~/hooks/useCountIn'
import { useSpaceToPlay } from '~/hooks/useSpaceToPlay'
import { isSongFinished, resolvePlaybackPreferences } from '~/lib/playback'
import { AutoAdvanceBanner } from '~/components/player/AutoAdvanceBanner'
import { beatHighlightCss, chordColorsCss, pickupHighlightCss } from '~/components/player/beatHighlightCss'
import { lastSungCellIndex, sungCellIndex } from '~/lib/chordpro/cellOps'
import { lastPickupPart, pickupPartAt } from '~/lib/chordpro/pickup'

export interface SetlistContext {
  setlistId: string
  setlistName?: string
  currentIndex: number
  totalSongs: number
  nextSong?: Song
  onPrevious: () => void
  /** `autoStart`: the next song starts by itself (with the count-in) once it's loaded. */
  onNext: (options?: { autoStart?: boolean }) => void
  onExit: () => void
  /** This song was reached by auto-advance: start it with the count-in on load. */
  autoStart?: boolean
  /**
   * The controls-bar buttons (show chords, autoscroll, metronome sound, chord sound) as the
   * previous song left them, so the whole setlist plays with the same ones on.
   * Undefined for the first song: it starts with the defaults.
   */
  barToggles?: Partial<PlayerBarToggles>
  /** Called whenever one of those buttons changes. */
  onBarTogglesChange?: (toggles: PlayerBarToggles) => void
}

export interface SongPlayerContentProps {
  song: Song
  onBack?: () => void
  setlistContext?: SetlistContext
  /** Open the side panel on this tab when the player mounts (e.g. 'edit' from /song/$id/edit). */
  initialPanelTab?: PlayerPanelTab
  /** Delete the song (shown in the Canción tab); omitted inside a setlist. */
  onDelete?: () => void | Promise<void>
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value))


export function SongPlayerContent({
  song,
  onBack,
  setlistContext,
  initialPanelTab,
  onDelete
}: SongPlayerContentProps) {
  const player = useSongPlayer(setlistContext?.barToggles)

  // Report the bar buttons to the setlist so the next song opens with the same ones.
  const onBarTogglesChange = setlistContext?.onBarTogglesChange
  const { showChords, isAutoScrollEnabled, metronomeSoundEnabled, chordSoundEnabled } = player.state
  useEffect(() => {
    onBarTogglesChange?.({ showChords, isAutoScrollEnabled, metronomeSoundEnabled, chordSoundEnabled })
  }, [onBarTogglesChange, showChords, isAutoScrollEnabled, metronomeSoundEnabled, chordSoundEnabled])
  const scrollContainerRef = useRef<HTMLDivElement>(null)
  const { incrementPlayCount, updateSong } = useSong(song.id)
  const { settings, updateSettings, updatePlayerSettings } = useSettings()
  const { setlist, updateSetlist } = useSetlist(setlistContext?.setlistId ?? '')

  // Side panel (Vista / Sonido / Canción): docked next to the song so every
  // change is visible (or audible) on it while being made.
  const [isPanelOpen, setIsPanelOpen] = useState(initialPanelTab !== undefined)
  const [panelTab, setPanelTab] = useState<PlayerPanelTab>(initialPanelTab ?? 'sound')
  /** The song tab can take half the screen, to write the text with the song beside it. */
  const [isPanelWideRequested, setIsPanelWideRequested] = useState(false)
  const isPanelWide = isPanelWideRequested && panelTab === 'edit'
  const isPanelOpenRef = useRef(isPanelOpen)
  isPanelOpenRef.current = isPanelOpen
  const openPanel = useCallback((tab: PlayerPanelTab) => {
    setPanelTab(tab)
    setIsPanelOpen(true)
  }, [])
  const closePanel = useCallback(() => setIsPanelOpen(false), [])

  // Two ways in, one per job: «Editar» in the header (the song itself: the
  // Canción tab) and the sliders in the bottom bar (how it looks and sounds
  // while playing: Vista and Sonido, back on the last one used — Sonido the
  // first time). Each lights up only for its own part; pressing the other
  // switches tab.
  const lastViewTabRef = useRef<Exclude<PlayerPanelTab, 'edit'>>('sound')
  if (panelTab !== 'edit') lastViewTabRef.current = panelTab
  const isEditPanelOpen = isPanelOpen && panelTab === 'edit'
  const isViewPanelOpen = isPanelOpen && panelTab !== 'edit'
  const toggleEditPanel = useCallback(
    () => (isEditPanelOpen ? closePanel() : openPanel('edit')),
    [isEditPanelOpen, closePanel, openPanel]
  )
  const toggleViewPanel = useCallback(
    () => (isViewPanelOpen ? closePanel() : openPanel(lastViewTabRef.current)),
    [isViewPanelOpen, closePanel, openPanel]
  )

  const smartScrollContextWindowPercent =
    settings?.player.smartScrollContextWindow ?? 50
  const smartScrollSmoothness =
    settings?.player.smartScrollSmoothness ?? 70
  const showBeatIndicatorDebug =
    settings?.player.showBeatIndicatorDebug ?? false

  // Apply this song's own control overrides (if any), else the setlist's
  // (if opened from one), else the global defaults saved via "Usar como
  // default", once per song load. Guarded by ref so a later
  // settings/song/setlist refetch (e.g. right after saving) doesn't stomp
  // on a value the user is actively adjusting live.
  const appliedOverridesForSongRef = useRef<string | null>(null)
  useEffect(() => {
    if (!settings) return
    if (appliedOverridesForSongRef.current === song.id) return
    appliedOverridesForSongRef.current = song.id

    const overrides = song.playerOverrides
    const setlistOverrides = setlist?.playerOverrides
    const resolve = <K extends PlayerOverrideKey>(key: K): PlayerOverrideValue<K> | undefined =>
      (overrides?.[key] ?? setlistOverrides?.[key] ?? settings.player[key]) as PlayerOverrideValue<K> | undefined

    const autoScrollSpeed = resolve('autoScrollSpeed')
    if (autoScrollSpeed !== undefined) player.setAutoScrollSpeed(autoScrollSpeed)
    const fontSize = resolve('fontSize')
    if (fontSize !== undefined) player.setFontSize(fontSize)
    const linesPerBlock = resolve('linesPerBlock')
    if (linesPerBlock !== undefined) player.setLinesPerBlock(linesPerBlock)
    const contentWidth = resolve('contentWidth')
    if (contentWidth !== undefined) player.setContentWidth(contentWidth)
    const transpose = resolve('transpose')
    if (transpose !== undefined) player.setTransposeAbsolute(transpose)
    const chordFontSize = resolve('chordFontSize')
    if (chordFontSize !== undefined) player.setChordFontSize(chordFontSize)
    const beatHighlightMode = resolve('beatHighlightMode')
    if (beatHighlightMode !== undefined) player.setBeatHighlightMode(beatHighlightMode)
    const beatHighlightTextColor = resolve('beatHighlightTextColor')
    if (beatHighlightTextColor !== undefined) player.setBeatHighlightTextColor(beatHighlightTextColor)
    const beatHighlightBgColor = resolve('beatHighlightBgColor')
    if (beatHighlightBgColor !== undefined) player.setBeatHighlightBgColor(beatHighlightBgColor)
    const beatHighlightGlowIntensity = resolve('beatHighlightGlowIntensity')
    if (beatHighlightGlowIntensity !== undefined) player.setBeatHighlightGlowIntensity(beatHighlightGlowIntensity)
    const beatHighlightGlowColor = resolve('beatHighlightGlowColor')
    if (beatHighlightGlowColor !== undefined) player.setBeatHighlightGlowColor(beatHighlightGlowColor)
    const chordHighlightMode = resolve('chordHighlightMode')
    if (chordHighlightMode !== undefined) player.setChordHighlightMode(chordHighlightMode)
    const chordTextColor = resolve('chordTextColor')
    if (chordTextColor !== undefined) player.setChordTextColor(chordTextColor)
    const chordBgColor = resolve('chordBgColor')
    if (chordBgColor !== undefined) player.setChordBgColor(chordBgColor)
    const textAlign = resolve('textAlign')
    if (textAlign !== undefined) player.setTextAlign(textAlign)
    const backgroundColor = resolve('backgroundColor')
    if (backgroundColor !== undefined) player.setBackgroundColor(backgroundColor)
    const lyricsTextColor = resolve('lyricsTextColor')
    if (lyricsTextColor !== undefined) player.setLyricsTextColor(lyricsTextColor)
    // player's setters are useCallback-stable; only re-run when the song, the loaded settings, or the setlist overrides change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [song.id, song.playerOverrides, settings, setlist?.playerOverrides])

  const handleSaveControlAsDefault = useCallback(
    (key: PlayerOverrideKey, value: number | string) => {
      void updatePlayerSettings({ [key]: value })
    },
    [updatePlayerSettings]
  )

  const handleSaveControlForSong = useCallback(
    (key: PlayerOverrideKey, value: number | string) => {
      void updateSong({ playerOverrides: { ...song.playerOverrides, [key]: value } })
    },
    [updateSong, song.playerOverrides]
  )

  const canSaveForSetlist = !!setlistContext
  const handleSaveControlForSetlist = useCallback(
    (key: PlayerOverrideKey, value: number | string) => {
      if (!setlistContext) return
      void updateSetlist({ playerOverrides: { ...setlist?.playerOverrides, [key]: value } })
    },
    [setlistContext, updateSetlist, setlist?.playerOverrides]
  )

  // Some settings rows bundle several override keys behind one save button
  // (e.g. beat highlight mode + its two colors, or background + lyrics
  // color) — saving them one key at a time via the handlers above would
  // race, since each call reads the same not-yet-updated `song`/`setlist`
  // snapshot and would clobber the previous key's write.
  const handleSaveControlsAsDefault = useCallback(
    (values: Partial<PlayerOverrides>) => {
      void updatePlayerSettings(values)
    },
    [updatePlayerSettings]
  )

  const handleSaveControlsForSong = useCallback(
    (values: Partial<PlayerOverrides>) => {
      void updateSong({ playerOverrides: { ...song.playerOverrides, ...values } })
    },
    [updateSong, song.playerOverrides]
  )

  const handleSaveControlsForSetlist = useCallback(
    (values: Partial<PlayerOverrides>) => {
      if (!setlistContext) return
      void updateSetlist({ playerOverrides: { ...setlist?.playerOverrides, ...values } })
    },
    [setlistContext, updateSetlist, setlist?.playerOverrides]
  )

  const handleContextWindowChange = useCallback(
    (value: number) => {
      void updatePlayerSettings({
        smartScrollContextWindow: clamp(value, 0, 100)
      })
    },
    [updatePlayerSettings]
  )

  const handleSmoothnessChange = useCallback(
    (value: number) => {
      void updatePlayerSettings({
        smartScrollSmoothness: clamp(value, 0, 100)
      })
    },
    [updatePlayerSettings]
  )

  const handleToggleBeatIndicator = useCallback(() => {
    const current = settings?.player.showBeatIndicatorDebug ?? false
    void updatePlayerSettings({
      showBeatIndicatorDebug: !current
    })
  }, [settings?.player.showBeatIndicatorDebug, updatePlayerSettings])

  const mapSmoothnessToDuration = (smoothness: number): number => {
    const normalized = clamp(smoothness, 0, 100) / 100
    const minDuration = 80
    const maxDuration = 600
    return Math.round(minDuration + (maxDuration - minDuration) * normalized)
  }

  // External sync: follow a DAW's MIDI Clock (opt-in). It drives the one
  // existing Tone.Transport (start time, tempo, phase lock) and the player's
  // play/pause — autoscroll and the metronome keep following that transport,
  // there's no second clock. Callbacks read refs because they fire from MIDI
  // events, outside React's render cycle.
  const midiClockPrefs = settings?.midiClockSync ?? DEFAULT_MIDI_CLOCK_SYNC
  const playerRef = useRef(player)
  playerRef.current = player
  const resetTransportRef = useRef<() => void>(() => {})
  // Bumped whenever the transport restarts from the top, so the play-along
  // video jumps back to its start offset too.
  const [videoRestartKey, setVideoRestartKey] = useState(0)

  const startFromMidi = useCallback((fromTop: boolean) => {
    const p = playerRef.current
    if (fromTop) {
      resetTransportRef.current()
      setVideoRestartKey((k) => k + 1)
    }
    if (!p.state.isPlaying) {
      // togglePlay also turns autoscroll on, which is what runs the transport.
      void p.togglePlay()
    } else if (!p.state.isAutoScrollEnabled) {
      p.toggleAutoScroll()
    }
  }, [])

  const midiClock = useMIDITransportSync({
    enabled: midiClockPrefs.enabled,
    inputName: midiClockPrefs.inputName,
    offsetMs: midiClockPrefs.offsetMs ?? 0,
    onStart: () => startFromMidi(true),
    onContinue: () => startFromMidi(false),
    onStop: () => {
      if (playerRef.current.state.isPlaying) playerRef.current.pause()
    }
  })

  const autoScroll = useSmartAutoScroll({
    lyrics: song.lyrics || '',
    bpm: song.bpm || 120,
    timeSignature: song.timeSignature || '4/4',
    isPlaying: player.state.isPlaying,
    isEnabled: player.state.isAutoScrollEnabled,
    containerRef: scrollContainerRef,
    contextWindowRatio: clamp(smartScrollContextWindowPercent, 0, 100) / 100,
    smoothScrollDuration: mapSmoothnessToDuration(smartScrollSmoothness),
    transportBpm: midiClock.bpm,
    calculationOptions: {
      defaultBarsPerLine: 2,
      defaultBeatsPerChord: 4,
      intelligentEstimation: false
    }
  })

  resetTransportRef.current = autoScroll.reset

  useAutoScroll({
    containerRef: scrollContainerRef,
    isEnabled: autoScroll.hasFallback && player.state.isAutoScrollEnabled,
    speed: player.state.autoScrollSpeed
  })

  const metronomeEnabled =
    player.state.metronomeSoundEnabled &&
    player.state.isAutoScrollEnabled &&
    !autoScroll.hasFallback
  const metronomeIsPlaying =
    player.state.isPlaying &&
    player.state.isAutoScrollEnabled &&
    !autoScroll.hasFallback

  const playbackPrefs = resolvePlaybackPreferences(settings?.player)
  useMetronomeSound({
    enabled: metronomeEnabled,
    isPlaying: metronomeIsPlaying,
    sound: 'classic',
    volume: playbackPrefs.metronomeVolume / 100,
    accentFirst: true,
    timeSignature: song.timeSignature,
    barOffsetBeats: autoScroll.barOffsetBeats
  })

  const parseTimeSignature = (signature: string): number => {
    const [beats] = signature.split('/').map(Number)
    return beats || 4
  }
  const beatsPerBar = parseTimeSignature(song.timeSignature)
  // Bar and beat as a musician counts them: from the first complete bar when the song starts with a pickup.
  const barPosition = barPositionAt(autoScroll.currentBeat, autoScroll.barOffsetBeats, beatsPerBar)

  // ── Transport: restart, count-in, end of song, next song ──────────────────
  const countIn = useCountIn()
  const [isAdvancePending, setIsAdvancePending] = useState(false)
  const autoScrollPlay = autoScroll.play
  const autoScrollReset = autoScroll.reset
  const cancelCountIn = countIn.cancel

  // After a song ends the transport sits on its last beat: playing again
  // (or counting in) starts over from the top instead of stopping at once.
  const isAtEndRef = useRef(false)
  isAtEndRef.current = isSongFinished(autoScroll.currentBeat, autoScroll.totalBeats)
  // A levare on the first line reaches back before the song starts: playing from the top
  // then begins with a lead-in of that many beats, the words lit while it runs.
  const leadInPickup = autoScroll.leadInPickup
  const leadInRef = useRef(leadInPickup)
  leadInRef.current = leadInPickup
  // The parts of that levare (`[^0.5]the [^0.5]sun`), when all of it is sung in the lead-in.
  const leadInPartsRef = useRef<number[] | null>(null)
  leadInPartsRef.current = (() => {
    if (!leadInPickup) return null
    const content = autoScroll.timeline?.elements.find((e) => e.id === leadInPickup.elementId)?.content
    if (!content || !('type' in content) || content.type !== 'lyric') return null
    const parts = content.pickupParts
    return parts && parts.length > 1 && content.pickupBeats === leadInPickup.beats ? parts.map((p) => p.beats) : null
  })()
  const currentBeatRef = useRef(autoScroll.currentBeat)
  currentBeatRef.current = autoScroll.currentBeat
  // A song that starts with an incomplete bar (an intro fill that comes in on the "and" of 3):
  // those are the last beats of the bar the count-in is counting, so the song starts there.
  const anacrusisBeatsRef = useRef(0)
  anacrusisBeatsRef.current = autoScroll.barOffsetBeats > 0 ? beatsPerBar - autoScroll.barOffsetBeats : 0
  const rewindIfFinished = useCallback(() => {
    if (!playerRef.current.state.isPlaying && isAtEndRef.current) {
      autoScrollReset()
      setVideoRestartKey((k) => k + 1)
    }
  }, [autoScrollReset])

  // Back to the top: transport, lyrics and play-along video. Keeps playing if
  // it was playing (reset stops the transport, so it's started again).
  const handleRestart = useCallback(() => {
    cancelCountIn()
    setIsAdvancePending(false)
    autoScrollReset()
    setVideoRestartKey((k) => k + 1)
    scrollContainerRef.current?.scrollTo({ top: 0 })
    window.scrollTo({ top: 0 })
    const p = playerRef.current
    if (p.state.isPlaying && p.state.isAutoScrollEnabled) void autoScrollPlay()
  }, [cancelCountIn, autoScrollReset, autoScrollPlay])

  const countInBpm = midiClock.bpm ?? (song.bpm || 120)
  const startCountIn = useCallback(() => {
    if (playerRef.current.state.isPlaying) return
    setIsAdvancePending(false)
    rewindIfFinished()
    // From the top, a first-line levare is sung over the end of the count, in silence (the
    // click would step on the voice). With the count-in off, the count is still a whole bar
    // — its first beats clicked, the levare's beats not — so the tempo is set before the voice enters.
    const fromTop = isAtEndRef.current || currentBeatRef.current < 0.25
    const pickup = fromTop ? leadInRef.current : null
    const pickupBars = pickup ? Math.ceil(pickup.beats / beatsPerBar) : 1
    // An incomplete first bar plays over the end of the count: "1, 2, 3 (the fill comes in on its second half), 4".
    const anacrusisBeats = fromTop && !pickup ? anacrusisBeatsRef.current : 0
    void countIn.start({
      bpm: countInBpm,
      beatsPerBar,
      timeSignature: song.timeSignature,
      bars: playbackPrefs.countInEnabled ? Math.max(playbackPrefs.countInBars, pickupBars) : pickupBars,
      ...(pickup ? { pickupBeats: pickup.beats } : {}),
      ...(pickup && leadInPartsRef.current ? { pickupParts: leadInPartsRef.current } : {}),
      ...(anacrusisBeats > 0 ? { songStartsBeforeEnd: anacrusisBeats } : {}),
      volume: playbackPrefs.metronomeVolume / 100,
      onDone: () => {
        if (!playerRef.current.state.isPlaying) void playerRef.current.togglePlay()
      },
    })
  }, [countIn.start, countInBpm, beatsPerBar, song.timeSignature, playbackPrefs.countInBars, playbackPrefs.countInEnabled, playbackPrefs.metronomeVolume, rewindIfFinished])

  // The count-in is a toggle, not a separate play: while it's on, every Play
  // (button or space bar) starts with it. Saved in the settings, so it stays
  // on across songs, setlists and reloads.
  const isCountInOn = playbackPrefs.countInEnabled
  const handleToggleCountIn = useCallback(() => {
    if (isCountInOn) cancelCountIn()
    void updatePlayerSettings({ countInEnabled: !isCountInOn })
  }, [isCountInOn, cancelCountIn, updatePlayerSettings])

  const handlePlayPause = useCallback(() => {
    setIsAdvancePending(false)
    // Play during the count stops it, back to where it was — unless the song has already come in
    // (an intro fill over the end of the count): then it is a pause.
    if (countIn.isCountingIn) {
      cancelCountIn()
      return playerRef.current.state.isPlaying ? playerRef.current.togglePlay() : undefined
    }
    // The count-in, or — with it off — the lead-in a first-line levare needs.
    const needsLeadIn = !!leadInRef.current && (isAtEndRef.current || currentBeatRef.current < 0.25)
    if (!playerRef.current.state.isPlaying && (isCountInOn || needsLeadIn)) {
      startCountIn()
      return
    }
    rewindIfFinished()
    return playerRef.current.togglePlay()
  }, [countIn.isCountingIn, cancelCountIn, isCountInOn, startCountIn, rewindIfFinished])

  const hasNextSong = !!setlistContext && setlistContext.currentIndex < setlistContext.totalSongs - 1
  const hasPreviousSong = !!setlistContext && setlistContext.currentIndex > 0
  const goToPreviousSong = useCallback(() => {
    if (!setlistContext || setlistContext.currentIndex <= 0) return
    cancelCountIn()
    setIsAdvancePending(false)
    playerRef.current.pause()
    autoScrollReset()
    setlistContext.onPrevious()
  }, [setlistContext, cancelCountIn, autoScrollReset])
  const goToNextSong = useCallback(
    (autoStart = false) => {
      if (!setlistContext || setlistContext.currentIndex >= setlistContext.totalSongs - 1) return
      cancelCountIn()
      setIsAdvancePending(false)
      playerRef.current.pause()
      autoScrollReset()
      setlistContext.onNext(autoStart ? { autoStart: true } : undefined)
    },
    [setlistContext, cancelCountIn, autoScrollReset]
  )

  // End of the song: stop there (the transport would otherwise keep counting
  // past the last line). In a setlist with auto-advance on, queue the next one.
  const hasSongFinished =
    player.state.isPlaying &&
    player.state.isAutoScrollEnabled &&
    autoScroll.isReady &&
    !autoScroll.hasFallback &&
    isSongFinished(autoScroll.currentBeat, autoScroll.totalBeats)
  useEffect(() => {
    if (!hasSongFinished) return
    playerRef.current.pause()
    if (hasNextSong && playbackPrefs.autoAdvance) setIsAdvancePending(true)
  }, [hasSongFinished, hasNextSong, playbackPrefs.autoAdvance])

  // Reached by auto-advance: start playing once settings and the timeline are
  // loaded (once per song) — with the count-in when the toggle is on.
  const hasAutoStartedRef = useRef(false)
  useEffect(() => {
    if (!setlistContext?.autoStart || hasAutoStartedRef.current) return
    if (!settings || !autoScroll.isReady) return
    hasAutoStartedRef.current = true
    void handlePlayPause()
  }, [setlistContext?.autoStart, settings, autoScroll.isReady, handlePlayPause])

  // Transpose target: which chromatic pitch the song's key lands on, and
  // whether to spell it with sharps or flats. A manual override
  // (transposePreferFlats) wins; otherwise default to whichever spelling
  // has fewer accidentals for that pitch (see defaultPrefersFlats).
  const targetPitchIndex = useMemo(
    () => getTransposedPitchIndex(song.key, player.state.transpose),
    [song.key, player.state.transpose]
  )
  const isTransposeSpellingFlexible = targetPitchIndex !== -1 && isAmbiguousPitch(targetPitchIndex)
  const effectiveUseFlats =
    player.state.transposePreferFlats ??
    (targetPitchIndex === -1 ? false : defaultPrefersFlats(targetPitchIndex))
  const transposeDisplay = getTransposedKeyName(song.key, player.state.transpose, effectiveUseFlats)
  // The chords themselves, played along on the same Transport as the click
  // (only with the smart autoscroll timeline, like the metronome), as shown:
  // transposed and spelled like the sheet.
  const songChordEvents = useMemo(
    () =>
      chordEvents(autoScroll.timeline).map((event) => ({
        ...event,
        chord:
          player.state.transpose !== 0 ? transposeChord(event.chord, player.state.transpose, effectiveUseFlats) : event.chord,
      })),
    [autoScroll.timeline, player.state.transpose, effectiveUseFlats]
  )
  const bandCanSound = player.state.isAutoScrollEnabled && !autoScroll.hasFallback
  // What was written or played note by note moves with the song's key (the drums do not).
  const transposeNotes = useCallback(
    (notes: readonly TrackNote[] | undefined) =>
      player.state.transpose === 0 || !notes
        ? (notes ?? [])
        : notes.map((note) => ({ ...note, pitch: Math.min(127, Math.max(0, note.pitch + player.state.transpose)) })),
    [player.state.transpose]
  )
  // Live takes: while a role has one, it plays instead of the role's pattern.
  const keysTake = song.band?.takes?.keys
  const bassTake = song.band?.takes?.bass
  const keysTakeNotes = useMemo(() => transposeNotes(activeTakeNotes(keysTake)), [transposeNotes, keysTake])
  const bassTakeNotes = useMemo(() => transposeNotes(activeTakeNotes(bassTake)), [transposeNotes, bassTake])
  // Keyboard: the full chord, stereo (it carries its own bass note only when
  // there's no bass channel).
  useChordPlayback({
    enabled: player.state.chordSoundEnabled && bandCanSound,
    isPlaying: metronomeIsPlaying,
    events: songChordEvents,
    volume: playbackPrefs.chordVolume / 100,
    role: 'keys',
    voice: playbackPrefs.keysVoice,
    withBass: !playbackPrefs.bassEnabled,
    rhythm: song.band?.chordRhythm,
    beatsPerBar,
    barOffsetBeats: autoScroll.barOffsetBeats,
    takeNotes: keysTakeNotes,
  })
  // Bass: the root note only, mono.
  useChordPlayback({
    enabled: playbackPrefs.bassEnabled && bandCanSound,
    isPlaying: metronomeIsPlaying,
    events: songChordEvents,
    volume: playbackPrefs.bassVolume / 100,
    role: 'bass',
    voice: playbackPrefs.bassVoice,
    rhythm: song.band?.bassRhythm,
    beatsPerBar,
    barOffsetBeats: autoScroll.barOffsetBeats,
    takeNotes: bassTakeNotes,
  })
  // Mini drum machine.
  useDrumPlayback({
    enabled: playbackPrefs.drumsEnabled && bandCanSound,
    isPlaying: metronomeIsPlaying,
    pattern: playbackPrefs.drumPattern,
    songPattern: song.band?.drums,
    beatsPerBar,
    barOffsetBeats: autoScroll.barOffsetBeats,
    volume: playbackPrefs.drumsVolume / 100,
    takeNotes: activeTakeNotes(song.band?.takes?.drums),
  })

  // Written tracks: the lead melody and the arrangement, transposed with the song.
  const leadNotes = useMemo(() => transposeNotes(song.band?.lead?.notes), [transposeNotes, song.band?.lead?.notes])
  const arrangementNotes = useMemo(
    () => transposeNotes(song.band?.arrangement?.notes),
    [transposeNotes, song.band?.arrangement?.notes]
  )
  useTrackPlayback({
    enabled: bandCanSound && !song.band?.lead?.muted,
    isPlaying: metronomeIsPlaying,
    voice: song.band?.lead?.voice ?? DEFAULT_TRACK_VOICE.lead,
    notes: leadNotes,
    volume: trackVolume(song.band?.lead) / 100,
  })
  useTrackPlayback({
    enabled: bandCanSound && !song.band?.arrangement?.muted,
    isPlaying: metronomeIsPlaying,
    voice: song.band?.arrangement?.voice ?? DEFAULT_TRACK_VOICE.arrangement,
    notes: arrangementNotes,
    volume: trackVolume(song.band?.arrangement) / 100,
  })
  // The tuner, over the song: opening it pauses playback (the mic would hear the band) and
  // leaves the song, the setlist and the place in it as they are.
  const [isTunerOpen, setIsTunerOpen] = useState(false)
  const openTuner = useCallback(() => {
    if (playerRef.current.state.isPlaying) playerRef.current.pause()
    setIsTunerOpen(true)
  }, [])
  // The metronome, over the song: it starts at the song's tempo and meter, runs on its own
  // clock (not the song's transport), and opening it pauses the song so two clicks do not mix.
  const [isMetronomeOpen, setIsMetronomeOpen] = useState(false)
  const openMetronome = useCallback(() => {
    if (playerRef.current.state.isPlaying) playerRef.current.pause()
    setIsMetronomeOpen(true)
  }, [])
  /** The track being written in the full-screen editor, if any. */
  const [editingTrack, setEditingTrack] = useState<BandRole | null>(null)
  const songBandRef = useRef(song.band)
  songBandRef.current = song.band

  // Live monitor: the MIDI controller plays the band's instruments (MIDI is only asked for once it is on).
  const [monitorPrefs, setMonitorPrefs] = useState<LiveMonitorPrefs>(loadLiveMonitorPrefs)
  const updateMonitorPrefs = useCallback((changes: Partial<LiveMonitorPrefs>) => {
    setMonitorPrefs((previous) => {
      const next = { ...previous, ...changes }
      saveLiveMonitorPrefs(next)
      return next
    })
  }, [])
  const monitorMidi = useMIDIAccess(monitorPrefs.enabled)
  const [monitorInputId, setMonitorInputId] = useState<string | null>(null)
  useEffect(() => {
    if (monitorInputId && monitorMidi.inputs.some((input) => input.id === monitorInputId)) return
    setMonitorInputId(defaultKeyboardInput(monitorMidi.inputs)?.id ?? null)
  }, [monitorMidi.inputs, monitorInputId])
  const leadVoice = song.band?.lead?.voice ?? DEFAULT_TRACK_VOICE.lead
  const arrangementVoice = song.band?.arrangement?.voice ?? DEFAULT_TRACK_VOICE.arrangement
  const monitorVolumes: Record<MonitorRole, number> = {
    drums: playbackPrefs.drumsVolume,
    bass: playbackPrefs.bassVolume,
    keys: playbackPrefs.chordVolume,
    lead: trackVolume(song.band?.lead),
    arrangement: trackVolume(song.band?.arrangement),
  }
  const liveMonitor = useLiveMonitor({
    // The track editor has its own monitor, on the track's sound.
    enabled: monitorPrefs.enabled && editingTrack === null,
    access: monitorMidi.access,
    inputId: monitorInputId,
    role: monitorPrefs.role,
    bassVoice: playbackPrefs.bassVoice,
    leadVoice,
    arrangementVoice,
    volume: monitorVolumes[monitorPrefs.role] / 100,
    drumsVolume: playbackPrefs.drumsVolume / 100,
  })

  // The click and the chords play along the smart autoscroll's timeline only.
  const soundUnavailableReason = !player.state.isAutoScrollEnabled
    ? 'La banda (metrónomo, acordes, bajo y batería) suena con el scroll activado (botón de scroll en la barra de abajo).'
    : autoScroll.hasFallback
      ? 'Esta canción no tiene compases para seguir el tempo: el metrónomo, los acordes y la batería no suenan.'
      : undefined
  const saveTranspose = (tier: SaveTier) => {
    const value = player.state.transpose
    if (tier === 'song') handleSaveControlForSong('transpose', value)
    else if (tier === 'setlist') handleSaveControlForSetlist('transpose', value)
    else handleSaveControlAsDefault('transpose', value)
  }

  const handleToggleTransposeSpelling = useCallback(() => {
    player.setTransposePreferFlats(!effectiveUseFlats)
  }, [player.setTransposePreferFlats, effectiveUseFlats])

  // Reading blocks: when linesPerBlock > 1, several consecutive sung lines
  // light up together as one unit (see groupLyricLineIndices) — computed
  // independently from the same inputs ChordOverlay uses, so both agree on
  // where a block starts/ends without any prop plumbing between them.
  const groupMembersByElementId = useMemo(() => {
    const map = new Map<string, string[]>()
    const lineIndexToElementId = autoScroll.lineIndexToElementId
    if (!lineIndexToElementId || player.state.linesPerBlock <= 1) return map
    const parsedForGrouping = parseChordPro(song.lyrics, player.state.transpose)
    const groupOf = groupLyricLineIndices(parsedForGrouping.lines, player.state.linesPerBlock)
    const byGroup = new Map<number, string[]>()
    groupOf.forEach((groupId, lineIndex) => {
      const eid = lineIndexToElementId.get(lineIndex)
      if (!eid) return
      const arr = byGroup.get(groupId) ?? []
      arr.push(eid)
      byGroup.set(groupId, arr)
    })
    byGroup.forEach((eids) => {
      eids.forEach((eid) => map.set(eid, eids))
    })
    return map
  }, [song.lyrics, player.state.transpose, player.state.linesPerBlock, autoScroll.lineIndexToElementId])

  const isSeekEnabled =
    autoScroll.isReady &&
    !autoScroll.hasFallback &&
    player.state.isAutoScrollEnabled

  const handleChordClick = useCallback(
    (elementId: string, chordIndex: number | null) => {
      if (!autoScroll.isReady || autoScroll.hasFallback) return
      autoScroll.seekToElement(elementId, chordIndex ?? undefined)
    },
    [autoScroll]
  )

  // Chords are editable when stopped (drag-and-drop active)
  // Editing is an explicit choice (Edit button), never a side effect of pausing.
  const isEditable = player.state.isEditMode && !player.state.isPlaying && player.state.showChords

  const handleLyricsChange = useCallback(
    (newLyrics: string) => {
      void updateSong({ lyrics: newLyrics })
    },
    [updateSong]
  )

  useEffect(() => {
    if (player.state.isPlaying && song) {
      incrementPlayCount()
    }
  }, [player.state.isPlaying, song?.id, incrementPlayCount])

  // Space bar = the Play/Pause button, in and out of a setlist. In chord
  // edit mode space belongs to the editor (cell menu), and playing would
  // leave edit mode anyway.
  useSpaceToPlay({ enabled: !player.state.isEditMode, onToggle: handlePlayPause })

  // Keyboard navigation in setlist mode
  useEffect(() => {
    if (!setlistContext) return
    const handleKeyDown = (e: KeyboardEvent) => {
      // Typing in a text field (lyric/section editor): space and arrows are text.
      const t = e.target
      if (
        t instanceof HTMLInputElement ||
        t instanceof HTMLTextAreaElement ||
        (t instanceof HTMLElement && t.isContentEditable)
      ) {
        return
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault()
        if (setlistContext.currentIndex < setlistContext.totalSongs - 1) {
          player.pause()
          autoScroll.reset()
          setlistContext.onNext()
        }
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault()
        if (setlistContext.currentIndex > 0) {
          player.pause()
          autoScroll.reset()
          setlistContext.onPrevious()
        }
      }
      // With the side panel open, Escape closes the panel (PlayerSidePanel), not the setlist.
      if (e.key === 'Escape' && !isPanelOpenRef.current) {
        setlistContext.onExit()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [setlistContext, player, autoScroll])

  // YouTube play-along (#38). No play state of its own: the video follows
  // player.state.isPlaying — the same flag Play/Pause, the setlist keyboard
  // shortcuts and the MIDI Clock Start/Continue/Stop drive — so video and
  // autoscroll always start/stop together. Tempo stays the song's BPM.
  const youtubeVideo = useMemo(() => parseYouTubeUrl(song.youtubeUrl), [song.youtubeUrl])
  const [videoStartSeconds, setVideoStartSeconds] = useState(() =>
    normalizeStartSeconds(song.youtubeStartSeconds)
  )
  useEffect(() => {
    setVideoStartSeconds(normalizeStartSeconds(song.youtubeStartSeconds))
  }, [song.id, song.youtubeStartSeconds])
  const handleVideoStartChange = useCallback(
    (seconds: number) => {
      setVideoStartSeconds(seconds)
      void updateSong({ youtubeStartSeconds: seconds })
    },
    [updateSong]
  )
  const handleVideoPausedByUser = useCallback(() => {
    if (playerRef.current.state.isPlaying) playerRef.current.pause()
  }, [])

  const isSetlistMode = !!setlistContext

  return (
    <div
      className={cn(
        // Fixed to the viewport so the lyrics container below is what scrolls
        // (autoscroll moves that container, not the window).
        'h-dvh overflow-hidden flex flex-col',
        isSetlistMode ? 'dark bg-[#05060b]' : 'bg-slate-50 dark:bg-[#101322]',
        isPanelOpen && [
          isPanelWide ? PLAYER_SIDE_PANEL_WIDE_OFFSET_CLASS : PLAYER_SIDE_PANEL_OFFSET_CLASS,
          PLAYER_SIDE_PANEL_SHEET_OFFSET_CLASS,
        ]
      )}
      style={player.state.backgroundColor ? { backgroundColor: player.state.backgroundColor } : undefined}
    >
      {/* Setlist progress bar */}
      {isSetlistMode && setlistContext && (
        <div className="fixed top-0 left-0 right-0 h-1 bg-white/10 z-30">
          <div
            className="h-full bg-primary transition-all duration-300"
            style={{
              width: `${((setlistContext.currentIndex + 1) / setlistContext.totalSongs) * 100}%`
            }}
          />
        </div>
      )}

      {/* Top Bar */}
      <header
        className={cn(
          'sticky top-0 z-20 backdrop-blur-md border-b border-slate-200 dark:border-slate-800',
          isSetlistMode ? 'bg-[#05060b]/80 pt-2' : 'bg-slate-50/80 dark:bg-[#101322]/80'
        )}
      >
        <div className="flex items-center justify-between px-4 py-4">
          {isSetlistMode && setlistContext ? (
            <button
              onClick={setlistContext.onExit}
              className="p-2 rounded-full bg-white/10 hover:bg-white/20 transition-colors text-white"
              aria-label="Exit setlist"
            >
              <span className="material-symbols-outlined">close</span>
            </button>
          ) : (
            <button
              onClick={onBack}
              className="p-2 -ml-2 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}

          <div className="flex-1 text-center px-4">
            <h1
              className={cn(
                'text-lg font-bold truncate',
                isSetlistMode ? 'text-white' : 'text-slate-900 dark:text-white'
              )}
            >
              {song.title}
            </h1>
            <p
              className={cn(
                'text-sm truncate',
                isSetlistMode ? 'text-slate-400' : 'text-slate-500 dark:text-slate-400'
              )}
            >
              {song.artist}
            </p>
            {isSetlistMode && setlistContext && (
              <p className="text-xs text-slate-500 mt-0.5">
                {setlistContext.currentIndex + 1} / {setlistContext.totalSongs}
              </p>
            )}
          </div>

          <div className="flex items-center gap-3">
            {player.state.isPlaying && (
              <div className="flex items-center gap-1">
                <span className={cn('w-1 h-4 rounded-full animate-pulse', isSetlistMode ? 'bg-primary' : 'bg-indigo-500')} />
                <span className={cn('w-1 h-6 rounded-full animate-pulse delay-75', isSetlistMode ? 'bg-primary' : 'bg-indigo-500')} />
                <span className={cn('w-1 h-3 rounded-full animate-pulse delay-150', isSetlistMode ? 'bg-primary' : 'bg-indigo-500')} />
              </div>
            )}
            <button
              type="button"
              onClick={openMetronome}
              aria-label="Metrónomo"
              title="Abrir el metrónomo sin salir de la canción, al tempo de la canción"
              className={cn(
                'flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-sm font-medium transition-colors',
                isSetlistMode
                  ? 'text-slate-400 hover:text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              )}
            >
              <Timer className="w-5 h-5" />
              <span className="hidden sm:inline">Metrónomo</span>
            </button>
            <button
              type="button"
              onClick={openTuner}
              aria-label="Afinador"
              title="Abrir el afinador sin salir de la canción"
              className={cn(
                'flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-sm font-medium transition-colors',
                isSetlistMode
                  ? 'text-slate-400 hover:text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              )}
            >
              <Gauge className="w-5 h-5" />
              <span className="hidden sm:inline">Afinador</span>
            </button>
            <button
              type="button"
              onClick={toggleEditPanel}
              aria-label="Editar canción"
              aria-pressed={isEditPanelOpen}
              title={isEditPanelOpen ? 'Cerrar edición' : 'Editar la canción: letra, acordes, importar, grabar'}
              className={cn(
                'flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-sm font-medium transition-colors',
                isEditPanelOpen
                  ? 'bg-indigo-100 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400'
                  : isSetlistMode
                    ? 'text-slate-400 hover:text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              )}
            >
              <FilePenLine className="w-5 h-5" />
              <span className="hidden sm:inline">Editar</span>
            </button>
          </div>
        </div>

        {/* Song Info Bar */}
        <div
          className={cn(
            'flex items-center justify-center gap-4 px-4 pb-3 text-sm',
            isSetlistMode ? 'text-slate-400' : 'text-slate-500 dark:text-slate-400'
          )}
        >
          <span>
            {player.state.transpose === 0 ? song.key : `${song.key} → ${transposeDisplay}`}
          </span>
          <span>•</span>
          {midiClock.status === 'listening' ? (
            <span
              title={`Siguiendo el MIDI Clock de "${midiClock.activeInputName ?? ''}"`}
              className="text-indigo-500 dark:text-indigo-400"
            >
              {midiClock.bpm !== null ? `${Math.round(midiClock.bpm)} BPM` : 'Esperando clock'} · MIDI
            </span>
          ) : (
            <span>{song.bpm} BPM</span>
          )}
          <span>•</span>
          <span>{song.timeSignature}</span>
          {player.state.isAutoScrollEnabled &&
            player.state.isPlaying &&
            !autoScroll.hasFallback && (
              <>
                <span>•</span>
                <div className="flex items-center gap-2">
                  <VisualBeat
                    count={beatsPerBar}
                    activeIndex={barPosition.beatInBar + 1}
                    isPlaying={true}
                    variant="circles"
                    glow={true}
                    className="scale-90"
                  />
                </div>
              </>
            )}
        </div>
      </header>

      {/* MIDI Clock sync couldn't start — informative only, playback keeps the song's BPM */}
      {midiClock.message && (
        <p
          role="status"
          className="mx-4 mt-3 px-3 py-2 rounded-lg text-xs bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800"
        >
          🎛️ {midiClock.message}
        </p>
      )}

      {youtubeVideo && (
        <YouTubePlayAlong
          key={song.id}
          videoId={youtubeVideo.videoId}
          startSeconds={videoStartSeconds}
          isPlaying={player.state.isPlaying}
          restartKey={videoRestartKey}
          onStartSecondsChange={handleVideoStartChange}
          onVideoPausedByUser={handleVideoPausedByUser}
        />
      )}

      {/* Fallback notification */}
      <AnimatePresence>
        {autoScroll.hasFallback && player.state.isAutoScrollEnabled && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="mx-4 mt-4 p-4 rounded-lg bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800"
          >
            <div className="flex items-start gap-3">
              <span className="text-amber-600 dark:text-amber-400 text-xl">⚠️</span>
              <div className="flex-1">
                <p className="text-sm font-medium text-amber-900 dark:text-amber-100">
                  Autoscroll Simple Activado
                </p>
                <p className="text-sm text-amber-700 dark:text-amber-300 mt-1">
                  No se pudo calcular el timeline musical. Usando autoscroll simple.
                </p>
              </div>
              <button
                onClick={autoScroll.retrySmartAutoscroll}
                className="text-amber-600 dark:text-amber-400 hover:text-amber-800 dark:hover:text-amber-200 text-sm font-medium px-3 py-1 rounded-md hover:bg-amber-100 dark:hover:bg-amber-900/30 transition-colors"
              >
                Reintentar
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Beat/Bar indicator (debug) */}
      {showBeatIndicatorDebug &&
        player.state.isAutoScrollEnabled &&
        player.state.isPlaying &&
        !autoScroll.hasFallback && (
          <BeatIndicator
            beat={barPosition.beatInBar + 1}
            bar={barPosition.bar}
          />
        )}

      {/* Lead-in of a first-line levare: the song is not playing yet, so the line is lit on its own */}
      {countIn.isPickup && leadInPickup && !player.state.isPlaying && (
        <style>{`
          [data-element-id] {
            opacity: 0.25;
            transition: opacity 0.4s ease;
          }
          [data-element-id="${leadInPickup.elementId}"] {
            opacity: 1;
          }
          ${pickupHighlightCss(leadInPickup.elementId, {
            lyricMode: player.state.beatHighlightMode,
            chordMode: player.state.chordHighlightMode ?? player.state.beatHighlightMode,
            textColor: player.state.beatHighlightTextColor,
            bgColor: player.state.beatHighlightBgColor,
            glowColor: player.state.beatHighlightGlowColor ?? player.state.beatHighlightTextColor,
            glowIntensity: player.state.beatHighlightGlowIntensity,
          }, countIn.pickupPart ?? undefined)}
        `}</style>
      )}

      {/* Current line + per-bar highlight style */}
      {autoScroll.currentElementId &&
        player.state.isPlaying &&
        player.state.isAutoScrollEnabled &&
        !autoScroll.hasFallback && (() => {
          const eid = autoScroll.currentElementId
          // Reading block: the current line's group-mates (if any) are the
          // other original lines fused onto its row — they get a mid
          // brightness (readable, but clearly not the active one), while
          // everything outside the row stays fully dimmed.
          const groupMateIds = (groupMembersByElementId.get(eid) ?? [eid]).filter((id) => id !== eid)
          const groupMateSelector = groupMateIds.map((id) => `[data-element-id="${id}"]`).join(', ')
          const highlightStyle = {
            lyricMode: player.state.beatHighlightMode,
            chordMode: player.state.chordHighlightMode ?? player.state.beatHighlightMode,
            textColor: player.state.beatHighlightTextColor,
            bgColor: player.state.beatHighlightBgColor,
            glowColor: player.state.beatHighlightGlowColor ?? player.state.beatHighlightTextColor,
            glowIntensity: player.state.beatHighlightGlowIntensity,
          }
          const chordIdx = autoScroll.currentChordIndex
          // A chord with no words under it (D7 after `[^0.5]gone`) leaves the held syllable lit.
          const activeContent = autoScroll.timeline?.elements.find((e) => e.id === eid)?.content
          const activeLyric = activeContent && 'type' in activeContent && activeContent.type === 'lyric' ? activeContent : null
          const lyricIdx =
            chordIdx !== null && activeLyric ? sungCellIndex(activeLyric.text, activeLyric.chords, chordIdx) : chordIdx
          // …and a levare held over the first chords (`[^0.5]sun[C:2] [F:2]`): until a cell with
          // words comes, the last word of the levare stays lit.
          const holdsPickup =
            chordIdx !== null &&
            !!activeLyric?.pickupBeats &&
            lastSungCellIndex(activeLyric.text, activeLyric.chords, chordIdx) === null
          // The levare being sung over the end of the line before: one part at a time.
          const pickupElement = autoScroll.pickupElementId
            ? autoScroll.timeline?.elements.find((e) => e.id === autoScroll.pickupElementId)
            : undefined
          const pickupContent = pickupElement?.content
          const pickupPart =
            pickupElement && pickupContent && 'type' in pickupContent && pickupContent.type === 'lyric' && pickupContent.pickupBeats
              ? pickupPartAt(pickupContent, autoScroll.preciseBeat - (pickupElement.startBeat - pickupContent.pickupBeats))
              : undefined
          return (
            <style>{`
              /* Dim all non-active lines */
              [data-element-id] {
                opacity: 0.25;
                transition: opacity 0.4s ease;
              }
              ${groupMateSelector ? `
              /* Reading-block group-mates: readable, but not the active line */
              ${groupMateSelector} {
                opacity: 0.6;
              }
              ` : ''}
              /* Active line: full brightness */
              [data-element-id="${eid}"] {
                opacity: 1;
              }
              ${chordIdx !== null ? beatHighlightCss(eid, chordIdx, highlightStyle, lyricIdx ?? chordIdx) : ''}
              ${autoScroll.pickupElementId ? pickupHighlightCss(autoScroll.pickupElementId, highlightStyle, pickupPart) : ''}
              ${holdsPickup && activeLyric ? pickupHighlightCss(eid, highlightStyle, lastPickupPart(activeLyric)) : ''}
            `}</style>
          )
        })()}

      {/* Chord label colors (Ajustes → Colores de acordes) */}
      {(player.state.chordTextColor || player.state.chordBgColor) && (
        <style>{chordColorsCss('[data-gs-lyrics]', player.state.chordTextColor, player.state.chordBgColor)}</style>
      )}

      {/* Lyrics Container */}
      <div
        ref={scrollContainerRef}
        data-gs-lyrics
        className="min-h-0 flex-1 overflow-y-auto px-6 md:px-8 py-8"
        style={{
          fontSize: `${player.state.fontSize}px`,
          ...(player.state.lyricsTextColor ? { color: player.state.lyricsTextColor } : {})
        }}
      >
        <div className="mx-auto" style={{ maxWidth: `${player.state.contentWidth}px`, textAlign: player.state.textAlign }}>
          {player.state.showChords ? (
            <ChordOverlay
              lyrics={song.lyrics}
              transpose={player.state.transpose}
              preferFlats={displayChordSpelling(player.state.transpose, player.state.transposePreferFlats, effectiveUseFlats)}
              columns={2}
              onChordClick={handleChordClick}
              isSeekEnabled={isSeekEnabled}
              isEditable={isEditable}
              onLyricsChange={handleLyricsChange}
              lineIndexToElementId={autoScroll.lineIndexToElementId ?? undefined}
              gridResolution={settings?.player.gridResolution ?? 0.25}
              linesPerBlock={player.state.linesPerBlock}
              currentElementId={autoScroll.currentElementId}
              bpm={song.bpm}
              timeSignature={song.timeSignature}
              chordFontSize={player.state.chordFontSize}
              lyricsTextColor={player.state.lyricsTextColor}
              textAlign={player.state.textAlign}
            />
          ) : (
            <LyricsDisplay lyrics={song.lyrics} />
          )}
        </div>
      </div>

      {/* Next song preview (setlist mode) */}
      {isSetlistMode && setlistContext?.nextSong && (
        <div className="px-4 pb-2 text-center">
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Siguiente: <span className="text-slate-600 dark:text-slate-300">{setlistContext.nextSong.title}</span>
          </p>
        </div>
      )}

      {/* Count-in: big beat number over the song */}
      {countIn.count !== null && (
        <div
          aria-live="assertive"
          className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center"
        >
          <span
            className={cn(
              'text-[10rem] font-black leading-none tabular-nums drop-shadow-lg',
              // While the levare is sung the words are what matters: the number steps back.
              countIn.isPickup ? 'text-indigo-500/30' : 'text-indigo-500/80'
            )}
          >
            {countIn.count}
          </span>
        </div>
      )}

      {isAdvancePending && setlistContext?.nextSong && (
        <AutoAdvanceBanner
          nextTitle={setlistContext.nextSong.title}
          delaySeconds={playbackPrefs.autoAdvanceDelaySeconds}
          onAdvance={() => goToNextSong(true)}
          onCancel={() => setIsAdvancePending(false)}
        />
      )}

      <PlayerControls
        isPlaying={player.state.isPlaying}
        onPlayPause={handlePlayPause}
        autoScrollEnabled={player.state.isAutoScrollEnabled}
        onToggleAutoScroll={player.toggleAutoScroll}
        showChords={player.state.showChords}
        onToggleChords={player.toggleChords}
        isEditMode={player.state.isEditMode}
        onToggleEditMode={player.toggleEditMode}
        transpose={player.state.transpose}
        onResetTranspose={player.resetTranspose}
        metronomeSoundEnabled={player.state.metronomeSoundEnabled}
        onToggleMetronomeSound={player.toggleMetronomeSound}
        chordSoundEnabled={player.state.chordSoundEnabled}
        onToggleChordSound={player.toggleChordSound}
        isSettingsOpen={isViewPanelOpen}
        onToggleSettings={toggleViewPanel}
        onRestart={handleRestart}
        isCountInOn={isCountInOn}
        onToggleCountIn={handleToggleCountIn}
        isCountingIn={countIn.isCountingIn}
        setlistNav={
          setlistContext
            ? {
                onPreviousSong: hasPreviousSong ? goToPreviousSong : undefined,
                onNextSong: hasNextSong ? () => goToNextSong() : undefined,
              }
            : undefined
        }
      />

      <PlayerSidePanel
        isOpen={isPanelOpen}
        tab={panelTab}
        onTabChange={setPanelTab}
        onClose={closePanel}
        isWide={isPanelWide}
        onToggleWide={() => setIsPanelWideRequested((wide) => !wide)}
        content={{
          view: (
            <PlayerAdjustments
              autoScrollSpeed={player.state.autoScrollSpeed}
              onAutoScrollSpeedChange={player.setAutoScrollSpeed}
              fontSize={player.state.fontSize}
              onFontSizeChange={player.setFontSize}
              linesPerBlock={player.state.linesPerBlock}
              onLinesPerBlockChange={player.setLinesPerBlock}
              contentWidth={player.state.contentWidth}
              onContentWidthChange={player.setContentWidth}
              smartScrollContextWindow={smartScrollContextWindowPercent}
              onSmartScrollContextWindowChange={handleContextWindowChange}
              smartScrollSmoothness={smartScrollSmoothness}
              onSmartScrollSmoothnessChange={handleSmoothnessChange}
              showBeatIndicatorDebug={showBeatIndicatorDebug}
              onToggleBeatIndicatorDebug={handleToggleBeatIndicator}
              onSaveControlAsDefault={handleSaveControlAsDefault}
              onSaveControlForSong={handleSaveControlForSong}
              onSaveControlForSetlist={handleSaveControlForSetlist}
              onSaveControlsAsDefault={handleSaveControlsAsDefault}
              onSaveControlsForSong={handleSaveControlsForSong}
              onSaveControlsForSetlist={handleSaveControlsForSetlist}
              canSaveForSetlist={canSaveForSetlist}
              chordFontSize={player.state.chordFontSize}
              onChordFontSizeChange={player.setChordFontSize}
              beatHighlightMode={player.state.beatHighlightMode}
              onBeatHighlightModeChange={player.setBeatHighlightMode}
              beatHighlightTextColor={player.state.beatHighlightTextColor}
              onBeatHighlightTextColorChange={player.setBeatHighlightTextColor}
              beatHighlightBgColor={player.state.beatHighlightBgColor}
              onBeatHighlightBgColorChange={player.setBeatHighlightBgColor}
              beatHighlightGlowIntensity={player.state.beatHighlightGlowIntensity}
              onBeatHighlightGlowIntensityChange={player.setBeatHighlightGlowIntensity}
              beatHighlightGlowColor={player.state.beatHighlightGlowColor}
              onBeatHighlightGlowColorChange={player.setBeatHighlightGlowColor}
              chordHighlightMode={player.state.chordHighlightMode ?? player.state.beatHighlightMode}
              onChordHighlightModeChange={player.setChordHighlightMode}
              chordTextColor={player.state.chordTextColor}
              onChordTextColorChange={player.setChordTextColor}
              chordBgColor={player.state.chordBgColor}
              onChordBgColorChange={player.setChordBgColor}
              backgroundColor={player.state.backgroundColor}
              onBackgroundColorChange={player.setBackgroundColor}
              lyricsTextColor={player.state.lyricsTextColor}
              onLyricsTextColorChange={player.setLyricsTextColor}
              textAlign={player.state.textAlign}
              onTextAlignChange={player.setTextAlign}
              theme={settings?.theme}
              onThemeChange={(theme) => updateSettings({ theme })}
            />
          ),
          sound: (
            <PlayerSoundSettings
              patterns={{
                band: song.band,
                onChange: (band) => void updateSong({ band }),
                beatsPerBar,
                defaultDrumPattern: playbackPrefs.drumPattern,
                onEditTake: (role) => {
                  if (player.state.isPlaying) player.pause()
                  setEditingTrack(role)
                },
              }}
              liveMonitor={{
                enabled: monitorPrefs.enabled,
                onToggle: () => updateMonitorPrefs({ enabled: !monitorPrefs.enabled }),
                role: monitorPrefs.role,
                onRoleChange: (role) => updateMonitorPrefs({ role }),
                accessStatus: monitorMidi.accessStatus,
                inputs: monitorMidi.inputs,
                inputId: monitorInputId,
                onInputChange: setMonitorInputId,
                voiceLabels: {
                  drums: 'Batería',
                  bass: `Bajo · ${BASS_VOICE_LABELS[playbackPrefs.bassVoice]}`,
                  keys: 'Piano',
                  lead: TRACK_VOICE_LABELS[leadVoice],
                  arrangement: TRACK_VOICE_LABELS[arrangementVoice],
                },
                held: liveMonitor.held,
                lastDrum: liveMonitor.lastDrum,
              }}
              tracks={{
                band: song.band,
                onChange: (band) => void updateSong({ band }),
                onEdit: (role) => {
                  if (player.state.isPlaying) player.pause()
                  setEditingTrack(role)
                },
              }}
              metronome={{
                enabled: player.state.metronomeSoundEnabled,
                onToggle: player.toggleMetronomeSound,
                volume: playbackPrefs.metronomeVolume,
                onVolumeChange: (metronomeVolume) => void updatePlayerSettings({ metronomeVolume }),
              }}
              chords={{
                enabled: player.state.chordSoundEnabled,
                onToggle: player.toggleChordSound,
                volume: playbackPrefs.chordVolume,
                onVolumeChange: (chordVolume) => void updatePlayerSettings({ chordVolume }),
              }}
              bass={{
                enabled: playbackPrefs.bassEnabled,
                onToggle: () => void updatePlayerSettings({ bassEnabled: !playbackPrefs.bassEnabled }),
                volume: playbackPrefs.bassVolume,
                onVolumeChange: (bassVolume) => void updatePlayerSettings({ bassVolume }),
                voice: playbackPrefs.bassVoice,
                onVoiceChange: (bassVoice) => void updatePlayerSettings({ bassVoice }),
              }}
              drums={{
                enabled: playbackPrefs.drumsEnabled,
                onToggle: () => void updatePlayerSettings({ drumsEnabled: !playbackPrefs.drumsEnabled }),
                volume: playbackPrefs.drumsVolume,
                onVolumeChange: (drumsVolume) => void updatePlayerSettings({ drumsVolume }),
                pattern: playbackPrefs.drumPattern,
                onPatternChange: (drumPattern) => void updatePlayerSettings({ drumPattern }),
              }}
              soundUnavailableReason={soundUnavailableReason}
              countIn={{
                enabled: isCountInOn,
                onToggle: handleToggleCountIn,
                bars: playbackPrefs.countInBars,
                onBarsChange: (countInBars) => void updatePlayerSettings({ countInBars }),
              }}
              transpose={{
                transpose: player.state.transpose,
                onTranspose: player.transpose,
                onResetTranspose: player.resetTranspose,
                transposeDisplay,
                transposePreferFlats: effectiveUseFlats,
                isTransposeSpellingFlexible,
                onToggleTransposeSpelling: handleToggleTransposeSpelling,
                onSaveTranspose: saveTranspose,
                canSaveForSetlist,
              }}
              setlist={{
                autoAdvance: playbackPrefs.autoAdvance,
                onAutoAdvanceChange: (autoAdvance) => void updatePlayerSettings({ autoAdvance }),
                delaySeconds: playbackPrefs.autoAdvanceDelaySeconds,
                onDelaySecondsChange: (autoAdvanceDelaySeconds) => void updatePlayerSettings({ autoAdvanceDelaySeconds }),
              }}
            />
          ),
          edit: (
            <SongLiveEditor
              key={song.id}
              song={song}
              onSave={updateSong}
              isChordEditMode={player.state.isEditMode}
              isWide={isPanelWide}
              onToggleChordEditMode={
                player.state.showChords && !player.state.isPlaying ? player.toggleEditMode : undefined
              }
              onDelete={onDelete}
              chordGrid={{
                value: settings?.player.gridResolution ?? 0.25,
                onChange: (gridResolution) => void updatePlayerSettings({ gridResolution }),
              }}
            />
          )
        }}
      />
      {isTunerOpen && <TunerDialog onClose={() => setIsTunerOpen(false)} />}
      {isMetronomeOpen && (
        <MetronomeDialog
          bpm={midiClock.bpm ?? (song.bpm || 120)}
          timeSignature={song.timeSignature || '4/4'}
          songBpm={song.bpm || 120}
          onApplyBpm={(bpm) => void updateSong({ bpm })}
          onClose={() => setIsMetronomeOpen(false)}
        />
      )}

      {editingTrack && (
        <TrackEditor
          role={editingTrack}
          track={{
            voice: isTrackRole(editingTrack) ? song.band?.[editingTrack]?.voice : undefined,
            notes: bandRoleNotes(song.band, editingTrack),
          }}
          onChange={(part) => void updateSong({ band: withBandRoleNotes(songBandRef.current, editingTrack, part) })}
          bassVoice={playbackPrefs.bassVoice}
          bpm={song.bpm > 0 ? song.bpm : 120}
          beatsPerBar={beatsPerBar}
          totalBeats={autoScroll.totalBeats}
          chords={songChordEvents}
          otherTrack={isTrackRole(editingTrack) ? song.band?.[editingTrack === 'lead' ? 'arrangement' : 'lead'] : undefined}
          onClose={() => setEditingTrack(null)}
        />
      )}
    </div>
  )
}
