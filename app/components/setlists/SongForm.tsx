import { useState } from 'react'
import { Dialog, buttonClass } from '~/components/layout'
import { SongPicker } from './SongPicker'

interface SongFormProps {
  excludeSongIds?: string[]
  /** The songs picked, in the order they were ticked. */
  onSubmit: (songIds: string[]) => void
  onCancel: () => void
}

export function SongForm({ excludeSongIds = [], onSubmit, onCancel }: SongFormProps) {
  const [selectedIds, setSelectedIds] = useState<string[]>([])

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (selectedIds.length > 0) onSubmit(selectedIds)
  }

  return (
    <Dialog title="Añadir canciones al setlist" size="lg" onClose={onCancel}>
      <SongPicker selectedIds={selectedIds} onChange={setSelectedIds} excludeSongIds={excludeSongIds} />

      <form onSubmit={handleSubmit} className="mt-4 flex shrink-0 gap-3">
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
