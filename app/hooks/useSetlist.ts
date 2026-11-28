import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { db } from '~/lib/db'
import { buildBlankSong, isUntouchedNewSong } from '~/lib/newSong'
import type { Setlist, Song, UpdateSetlistInput } from '~/types'

export interface UseSetlistReturn {
  setlist: Setlist | null
  songs: Song[]
  isLoading: boolean
  addSong: (songId: string) => Promise<void>
  /** Adds several songs at once, at the end and in the order given; the ones already in the setlist are skipped. */
  addSongs: (songIds: string[]) => Promise<void>
  /**
   * Creates a blank song and puts it at the end of the setlist in one step, so
   * it can be written without leaving the setlist. Gives back its id and its
   * place (0-based) in the setlist.
   */
  addNewSong: () => Promise<{ songId: string; index: number }>
  /**
   * Takes out of the setlist (and deletes) the blank songs created from it that
   * nobody wrote anything in; run when coming back to the setlist.
   */
  discardUntouchedNewSongs: () => Promise<void>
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

  // Mutation: Create a blank song straight into this setlist
  const addNewSongMutation = useMutation({
    mutationFn: async (): Promise<{ songId: string; index: number }> => {
      if (!setlist) {
        throw new Error('Setlist not found')
      }
      const song = buildBlankSong(crypto.randomUUID())
      await db.songs.add(song)
      await db.setlists.update(setlistId, { songIds: [...setlist.songIds, song.id] } as any)
      return { songId: song.id, index: setlist.songIds.length }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['setlist', setlistId] })
      queryClient.invalidateQueries({ queryKey: ['setlists'] })
      queryClient.invalidateQueries({ queryKey: ['songs'] })
    }
  })

  // Mutation: Throw away the blank songs nobody wrote in
  const discardUntouchedMutation = useMutation({
    mutationFn: async () => {
      const current = await db.setlists.get(setlistId)
      if (!current || current.songIds.length === 0) return
      const found = await db.songs.bulkGet(current.songIds)
      const blank = found.filter((song): song is Song => !!song && isUntouchedNewSong(song))
      if (blank.length === 0) return
      const blankIds = new Set(blank.map((song) => song.id))
      const removed = blank.reduce((sum, song) => sum + (song.duration ?? 0), 0)
      await db.setlists.update(setlistId, {
        songIds: current.songIds.filter((id: string) => !blankIds.has(id)),
        totalDuration: Math.max(0, current.totalDuration - removed)
      } as any)
      await db.songs.bulkDelete([...blankIds])
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['setlist', setlistId] })
      queryClient.invalidateQueries({ queryKey: ['setlists'] })
      queryClient.invalidateQueries({ queryKey: ['songs'] })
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
    addNewSong: addNewSongMutation.mutateAsync,
    discardUntouchedNewSongs: discardUntouchedMutation.mutateAsync,
    removeSong: removeSongMutation.mutateAsync,
    reorderSongs: reorderMutation.mutateAsync,
    updateSetlist: updateMutation.mutateAsync
  }
}
