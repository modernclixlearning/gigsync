import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Check, Search } from 'lucide-react'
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
      <div className="relative mb-3 shrink-0">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
        />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Buscar por título o artista…"
          aria-label="Buscar canciones"
          className={cn(fieldClass, 'pl-10')}
        />
      </div>

      <div className="mb-2 flex shrink-0 items-center justify-between gap-3 text-sm">
        <span
          className={cn(
            'rounded-full px-2.5 py-0.5 text-xs font-medium',
            selectedIds.length === 0
              ? 'bg-slate-100 text-slate-500 dark:bg-white/5 dark:text-slate-400'
              : 'bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300'
          )}
          aria-live="polite"
        >
          {selectedIds.length === 0
            ? 'Ninguna seleccionada'
            : `${selectedIds.length} ${selectedIds.length === 1 ? 'seleccionada' : 'seleccionadas'}`}
        </span>
        {availableSongs.length > 0 && (
          <button
            type="button"
            onClick={toggleAllVisible}
            className="shrink-0 font-medium text-primary hover:underline dark:text-indigo-400"
          >
            {allVisibleSelected
              ? searchQuery.trim() ? 'Quitar las de la búsqueda' : 'Quitar todas'
              : searchQuery.trim() ? 'Seleccionar las de la búsqueda' : 'Seleccionar todas'}
          </button>
        )}
      </div>

      <div className={cn('min-h-32 flex-1 space-y-1.5 overflow-y-auto pr-1', listClassName)}>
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
                  'flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left',
                  'border transition-colors',
                  isSelected
                    ? 'border-primary/60 bg-indigo-50 dark:bg-indigo-500/10'
                    : 'border-slate-200 hover:bg-slate-50 dark:border-slate-700/70 dark:hover:bg-white/5'
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    'flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-2 text-xs font-bold tabular-nums',
                    isSelected
                      ? 'border-primary bg-primary text-white'
                      : 'border-slate-300 dark:border-slate-500'
                  )}
                >
                  {isSelected ? position : null}
                </span>
                <div className="min-w-0 flex-1">
                  <h4 className="truncate font-medium leading-snug text-slate-900 dark:text-white">{song.title}</h4>
                  <p className="truncate text-sm text-slate-500 dark:text-slate-400">
                    {[song.artist || 'Sin artista', song.key].filter(Boolean).join(' · ')}
                  </p>
                </div>
                <div className="shrink-0 text-right text-xs leading-snug tabular-nums text-slate-500 dark:text-slate-400">
                  <div>{song.bpm} BPM</div>
                  {song.duration > 0 && <div>{formatDuration(song.duration)}</div>}
                </div>
                {isSelected && <Check aria-hidden="true" className="h-4 w-4 shrink-0 text-primary dark:text-indigo-400" />}
              </button>
            )
          })
        )}
      </div>
    </div>
  )
}
