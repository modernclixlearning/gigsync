/**
 * The blocks the editor's toolbar inserts: a verse, a chorus, a bridge, an instrumental part,
 * a levare and a silence. Pure: given the text and where the cursor is, it says what to put
 * where (the editor only applies it).
 *
 * - Parts (`[Verse]`…) go on a line of their own: on the empty line the cursor is on, or after the
 *   line it is on, with a blank line between.
 * - The levare goes at the start of the line (`[^1]` on a lyric, `^1 ` on a line of bars).
 * - The silence goes where the cursor is (`[N.C.:2]` in a lyric, `N.C. |` among bars).
 */

import { chordsOfKey } from './suggest'

export type BlockId = 'verse' | 'chorus' | 'bridge' | 'instrumental' | 'levare' | 'silence'

export interface BlockButton {
  id: BlockId
  label: string
  /** What the button does, for its tooltip. */
  title: string
}

export const BLOCK_BUTTONS: BlockButton[] = [
  { id: 'verse', label: 'Estrofa', title: 'Inserta una parte [Verse]' },
  { id: 'chorus', label: 'Estribillo', title: 'Inserta una parte [Chorus]' },
  { id: 'bridge', label: 'Puente', title: 'Inserta una parte [Bridge]' },
  { id: 'instrumental', label: 'Instrumental', title: 'Inserta una parte instrumental con 4 compases' },
  { id: 'levare', label: 'Levare', title: 'Pone un levare al principio de la línea' },
  { id: 'silence', label: 'Silencio', title: 'Inserta un silencio (N.C.) donde está el cursor' },
]

export interface BlockContext {
  /** The song's key: the instrumental part starts with its chords. */
  key?: string
  beatsPerBar: number
}

export interface BlockInsertion {
  /** The stretch of the text that is replaced… */
  from: number
  to: number
  /** …by this, and the cursor ends up here (a position in the new text). */
  insert: string
  cursor: number
}

const SECTION_HEADER: Partial<Record<BlockId, string>> = {
  verse: '[Verse]',
  chorus: '[Chorus]',
  bridge: '[Bridge]',
}

/** Four bars on the key's tonic, subdominant and dominant — or a common progression with no key. */
function instrumentalBody(key: string | undefined): string {
  const chords = chordsOfKey(key)
  const progression = chords.length >= 3 ? [0, 1, 2, 0].map((index) => chords[index].chord) : ['C', 'G', 'Am', 'F']
  return `${progression.join(' | ')} |`
}

/** Where the line that holds `position` starts and ends. */
function lineBounds(text: string, position: number): { start: number; end: number } {
  const start = text.lastIndexOf('\n', position - 1) + 1
  const newline = text.indexOf('\n', position)
  return { start, end: newline === -1 ? text.length : newline }
}

/** A line of bars: it has `|` and no bracket. */
const isBarsLine = (line: string) => line.includes('|') && !line.includes('[')

/**
 * What a toolbar button does at `position` of `text`, or `null` when there is nothing to do
 * (a levare on a line that already has one).
 */
export function blockInsertion(block: BlockId, text: string, position: number, context: BlockContext): BlockInsertion | null {
  const { start, end } = lineBounds(text, position)
  const line = text.slice(start, end)

  if (block === 'levare') {
    if (/^\s*(\[\^|\^)/.test(line)) return null
    const insert = isBarsLine(line) ? '^1 ' : '[^1]'
    return { from: start, to: start, insert, cursor: start + insert.length }
  }

  if (block === 'silence') {
    if (isBarsLine(line)) {
      const before = text.slice(start, position)
      const lead = before === '' || /\s$/.test(before) ? '' : ' '
      const insert = `${lead}N.C. | `
      return { from: position, to: position, insert, cursor: position + insert.length }
    }
    const beats = Math.max(1, Math.round(context.beatsPerBar / 2))
    const insert = `[N.C.:${beats}]`
    return { from: position, to: position, insert, cursor: position + insert.length }
  }

  // A part, on a line of its own.
  const header = block === 'instrumental' ? '[Instrumental | 4 bars]' : SECTION_HEADER[block]
  if (!header) return null
  const body = block === 'instrumental' ? `\n${instrumentalBody(context.key)}` : ''
  const lines = header + body

  // The cursor lands in the part: after the header, or at the end of the bars to change them.
  const cursorInPart = block === 'instrumental' ? lines.length : header.length + 1
  if (line.trim() === '') {
    // The empty line the cursor is on becomes the part.
    return { from: start, to: end, insert: `${lines}\n`, cursor: start + cursorInPart }
  }
  return { from: end, to: end, insert: `\n\n${lines}\n`, cursor: end + 2 + cursorInPart }
}
