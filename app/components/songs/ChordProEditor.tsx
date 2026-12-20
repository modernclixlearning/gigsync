import { useEffect, useRef, useState } from 'react'
import { Annotation, Compartment, EditorState, RangeSetBuilder, StateEffect } from '@codemirror/state'
import {
  Decoration,
  EditorView,
  ViewPlugin,
  keymap,
  placeholder as placeholderExtension,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { autocompletion, type Completion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete'
import { linter, lintGutter, type Diagnostic } from '@codemirror/lint'
import { highlightLine, type HighlightKind } from '~/lib/chordpro/highlight'
import { lintChordPro } from '~/lib/chordpro/lint'
import { collectUsedChords, suggestAt } from '~/lib/chordpro/suggest'
import { BLOCK_BUTTONS, blockInsertion, type BlockId } from '~/lib/chordpro/blocks'
import { convertChordsOverLyrics } from '~/lib/chordpro/chordsOverLyrics'
import { cn } from '~/lib/utils'

export interface ChordProEditorProps {
  /** Id of the editable element (for a `<label htmlFor>`). */
  id?: string
  value: string
  onChange: (value: string) => void
  readOnly?: boolean
  /** Beats in a bar of the song: how the quick fix splits a bar between several chords. */
  beatsPerBar?: number
  /** The song's key (`Cm`): the chords that belong to it are suggested while typing. */
  songKey?: string
  placeholder?: string
  ariaLabel?: string
  /** Sizing/shape of the box (height classes go here). */
  className?: string
}

/** A chord sheet that was converted as it was pasted, and what it takes to put it back. */
interface PasteNotice {
  /** Lines that had their chords on the line above. */
  lines: number
  /** What was on the clipboard. */
  original: string
  /** Where the converted text starts, and what it is. */
  from: number
  converted: string
}

/** Marks a change that came from the `value` prop, so it is not reported back as typing. */
const External = Annotation.define<boolean>()

const fontButtonClass =
  'rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-[#1a1f36] dark:text-slate-200 dark:hover:bg-slate-800'

/** Asks for the text to be checked again (the lock or the meter changed what a fix can do). */
const Relint = StateEffect.define<null>()

const KIND_CLASS: Record<HighlightKind, string> = {
  directive: 'cm-cp-directive',
  section: 'cm-cp-section',
  chord: 'cm-cp-chord',
  nochord: 'cm-cp-nochord',
  beats: 'cm-cp-beats',
  pickup: 'cm-cp-pickup',
  bar: 'cm-cp-bar',
  label: 'cm-cp-label',
  repeat: 'cm-cp-repeat',
  bracket: 'cm-cp-bracket',
}

const MARKS = Object.fromEntries(
  Object.entries(KIND_CLASS).map(([kind, name]) => [kind, Decoration.mark({ class: name })])
) as Record<HighlightKind, Decoration>

function buildDecorations(state: EditorState): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>()
  for (let n = 1; n <= state.doc.lines; n++) {
    const line = state.doc.line(n)
    for (const span of highlightLine(line.text)) {
      builder.add(line.from + span.from, line.from + span.to, MARKS[span.kind])
    }
  }
  return builder.finish()
}

/** Colours the parts of the song text: chords, beats, levares, bars, headers. */
const chordProColours = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet
    constructor(view: EditorView) {
      this.decorations = buildDecorations(view.state)
    }
    update(update: ViewUpdate) {
      if (update.docChanged) this.decorations = buildDecorations(update.state)
    }
  },
  { decorations: (plugin) => plugin.decorations }
)

/** Sizes of the text, in px: the song is read from a stand, so it can go big. */
const FONT_SIZES = [12, 14, 16, 18, 20, 24, 28, 32]
const DEFAULT_FONT_SIZE = 14
const FONT_SIZE_STORAGE_KEY = 'gigsync:editor-font-size'

const theme = EditorView.theme({
  '&': { height: '100%', fontSize: 'var(--cm-font-size, 14px)' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': {
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
    lineHeight: '1.6',
    overflow: 'auto',
  },
  '.cm-content': { padding: '0.75rem 0.25rem', caretColor: 'currentColor' },
  '.cm-line': { padding: '0 0.5rem' },
  '.cm-gutters': { backgroundColor: 'transparent', border: 'none' },
})

/**
 * The song text (lyrics with `[Am:2]` chords, `[Intro | 4 bars]` sections, `Am | G |` bars…)
 * as a code editor: colours for each kind of mark, and underlines with an explanation — and a
 * one-click fix when there is an obvious one — on whatever the player would not understand.
 */
export function ChordProEditor({
  id,
  value,
  onChange,
  readOnly = false,
  beatsPerBar = 4,
  songKey,
  placeholder,
  ariaLabel,
  className,
}: ChordProEditorProps) {
  const hostRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const beatsRef = useRef(beatsPerBar)
  beatsRef.current = beatsPerBar
  const keyRef = useRef(songKey)
  keyRef.current = songKey
  const readOnlyRef = useRef(readOnly)
  readOnlyRef.current = readOnly
  const editableRef = useRef(new Compartment())
  const [pasteNotice, setPasteNotice] = useState<PasteNotice | null>(null)
  const [fontSize, setFontSize] = useState(DEFAULT_FONT_SIZE)

  // The size is remembered across songs and sessions (read after mount: the server renders the default).
  useEffect(() => {
    const saved = Number(window.localStorage.getItem(FONT_SIZE_STORAGE_KEY))
    if (FONT_SIZES.includes(saved)) setFontSize(saved)
  }, [])

  const changeFontSize = (direction: -1 | 1) => {
    const index = FONT_SIZES.indexOf(fontSize)
    const next = FONT_SIZES[Math.min(FONT_SIZES.length - 1, Math.max(0, index + direction))]
    setFontSize(next)
    window.localStorage.setItem(FONT_SIZE_STORAGE_KEY, String(next))
  }

  // The text got bigger or smaller: the editor measures its lines again.
  useEffect(() => {
    viewRef.current?.requestMeasure()
  }, [fontSize])

  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    // What the line is asking for under the cursor: a chord, how long it lasts, a section…
    const suggestSource = (context: CompletionContext): CompletionResult | null => {
      if (readOnlyRef.current) return null
      const line = context.state.doc.lineAt(context.pos)
      const result = suggestAt(line.text, context.pos - line.from, {
        key: keyRef.current,
        beatsPerBar: beatsRef.current,
        usedChords: collectUsedChords(context.state.doc.toString()),
      })
      if (!result) return null
      return {
        from: line.from + result.from,
        to: line.from + result.to,
        filter: false,
        options: result.options.map(
          (option): Completion => ({
            label: option.label,
            apply: option.insert,
            detail: option.detail,
            type: option.kind,
            boost: option.boost,
          })
        ),
      }
    }

    const lintSource = (view: EditorView): Diagnostic[] =>
      lintChordPro(view.state.doc.toString(), { beatsPerBar: beatsRef.current }).map((found) => ({
        from: found.from,
        to: found.to,
        severity: found.severity,
        message: found.message,
        source: 'GigSync',
        // The fixes are measured from the start of the remark, which the editor keeps in place
        // while the text around it changes.
        actions: readOnlyRef.current
          ? []
          : found.fixes.map((fix) => ({
              name: fix.label,
              apply(view: EditorView, from: number) {
                const length = view.state.doc.length
                const start = Math.min(length, from + (fix.from - found.from))
                const end = Math.min(length, from + (fix.to - found.from))
                view.dispatch({ changes: { from: start, to: end, insert: fix.insert }, selection: { anchor: start + fix.insert.length } })
                view.focus()
              },
            })),
      }))

    const view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: value,
        extensions: [
          history(),
          keymap.of([...defaultKeymap, ...historyKeymap]),
          EditorView.lineWrapping,
          chordProColours,
          autocompletion({ override: [suggestSource], icons: false, closeOnBlur: true }),
          linter(lintSource, {
            delay: 400,
            needsRefresh: (update) => update.transactions.some((tr) => tr.effects.some((effect) => effect.is(Relint))),
          }),
          lintGutter(),
          theme,
          placeholder ? placeholderExtension(placeholder) : [],
          EditorView.contentAttributes.of({
            ...(id ? { id } : {}),
            ...(ariaLabel ? { 'aria-label': ariaLabel } : {}),
            spellcheck: 'false',
            autocorrect: 'off',
            autocapitalize: 'off',
          }),
          editableRef.current.of([EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)]),
          // A chord sheet (chords on the line above the lyric) pasted here is converted on the spot.
          EditorView.domEventHandlers({
            paste(event, view) {
              if (readOnlyRef.current) return false
              const text = event.clipboardData?.getData('text/plain')
              if (!text) return false
              const result = convertChordsOverLyrics(text)
              if (result.mergedLines === 0) return false
              event.preventDefault()
              const { from, to } = view.state.selection.main
              view.dispatch({
                changes: { from, to, insert: result.chordPro },
                selection: { anchor: from + result.chordPro.length },
                scrollIntoView: true,
                userEvent: 'input.paste',
              })
              setPasteNotice({ lines: result.mergedLines + result.chordOnlyLines, original: text, from, converted: result.chordPro })
              return true
            },
          }),
          EditorView.updateListener.of((update) => {
            if (!update.docChanged) return
            // Typing after the paste settles it: the way back is for right after.
            if (!update.transactions.some((tr) => tr.isUserEvent('input.paste'))) setPasteNotice(null)
            if (update.transactions.some((tr) => tr.annotation(External))) return
            onChangeRef.current(update.state.doc.toString())
          }),
        ],
      }),
    })
    viewRef.current = view
    return () => {
      view.destroy()
      viewRef.current = null
    }
    // The editor is built once; what changes later is reconfigured by the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Follow the text when it changes from outside (chord drag on the sheet, switching songs…).
  useEffect(() => {
    const view = viewRef.current
    if (!view || view.state.doc.toString() === value) return
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: value },
      annotations: External.of(true),
    })
  }, [value])

  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.dispatch({
      effects: [
        editableRef.current.reconfigure([EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)]),
        Relint.of(null),
      ],
    })
  }, [readOnly])

  // A different meter changes how a bar is split by the fix.
  useEffect(() => {
    viewRef.current?.dispatch({ effects: Relint.of(null) })
  }, [beatsPerBar])

  /** Inserts what a toolbar button stands for, where the cursor is. */
  const insertBlock = (block: BlockId) => {
    const view = viewRef.current
    if (!view || readOnly) return
    const found = blockInsertion(block, view.state.doc.toString(), view.state.selection.main.head, {
      key: songKey,
      beatsPerBar,
    })
    if (found) {
      view.dispatch({
        changes: { from: found.from, to: found.to, insert: found.insert },
        selection: { anchor: found.cursor },
        scrollIntoView: true,
        userEvent: 'input',
      })
    }
    view.focus()
  }

  /** Puts back what was on the clipboard, as it came. */
  const undoConversion = () => {
    const view = viewRef.current
    const notice = pasteNotice
    setPasteNotice(null)
    if (!view || !notice) return
    const end = notice.from + notice.converted.length
    // Only while the pasted text is still there as it was inserted.
    if (view.state.sliceDoc(notice.from, end) !== notice.converted) return
    view.dispatch({
      changes: { from: notice.from, to: end, insert: notice.original },
      selection: { anchor: notice.from + notice.original.length },
    })
    view.focus()
  }

  return (
    <>
      <div className="mb-1 flex items-start justify-between gap-2">
      {!readOnly ? (
        <div role="toolbar" aria-label="Insertar bloques" className="flex flex-wrap gap-1">
          {BLOCK_BUTTONS.map((block) => (
            <button
              key={block.id}
              type="button"
              title={block.title}
              // Keep the cursor where it is: the click must not take the focus from the text.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => insertBlock(block.id)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#1a1f36] dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {block.label}
            </button>
          ))}
        </div>
      ) : (
        <span />
      )}
        <div role="group" aria-label="Tamaño de la letra" className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => changeFontSize(-1)}
            disabled={fontSize === FONT_SIZES[0]}
            aria-label="Letra más chica"
            title="Letra más chica"
            className={fontButtonClass}
          >
            A−
          </button>
          <span aria-live="polite" className="w-9 text-center text-xs tabular-nums text-slate-500 dark:text-slate-400">
            {fontSize} px
          </span>
          <button
            type="button"
            onClick={() => changeFontSize(1)}
            disabled={fontSize === FONT_SIZES[FONT_SIZES.length - 1]}
            aria-label="Letra más grande"
            title="Letra más grande"
            className={fontButtonClass}
          >
            A+
          </button>
        </div>
      </div>
      {pasteNotice && (
        <div
          role="status"
          className="mb-1 flex items-center justify-between gap-2 rounded-lg bg-indigo-50 px-3 py-2 text-xs text-indigo-800 dark:bg-indigo-500/15 dark:text-indigo-200"
        >
          <span>
            Pegaste un cifrado con los acordes arriba de la letra: lo convertí ({pasteNotice.lines}{' '}
            {pasteNotice.lines === 1 ? 'línea' : 'líneas'}).
          </span>
          <span className="flex shrink-0 gap-3">
            <button type="button" onClick={undoConversion} className="font-semibold underline">
              Dejar como estaba
            </button>
            <button type="button" onClick={() => setPasteNotice(null)} aria-label="Cerrar el aviso">
              ×
            </button>
          </span>
        </div>
      )}
      <div
        ref={hostRef}
        style={{ '--cm-font-size': `${fontSize}px` } as React.CSSProperties}
        className={cn(
          'cm-chordpro overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700',
          'text-slate-900 dark:text-white focus-within:ring-2 focus-within:ring-indigo-500',
          readOnly ? 'bg-slate-50 dark:bg-[#151a2e]' : 'bg-white dark:bg-[#1a1f36]',
          className
        )}
      />
    </>
  )
}
