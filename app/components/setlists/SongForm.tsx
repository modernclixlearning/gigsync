import { useState } from 'react'
import { Plus } from 'lucide-react'
import { Dialog, buttonClass } from '~/components/layout'
import { SongPicker } from './SongPicker'

interface SongFormProps {
  excludeSongIds?: string[]
  /** The songs picked, in the order they were ticked. */
  onSubmit: (songIds: string[]) => void
  /** Creates a blank song straight into the setlist and opens it for writing. */
  onCreateNew?: () => void
  /** The new song is being created: the button waits. */
  isCreatingNew?: boolean
  onCancel: () => void
}

export function SongForm({ excludeSongIds = [], onSubmit, onCreateNew, isCreatingNew = false, onCancel }: SongFormProps) {
  const [selectedIds, setSelectedIds] = useState<string[]>([])

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (selectedIds.length > 0) onSubmit(selectedIds)
  }

  return (
    <Dialog title="Añadir canciones" size="lg" onClose={onCancel}>
      {onCreateNew && (
        <button
          type="button"
          onClick={onCreateNew}
          disabled={isCreatingNew}
          className="mb-4 flex w-full shrink-0 items-center gap-3 rounded-xl border border-dashed border-primary/50 bg-indigo-50/60 p-3 text-left transition-colors hover:bg-indigo-50 disabled:opacity-60 dark:bg-indigo-500/5 dark:hover:bg-indigo-500/10"
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary text-white">
            <Plus className="h-5 w-5" />
          </span>
          <span className="min-w-0">
            <span className="block font-medium text-slate-900 dark:text-white">Nueva canción</span>
            <span className="block text-sm text-slate-500 dark:text-slate-400">
              En blanco, ya dentro del setlist, para escribirla ahí
            </span>
          </span>
        </button>
      )}

      <p className="mb-2 shrink-0 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
        De tu repertorio
      </p>
      <SongPicker selectedIds={selectedIds} onChange={setSelectedIds} excludeSongIds={excludeSongIds} />

      <form
        onSubmit={handleSubmit}
        className="mt-4 flex shrink-0 gap-3 border-t border-slate-200 pt-4 dark:border-slate-800"
      >
        <button type="button" onClick={onCancel} className={buttonClass('secondary', 'flex-1')}>
          Cancelar
        </button>
        <button type="submit" disabled={selectedIds.length === 0} className={buttonClass('primary', 'flex-1')}>
          {selectedIds.length > 1 ? `Añadir ${selectedIds.length} canciones` : 'Añadir'}
        </button>
      </form>
    </Dialog>
  )
}
