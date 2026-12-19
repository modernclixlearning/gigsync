/**
 * Colours for the ChordPro editor: which stretches of a line are a chord, its beats, a levare…
 * Pure, so it can be tested without an editor; the editor only paints the ranges.
 */

import { isNoChord, isValidChord, parseSectionHeader } from './instrumental'

export type HighlightKind =
  | 'directive'
  | 'section'
  | 'chord'
  | 'nochord'
  | 'beats'
  | 'pickup'
  | 'bar'
  | 'label'
  | 'repeat'
  | 'bracket'

/** A stretch of the line (offsets into it), in order and never overlapping the next one. */
export interface HighlightSpan {
  from: number
  to: number
  kind: HighlightKind
}

const PICKUP = /^\^\d+(?:\.\d+)?$/
const NUMBER = /^\d+(?:\.\d+)?$/

function highlightBars(line: string, spans: HighlightSpan[]) {
  for (const match of line.matchAll(/\([^)]*\)?|\||[^\s|()]+/g)) {
    const text = match[0]
    const from = match.index!
    const to = from + text.length
    let kind: HighlightKind | null = null
    if (text === '|') kind = 'bar'
    else if (text.startsWith('(')) kind = 'label'
    else if (isNoChord(text)) kind = 'nochord'
    else if (isValidChord(text)) kind = 'chord'
    else if (NUMBER.test(text)) kind = 'beats'
    else if (PICKUP.test(text)) kind = 'pickup'
    else if (/^x\d+$/i.test(text)) kind = 'repeat'
    if (kind) spans.push({ from, to, kind })
  }
}

function highlightLyric(line: string, spans: HighlightSpan[]) {
  for (const match of line.matchAll(/\[([^\]]+)\]/g)) {
    const start = match.index!
    const end = start + match[0].length
    const content = match[1]

    if (PICKUP.test(content)) {
      spans.push({ from: start, to: end, kind: 'pickup' })
      continue
    }

    const colon = content.indexOf(':')
    const name = colon === -1 ? content : content.slice(0, colon)
    const nameFrom = start + 1
    if (name.trim() === '' && colon !== -1) {
      spans.push({ from: start, to: end, kind: 'beats' })
      continue
    }
    const noChord = isNoChord(name)
    if (!noChord && !isValidChord(name)) continue

    spans.push({ from: start, to: nameFrom, kind: 'bracket' })
    spans.push({ from: nameFrom, to: nameFrom + name.length, kind: noChord ? 'nochord' : 'chord' })
    if (colon !== -1) spans.push({ from: nameFrom + name.length, to: end - 1, kind: 'beats' })
    spans.push({ from: end - 1, to: end, kind: 'bracket' })
  }
}

/** The coloured stretches of one line of the song text. */
export function highlightLine(line: string): HighlightSpan[] {
  const trimmed = line.trim()
  if (!trimmed) return []
  const lead = line.length - line.trimStart().length
  const spans: HighlightSpan[] = []

  if (trimmed.startsWith('{')) {
    spans.push({ from: lead, to: lead + trimmed.length, kind: 'directive' })
  } else if (parseSectionHeader(trimmed)) {
    spans.push({ from: lead, to: lead + trimmed.length, kind: 'section' })
  } else if (trimmed.includes('|') && !trimmed.includes('[')) {
    highlightBars(line, spans)
  } else {
    highlightLyric(line, spans)
  }
  return spans
}
