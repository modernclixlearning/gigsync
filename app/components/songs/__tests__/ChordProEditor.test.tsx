import { describe, it, expect, vi, beforeAll } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { EditorView } from '@codemirror/view'
import { acceptCompletion, completionStatus, currentCompletions, startCompletion } from '@codemirror/autocomplete'
import { ChordProEditor } from '../ChordProEditor'

// jsdom has no layout: CodeMirror measures text through these.
beforeAll(() => {
  const emptyRects = () => Object.assign([], { item: () => null })
  const rect = () => ({ x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) })
  Range.prototype.getClientRects = emptyRects as never
  Range.prototype.getBoundingClientRect = rect as never
  document.elementFromPoint = (() => null) as never
})

const viewOf = (container: HTMLElement) => EditorView.findFromDOM(container.querySelector('.cm-editor') as HTMLElement)!

describe('ChordProEditor', () => {
  it('shows the text, labelled for the field', () => {
    render(<ChordProEditor id="song-lyrics" ariaLabel="Letra" value={'[Am]Hello\nworld'} onChange={vi.fn()} />)
    const field = screen.getByLabelText('Letra')
    expect(field).toHaveAttribute('id', 'song-lyrics')
    expect(field).toHaveTextContent('[Am]Helloworld')
  })

  it('colours the chord and its beats', () => {
    const { container } = render(<ChordProEditor value="[Am:2]Hello" onChange={vi.fn()} />)
    expect(container.querySelector('.cm-cp-chord')).toHaveTextContent('Am')
    expect(container.querySelector('.cm-cp-beats')).toHaveTextContent(':2')
  })

  it('reports what is typed', () => {
    const onChange = vi.fn()
    const { container } = render(<ChordProEditor value="Hello" onChange={onChange} />)
    viewOf(container).dispatch({ changes: { from: 5, insert: ' [G]world' } })
    expect(onChange).toHaveBeenCalledWith('Hello [G]world')
  })

  it('follows a new value from outside without reporting it back as typing', () => {
    const onChange = vi.fn()
    const { container, rerender } = render(<ChordProEditor value="one" onChange={onChange} />)
    rerender(<ChordProEditor value="two" onChange={onChange} />)
    expect(viewOf(container).state.doc.toString()).toBe('two')
    expect(onChange).not.toHaveBeenCalled()
  })

  it('does not accept typing while read-only, and does again once unlocked', () => {
    const { container, rerender } = render(<ChordProEditor ariaLabel="Letra" value="Hello" onChange={vi.fn()} readOnly />)
    expect(container.querySelector('.cm-content')).toHaveAttribute('contenteditable', 'false')
    rerender(<ChordProEditor ariaLabel="Letra" value="Hello" onChange={vi.fn()} readOnly={false} />)
    expect(container.querySelector('.cm-content')).toHaveAttribute('contenteditable', 'true')
  })

  it('underlines a line that will not be understood and fixes it with one click', async () => {
    const onChange = vi.fn()
    const text = 'C#m | G#m | A#7 D#7 | G# |'
    const { container } = render(<ChordProEditor value={text} onChange={onChange} />)
    await waitFor(() => expect(container.querySelector('.cm-lintRange-error')).not.toBeNull(), { timeout: 3000 })
    expect(container.querySelector('.cm-lintRange-error')).toHaveTextContent('A#7 D#7')

    // The tooltip shows on hover; the editor keeps its diagnostics in state, so apply the action directly.
    const { forEachDiagnostic } = await import('@codemirror/lint')
    const view = viewOf(container)
    let applied = false
    forEachDiagnostic(view.state, (diagnostic, from, to) => {
      const action = diagnostic.actions?.[0]
      if (!action || applied) return
      applied = true
      action.apply(view, from, to)
    })
    expect(applied).toBe(true)
    expect(onChange).toHaveBeenLastCalledWith('C#m | G#m | A#7 2 D#7 2 | G# |')
  })

  it('offers no fix while read-only', async () => {
    const { container } = render(<ChordProEditor value="Am | A#7 D#7 |" onChange={vi.fn()} readOnly />)
    await waitFor(() => expect(container.querySelector('.cm-lintRange-error')).not.toBeNull(), { timeout: 3000 })
    const { forEachDiagnostic } = await import('@codemirror/lint')
    const actions: number[] = []
    forEachDiagnostic(viewOf(container).state, (diagnostic) => actions.push(diagnostic.actions?.length ?? 0))
    expect(actions).toEqual([0])
  })

  it('says nothing about a song it understands', async () => {
    const { container } = render(<ChordProEditor value={'[Intro | 4 bars]\nAm | G 2 | C | F |\n[Am:2]Hello'} onChange={vi.fn()} />)
    await new Promise((resolve) => setTimeout(resolve, 700))
    expect(container.querySelector('.cm-lintRange')).toBeNull()
    fireEvent.focus(container)
  })

  describe("pasting a chord sheet", () => {
    const sheet = ["[Verse]", "                   G7", "que vos eras mi alegría", "                 Cm", "y mi sueño abrasador,"].join("\n")
    const converted = "[Verse]\nque vos eras mi ale[G7]gría\ny mi sueño abrasa[Cm]dor,"
    const paste = (container: HTMLElement, text: string) =>
      fireEvent.paste(container.querySelector(".cm-content") as HTMLElement, { clipboardData: { getData: () => text } })

    it("converts chords-over-lyrics on the spot, and says so", () => {
      const onChange = vi.fn()
      const { container } = render(<ChordProEditor value="" onChange={onChange} />)
      paste(container, sheet)
      expect(viewOf(container).state.doc.toString()).toBe(converted)
      expect(onChange).toHaveBeenLastCalledWith(converted)
      expect(screen.getByRole("status")).toHaveTextContent("lo convertí (2 líneas)")
    })

    it("puts the text back as it was with \"Dejar como estaba\"", () => {
      const onChange = vi.fn()
      const { container } = render(<ChordProEditor value="" onChange={onChange} />)
      paste(container, sheet)
      fireEvent.click(screen.getByRole("button", { name: "Dejar como estaba" }))
      expect(viewOf(container).state.doc.toString()).toBe(sheet)
      expect(onChange).toHaveBeenLastCalledWith(sheet)
      expect(screen.queryByRole("status")).toBeNull()
    })

    it("drops the notice once something else is typed", async () => {
      const { container } = render(<ChordProEditor value="" onChange={vi.fn()} />)
      paste(container, sheet)
      viewOf(container).dispatch({ changes: { from: 0, insert: "x" } })
      await waitFor(() => expect(screen.queryByRole("status")).toBeNull())
    })

    it("leaves a paste that is not a chord sheet to the editor", () => {
      const { container } = render(<ChordProEditor value="" onChange={vi.fn()} />)
      paste(container, "[Am]already inline\nplain words")
      expect(screen.queryByRole("status")).toBeNull()
    })

    it("does not convert while read-only", () => {
      const { container } = render(<ChordProEditor value="" onChange={vi.fn()} readOnly />)
      paste(container, sheet)
      expect(viewOf(container).state.doc.toString()).toBe("")
      expect(screen.queryByRole("status")).toBeNull()
    })
  })

  describe("suggestions", () => {
    /** Types `text` at the end of the document and opens the list, as if it were asked for. */
    const typeAndAsk = async (container: HTMLElement, text: string) => {
      const view = viewOf(container)
      view.dispatch({ changes: { from: view.state.doc.length, insert: text }, selection: { anchor: view.state.doc.length + text.length } })
      startCompletion(view)
      await waitFor(() => expect(completionStatus(view.state)).toBe("active"))
      return view
    }

    it("offers the chords of the key when a bracket opens, and applies one with its closing bracket", async () => {
      const { container } = render(<ChordProEditor value="Hello " songKey="Cm" onChange={vi.fn()} />)
      const view = await typeAndAsk(container, "[F")
      expect(currentCompletions(view.state).map((option) => option.label)).toContain("Fm")
      // The list ignores an accept in the first moments after it opens.
      await new Promise((resolve) => setTimeout(resolve, 120))
      expect(acceptCompletion(view)).toBe(true)
      expect(view.state.doc.toString()).toBe("Hello [Fm]")
    })

    it("offers the chords already written in the song first", async () => {
      const { container } = render(<ChordProEditor value={"[Am]one\ntwo "} songKey="Cm" onChange={vi.fn()} />)
      const view = await typeAndAsk(container, "[")
      expect(currentCompletions(view.state)[0].label).toBe("Am")
    })

    it("offers the beats after the colon", async () => {
      const { container } = render(<ChordProEditor value="[Am" beatsPerBar={3} onChange={vi.fn()} />)
      const view = await typeAndAsk(container, ":")
      expect(currentCompletions(view.state).map((option) => option.label)).toEqual(["1", "2", "3", "0.5", "1.5"])
    })

    it("offers nothing while read-only", async () => {
      const { container } = render(<ChordProEditor value="Hello [" songKey="Cm" readOnly onChange={vi.fn()} />)
      const view = viewOf(container)
      view.dispatch({ selection: { anchor: view.state.doc.length } })
      startCompletion(view)
      await waitFor(() => expect(completionStatus(view.state)).toBeNull())
    })
  })

  describe("block toolbar", () => {
    it("inserts a part at the cursor and reports it", () => {
      const onChange = vi.fn()
      const { container } = render(<ChordProEditor value="Hola mundo" songKey="Cm" onChange={onChange} />)
      fireEvent.click(screen.getByRole("button", { name: "Instrumental" }))
      const expected = "Hola mundo\n\n[Instrumental | 4 bars]\nCm | Fm | G7 | Cm |\n"
      expect(viewOf(container).state.doc.toString()).toBe(expected)
      expect(onChange).toHaveBeenLastCalledWith(expected)
      expect(viewOf(container).state.selection.main.head).toBe(expected.length - 1)
    })

    it("puts a levare at the start of the line and a silence at the cursor", () => {
      const { container } = render(<ChordProEditor value="Hola mundo" onChange={vi.fn()} />)
      viewOf(container).dispatch({ selection: { anchor: 4 } })
      fireEvent.click(screen.getByRole("button", { name: "Silencio" }))
      fireEvent.click(screen.getByRole("button", { name: "Levare" }))
      expect(viewOf(container).state.doc.toString()).toBe("[^1]Hola[N.C.:2] mundo")
    })

    it("has no toolbar while read-only", () => {
      render(<ChordProEditor value="" onChange={vi.fn()} readOnly />)
      expect(screen.queryByRole("toolbar")).toBeNull()
    })
  })

  describe("text size", () => {
    const size = (container: HTMLElement) => (container.querySelector(".cm-chordpro") as HTMLElement).style.getPropertyValue("--cm-font-size")

    it("starts at 14 px and goes up and down a step at a time", () => {
      window.localStorage.removeItem("gigsync:editor-font-size")
      const { container } = render(<ChordProEditor value="Hola" onChange={vi.fn()} />)
      expect(size(container)).toBe("14px")
      fireEvent.click(screen.getByRole("button", { name: "Letra más grande" }))
      fireEvent.click(screen.getByRole("button", { name: "Letra más grande" }))
      expect(size(container)).toBe("18px")
      expect(screen.getByRole("group", { name: "Tamaño de la letra" })).toHaveTextContent("18 px")
      fireEvent.click(screen.getByRole("button", { name: "Letra más chica" }))
      expect(size(container)).toBe("16px")
    })

    it("remembers it for the next time", async () => {
      window.localStorage.setItem("gigsync:editor-font-size", "24")
      const { container } = render(<ChordProEditor value="Hola" onChange={vi.fn()} />)
      await waitFor(() => expect(size(container)).toBe("24px"))
      fireEvent.click(screen.getByRole("button", { name: "Letra más grande" }))
      expect(window.localStorage.getItem("gigsync:editor-font-size")).toBe("28")
      window.localStorage.removeItem("gigsync:editor-font-size")
    })

    it("stops at the ends, and is there even when the text is locked", () => {
      window.localStorage.setItem("gigsync:editor-font-size", "12")
      render(<ChordProEditor value="Hola" readOnly onChange={vi.fn()} />)
      expect(screen.queryByRole("toolbar")).toBeNull()
      expect(screen.getByRole("button", { name: "Letra más chica" })).toBeDisabled()
      window.localStorage.removeItem("gigsync:editor-font-size")
    })
  })
})
