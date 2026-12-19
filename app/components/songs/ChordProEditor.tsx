import { useEffect, useRef } from 'react'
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
import { linter, lintGutter, type Diagnostic } from '@codemirror/lint'
import { highlightLine, type HighlightKind } from '~/lib/chordpro/highlight'
import { lintChordPro } from '~/lib/chordpro/lint'
import { cn } from '~/lib/utils'

export interface ChordProEditorProps {
  /** Id of the editable element (for a `<label htmlFor>`). */
  id?: string
  value: string
  onChange: (value: string) => void
  readOnly?: boolean
  /** Beats in a bar of the song: how the quick fix splits a bar between several chords. */
  beatsPerBar?: number
  placeholder?: string
  ariaLabel?: string
  /** Sizing/shape of the box (height classes go here). */
  className?: string
}

/** Marks a change that came from the `value` prop, so it is not reported back as typing. */
const External = Annotation.define<boolean>()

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

const theme = EditorView.theme({
  '&': { height: '100%', fontSize: '0.875rem' },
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
  const readOnlyRef = useRef(readOnly)
  readOnlyRef.current = readOnly
  const editableRef = useRef(new Compartment())

  useEffect(() => {
    const host = hostRef.current
    if (!host) return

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
          EditorView.updateListener.of((update) => {
            if (!update.docChanged) return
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

  return (
    <div
      ref={hostRef}
      className={cn(
        'cm-chordpro overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700',
        'text-slate-900 dark:text-white focus-within:ring-2 focus-within:ring-indigo-500',
        readOnly ? 'bg-slate-50 dark:bg-[#151a2e]' : 'bg-white dark:bg-[#1a1f36]',
        className
      )}
    />
  )
}
