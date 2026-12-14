/**
 * InstrumentalSection Component
 * Visual grid display for instrumental passages with chord progressions.
 *
 * When `isEditable`:
 *  - Right-click or keyboard (Enter/Space) on a cell to open bubble menu (Edit / Insert bar / Delete).
 *  - Chord cells move by dragging (dnd-kit); the drop target is highlighted.
 *  - Clicking a cell selects it and shows "+" to insert a bar right after it.
 *    Shift/Ctrl/Cmd+click selects a run; "Fusionar" merges it into one cell
 *    and "Duplicar" copies it right after itself.
 *  - With one cell selected, typing a note letter (A–G) starts writing its
 *    chord in place ("c", then "maj7" → Cmaj7); Enter or clicking away saves,
 *    Escape cancels.
 *  - Cells sit on a fixed bar/beat grid (BeatGrid): a chord's width is its
 *    duration, and bar lines align with the lyric lines above and below.
 *  - Each chord's right edge is a resize handle: drag to extend/shrink beats.
 *  - Double-click a cell to subdivide it into two halves.
 */

import { useState, useCallback, useRef, useMemo, useEffect } from 'react'
import {
  DndContext,
  DragEndEvent,
  DragOverlay,
  DragStartEvent,
} from '@dnd-kit/core'
import { SortableContext, arrayMove, useSortable } from '@dnd-kit/sortable'
import { cn } from '~/lib/utils'
import type { ChordBar, InstrumentalSection as InstrumentalSectionType } from '~/lib/chordpro'
import { chordBarBeats, isSilentChord, normalizeTypedChord, transposeChord } from '~/lib/chordpro'
import { layoutBeatGrid, type BeatGridSegment } from '~/lib/timeline/beatGrid'
import type { SongTextAlign } from '~/types'
import { ALIGN_ITEMS, CHORD_LABEL_COLOR } from './chordStyle'
import { useChordResize } from './useChordResize'
import {
  BeatGrid,
  BeatGridResizeHandle,
  InsertBarButton,
  noReflowStrategy,
  isExtendClick,
  SelectionActionsBar,
  useCellDragSensors,
  useCellSelection,
} from './BeatGrid'
import { ChordPicker } from './ChordPicker'
import { useBubbleMenu } from './useBubbleMenu'
import { BubbleMenu } from './BubbleMenu'
import type { BubbleMenuAction } from './BubbleMenu'

interface InstrumentalSectionProps {
  section: InstrumentalSectionType
  columns?: number
  transpose?: number
  className?: string
  compact?: boolean
  elementId?: string
  onChordClick?: (elementId: string, chordIndex: number | null) => void
  isSeekEnabled?: boolean
  /** When true, chord cells are draggable (long-press). */
  isEditable?: boolean
  /** Called after drag with reordered chord bars. */
  onChordsChange?: (bars: ChordBar[]) => void
  /** Minimum beat resolution for extend/subdivide operations. Default 0.25. */
  gridResolution?: number
  /** Beats per bar from the song's time signature. Default 4. */
  beatsPerBar?: number
  /** Font size (px) of the chord names — the same "Tamaño de acordes" the lyric lines use. */
  chordFontSize?: number
  /** Song alignment of each chord inside its bar (read mode), like the lyric lines. */
  textAlign?: SongTextAlign
}

/** Get icon for section type */
function getSectionIcon(type: InstrumentalSectionType['type']): string {
  switch (type) {
    case 'intro': return '🎬'
    case 'outro': return '🔚'
    case 'solo': return '🎸'
    case 'instrumental': return '🎵'
    case 'interlude': return '🎹'
    case 'break': return '⏸️'
    default: return '🎶'
  }
}

/** Get color scheme for section type */
function getSectionColors(type: InstrumentalSectionType['type']): {
  bg: string; border: string; text: string; headerBg: string
} {
  switch (type) {
    case 'intro':
      return { bg: 'bg-emerald-50 dark:bg-emerald-900/20', border: 'border-emerald-200 dark:border-emerald-800', text: 'text-emerald-700 dark:text-emerald-300', headerBg: 'bg-emerald-100 dark:bg-emerald-900/40' }
    case 'solo':
      return { bg: 'bg-amber-50 dark:bg-amber-900/20', border: 'border-amber-200 dark:border-amber-800', text: 'text-amber-700 dark:text-amber-300', headerBg: 'bg-amber-100 dark:bg-amber-900/40' }
    case 'outro':
      return { bg: 'bg-rose-50 dark:bg-rose-900/20', border: 'border-rose-200 dark:border-rose-800', text: 'text-rose-700 dark:text-rose-300', headerBg: 'bg-rose-100 dark:bg-rose-900/40' }
    case 'interlude':
    case 'break':
      return { bg: 'bg-purple-50 dark:bg-purple-900/20', border: 'border-purple-200 dark:border-purple-800', text: 'text-purple-700 dark:text-purple-300', headerBg: 'bg-purple-100 dark:bg-purple-900/40' }
    default:
      return { bg: 'bg-indigo-50 dark:bg-indigo-900/20', border: 'border-indigo-200 dark:border-indigo-800', text: 'text-indigo-700 dark:text-indigo-300', headerBg: 'bg-indigo-100 dark:bg-indigo-900/40' }
  }
}

// ── Sortable chord cell ───────────────────────────────────────────────────────

function SortableChordCell({
  id,
  bar,
  compact,
  isActive,
  onChordNameClick,
  chordFontSize,
}: {
  id: string
  bar: ChordBar
  compact: boolean
  isActive: boolean
  chordFontSize?: number
  /** Tap on the chord name → open the chord picker. */
  onChordNameClick: (e: React.MouseEvent) => void
}) {
  // No transform: cells don't reflow while dragging on the time grid; the
  // drop target is highlighted instead (see noReflowStrategy).
  const { attributes, listeners, setNodeRef, isDragging, isOver, active } = useSortable({ id })
  const isDropTarget = isOver && active != null && active.id !== id

  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      className={cn(
        'flex flex-col items-center justify-center relative',
        'rounded-lg border',
        'bg-white dark:bg-slate-800',
        'border-slate-200 dark:border-slate-700',
        compact ? 'py-2 px-1' : 'py-3 px-2',
        'touch-none select-none cursor-grab active:cursor-grabbing',
        isDragging
          ? 'opacity-30'
          : isDropTarget
          ? 'ring-2 ring-indigo-400 dark:ring-indigo-500'
          : isActive
          ? 'ring-2 ring-indigo-500 shadow-md'
          : 'hover:ring-2 hover:ring-indigo-400 dark:hover:ring-indigo-600 hover:shadow-sm'
      )}
    >
      <span
        role="button"
        tabIndex={0}
        aria-label={`Cambiar acorde ${bar.chord}`}
        title="Tocá para cambiar el acorde"
        onClick={onChordNameClick}
        className={cn(
          'cursor-pointer rounded px-1 font-mono font-bold text-slate-900 dark:text-white',
          isSilentChord(bar.chord) && 'opacity-50',
          'hover:bg-indigo-50 hover:ring-2 hover:ring-indigo-300 dark:hover:bg-indigo-900/20 dark:hover:ring-indigo-700',
          compact ? 'text-sm' : 'text-base'
        )}
        style={chordFontSize ? { fontSize: chordFontSize } : undefined}
      >
        {bar.chord}
      </span>
      {bar.label && (
        <span className="text-xs text-slate-400 dark:text-slate-500 italic mt-0.5 leading-none">
          {bar.label}
        </span>
      )}
    </div>
  )
}

// ── Chord typed in place ──────────────────────────────────────────────────────

/** Note letter that starts typing a chord into the selected cell. */
const CHORD_ROOT_KEY = /^[a-g]$/i

function TypedChordInput({
  initial,
  onCommit,
  onCancel,
}: {
  initial: string
  onCommit: (chord: string) => void
  onCancel: () => void
}) {
  const [value, setValue] = useState(initial)
  const inputRef = useRef<HTMLInputElement>(null)
  const doneRef = useRef(false)
  const normalized = normalizeTypedChord(value)

  useEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.focus()
    el.setSelectionRange(el.value.length, el.value.length)
  }, [])

  const finish = (save: boolean) => {
    if (doneRef.current) return
    doneRef.current = true
    if (save && normalized) onCommit(normalized)
    else onCancel()
  }

  return (
    <input
      ref={inputRef}
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={(e) => {
        // Keys typed here are the chord, never cell shortcuts or drag keys.
        e.stopPropagation()
        if (e.key === 'Enter' || e.key === 'Tab') {
          e.preventDefault()
          if (normalized) finish(true)
        } else if (e.key === 'Escape') {
          e.preventDefault()
          finish(false)
        }
      }}
      onBlur={() => finish(true)}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      aria-label="Escribir acorde"
      aria-invalid={!normalized}
      spellCheck={false}
      autoComplete="off"
      autoCapitalize="off"
      className={cn(
        'absolute inset-0 z-10 w-full rounded-lg border-2 bg-white px-1 text-center font-mono font-bold',
        'text-slate-900 outline-none dark:bg-slate-800 dark:text-white',
        normalized ? 'border-indigo-500' : 'border-rose-500'
      )}
    />
  )
}

// ── Main component ────────────────────────────────────────────────────────────

export function InstrumentalSection({
  section,
  columns = 4,
  transpose = 0,
  className,
  compact = false,
  elementId,
  onChordClick,
  isSeekEnabled = false,
  isEditable = false,
  onChordsChange,
  gridResolution = 0.25,
  beatsPerBar = 4,
  chordFontSize,
  textAlign = 'left',
}: InstrumentalSectionProps) {
  const chordFontStyle = chordFontSize ? { fontSize: chordFontSize } : undefined
  const colors = getSectionColors(section.type)
  const icon = getSectionIcon(section.type)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [editingChordIndex, setEditingChordIndex] = useState<number | null>(null)
  /** Cell whose chord is being typed in place, and the letter that started it. */
  const [typingChord, setTypingChord] = useState<{ index: number; initial: string } | null>(null)
  /** Selected run of cells: one → "+" insert button; 2+ → "Fusionar" bar. */
  const selection = useCellSelection()
  const pickerRef = useRef<HTMLDivElement>(null)

  // ── Bubble menu ───────────────────────────────────────────────────────────────
  const bubbleMenu = useBubbleMenu({ isEnabled: isEditable })

  // Built every render (not memoized) so the actions never act on stale bars.
  const bubbleIdx = bubbleMenu.state.targetIndex
  const bubbleMenuActions: BubbleMenuAction[] = [
    {
      id: 'edit',
      label: 'Editar',
      icon: '✎',
      variant: 'default' as const,
      onAction: () => {
        setEditingChordIndex(bubbleIdx)
        bubbleMenu.close()
      },
    },
    {
      id: 'insert-after',
      label: 'Compás después',
      icon: '+',
      variant: 'default' as const,
      onAction: () => {
        handleInsertAfter(bubbleIdx)
        bubbleMenu.close()
      },
    },
    {
      id: 'extend-selection',
      label: 'Agregar a selección',
      icon: '⇔',
      variant: 'default' as const,
      disabled: selection.range == null,
      onAction: () => {
        selection.select(bubbleIdx, true)
        bubbleMenu.close()
      },
    },
    {
      id: 'delete',
      label: 'Eliminar',
      icon: '✕',
      variant: 'danger' as const,
      disabled: section.chordBars.length <= 1,
      onAction: () => {
        handleDeleteChord(bubbleIdx)
        bubbleMenu.close()
      },
    },
  ]

  // ── Insert a bar after a cell (same chord, one full bar) ────────────────────
  const handleInsertAfter = (index: number) => {
    const bars = section.chordBars
    if (index < 0 || index >= bars.length) return
    const newBar: ChordBar = { chord: bars[index].chord, beats: beatsPerBar }
    onChordsChange?.([...bars.slice(0, index + 1), newBar, ...bars.slice(index + 1)])
    selection.select(index + 1)
  }

  // ── Merge the selected cells into one (inverse of subdivide) ────────────────
  const handleMergeSelection = () => {
    if (!selection.range) return
    const [a, b] = selection.range
    const bars = section.chordBars
    const beats = bars.slice(a, b + 1).reduce((sum, bar) => sum + chordBarBeats(bar, beatsPerBar), 0)
    onChordsChange?.([...bars.slice(0, a), { ...bars[a], beats }, ...bars.slice(b + 1)])
    selection.select(a)
  }

  // ── Duplicate the selected cells right after themselves ─────────────────────
  const handleDuplicateSelection = () => {
    if (!selection.range) return
    const [a, b] = selection.range
    const bars = section.chordBars
    const copy = bars.slice(a, b + 1).map((bar) => ({ ...bar }))
    onChordsChange?.([...bars.slice(0, b + 1), ...copy, ...bars.slice(b + 1)])
    // Select the copy, so another click duplicates it again.
    selection.select(b + 1)
    selection.select(2 * b - a + 1, true)
  }

  // ── Delete the selected cells at once ───────────────────────────────────────
  const canDeleteSelection =
    selection.range != null &&
    selection.range[1] - selection.range[0] + 1 < section.chordBars.length
  const handleDeleteSelection = () => {
    if (!selection.range || !canDeleteSelection) return
    const [a, b] = selection.range
    onChordsChange?.(section.chordBars.filter((_, i) => i < a || i > b))
    selection.clear()
    setEditingChordIndex(null)
  }

  // ── Chord name editing ──────────────────────────────────────────────────────
  const handleChordNameChange = useCallback(
    (index: number, newChord: string) => {
      // Reverse-transpose so we store the original key
      const stored = transpose !== 0 ? transposeChord(newChord, -transpose) : newChord
      const newBars = section.chordBars.map((b, i) =>
        i === index ? { ...b, chord: stored } : b
      )
      onChordsChange?.(newBars)
      setEditingChordIndex(null)
    },
    [section.chordBars, transpose, onChordsChange]
  )

  // ── Type a chord into the selected cell ─────────────────────────────────────
  const handleGridKeyDown = (e: React.KeyboardEvent) => {
    if (!isEditable || selection.single == null || typingChord || editingChordIndex != null) return
    if (e.ctrlKey || e.metaKey || e.altKey || !CHORD_ROOT_KEY.test(e.key)) return
    const t = e.target
    if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement) return
    e.preventDefault()
    e.stopPropagation()
    setTypingChord({ index: selection.single, initial: e.key.toUpperCase() })
  }

  const handleAddChord = useCallback(() => {
    const newBar: ChordBar = { chord: 'C', beats: beatsPerBar }
    onChordsChange?.([...section.chordBars, newBar])
  }, [section.chordBars, beatsPerBar, onChordsChange])

  const handleDeleteChord = useCallback(
    (index: number) => {
      if (section.chordBars.length <= 1) return
      onChordsChange?.(section.chordBars.filter((_, i) => i !== index))
    },
    [section.chordBars, onChordsChange]
  )

  // ── Beat values for each chord ──────────────────────────────────────────────
  const chordBeats = section.chordBars.map(b => chordBarBeats(b, beatsPerBar))

  // ── Resize (edge-drag) ──────────────────────────────────────────────────────
  const handleResizeComplete = useCallback(
    (newBeats: number[]) => {
      const newBars = section.chordBars.map((b, i) => ({ ...b, beats: newBeats[i] }))
      onChordsChange?.(newBars)
    },
    [section.chordBars, onChordsChange]
  )

  const { dragState, handlePointerDown } =
    useChordResize({
      beats: chordBeats,
      gridResolution,
      beatsPerRow: columns * beatsPerBar,
      onResize: handleResizeComplete,
    })

  // ── Subdivide (double-click) ────────────────────────────────────────────────
  const handleDoubleClick = useCallback(
    (index: number) => {
      if (!isEditable) return
      const bars = section.chordBars
      const bar = bars[index]
      const barBeats = chordBarBeats(bar, beatsPerBar)
      const halfBeats = barBeats / 2
      if (halfBeats < gridResolution) return

      const newBar: ChordBar = { chord: bar.chord, beats: halfBeats }
      const newBars = [
        ...bars.slice(0, index),
        { ...bar, beats: halfBeats },
        newBar,
        ...bars.slice(index + 1),
      ]
      onChordsChange?.(newBars)
    },
    [isEditable, section.chordBars, beatsPerBar, gridResolution, onChordsChange]
  )

  // ── Cell click (seek in player mode) ────────────────────────────────────────
  const handleCellClick = (index: number) => {
    if (isSeekEnabled && !isEditable && elementId) {
      onChordClick?.(elementId, index)
    }
  }

  const sensors = useCellDragSensors()

  // section.chordBars is already transposed (parseChordPro applies it
  // upstream) — must not transpose again here.
  const baseChords = section.chordBars

  // Expand chords by repeatCount for display (base chords are stored un-expanded).
  // The editor works on the base pattern: its indices must map 1:1 to
  // section.chordBars (the ×N stays in the header).
  const chords = useMemo(() => {
    if (isEditable || !section.repeatCount || section.repeatCount <= 1) return baseChords
    const expanded: typeof baseChords = []
    for (let i = 0; i < section.repeatCount; i++) expanded.push(...baseChords)
    return expanded
  }, [baseChords, section.repeatCount, isEditable])

  const sortableIds = chords.map((_, i) => `instr-${elementId ?? 'x'}-${i}`)
  const activeChord = activeId
    ? chords[sortableIds.indexOf(activeId)]?.chord
    : null

  // Read grid: rows of `columns` bars, each chord placed at the beat it starts
  // on — so a chord pushed onto an "and" and tied over the bar line reads
  // where it is played, and every row is the same length in time.
  const readLayout = layoutBeatGrid(chords.map(b => chordBarBeats(b, beatsPerBar)), {
    beatsPerBar,
    barsPerRow: columns,
    gridResolution,
  })
  // Bar ticks only when a chord starts or ends inside a bar (syncopation,
  // partial bars); one-chord-per-bar sections keep their clean look.
  const showBarTicks = chords.some(b => chordBarBeats(b, beatsPerBar) % beatsPerBar !== 0)
  // Bars the chords actually fill, which is what playback times.
  const barCount = section.chordBars.length > 0
    ? Math.ceil(section.chordBars.reduce((sum, b) => sum + chordBarBeats(b, beatsPerBar), 0) / beatsPerBar)
    : section.bars

  const showPlaceholder = chords.length === 0 && section.bars > 0

  const handleDragEnd = (e: DragEndEvent) => {
    setActiveId(null)
    const { active, over } = e
    if (!over || active.id === over.id) return
    const oldIdx = sortableIds.indexOf(active.id as string)
    const newIdx = sortableIds.indexOf(over.id as string)
    if (oldIdx === -1 || newIdx === -1) return
    onChordsChange?.(arrayMove(section.chordBars, oldIdx, newIdx))
  }

  // ── Grid template: proportional widths based on beats ───────────────────────
  const displayBeats = dragState ? dragState.beats : chordBeats

  // ── Edit grid: fixed bar/beat grid, each chord spans exactly its beats ─────
  const renderEditSegment = (s: BeatGridSegment) => {
    const index = s.index
    const bar = chords[index]
    const id = sortableIds[index]
    return (
      <>
        <div
          tabIndex={-1}
          className="m-0.5 flex min-w-0 flex-1 outline-none"
          onClick={(e) => selection.select(index, isExtendClick(e))}
          onDoubleClick={() => handleDoubleClick(index)}
          {...bubbleMenu.getHandlers(index)}
        >
          {s.isHead ? (
            <div className="relative min-w-0 flex-1">
              <SortableChordCell
                id={id}
                bar={bar}
                compact={compact}
                isActive={activeId === id || selection.isSelected(index)}
                chordFontSize={chordFontSize}
                onChordNameClick={(e) => {
                  if (isExtendClick(e)) return
                  e.stopPropagation()
                  selection.select(index)
                  setEditingChordIndex(index)
                }}
              />
              <span className="pointer-events-none absolute right-1 top-1 font-mono text-[10px] leading-none text-slate-400 dark:text-slate-500 tabular-nums">
                {displayBeats[index]}
              </span>
              {typingChord?.index === index && (
                <TypedChordInput
                  initial={typingChord.initial}
                  onCommit={(chord) => {
                    setTypingChord(null)
                    handleChordNameChange(index, chord)
                  }}
                  onCancel={() => setTypingChord(null)}
                />
              )}
            </div>
          ) : (
            <div className="flex min-w-0 flex-1 items-center justify-center rounded-lg border border-dashed border-slate-300 dark:border-slate-700">
              <span className={cn('font-mono text-sm font-bold opacity-60', colors.text)} style={chordFontStyle}>
                ↳ {bar.chord}
              </span>
            </div>
          )}
        </div>
        {s.isHead && editingChordIndex === index && (
          <div
            ref={pickerRef}
            className="absolute top-full left-0 z-50 mt-1"
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
          >
            <ChordPicker
              currentChord={bar.chord}
              onSelect={(chord) => handleChordNameChange(index, chord)}
              onClose={() => setEditingChordIndex(null)}
            />
          </div>
        )}
        {s.isTail && <BeatGridResizeHandle onPointerDown={(e) => handlePointerDown(index, e)} />}
        {s.isTail && (
          <InsertBarButton visible={selection.single === index} onClick={() => handleInsertAfter(index)} />
        )}
      </>
    )
  }

  const editGrid = (
    <div className={cn(compact ? 'p-1' : 'p-2', 'flex flex-col gap-2')} onKeyDown={handleGridKeyDown}>
      <BeatGrid
        beats={displayBeats}
        beatsPerBar={beatsPerBar}
        barsPerRow={columns}
        gridResolution={gridResolution}
        renderSegment={renderEditSegment}
      />
      {selection.range && selection.range[1] > selection.range[0] && (
        <SelectionActionsBar
          count={selection.range[1] - selection.range[0] + 1}
          onMerge={handleMergeSelection}
          onDuplicate={handleDuplicateSelection}
          onDelete={handleDeleteSelection}
          canDelete={canDeleteSelection}
          onCancel={selection.clear}
        />
      )}
      <div className="flex justify-center">
        <button
          type="button"
          onClick={handleAddChord}
          className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-dashed border-slate-300 dark:border-slate-600 text-slate-500 dark:text-slate-400 text-xs hover:border-indigo-400 hover:text-indigo-500 transition-colors"
        >
          <span className="text-base leading-none">+</span> Acorde
        </button>
      </div>
    </div>
  )

  // ── Chord grid ───────────────────────────────────────────────────────────────

  const chordGrid = isEditable && chords.length > 0 ? editGrid : chords.length > 0 ? (
    // No side padding: the chords line up with the lyric chords at the song's alignment.
    <div className={cn(compact ? 'py-1' : 'py-3', 'flex flex-col gap-1')}>
      {Array.from({ length: readLayout.rows }, (_, row) => (
        <div
          key={row}
          className="relative grid gap-0"
          style={{ gridTemplateColumns: `repeat(${readLayout.unitsPerRow}, minmax(0, 1fr))` }}
        >
          {showBarTicks && (
            <div aria-hidden className="pointer-events-none absolute inset-0">
              {Array.from({ length: columns - 1 }, (_, k) => (
                <div
                  key={k}
                  className="absolute top-1/4 bottom-1/4 w-px bg-slate-400/30 dark:bg-white/15"
                  style={{ left: `${((k + 1) / columns) * 100}%` }}
                />
              ))}
            </div>
          )}
          {readLayout.segments
            .filter(seg => seg.row === row)
            .map(seg => {
              const bar = chords[seg.index]
              return (
                <div
                  key={`${seg.index}-${seg.row}`}
                  data-chord-index={seg.index}
                  role={seg.isHead ? 'button' : undefined}
                  tabIndex={seg.isHead ? 0 : -1}
                  onClick={() => handleCellClick(seg.index)}
                  style={{ gridColumn: `${seg.start + 1} / span ${seg.span}`, gridRow: 1 }}
                  className={cn(
                    // relative: the label draws over a bar tick it crosses
                    'relative flex min-w-0 flex-col justify-center',
                    seg.isHead ? ALIGN_ITEMS[textAlign] : 'items-start',
                    'rounded-md',
                    'py-2',
                    textAlign === 'left' ? 'pr-2' : textAlign === 'right' ? 'pl-2' : 'px-2',
                    'transition-colors',
                    isSeekEnabled && !isEditable && 'cursor-pointer hover:bg-white/5',
                  )}
                >
                  {seg.isHead ? (
                    <>
                      <span
                        className={cn(
                          'gs-chord font-mono font-bold',
                          CHORD_LABEL_COLOR,
                          // "No chord" reads as a rest: softer than a chord.
                          isSilentChord(bar.chord) && 'opacity-50',
                          compact ? 'text-sm' : 'text-base'
                        )}
                        style={chordFontStyle}
                      >
                        {bar.chord}
                      </span>
                      {bar.label && (
                        <span className="text-xs text-slate-400 dark:text-slate-500 italic mt-0.5 leading-none">
                          {bar.label}
                        </span>
                      )}
                    </>
                  ) : (
                    // The chord carries on from the previous row.
                    <span
                      className={cn('font-mono font-bold opacity-40', CHORD_LABEL_COLOR, compact ? 'text-sm' : 'text-base')}
                      style={chordFontStyle}
                    >
                      ↳
                    </span>
                  )}
                </div>
              )
            })}
        </div>
      ))}
    </div>
  ) : showPlaceholder ? (
    <div className={cn('p-4 text-center', colors.text, 'opacity-60')}>
      <span className={compact ? 'text-xs' : 'text-sm'}>
        {section.bars} {section.bars === 1 ? 'compás' : 'compases'} de {section.name.toLowerCase()}
      </span>
    </div>
  ) : null

  return (
    <div
      className={cn(
        isEditable
          ? cn('rounded-xl border', colors.bg, colors.border)
          : 'py-1',
        className
      )}
    >
      {/* Header */}
      <div className={cn(
        'flex items-center justify-between',
        isEditable
          ? cn('px-4 py-2', colors.headerBg, 'border-b', colors.border)
          : 'px-1 py-1'
      )}>
        <div className="flex items-center gap-2">
          <span className={isEditable ? 'text-lg' : 'text-base'}>{icon}</span>
          <span className={cn(
            'font-semibold uppercase tracking-wide',
            isEditable ? cn(colors.text, compact ? 'text-xs' : 'text-sm') : cn('text-xs', colors.text, 'opacity-70')
          )}>
            {section.name}
          </span>
        </div>
        <div className={cn('text-xs font-medium', colors.text, 'opacity-75')}>
          {barCount} {barCount === 1 ? 'compás' : 'compases'}
          {section.repeatCount && section.repeatCount > 1 && (
            <span className="ml-2">×{section.repeatCount}</span>
          )}
        </div>
      </div>

      {/* Chord grid — wrapped in DndContext when editable */}
      {isEditable && chords.length > 0 ? (
        <DndContext
          sensors={sensors}
          onDragStart={(e: DragStartEvent) => setActiveId(e.active.id as string)}
          onDragEnd={handleDragEnd}
          onDragCancel={() => setActiveId(null)}
        >
          <SortableContext items={sortableIds} strategy={noReflowStrategy}>
            {chordGrid}
          </SortableContext>
          <DragOverlay>
            {activeChord && (
              <div className={cn('flex items-center justify-center rounded-lg border bg-indigo-600 border-indigo-600 shadow-xl', compact ? 'py-2 px-2' : 'py-3 px-3')}>
                <span className={cn('font-mono font-bold text-white', compact ? 'text-sm' : 'text-base')} style={chordFontStyle}>
                  {activeChord}
                </span>
              </div>
            )}
          </DragOverlay>
        </DndContext>
      ) : (
        chordGrid
      )}

      {/* Bubble menu (portal) */}
      {bubbleMenu.state.visible && bubbleMenu.state.anchorRect && (
        <BubbleMenu
          anchorRect={bubbleMenu.state.anchorRect}
          actions={bubbleMenuActions}
          onClose={bubbleMenu.close}
        />
      )}
    </div>
  )
}

/** Minimal inline version for use within lyrics */
export function InstrumentalSectionInline({
  section,
  transpose = 0,
  className
}: Omit<InstrumentalSectionProps, 'columns' | 'compact'>) {
  const colors = getSectionColors(section.type)
  const icon = getSectionIcon(section.type)

  const chords = section.chordBars.map(bar =>
    transpose !== 0 ? transposeChord(bar.chord, transpose) : bar.chord
  )

  return (
    <div className={cn('py-4', className)}>
      <div className={cn('inline-flex items-center gap-2 px-3 py-1.5 rounded-full', colors.bg, 'border', colors.border)}>
        <span>{icon}</span>
        <span className={cn('text-sm font-semibold uppercase', colors.text)}>{section.name}</span>
        {section.bars > 0 && (
          <span className={cn('text-xs', colors.text, 'opacity-75')}>
            • {section.bars} {section.bars === 1 ? 'bar' : 'bars'}
          </span>
        )}
        {chords.length > 0 && (
          <span className="text-xs font-mono text-slate-600 dark:text-slate-400">
            ({chords.slice(0, 4).join(' → ')}{chords.length > 4 ? '...' : ''})
          </span>
        )}
      </div>
    </div>
  )
}
