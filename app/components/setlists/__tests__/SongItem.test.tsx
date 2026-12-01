import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import type { ReactNode } from 'react'
import { DndContext } from '@dnd-kit/core'
import { SortableContext } from '@dnd-kit/sortable'
import type { Song } from '~/types'

// A Link that shows where it goes, without a router.
vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, params, children, ...rest }: { to: string; params?: Record<string, string>; children: ReactNode }) => (
    <a href={to.replace(/\$(\w+)/g, (_, key) => params?.[key] ?? '')} {...rest}>
      {children}
    </a>
  ),
}))

import { SongItem } from '../SongItem'

const song: Song = {
  id: 's-1', title: 'Hotel California', artist: 'Eagles', bpm: 74, key: 'Bm', timeSignature: '4/4', duration: 390,
  lyrics: '', tags: [], timesPlayed: 0, createdAt: new Date(), updatedAt: new Date(),
}

function renderItem(onRemove = vi.fn()) {
  render(
    <DndContext>
      <SortableContext items={[song.id]}>
        <SongItem song={song} index={2} onRemove={onRemove} onReorder={() => {}} />
      </SortableContext>
    </DndContext>
  )
  return { onRemove }
}

describe('SongItem', () => {
  it('opens the song page when the song is clicked', () => {
    renderItem()
    const link = screen.getByRole('link', { name: 'Abrir Hotel California' })
    expect(link).toHaveAttribute('href', '/song/s-1')
  })

  it('the title, the artist and the figures are all inside the link', () => {
    renderItem()
    const link = screen.getByRole('link', { name: 'Abrir Hotel California' })
    expect(link).toHaveTextContent('Hotel California')
    expect(link).toHaveTextContent('Eagles')
    expect(link).toHaveTextContent('74 BPM')
    expect(link).toHaveTextContent('6:30')
  })

  it('the drag handle and the position are not part of the link', () => {
    renderItem()
    const link = screen.getByRole('link', { name: 'Abrir Hotel California' })
    expect(link).not.toContainElement(screen.getByLabelText('Reordenar Hotel California'))
    expect(link).not.toHaveTextContent(/^3/)
  })

  it('removing the song does not open it', () => {
    const { onRemove } = renderItem()
    const remove = screen.getByRole('button', { name: 'Quitar Hotel California del setlist' })
    expect(screen.getByRole('link', { name: 'Abrir Hotel California' })).not.toContainElement(remove)
    fireEvent.click(remove)
    expect(onRemove).toHaveBeenCalledTimes(1)
  })
})
