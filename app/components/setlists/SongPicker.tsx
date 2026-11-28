import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Check } from 'lucide-react'
import { cn } from '~/lib/utils'
import { db } from '~/lib/db'
import { fieldClass } from '~/components/layout'

interface SongPickerProps {
  /** Selected song ids, in the order they were picked (the order they join the setlist). */
  selectedIds: string[]
  onChange: (ids: string[]) => void
  /** Songs that cannot be picked (already in the setlist). */
  excludeSongIds?: string[]
  /** Height of the list; the picker scrolls inside it. */
  listClassName?: string
}

const formatDuration = (seconds: number) => {
  const min = Math.floor(seconds / 60)
  const sec = seconds % 60
  return `${min}:${sec.toString().padStart(2, '0')}`
}

/**
 * Search + a list of the repertoire where any number of songs can be ticked.
 * Used to add songs to a setlist and to create a setlist with its songs.
 */
export function SongPicker({ selectedIds, onChange, excludeSongIds = [], listClassName }: SongPickerProps) {
  const [searchQuery, setSearchQuery] = useState('')

  const { data: allSongs = [], isLoading } = useQuery({
    queryKey: ['songs'],
    queryFn: async () => await db.songs.orderBy('title').toArray(),
  })

  const availableSongs = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()
    return allSongs.filter((song) => {
      if (excludeSongIds.includes(song.id)) return false
      if (!query) return true
      return song.title.toLowerCase().includes(query) || song.artist.toLowerCase().includes(query)
    })
  }, [allSongs, excludeSongIds, searchQuery])

  const selected = new Set(selectedIds)
  const allVisibleSelected = availableSongs.length > 0 && availableSongs.every((song) => selected.has(song.id))

  const toggle = (id: string) => {
    onChange(selected.has(id) ? selectedIds.filter((x) => x !== id) : [...selectedIds, id])
  }

  // Ticking all keeps the order already picked and appends the rest in list order.
  const toggleAllVisible = () => {
    if (allVisibleSelected) {
      const visible = new Set(availableSongs.map((song) => song.id))
      onChange(selectedIds.filter((id) => !visible.has(id)))
    } else {
      onChange([...selectedIds, ...availableSongs.map((song) => song.id).filter((id) => !selected.has(id))])
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <input
        type="text"
        value={searchQuery}
        onChange={(e) => setSearchQuery(e.target.value)}
        placeholder="Buscar canciones…"
        aria-label="Buscar canciones"
        className={cn(fieldClass, 'mb-2 shrink-0')}
      />

      <div className="mb-2 flex shrink-0 items-center justify-between text-sm">
        <span className="text-slate-500 dark:text-slate-400" aria-live="polite">
          {selectedIds.length === 0
            ? 'Ninguna seleccionada'
            : `${selectedIds.length} ${selectedIds.length === 1 ? 'seleccionada' : 'seleccionadas'}`}
        </span>
        {availableSongs.length > 0 && (
          <button
            type="button"
            onClick={toggleAllVisible}
            className="font-medium text-primary hover:underline dark:text-indigo-400"
          >
            {allVisibleSelected
              ? searchQuery.trim() ? 'Quitar las de la búsqueda' : 'Quitar todas'
              : searchQuery.trim() ? 'Seleccionar las de la búsqueda' : 'Seleccionar todas'}
          </button>
        )}
      </div>

      <div className={cn('min-h-32 flex-1 space-y-2 overflow-y-auto', listClassName)}>
        {isLoading ? (
          <div className="flex items-center justify-center py-8">
            <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          </div>
        ) : availableSongs.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
            {searchQuery ? 'Sin resultados' : 'No quedan canciones por añadir'}
          </p>
        ) : (
          availableSongs.map((song) => {
            const isSelected = selected.has(song.id)
            const position = selectedIds.indexOf(song.id) + 1
            return (
              <button
                key={song.id}
                type="button"
                role="checkbox"
                aria-checked={isSelected}
                onClick={() => toggle(song.id)}
                className={cn(
                  'flex w-full items-center gap-3 rounded-xl p-3 text-left',
                  'border transition-colors',
                  isSelected
                    ? 'border-primary bg-indigo-50 dark:bg-indigo-500/10'
                    : 'border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-white/5'
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    'flex h-6 w-6 shrink-0 items-center justify-center rounded-md border text-xs font-semibold tabular-nums',
                    isSelected
                      ? 'border-primary bg-primary text-white'
                      : 'border-slate-300 dark:border-slate-600'
                  )}
                >
                  {isSelected ? position : null}
                </span>
                <div className="min-w-0 flex-1">
                  <h4 className="truncate font-medium text-slate-900 dark:text-white">{song.title}</h4>
                  <p className="truncate text-sm text-slate-500 dark:text-slate-400">{song.artist || 'Sin artista'}</p>
                </div>
                <div className="flex shrink-0 items-center gap-3 text-sm tabular-nums text-slate-500 dark:text-slate-400">
                  <span>{song.bpm} BPM</span>
                  <span>{formatDuration(song.duration)}</span>
                  {isSelected && <Check className="h-4 w-4 text-primary dark:text-indigo-400" />}
                </div>
              </button>
            )
          })
        )}
      </div>
    </div>
  )
}
