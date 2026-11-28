/**
 * The songs a setlist shows and plays come from their own query
 * (['setlist-songs', ...]). Saving a song has to refresh it, or what is written
 * in the player of a setlist is saved but the view keeps the old song.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createElement, type ReactNode } from 'react'
import { renderHook, waitFor, act } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { Song } from '~/types'

const state = vi.hoisted(() => ({ song: null as unknown }))

vi.mock('~/lib/db', () => ({
  db: {
    songs: {
      get: async () => state.song,
      update: vi.fn(async () => 1),
      orderBy: () => ({ toArray: async () => [state.song] }),
    },
  },
}))

import { useSong, useSongLibrary } from '../useSongs'

const song: Song = {
  id: 's1', title: 'Uno', artist: '', bpm: 120, key: 'C', timeSignature: '4/4', duration: 0, lyrics: '', tags: [],
  timesPlayed: 0, createdAt: new Date(), updatedAt: new Date(),
}

function setup<T>(hook: () => T) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const spy = vi.spyOn(client, 'invalidateQueries')
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children)
  return { ...renderHook(hook, { wrapper }), spy }
}

const invalidated = (spy: { mock: { calls: unknown[][] } }) =>
  spy.mock.calls.map((call) => JSON.stringify((call[0] as { queryKey: unknown[] }).queryKey))

describe('saving a song refreshes the songs of the setlists', () => {
  beforeEach(() => {
    state.song = song
  })

  it('useSong.updateSong', async () => {
    const { result, spy } = setup(() => useSong('s1'))
    await waitFor(() => expect(result.current.song).not.toBeNull())
    await act(async () => {
      await result.current.updateSong({ lyrics: '[C]Hola' })
    })
    expect(invalidated(spy)).toContain(JSON.stringify(['setlist-songs']))
    expect(invalidated(spy)).toContain(JSON.stringify(['song', 's1']))
  })

  it('useSongLibrary.updateSong', async () => {
    const { result, spy } = setup(() => useSongLibrary())
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    await act(async () => {
      await result.current.updateSong('s1', { title: 'Otro' })
    })
    expect(invalidated(spy)).toContain(JSON.stringify(['setlist-songs']))
  })
})
