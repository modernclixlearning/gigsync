import { describe, it, expect, vi } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import type { Song, Setlist } from '~/types'

const song = (id: string, title: string, artist = 'Artista', duration = 180): Song => ({
  id, title, artist, bpm: 120, key: 'C', timeSignature: '4/4', duration, lyrics: '', tags: [],
  timesPlayed: 0, createdAt: new Date(), updatedAt: new Date(),
})

const library = vi.hoisted(() => ({ songs: [] as unknown[] }))
vi.mock('~/lib/db', () => ({
  db: {
    songs: { orderBy: () => ({ toArray: async () => library.songs }) },
  },
}))

import { SongPicker } from '../SongPicker'
import { SongForm } from '../SongForm'
import { SetlistForm } from '../SetlistForm'

library.songs = [
  song('a', 'Alfa', 'Uno'),
  song('b', 'Beta', 'Dos'),
  song('c', 'Charlie', 'Uno'),
  song('d', 'Delta', 'Tres'),
]

function wrap(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>)
}

const row = (title: string) => screen.findByRole('checkbox', { name: new RegExp(title) })

describe('SongPicker', () => {
  it('ticks any number of songs, in the order they were picked', async () => {
    const onChange = vi.fn()
    const { rerender } = wrap(<SongPicker selectedIds={[]} onChange={onChange} />)
    fireEvent.click(await row('Charlie'))
    expect(onChange).toHaveBeenLastCalledWith(['c'])

    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <SongPicker selectedIds={['c']} onChange={onChange} />
      </QueryClientProvider>,
    )
    fireEvent.click(await row('Alfa'))
    expect(onChange).toHaveBeenLastCalledWith(['c', 'a'])
    // The picked song shows its place in the setlist.
    expect((await row('Charlie')).getAttribute('aria-checked')).toBe('true')
    expect(screen.getByText('1 seleccionada')).toBeTruthy()
  })

  it('unticks a picked song', async () => {
    const onChange = vi.fn()
    wrap(<SongPicker selectedIds={['a', 'b']} onChange={onChange} />)
    fireEvent.click(await row('Alfa'))
    expect(onChange).toHaveBeenLastCalledWith(['b'])
  })

  it('selects all of them, and then none', async () => {
    const onChange = vi.fn()
    const { rerender } = wrap(<SongPicker selectedIds={['b']} onChange={onChange} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Seleccionar todas' }))
    // Keeps what was picked first, appends the rest in list order.
    expect(onChange).toHaveBeenLastCalledWith(['b', 'a', 'c', 'd'])

    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <SongPicker selectedIds={['b', 'a', 'c', 'd']} onChange={onChange} />
      </QueryClientProvider>,
    )
    fireEvent.click(await screen.findByRole('button', { name: 'Quitar todas' }))
    expect(onChange).toHaveBeenLastCalledWith([])
  })

  it('with a search, "select all" only takes the songs found', async () => {
    const onChange = vi.fn()
    wrap(<SongPicker selectedIds={['b']} onChange={onChange} />)
    fireEvent.change(await screen.findByLabelText('Buscar canciones'), { target: { value: 'uno' } })
    await waitFor(() => expect(screen.queryByRole('checkbox', { name: /Beta/ })).toBeNull())
    fireEvent.click(screen.getByRole('button', { name: 'Seleccionar las de la búsqueda' }))
    expect(onChange).toHaveBeenLastCalledWith(['b', 'a', 'c'])
  })

  it('leaves out the songs that are already in the setlist', async () => {
    wrap(<SongPicker selectedIds={[]} onChange={() => {}} excludeSongIds={['a', 'd']} />)
    await row('Beta')
    expect(screen.queryByRole('checkbox', { name: /Alfa/ })).toBeNull()
    expect(screen.queryByRole('checkbox', { name: /Delta/ })).toBeNull()
  })
})

describe('SongForm', () => {
  it('adds several songs at once, in the order picked', async () => {
    const onSubmit = vi.fn()
    wrap(<SongForm onSubmit={onSubmit} onCancel={() => {}} />)
    const add = screen.getByRole('button', { name: 'Añadir' }) as HTMLButtonElement
    expect(add.disabled).toBe(true)

    fireEvent.click(await row('Delta'))
    fireEvent.click(await row('Alfa'))
    fireEvent.click(await row('Beta'))
    fireEvent.click(screen.getByRole('button', { name: 'Añadir 3 canciones' }))
    expect(onSubmit).toHaveBeenCalledWith(['d', 'a', 'b'])
  })

  it('offers a new song, created straight into the setlist, only when it can', async () => {
    const onCreateNew = vi.fn()
    const { unmount } = wrap(<SongForm onSubmit={() => {}} onCancel={() => {}} />)
    expect(screen.queryByRole('button', { name: /Nueva canción/ })).toBeNull()
    unmount()

    wrap(<SongForm onSubmit={() => {}} onCreateNew={onCreateNew} onCancel={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: /Nueva canción/ }))
    expect(onCreateNew).toHaveBeenCalledTimes(1)
  })

  it('the new-song button waits while the song is being created', () => {
    wrap(<SongForm onSubmit={() => {}} onCreateNew={() => {}} isCreatingNew onCancel={() => {}} />)
    expect((screen.getByRole('button', { name: /Nueva canción/ }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('shows the key next to the artist and leaves out a duration of 0:00', async () => {
    wrap(<SongForm onSubmit={() => {}} onCancel={() => {}} />)
    const alfa = await row('Alfa')
    expect(alfa.textContent).toContain('Uno · C')
    expect(alfa.textContent).toContain('120 BPM')
    expect(alfa.textContent).toContain('3:00')
  })

  it('still adds just one', async () => {
    const onSubmit = vi.fn()
    wrap(<SongForm onSubmit={onSubmit} onCancel={() => {}} />)
    fireEvent.click(await row('Beta'))
    fireEvent.click(screen.getByRole('button', { name: 'Añadir' }))
    expect(onSubmit).toHaveBeenCalledWith(['b'])
  })
})

describe('SetlistForm', () => {
  it('creates a setlist with the songs ticked', async () => {
    const onSubmit = vi.fn()
    wrap(<SetlistForm onSubmit={onSubmit} onCancel={() => {}} />)
    fireEvent.change(screen.getByLabelText(/Nombre/), { target: { value: 'Viernes' } })
    fireEvent.click(await row('Charlie'))
    fireEvent.click(await row('Alfa'))
    fireEvent.click(screen.getByRole('button', { name: 'Crear con 2 canciones' }))
    expect(onSubmit).toHaveBeenCalledTimes(1)
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ name: 'Viernes', songIds: ['c', 'a'] })
  })

  it('still creates an empty setlist with no songs ticked', async () => {
    const onSubmit = vi.fn()
    wrap(<SetlistForm onSubmit={onSubmit} onCancel={() => {}} />)
    fireEvent.change(screen.getByLabelText(/Nombre/), { target: { value: 'Vacío' } })
    fireEvent.click(screen.getByRole('button', { name: 'Crear' }))
    expect(onSubmit.mock.calls[0][0].songIds).toBeUndefined()
  })

  it('does not offer songs when editing: those are managed from the setlist page', () => {
    const setlist: Setlist = { id: 's', name: 'Viernes', songIds: ['a'], totalDuration: 180, createdAt: new Date() }
    wrap(<SetlistForm setlist={setlist} onSubmit={() => {}} onCancel={() => {}} />)
    expect(screen.queryByLabelText('Buscar canciones')).toBeNull()
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeTruthy()
  })
})
