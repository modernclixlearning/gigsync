import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createElement, type ReactNode } from 'react'
import { renderHook, waitFor, act } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { Song, Setlist } from '~/types'

const state = vi.hoisted(() => ({
  songs: {} as Record<string, unknown>,
  setlist: null as unknown,
  update: null as unknown as ReturnType<typeof import('vitest').vi.fn>,
}))

vi.mock('~/lib/db', () => {
  state.update = vi.fn(async () => 1)
  return {
    db: {
      songs: { bulkGet: async (ids: string[]) => ids.map((id) => state.songs[id]), get: async (id: string) => state.songs[id] },
      setlists: { get: async () => state.setlist, update: state.update },
    },
  }
})

import { useSetlist } from '../useSetlist'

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
