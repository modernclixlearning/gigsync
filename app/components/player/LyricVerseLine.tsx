/**
 * LyricVerseLine / LyricVerseRow
 *
 * Read-only rendering of sung lyric lines as continuous verse text — reads
 * like a line of a poem, wrapping naturally. Chords are small floating
 * labels anchored above the character position they belong to; they never
 * break the line into cells/columns. Following the beat is a lighting
 * effect (opacity/glow), not a layout change — see the `[data-chord-index]`
 * highlight rules in SongPlayerContent.
 *
 * `LyricVerseRow` is the shared implementation: it can fuse several
 * consecutive ChordPro lines onto one visual row ("versos por línea" —
 * short rap-style lines pack several per row; a long aria line is one row
 * on its own). `LyricVerseLine` is the single-line convenience wrapper used
 * everywhere a single original line maps 1:1 to one row.
 *
 * A fused row never wraps to a second line — if it doesn't fit the viewport
 * width, it marquees: once it becomes the active row, it scrolls left at a
 * pace matching the row's own beat span (via a plain CSS transition, no
 * animation loop), revealing the rest instead of breaking the verse.
 */

import { useEffect, useRef } from 'react'
import { cn } from '~/lib/utils'
import { splitLineIntoSegments, type LyricParsedLine } from '~/lib/chordpro'
import { pickupSegments } from '~/lib/chordpro/pickup'
import { isSilentChord } from '~/lib/chordpro'
import { calculateElementDuration, type TimelineCalculationOptions } from '~/lib/timeline'

interface VerseEntry {
  line: LyricParsedLine
  elementId: string
}

interface LyricVerseRowProps {
  entries: VerseEntry[]
  className?: string
  onChordClick?: (elementId: string, chordIndex: number | null) => void
  isSeekEnabled?: boolean
  /** Currently playing element id — drives the marquee for this row when it matches one of `entries`. */
  currentElementId?: string | null
  /** Song tempo, used to time the marquee to the row's own beat span. */
  bpm?: number
  /** Time signature (e.g. "4/4") the marquee timing is computed against. */
  timeSignature?: string
  /** Font size (px) of the floating chord labels above the lyrics. Default 26. */
  chordFontSize?: number
  /** Overrides the theme's lyric text color. Applied inline since it must win over the default `dark:text-white` class. */
  lyricsTextColor?: string | null
}

// Same options the real autoscroll timeline was built with (see useSmartAutoScroll's
// calculationOptions in SongPlayerContent) — the marquee has to use the identical
// duration rule or it drifts out of sync with how long the row actually stays active.
const TIMELINE_OPTIONS: TimelineCalculationOptions = {
  defaultBarsPerLine: 2,
  defaultBeatsPerChord: 4,
  intelligentEstimation: false,
}

/**
 * Cell texts with runs of spaces collapsed the way running text collapses
 * them. Each cell keeps its own spaces (white-space: pre, see below) so a
 * space at a cell's edge isn't dropped — this keeps that from doubling them.
 */
function collapseCellSpaces(prefix: string, texts: string[]): string[] {
  let prevEndsInSpace = /\s$/.test(prefix)
  return texts.map((t) => {
    let out = t.replace(/\s+/g, ' ')
    if (prevEndsInSpace && out.startsWith(' ')) out = out.slice(1)
    if (out) prevEndsInSpace = out.endsWith(' ')
    return out
  })
}

function totalBeats(entries: VerseEntry[], timeSignature: string): number {
  return entries.reduce(
    (sum, entry) => sum + calculateElementDuration(entry.line, TIMELINE_OPTIONS, timeSignature),
    0
  )
}

export function LyricVerseRow({
  entries,
  className,
  onChordClick,
  isSeekEnabled = false,
  currentElementId,
  bpm,
  timeSignature = '4/4',
  chordFontSize = 26,
  lyricsTextColor,
}: LyricVerseRowProps) {
  const rowRef = useRef<HTMLParagraphElement>(null)
  const animRef = useRef<Animation | null>(null)

  const isActive = currentElementId != null && entries.some((e) => e.elementId === currentElementId)
  const beats = entries.length > 0 ? totalBeats(entries, timeSignature) : 0
  const durationSeconds = bpm && bpm > 0 ? (beats / bpm) * 60 : 0

  // Driven imperatively via the Web Animations API, started once per
  // active-window — NOT via a React `style` prop. SongPlayerContent
  // re-renders this row on every beat tick (for the chord-glow highlight),
  // and re-applying `transform`/`transition` through React's style diffing
  // on every one of those renders was interrupting/restarting a plain CSS
  // transition before it ever finished, so the marquee never reached the
  // end of the line. A WAAPI animation runs on the compositor, immune to
  // how often the component re-renders.
  useEffect(() => {
    const el = rowRef.current
    if (!el) return
    if (!isActive) {
      animRef.current?.cancel()
      animRef.current = null
      return
    }

    const overflow = Math.max(0, el.scrollWidth - el.clientWidth)
    if (overflow === 0 || durationSeconds <= 0) return

    animRef.current = el.animate(
      [{ transform: 'translateX(0px)' }, { transform: `translateX(-${overflow}px)` }],
      { duration: durationSeconds * 1000, easing: 'linear', fill: 'forwards' }
    )
    return () => {
      animRef.current?.cancel()
      animRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isActive])

  if (entries.length === 0) return null

  return (
    <p
      ref={rowRef}
      data-bar-element
      className={cn(
        'pt-[0.9em] leading-relaxed whitespace-nowrap overflow-hidden',
        'text-slate-900 dark:text-white font-semibold',
        className
      )}
      style={lyricsTextColor ? { color: lyricsTextColor } : undefined}
    >
      {entries.map((entry, entryIndex) => {
        const segments = splitLineIntoSegments(entry.line)
        // Text before the first chord ("I [E6]love her") belongs to no chord
        // cell: render it on its own, without a data-chord-index, so the beat
        // highlight indices still match the chords. A line with no chords at
        // all is all prefix.
        const firstChordPos = segments.length > 0 ? Math.min(...entry.line.chords.map((c) => c.position)) : entry.line.text.length
        const prefix = entry.line.text.slice(0, firstChordPos)
        if (segments.length === 0 && !prefix.trim()) return null
        const texts = collapseCellSpaces(prefix, segments.map((seg) => seg.text))

        return (
          <span key={entry.elementId} data-element-id={entry.elementId}>
            {/* The levare, one piece per part (`[^0.5]the [^0.5]sun`) so each lights up on its own beat */}
            {prefix &&
              (pickupSegments(entry.line).length > 1 ? (
                pickupSegments(entry.line).map((part, p) => (
                  <span key={`p${p}`} data-pickup data-pickup-part={p}>
                    {part}
                  </span>
                ))
              ) : (
                <span data-pickup data-pickup-part={0}>
                  {prefix}
                </span>
              ))}
            {segments.map((seg, i) => (
              <span
                key={i}
                data-chord-index={i}
                role={isSeekEnabled ? 'button' : undefined}
                tabIndex={isSeekEnabled ? 0 : undefined}
                onClick={isSeekEnabled ? () => onChordClick?.(entry.elementId, i) : undefined}
                data-chord={seg.chord || undefined}
                // A cell is never narrower than its chord label plus a gap: an
                // invisible, zero-height copy of the chord (::before) sets its
                // minimum width, so a chord with no syllable under it (or a
                // short one) doesn't overlap the next chord.
                className={cn(
                  'relative inline-block whitespace-pre',
                  seg.chord &&
                    'before:invisible before:block before:h-0 before:overflow-hidden before:pr-[0.5em] before:font-mono before:font-bold before:leading-none before:content-[attr(data-chord)] before:text-[length:var(--gs-chord-size)]',
                  isSeekEnabled && 'cursor-pointer'
                )}
                style={{ '--gs-chord-size': `${chordFontSize}px` } as React.CSSProperties}
              >
                {seg.chord && (
                  <span
                    aria-hidden
                    className={cn(
                      'gs-chord absolute -top-[0.9em] left-0 font-mono font-bold text-sky-400/70 leading-none select-none',
                      // "No chord" reads as a rest: softer than a chord.
                      isSilentChord(seg.chord) && 'opacity-50'
                    )}
                    style={{ fontSize: chordFontSize }}
                  >
                    {seg.chord}
                  </span>
                )}
                {/* Zero-width space keeps a text line (and the baseline) in an empty cell */}
                {texts[i] || '\u200B'}
              </span>
            ))}
            {/* Several original verses sharing this row — a faint divider, not a border/box */}
            {entryIndex < entries.length - 1 && (
              <span aria-hidden className="mx-4 text-white/15 select-none">
                /
              </span>
            )}
          </span>
        )
      })}
    </p>
  )
}

interface LyricVerseLineProps {
  line: LyricParsedLine
  elementId: string
  className?: string
  onChordClick?: (elementId: string, chordIndex: number | null) => void
  isSeekEnabled?: boolean
  currentElementId?: string | null
  bpm?: number
  timeSignature?: string
  /** Font size (px) of the floating chord labels above the lyrics. Default 26. */
  chordFontSize?: number
  /** Overrides the theme's lyric text color. Applied inline since it must win over the default `dark:text-white` class. */
  lyricsTextColor?: string | null
}

export function LyricVerseLine({ line, elementId, ...rest }: LyricVerseLineProps) {
  return <LyricVerseRow entries={[{ line, elementId }]} {...rest} />
}
