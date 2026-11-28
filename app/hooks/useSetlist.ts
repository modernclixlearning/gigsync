import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { db } from '~/lib/db'
import type { Setlist, Song, UpdateSetlistInput } from '~/types'

export interface UseSetlistReturn {
  setlist: Setlist | null
  songs: Song[]
  isLoading: boolean
  addSong: (songId: string) => Promise<void>
  /** Adds several songs at once, at the end and in the order given; the ones already in the setlist are skipped. */
  addSongs: (songIds: string[]) => Promise<void>
  removeSong: (songId: string) => Promise<void>
  reorderSongs: (songIds: string[]) => Promise<void>
  updateSetlist: (data: UpdateSetlistInput) => Promise<void>
}

export function useSetlist(setlistId: string): UseSetlistReturn {
  const queryClient = useQueryClient()

  // Query: Fetch setlist
  const { data: setlist, isLoading: isLoadingSetlist } = useQuery({
    queryKey: ['setlist', setlistId],
    queryFn: async () => {
      return await db.setlists.get(setlistId) ?? null
    },
    enabled: !!setlistId
  })

  // Query: Fetch songs for setlist
  const { data: songs = [], isLoading: isLoadingSongs } = useQuery({
    queryKey: ['setlist-songs', setlistId, setlist?.songIds],
    queryFn: async () => {
      if (!setlist?.songIds.length) return []
      const allSongs = await db.songs.bulkGet(setlist.songIds)
      // Maintain order from songIds
      return setlist.songIds
        .map((id: string) => allSongs.find((s: Song | undefined) => s?.id === id))
        .filter((s: Song | undefined): s is Song => s !== undefined)
    },
    enabled: !!setlist?.songIds
  })

  // Mutation: Add song
  const addSongMutation = useMutation({
    mutationFn: async (songId: string) => {
      if (!setlist) {
        throw new Error('Setlist not found')
      }

      // Validate song exists
      const song = await db.songs.get(songId)
      if (!song) {
        throw new Error('Song not found')
      }

      // Validate song is not already in setlist
      if (setlist.songIds.includes(songId)) {
        throw new Error('Song is already in this setlist')
      }

      const newSongIds = [...setlist.songIds, songId]
      const newDuration = setlist.totalDuration + (song.duration ?? 0)
      await db.setlists.update(setlistId, {
        songIds: newSongIds,
        totalDuration: newDuration
      } as any)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['setlist', setlistId] })
      queryClient.invalidateQueries({ queryKey: ['setlists'] })
    }
  })

  // Mutation: Add several songs in one write
  const addSongsMutation = useMutation({
    mutationFn: async (songIds: string[]) => {
      if (!setlist) {
        throw new Error('Setlist not found')
      }

      const wanted = songIds.filter((id, index) => songIds.indexOf(id) === index && !setlist.songIds.includes(id))
      if (wanted.length === 0) return

      const found = await db.songs.bulkGet(wanted)
      const missingSongs = wanted.filter((id, index) => !found[index])
      if (missingSongs.length > 0) {
        throw new Error(`Some songs not found: ${missingSongs.join(', ')}`)
      }

      const added = found.reduce((sum, song) => sum + (song?.duration ?? 0), 0)
      await db.setlists.update(setlistId, {
        songIds: [...setlist.songIds, ...wanted],
        totalDuration: setlist.totalDuration + added
      } as any)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['setlist', setlistId] })
      queryClient.invalidateQueries({ queryKey: ['setlists'] })
    }
  })

  // Mutation: Remove song
  const removeSongMutation = useMutation({
    mutationFn: async (songId: string) => {
      if (!setlist) {
        throw new Error('Setlist not found')
      }

      // Validate song is in setlist
      if (!setlist.songIds.includes(songId)) {
        throw new Error('Song is not in this setlist')
      }

      const song = await db.songs.get(songId)
      const newSongIds = setlist.songIds.filter((id: string) => id !== songId)
      const newDuration = Math.max(0, setlist.totalDuration - (song?.duration ?? 0))
      await db.setlists.update(setlistId, {
        songIds: newSongIds,
        totalDuration: newDuration
      } as any)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['setlist', setlistId] })
      queryClient.invalidateQueries({ queryKey: ['setlists'] })
    }
  })

  // Mutation: Reorder songs
  const reorderMutation = useMutation({
    mutationFn: async (songIds: string[]) => {
      if (!setlist) {
        throw new Error('Setlist not found')
      }

      // Validate all song IDs exist
      const allSongs = await db.songs.bulkGet(songIds)
      const missingSongs = songIds.filter((id, index) => !allSongs[index])
      if (missingSongs.length > 0) {
        throw new Error(`Some songs not found: ${missingSongs.join(', ')}`)
      }

      // Recalculate totalDuration based on new order
      const totalDuration = allSongs.reduce((sum, song) => {
        return sum + (song?.duration ?? 0)
      }, 0)

      await db.setlists.update(setlistId, {
        songIds,
        totalDuration
      } as any)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['setlist', setlistId] })
      queryClient.invalidateQueries({ queryKey: ['setlists'] })
    }
  })

  // Mutation: Update setlist
  const updateMutation = useMutation({
    mutationFn: async (data: UpdateSetlistInput) => {
      if (!setlist) {
        throw new Error('Setlist not found')
      }

      // Validate name if provided
      if (data.name !== undefined && !data.name.trim()) {
        throw new Error('Setlist name cannot be empty')
      }

      await db.setlists.update(setlistId, data as any)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['setlist', setlistId] })
      queryClient.invalidateQueries({ queryKey: ['setlists'] })
    }
  })

  return {
    setlist: setlist ?? null,
    songs,
    isLoading: isLoadingSetlist || isLoadingSongs,
    addSong: addSongMutation.mutateAsync,
    addSongs: addSongsMutation.mutateAsync,
    removeSong: removeSongMutation.mutateAsync,
    reorderSongs: reorderMutation.mutateAsync,
    updateSetlist: updateMutation.mutateAsync
  }
}
