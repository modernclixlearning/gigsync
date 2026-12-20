import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SongLiveEditor } from '../SongLiveEditor'
import type { Song } from '~/types'

// The code editor needs real layout; here it is a plain field with the same props.
vi.mock('~/components/songs/ChordProEditor', () => ({
  ChordProEditor: ({ id, ariaLabel, value, onChange, readOnly }: { id?: string; ariaLabel?: string; value: string; onChange: (v: string) => void; readOnly?: boolean }) => (
    <textarea id={id} aria-label={ariaLabel} value={value} readOnly={readOnly} onChange={(e) => onChange(e.target.value)} />
  ),
}))

const SONG: Song = {
  id: 's1',
  title: 'And I Love Her',
  artist: 'The Beatles',
  bpm: 120,
  key: 'F',
  timeSignature: '4/4',
  duration: 0,
  lyrics: '[Gm]Bright are the stars [Dm]that shine',
  tags: [],
  timesPlayed: 0,
  createdAt: new Date(0),
  updatedAt: new Date(0),
}

const renderEditor = (song: Song, onSave = vi.fn().mockResolvedValue(undefined)) => {
  const utils = render(<SongLiveEditor song={song} onSave={onSave} isChordEditMode={false} />)
  return { ...utils, onSave }
}

describe('SongLiveEditor — ChordPro text', () => {
  it('starts read-only and "Editar" unlocks it', async () => {
    const user = userEvent.setup()
    renderEditor(SONG)
    const textarea = (await screen.findByLabelText('Lyrics & Chords')) as HTMLTextAreaElement
    expect(textarea.readOnly).toBe(true)

    await user.click(screen.getByRole('button', { name: 'Editar texto' }))
    expect(textarea.readOnly).toBe(false)
    expect(screen.getByRole('button', { name: 'Listo' })).toBeInTheDocument()
  })

  it('saves what is typed once unlocked', async () => {
    const user = userEvent.setup()
    const { onSave } = renderEditor(SONG)
    const textarea = await screen.findByLabelText('Lyrics & Chords')
    await user.click(screen.getByRole('button', { name: 'Editar texto' }))
    await user.type(textarea, ' [[Bb]sky')
    await waitFor(() => expect(onSave).toHaveBeenCalledWith({ lyrics: SONG.lyrics + ' [Bb]sky' }))
  })

  it('follows chord edits made on the song, in real time', async () => {
    const { rerender } = renderEditor(SONG)
    await screen.findByLabelText('Lyrics & Chords')
    const edited = { ...SONG, lyrics: '[Gm]Bright are the stars [Bb]that shine' }
    rerender(<SongLiveEditor song={edited} onSave={vi.fn()} isChordEditMode />)
    expect((screen.getByLabelText('Lyrics & Chords') as HTMLTextAreaElement).value).toBe(edited.lyrics)
  })
})

describe('SongLiveEditor — tools in the panel', () => {
  it('imports a ChordPro file into the song, asking before replacing the lyrics', async () => {
    const user = userEvent.setup()
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    const { onSave } = renderEditor(SONG)
    await user.click(screen.getByRole('button', { name: 'Importar ChordPro' }))
    fireEvent.change(screen.getByPlaceholderText(/\{title: Song Name\}/), {
      target: { value: '{title: Yesterday}\n{tempo: 96}\n[F]Yesterday [Em]all my troubles' },
    })
    await user.click(screen.getByRole('button', { name: 'Preview Import' }))
    await user.click(screen.getByRole('button', { name: 'Import Song' }))
    expect(confirm).toHaveBeenCalled()
    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Yesterday', bpm: 96, lyrics: '[F]Yesterday [Em]all my troubles' })
      )
    )
    expect(screen.queryByRole('button', { name: 'Preview Import' })).toBeNull()
    confirm.mockRestore()
  })

  it('opens the MIDI recording view from the panel', async () => {
    const user = userEvent.setup()
    renderEditor(SONG)
    await user.click(screen.getByRole('button', { name: 'Grabar acordes desde teclado MIDI' }))
    expect(screen.getByRole('dialog', { name: 'Grabar acordes desde teclado MIDI' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cerrar' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('opens with the lyrics search for a blank song from "Add song", not for a real one', () => {
    const blank: Song = { ...SONG, title: 'Nueva canción', artist: '', lyrics: '' }
    const { unmount } = render(<SongLiveEditor song={blank} onSave={vi.fn()} isChordEditMode={false} />)
    // The query doesn't start with the placeholder title.
    expect(screen.getByLabelText('Buscar por artista y título')).toHaveValue('')
    unmount()

    renderEditor(SONG)
    expect(screen.queryByLabelText('Buscar por artista y título')).toBeNull()
    expect(screen.getByRole('button', { name: 'Buscar letra (LRCLIB)' })).toBeInTheDocument()
  })

  it('puts a pasted chord sheet in as the lyrics, saved right away', async () => {
    const user = userEvent.setup()
    const blank: Song = { ...SONG, title: 'Nueva canción', artist: '', lyrics: '' }
    const onSave = vi.fn().mockResolvedValue(undefined)
    render(<SongLiveEditor song={blank} onSave={onSave} isChordEditMode={false} />)
    await user.click(screen.getByRole('button', { name: /Pegar cifrado/ }))
    fireEvent.change(screen.getByLabelText('Cifrado con acordes sobre la letra'), {
      target: { value: 'E        A\nCon el tiempo' },
    })
    await user.click(screen.getByRole('button', { name: 'Convertir y previsualizar' }))
    await user.click(screen.getByRole('button', { name: 'Usar como letra' }))
    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ lyrics: expect.stringContaining('[E]') }))
    )
  })

  it('deletes the song only after confirming, and only where deleting applies', async () => {
    const user = userEvent.setup()
    const onDelete = vi.fn()
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
    const { rerender } = render(<SongLiveEditor song={SONG} onSave={vi.fn()} isChordEditMode={false} />)
    expect(screen.queryByRole('button', { name: 'Borrar canción' })).toBeNull()

    rerender(<SongLiveEditor song={SONG} onSave={vi.fn()} isChordEditMode={false} onDelete={onDelete} />)
    await user.click(screen.getByRole('button', { name: 'Borrar canción' }))
    expect(onDelete).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Borrar canción' }))
    expect(onDelete).toHaveBeenCalledTimes(1)
    confirm.mockRestore()
  })

  it('sets the grid chords snap to, next to chord editing', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(
      <SongLiveEditor song={SONG} onSave={vi.fn()} isChordEditMode={false} chordGrid={{ value: 0.25, onChange }} />
    )
    const grid = screen.getByRole('group', { name: 'Grilla de los acordes' })
    expect(within(grid).getByRole('button', { name: '1/16' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(within(grid).getByRole('button', { name: '1/8' }))
    expect(onChange).toHaveBeenCalledWith(0.5)
  })
})

describe('SongLiveEditor — the lyrics editor on the whole panel', () => {
  it('keeps the form as it is, with a button to take the editor to the whole panel', async () => {
    renderEditor(SONG)
    await screen.findByLabelText('Lyrics & Chords')
    expect(screen.getByPlaceholderText('Song title')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Ampliar el editor a todo el panel' })).toHaveAttribute('aria-pressed', 'false')
    expect(document.querySelector('details')).toBeNull()
  })

  it('folds the data and the tools away and leaves the editor alone, and goes back', async () => {
    const user = userEvent.setup()
    renderEditor(SONG)
    await screen.findByLabelText('Lyrics & Chords')
    await user.click(screen.getByRole('button', { name: 'Ampliar el editor a todo el panel' }))

    const details = document.querySelector('details') as HTMLDetailsElement
    expect(details).not.toBeNull()
    expect(details.open).toBe(false)
    // The song's data is inside the fold; the lyrics are outside it.
    expect(within(details).getByPlaceholderText('Song title')).toBeInTheDocument()
    expect(within(details).getByRole('button', { name: /Buscar letra/ })).toBeInTheDocument()
    expect(details).not.toContainElement(screen.getByLabelText('Lyrics & Chords'))

    await user.click(screen.getByRole('button', { name: 'Volver al formulario' }))
    expect(document.querySelector('details')).toBeNull()
    expect(screen.getByPlaceholderText('Song title')).toBeInTheDocument()
  })

  it('keeps what was typed and the unlocked state when it goes to the whole panel', async () => {
    const user = userEvent.setup()
    renderEditor(SONG)
    await user.click(await screen.findByRole('button', { name: 'Editar texto' }))
    await user.type(screen.getByLabelText('Lyrics & Chords'), '!')
    await user.click(screen.getByRole('button', { name: 'Ampliar el editor a todo el panel' }))
    const textarea = screen.getByLabelText('Lyrics & Chords') as HTMLTextAreaElement
    expect(textarea.value).toBe(SONG.lyrics + '!')
    expect(textarea.readOnly).toBe(false)
  })
})
