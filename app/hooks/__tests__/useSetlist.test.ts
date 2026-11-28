import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createElement, type ReactNode } from 'react'
import { renderHook, waitFor, act } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { Song, Setlist } from '~/types'

const state = vi.hoisted(() => ({
  songs: {} as Record<string, unknown>,
  setlist: null as unknown,
  update: null as unknown as ReturnType<typeof import('vitest').vi.fn>,
  add: null as unknown as ReturnType<typeof import('vitest').vi.fn>,
  bulkDelete: null as unknown as ReturnType<typeof import('vitest').vi.fn>,
}))

vi.mock('~/lib/db', () => {
  state.update = vi.fn(async () => 1)
  state.add = vi.fn(async () => 'id')
  state.bulkDelete = vi.fn(async () => undefined)
  return {
    db: {
      songs: {
        bulkGet: async (ids: string[]) => ids.map((id) => state.songs[id]),
        get: async (id: string) => state.songs[id],
        add: (...args: unknown[]) => (state.add as any)(...args),
        bulkDelete: (...args: unknown[]) => (state.bulkDelete as any)(...args),
      },
      setlists: { get: async () => state.setlist, update: state.update },
    },
  }
})

import { useSetlist } from '../useSetlist'
import { NEW_SONG_TITLE } from '~/lib/newSong'

const song = (id: string, duration: number): Song => ({
  id, title: id, artist: '', bpm: 120, key: 'C', timeSignature: '4/4', duration, lyrics: '', tags: [],
  timesPlayed: 0, createdAt: new Date(), updatedAt: new Date(),
})

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children)
  return renderHook(() => useSetlist('sl'), { wrapper })
}

describe('useSetlist.addSongs', () => {
  beforeEach(() => {
    state.update.mockClear()
    state.songs = { a: song('a', 100), b: song('b', 200), c: song('c', 50), d: song('d', 10) }
    state.setlist = { id: 'sl', name: 'Set', songIds: ['a'], totalDuration: 100, createdAt: new Date() } satisfies Setlist
  })

  it('adds several songs in one write, at the end and in the order given, with the duration', async () => {
    const { result } = setup()
    await waitFor(() => expect(result.current.setlist).not.toBeNull())
    await act(async () => {
      await result.current.addSongs(['c', 'b'])
    })
    expect(state.update).toHaveBeenCalledTimes(1)
    expect(state.update).toHaveBeenCalledWith('sl', { songIds: ['a', 'c', 'b'], totalDuration: 350 })
  })

  it('skips the songs already in the setlist and repeated ones', async () => {
    const { result } = setup()
    await waitFor(() => expect(result.current.setlist).not.toBeNull())
    await act(async () => {
      await result.current.addSongs(['a', 'b', 'b', 'd'])
    })
    expect(state.update).toHaveBeenCalledWith('sl', { songIds: ['a', 'b', 'd'], totalDuration: 310 })
  })

  it('writes nothing when there is nothing new, and refuses songs that do not exist', async () => {
    const { result } = setup()
    await waitFor(() => expect(result.current.setlist).not.toBeNull())
    await act(async () => {
      await result.current.addSongs(['a'])
    })
    expect(state.update).not.toHaveBeenCalled()
    await expect(result.current.addSongs(['zzz'])).rejects.toThrow(/not found/)
    expect(state.update).not.toHaveBeenCalled()
  })
})

describe('useSetlist.addNewSong', () => {
  beforeEach(() => {
    state.update.mockClear()
    state.add.mockClear()
    state.songs = { a: song('a', 100), b: song('b', 200) }
    state.setlist = { id: 'sl', name: 'Set', songIds: ['a', 'b'], totalDuration: 300, createdAt: new Date() } satisfies Setlist
  })

  it('creates a blank song and puts it at the end of the setlist, giving back its place', async () => {
    const { result } = setup()
    await waitFor(() => expect(result.current.setlist).not.toBeNull())
    let created: { songId: string; index: number } | undefined
    await act(async () => {
      created = await result.current.addNewSong()
    })
    expect(created?.index).toBe(2)
    expect(state.add).toHaveBeenCalledTimes(1)
    const stored = (state.add.mock.calls[0] as unknown[])[0] as Song
    expect(stored.id).toBe(created?.songId)
    expect(stored.title).toBe(NEW_SONG_TITLE)
    expect(stored.lyrics).toBe('')
    expect(state.update).toHaveBeenCalledWith('sl', { songIds: ['a', 'b', created?.songId] })
  })
})

describe('useSetlist.discardUntouchedNewSongs', () => {
  const blank = (id: string): Song => ({ ...song(id, 0), title: NEW_SONG_TITLE })

  beforeEach(() => {
    state.update.mockClear()
    state.bulkDelete.mockClear()
  })

  it('takes the blank new songs out of the setlist and deletes them, keeping the rest', async () => {
    state.songs = { a: song('a', 100), n1: blank('n1'), b: song('b', 200) }
    state.setlist = { id: 'sl', name: 'Set', songIds: ['a', 'n1', 'b'], totalDuration: 300, createdAt: new Date() } satisfies Setlist
    const { result } = setup()
    await waitFor(() => expect(result.current.setlist).not.toBeNull())
    await act(async () => {
      await result.current.discardUntouchedNewSongs()
    })
    expect(state.update).toHaveBeenCalledWith('sl', { songIds: ['a', 'b'], totalDuration: 300 })
    expect(state.bulkDelete).toHaveBeenCalledWith(['n1'])
  })

  it('keeps a new song once something was written in it', async () => {
    state.songs = { a: song('a', 100), n1: { ...blank('n1'), lyrics: '[C]Hola' }, n2: { ...blank('n2'), title: 'Mi tema' } }
    state.setlist = { id: 'sl', name: 'Set', songIds: ['a', 'n1', 'n2'], totalDuration: 100, createdAt: new Date() } satisfies Setlist
    const { result } = setup()
    await waitFor(() => expect(result.current.setlist).not.toBeNull())
    await act(async () => {
      await result.current.discardUntouchedNewSongs()
    })
    expect(state.update).not.toHaveBeenCalled()
    expect(state.bulkDelete).not.toHaveBeenCalled()
  })
})
