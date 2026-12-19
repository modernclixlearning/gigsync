import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { PlayerSidePanel, type PlayerPanelTab } from '../PlayerSidePanel'

const content = { view: <p>vista</p>, sound: <p>sonido</p>, edit: <p>cancion</p> }

const renderPanel = (tab: PlayerPanelTab, props: { isWide?: boolean; onToggleWide?: () => void } = {}) =>
  render(<PlayerSidePanel isOpen tab={tab} onTabChange={vi.fn()} onClose={vi.fn()} content={content} {...props} />)

describe('PlayerSidePanel — wide mode', () => {
  it('offers the wide button only on the song tab', () => {
    const { unmount } = renderPanel('edit', { onToggleWide: vi.fn() })
    expect(screen.getByRole('button', { name: 'Ampliar el panel a media pantalla' })).toHaveAttribute('aria-pressed', 'false')
    unmount()

    renderPanel('sound', { onToggleWide: vi.fn() })
    expect(screen.queryByRole('button', { name: /panel a media pantalla/ })).toBeNull()
  })

  it('takes half the screen when wide, and the button turns into "reducir"', async () => {
    const user = userEvent.setup()
    const onToggleWide = vi.fn()
    renderPanel('edit', { isWide: true, onToggleWide })
    expect(screen.getByRole('complementary', { name: 'Panel del reproductor' })).toHaveClass('md:w-1/2')
    await user.click(screen.getByRole('button', { name: 'Reducir el panel' }))
    expect(onToggleWide).toHaveBeenCalledTimes(1)
  })

  it('keeps the usual width otherwise', () => {
    renderPanel('edit', { onToggleWide: vi.fn() })
    expect(screen.getByRole('complementary', { name: 'Panel del reproductor' })).not.toHaveClass('md:w-1/2')
  })
})
