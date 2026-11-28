import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { PlayerControls } from '../PlayerControls'
import { PlayerAdjustments } from '../PlayerAdjustments'
import { TransposeControl } from '../PlayerSoundSettings'

describe('PlayerControls', () => {
  const defaultProps = {
    isPlaying: false,
    onPlayPause: vi.fn(),
    autoScrollEnabled: false,
    onToggleAutoScroll: vi.fn(),
    autoScrollSpeed: 50,
    onAutoScrollSpeedChange: vi.fn(),
    showChords: true,
    onToggleChords: vi.fn(),
    isEditMode: false,
    onToggleEditMode: vi.fn(),
    fontSize: 16,
    onFontSizeChange: vi.fn(),
    linesPerBlock: 2,
    onLinesPerBlockChange: vi.fn(),
    contentWidth: 896,
    onContentWidthChange: vi.fn(),
    transpose: 0,
    onTranspose: vi.fn(),
    onResetTranspose: vi.fn(),
    transposeDisplay: 'C',
    transposePreferFlats: false,
    isTransposeSpellingFlexible: false,
    onToggleTransposeSpelling: vi.fn(),
    metronomeSoundEnabled: false,
    onToggleMetronomeSound: vi.fn(),
    smartScrollContextWindow: 33,
    onSmartScrollContextWindowChange: vi.fn(),
    smartScrollSmoothness: 70,
    onSmartScrollSmoothnessChange: vi.fn(),
    showBeatIndicatorDebug: false,
    onToggleBeatIndicatorDebug: vi.fn(),
    onSaveControlAsDefault: vi.fn(),
    onSaveControlForSong: vi.fn(),
    onSaveControlForSetlist: vi.fn(),
    onSaveControlsAsDefault: vi.fn(),
    onSaveControlsForSong: vi.fn(),
    onSaveControlsForSetlist: vi.fn(),
    canSaveForSetlist: false,
    chordFontSize: 26,
    onChordFontSizeChange: vi.fn(),
    beatHighlightMode: 'text' as const,
    onBeatHighlightModeChange: vi.fn(),
    beatHighlightTextColor: '#38bdf8',
    onBeatHighlightTextColorChange: vi.fn(),
    beatHighlightBgColor: 'rgba(56, 189, 248, 0.35)',
    onBeatHighlightBgColorChange: vi.fn(),
    beatHighlightGlowIntensity: 100,
    onBeatHighlightGlowIntensityChange: vi.fn(),
    beatHighlightGlowColor: null,
    onBeatHighlightGlowColorChange: vi.fn(),
    chordHighlightMode: 'text' as const,
    onChordHighlightModeChange: vi.fn(),
    chordTextColor: null,
    onChordTextColorChange: vi.fn(),
    chordBgColor: null,
    onChordBgColorChange: vi.fn(),
    backgroundColor: null,
    onBackgroundColorChange: vi.fn(),
    lyricsTextColor: null,
    onLyricsTextColorChange: vi.fn(),
    textAlign: 'left' as const,
    onTextAlignChange: vi.fn(),
    isSettingsOpen: false,
    onToggleSettings: vi.fn(),
    onRestart: vi.fn(),
    isCountInOn: false,
    onToggleCountIn: vi.fn(),
    isCountingIn: false,
  }

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('should render main controls', () => {
    render(<PlayerControls {...defaultProps} />)

    expect(screen.getByTitle('Ocultar acordes')).toBeInTheDocument()
    expect(screen.getByTitle('Activar autoscroll')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^(reproducir|pausar)$/i })).toBeInTheDocument()
  })

  it('offers the metronome and "Escuchar acordes" from the start, without waiting for the autoscroll or Play', async () => {
    const onToggleChordSound = vi.fn()
    const onToggleMetronomeSound = vi.fn()
    render(
      <PlayerControls
        {...defaultProps}
        autoScrollEnabled={false}
        isPlaying={false}
        metronomeSoundEnabled={false}
        onToggleMetronomeSound={onToggleMetronomeSound}
        chordSoundEnabled={false}
        onToggleChordSound={onToggleChordSound}
      />
    )
    expect(screen.getByTitle('Activar autoscroll')).toBeInTheDocument()

    await userEvent.click(screen.getByTitle('Activar sonido del metrónomo'))
    expect(onToggleMetronomeSound).toHaveBeenCalledTimes(1)

    const toggle = screen.getByRole('button', { name: 'Escuchar acordes' })
    expect(toggle).toHaveAttribute('aria-pressed', 'false')
    await userEvent.click(toggle)
    expect(onToggleChordSound).toHaveBeenCalledTimes(1)
  })

  it('shows the state of the metronome and of the chord sound, with the autoscroll on or off', () => {
    const { rerender } = render(
      <PlayerControls {...defaultProps} metronomeSoundEnabled chordSoundEnabled onToggleChordSound={vi.fn()} />
    )
    expect(screen.getByTitle('Silenciar metrónomo')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Escuchar acordes' })).toHaveAttribute('aria-pressed', 'true')

    rerender(
      <PlayerControls
        {...defaultProps}
        autoScrollEnabled
        metronomeSoundEnabled={false}
        chordSoundEnabled={false}
        onToggleChordSound={vi.fn()}
      />
    )
    expect(screen.getByTitle('Activar sonido del metrónomo')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Escuchar acordes' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('does not offer "Escuchar acordes" where chord sound is not available', () => {
    render(<PlayerControls {...defaultProps} onToggleChordSound={undefined} />)
    expect(screen.queryByRole('button', { name: 'Escuchar acordes' })).toBeNull()
  })

  it('should toggle play/pause when play button is clicked', async () => {
    const user = userEvent.setup()
    const onPlayPause = vi.fn()
    render(<PlayerControls {...defaultProps} onPlayPause={onPlayPause} />)

    const playButton = screen.getByRole('button', { name: /^(reproducir|pausar)$/i })
    await user.click(playButton)

    expect(onPlayPause).toHaveBeenCalledTimes(1)
  })

  it('should show pause icon when playing', () => {
    render(<PlayerControls {...defaultProps} isPlaying={true} />)

    const pauseIcon = screen.getByRole('button', { name: /^(reproducir|pausar)$/i })
    expect(pauseIcon).toBeInTheDocument()
  })

  it('should show play icon when paused', () => {
    render(<PlayerControls {...defaultProps} isPlaying={false} />)

    const playIcon = screen.getByRole('button', { name: /^(reproducir|pausar)$/i })
    expect(playIcon).toBeInTheDocument()
  })

  it('should toggle chords visibility', async () => {
    const user = userEvent.setup()
    const onToggleChords = vi.fn()
    render(<PlayerControls {...defaultProps} onToggleChords={onToggleChords} />)

    const chordsButton = screen.getByTitle('Ocultar acordes')
    await user.click(chordsButton)

    expect(onToggleChords).toHaveBeenCalledTimes(1)
  })

  it('should show correct icon based on chords visibility', () => {
    const { rerender } = render(
      <PlayerControls {...defaultProps} showChords={true} />
    )

    expect(screen.getByTitle('Ocultar acordes')).toBeInTheDocument()

    rerender(<PlayerControls {...defaultProps} showChords={false} />)

    expect(screen.getByTitle('Mostrar acordes')).toBeInTheDocument()
  })

  it('should toggle auto-scroll', async () => {
    const user = userEvent.setup()
    const onToggleAutoScroll = vi.fn()
    render(
      <PlayerControls {...defaultProps} onToggleAutoScroll={onToggleAutoScroll} />
    )

    const autoScrollButton = screen.getByTitle('Activar autoscroll')
    await user.click(autoScrollButton)

    expect(onToggleAutoScroll).toHaveBeenCalledTimes(1)
  })

  it('should show correct title based on auto-scroll state', () => {
    const { rerender } = render(
      <PlayerControls {...defaultProps} autoScrollEnabled={false} />
    )

    expect(screen.getByTitle('Activar autoscroll')).toBeInTheDocument()

    rerender(<PlayerControls {...defaultProps} autoScrollEnabled={true} />)

    expect(screen.getByTitle('Detener autoscroll')).toBeInTheDocument()
  })

  it('should toggle the side panel from the settings button', async () => {
    const user = userEvent.setup()
    const onToggleSettings = vi.fn()
    const { rerender } = render(
      <PlayerControls {...defaultProps} onToggleSettings={onToggleSettings} />
    )

    await user.click(screen.getByRole('button', { name: 'Ajustes' }))
    expect(onToggleSettings).toHaveBeenCalledTimes(1)

    rerender(<PlayerControls {...defaultProps} isSettingsOpen onToggleSettings={onToggleSettings} />)
    expect(screen.getByRole('button', { name: 'Cerrar ajustes' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('restarts the song from the top', async () => {
    const user = userEvent.setup()
    const onRestart = vi.fn()
    render(<PlayerControls {...defaultProps} onRestart={onRestart} />)
    await user.click(screen.getByRole('button', { name: 'Desde el inicio' }))
    expect(onRestart).toHaveBeenCalledTimes(1)
  })

  it('the count-in is a toggle that stays on, also while playing', async () => {
    const user = userEvent.setup()
    const onToggleCountIn = vi.fn()
    const { rerender } = render(<PlayerControls {...defaultProps} onToggleCountIn={onToggleCountIn} />)
    const toggle = () => screen.getByRole('button', { name: 'Precuenta' })
    expect(toggle()).toHaveAttribute('aria-pressed', 'false')
    await user.click(toggle())
    expect(onToggleCountIn).toHaveBeenCalledTimes(1)

    rerender(<PlayerControls {...defaultProps} isCountInOn onToggleCountIn={onToggleCountIn} isPlaying />)
    expect(toggle()).toHaveAttribute('aria-pressed', 'true')
    expect(toggle()).toBeEnabled()
  })

  describe('previous / next song of a setlist', () => {
    const prev = () => screen.queryByRole('button', { name: 'Canción anterior' })
    const next = () => screen.queryByRole('button', { name: 'Siguiente canción' })

    it('are not there outside a setlist', () => {
      render(<PlayerControls {...defaultProps} />)
      expect(prev()).toBeNull()
      expect(next()).toBeNull()
    })

    it('sit either side of the transport: previous before "Desde el inicio", next after the count-in', () => {
      render(<PlayerControls {...defaultProps} setlistNav={{ onPreviousSong: vi.fn(), onNextSong: vi.fn() }} />)
      const order = [
        prev(),
        screen.getByRole('button', { name: 'Desde el inicio' }),
        screen.getByRole('button', { name: /^(reproducir|pausar)$/i }),
        screen.getByRole('button', { name: 'Precuenta' }),
        next(),
      ]
      order.forEach((el) => expect(el).not.toBeNull())
      const all = screen.getAllByRole('button')
      const positions = order.map((el) => all.indexOf(el as HTMLElement))
      expect(positions).toEqual([...positions].sort((x, y) => x - y))
    })

    it('go to the previous and the next song', async () => {
      const user = userEvent.setup()
      const onPreviousSong = vi.fn()
      const onNextSong = vi.fn()
      render(<PlayerControls {...defaultProps} setlistNav={{ onPreviousSong, onNextSong }} />)
      await user.click(prev()!)
      expect(onPreviousSong).toHaveBeenCalledTimes(1)
      await user.click(next()!)
      expect(onNextSong).toHaveBeenCalledTimes(1)
    })

    it('stay in place but disabled on the first and the last song', async () => {
      const user = userEvent.setup()
      const onNextSong = vi.fn()
      const { rerender } = render(<PlayerControls {...defaultProps} setlistNav={{ onNextSong }} />)
      expect(prev()).toBeDisabled()
      expect(next()).toBeEnabled()

      const onPreviousSong = vi.fn()
      rerender(<PlayerControls {...defaultProps} setlistNav={{ onPreviousSong }} />)
      expect(prev()).toBeEnabled()
      expect(next()).toBeDisabled()
      await user.click(next()!)
      expect(onNextSong).not.toHaveBeenCalled()
    })
  })

  it('softens the highlight glow and saves it with the rest of the highlight', async () => {
    const user = userEvent.setup()
    const onBeatHighlightGlowIntensityChange = vi.fn()
    const onSaveControlsForSong = vi.fn()
    render(
      <PlayerAdjustments
        {...defaultProps}
        beatHighlightGlowIntensity={60}
        onBeatHighlightGlowIntensityChange={onBeatHighlightGlowIntensityChange}
        onSaveControlsForSong={onSaveControlsForSong}
      />
    )
    const row = screen.getByText('Resaltado del beat').closest('[data-testid="settings-row"]') as HTMLElement
    const slider = row.querySelector<HTMLInputElement>('input[type="range"]')!
    expect(slider.value).toBe('60')
    fireEvent.change(slider, { target: { value: '30' } })
    expect(onBeatHighlightGlowIntensityChange).toHaveBeenCalledWith(30)

    await user.click(within(row).getByTitle('Guardar solo para esta canción'))
    expect(onSaveControlsForSong).toHaveBeenCalledWith(
      expect.objectContaining({ beatHighlightGlowIntensity: 60, beatHighlightGlowColor: '#38bdf8' })
    )
  })

  it('offers to reset a custom glow color back to the text color', async () => {
    const user = userEvent.setup()
    const onBeatHighlightGlowColorChange = vi.fn()
    const { rerender } = render(<PlayerAdjustments {...defaultProps} />)
    const row = () => screen.getByText('Resaltado del beat').closest('[data-testid="settings-row"]') as HTMLElement
    expect(within(row()).queryByTitle('Restaurar color por defecto')).toBeNull()

    rerender(
      <PlayerAdjustments
        {...defaultProps}
        beatHighlightGlowColor="#000000"
        onBeatHighlightGlowColorChange={onBeatHighlightGlowColorChange}
      />
    )
    await user.click(within(row()).getByTitle('Restaurar color por defecto'))
    expect(onBeatHighlightGlowColorChange).toHaveBeenCalledWith(null)
  })

  it('sets the lyric and the chord highlight modes independently', async () => {
    const user = userEvent.setup()
    const onBeatHighlightModeChange = vi.fn()
    const onChordHighlightModeChange = vi.fn()
    const onSaveControlsForSong = vi.fn()
    render(
      <PlayerAdjustments
        {...defaultProps}
        beatHighlightMode="text"
        chordHighlightMode="background"
        onBeatHighlightModeChange={onBeatHighlightModeChange}
        onChordHighlightModeChange={onChordHighlightModeChange}
        onSaveControlsForSong={onSaveControlsForSong}
      />
    )
    const lyric = screen.getByRole('group', { name: 'Resaltado de letra' })
    const chords = screen.getByRole('group', { name: 'Resaltado de acordes' })
    expect(within(lyric).getByRole('button', { name: 'Color' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(chords).getByRole('button', { name: 'Fondo' })).toHaveAttribute('aria-pressed', 'true')

    await user.click(within(chords).getByRole('button', { name: 'Color' }))
    expect(onChordHighlightModeChange).toHaveBeenCalledWith('text')
    expect(onBeatHighlightModeChange).not.toHaveBeenCalled()

    const row = screen.getByText('Resaltado del beat').closest('[data-testid="settings-row"]') as HTMLElement
    await user.click(within(row).getByTitle('Guardar solo para esta canción'))
    expect(onSaveControlsForSong).toHaveBeenCalledWith(
      expect.objectContaining({ beatHighlightMode: 'text', chordHighlightMode: 'background' })
    )
  })

  it('sets the chord colors and saves only the ones that were customized', async () => {
    const user = userEvent.setup()
    const onChordBgColorChange = vi.fn()
    const onSaveControlsAsDefault = vi.fn()
    render(
      <PlayerAdjustments
        {...defaultProps}
        chordTextColor="#ffffff"
        onChordBgColorChange={onChordBgColorChange}
        onSaveControlsAsDefault={onSaveControlsAsDefault}
      />
    )
    const row = screen.getByText('Colores de acordes').closest('[data-testid="settings-row"]') as HTMLElement
    const [textInput, bgInput] = row.querySelectorAll<HTMLInputElement>('input[type="color"]')
    expect(textInput.value).toBe('#ffffff')
    fireEvent.change(bgInput, { target: { value: '#112233' } })
    expect(onChordBgColorChange).toHaveBeenCalledWith('#112233')

    await user.click(within(row).getByTitle('Guardar como default de toda la librería'))
    expect(onSaveControlsAsDefault).toHaveBeenCalledWith({ chordTextColor: '#ffffff', chordBgColor: undefined })
  })

  it('sets the song alignment and saves it for the song', async () => {
    const user = userEvent.setup()
    const onTextAlignChange = vi.fn()
    const onSaveControlForSong = vi.fn()
    render(
      <PlayerAdjustments
        {...defaultProps}
        textAlign="center"
        onTextAlignChange={onTextAlignChange}
        onSaveControlForSong={onSaveControlForSong}
      />
    )
    expect(screen.getByRole('button', { name: 'Centrar' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getByRole('button', { name: 'Alinear a la derecha' }))
    expect(onTextAlignChange).toHaveBeenCalledWith('right')

    const row = screen.getByText('Alineación', { selector: 'p' }).closest('[data-testid="settings-row"]') as HTMLElement
    await user.click(within(row).getByTitle('Guardar solo para esta canción'))
    expect(onSaveControlForSong).toHaveBeenCalledWith('textAlign', 'center')
  })

  it('groups the view rows by what they change, without the sound ones', () => {
    render(<PlayerAdjustments {...defaultProps} />)

    for (const section of ['Letra', 'Acordes', 'Resaltado', 'Pantalla', 'Desplazamiento']) {
      expect(screen.getByRole('region', { name: section })).toBeInTheDocument()
    }
    expect(within(screen.getByRole('region', { name: 'Letra' })).getByText('Tamaño de letra')).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Desplazamiento' })).getByText('Velocidad del scroll')).toBeInTheDocument()
    expect(screen.queryByText('Transponer')).toBeNull()
  })

  it('switches the app theme from the display section', async () => {
    const user = userEvent.setup()
    const onThemeChange = vi.fn()
    render(<PlayerAdjustments {...defaultProps} theme="dark" onThemeChange={onThemeChange} />)

    const themes = screen.getByRole('group', { name: 'Tema' })
    expect(within(themes).getByRole('button', { name: 'Oscuro' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(within(themes).getByRole('button', { name: 'Claro' }))
    expect(onThemeChange).toHaveBeenCalledWith('light')
  })

  it('should change auto-scroll speed', async () => {
    const user = userEvent.setup()
    const onAutoScrollSpeedChange = vi.fn()
    render(
      <PlayerAdjustments
        {...defaultProps}
        autoScrollSpeed={50}
        onAutoScrollSpeedChange={onAutoScrollSpeedChange}
      />
    )

    // Find and click increment button (the stepper is the row's last direct
    // child — its first child holds the label + save-as-default/for-song buttons)
    const speedControls = screen.getByText('Velocidad del scroll').closest('[data-testid="settings-row"]')
    const incrementButton = speedControls?.querySelector(':scope > div:last-child')?.querySelectorAll('button')[1]
    if (incrementButton) {
      await user.click(incrementButton)
      expect(onAutoScrollSpeedChange).toHaveBeenCalledWith(60)
    }
  })

  it('should not decrease scroll speed below 0', async () => {
    const user = userEvent.setup()
    const onAutoScrollSpeedChange = vi.fn()
    render(
      <PlayerAdjustments
        {...defaultProps}
        autoScrollSpeed={0}
        onAutoScrollSpeedChange={onAutoScrollSpeedChange}
      />
    )

    const speedControls = screen.getByText('Velocidad del scroll').closest('[data-testid="settings-row"]')
    const decrementButton = speedControls?.querySelector(':scope > div:last-child')?.querySelectorAll('button')[0]
    expect(decrementButton).toBeDisabled()
  })

  it('should not increase scroll speed above 100', async () => {
    const user = userEvent.setup()
    const onAutoScrollSpeedChange = vi.fn()
    render(
      <PlayerAdjustments
        {...defaultProps}
        autoScrollSpeed={100}
        onAutoScrollSpeedChange={onAutoScrollSpeedChange}
      />
    )

    const speedControls = screen.getByText('Velocidad del scroll').closest('[data-testid="settings-row"]')
    const incrementButton = speedControls?.querySelector(':scope > div:last-child')?.querySelectorAll('button')[1]
    expect(incrementButton).toBeDisabled()
  })

  it('should change font size', async () => {
    const user = userEvent.setup()
    const onFontSizeChange = vi.fn()
    render(
      <PlayerAdjustments
        {...defaultProps}
        fontSize={16}
        onFontSizeChange={onFontSizeChange}
      />
    )

    const fontSizeControls = screen.getByText('Tamaño de letra').closest('[data-testid="settings-row"]')
    const incrementButton = fontSizeControls?.querySelector(':scope > div:last-child')?.querySelectorAll('button')[1]
    if (incrementButton) {
      await user.click(incrementButton)
      expect(onFontSizeChange).toHaveBeenCalledWith(18)
    }
  })

  it('should not decrease font size below 20', async () => {
    const user = userEvent.setup()
    render(<PlayerAdjustments {...defaultProps} fontSize={20} />)

    const fontSizeControls = screen.getByText('Tamaño de letra').closest('[data-testid="settings-row"]')
    const decrementButton = fontSizeControls?.querySelector(':scope > div:last-child')?.querySelectorAll('button')[0]
    expect(decrementButton).toBeDisabled()
  })

  it('should not increase font size above 56', async () => {
    const user = userEvent.setup()
    render(<PlayerAdjustments {...defaultProps} fontSize={56} />)

    const fontSizeControls = screen.getByText('Tamaño de letra').closest('[data-testid="settings-row"]')
    const incrementButton = fontSizeControls?.querySelector(':scope > div:last-child')?.querySelectorAll('button')[1]
    expect(incrementButton).toBeDisabled()
  })

  it('should transpose up', async () => {
    const user = userEvent.setup()
    const onTranspose = vi.fn()
    render(
      <TransposeControl {...defaultProps} onSaveTranspose={vi.fn()} transpose={0} onTranspose={onTranspose} />
    )

    // Find the transpose stepper (row's last direct child — its first child
    // holds the label + save-as-default/for-song buttons)
    const transposeLabel = screen.getByText('Transponer')
    const transposeRow = transposeLabel.closest('[data-testid="settings-row"]')
    expect(transposeRow).toBeTruthy()
    const stepper = transposeRow?.querySelector(':scope > div:last-child')

    const buttons = stepper?.querySelectorAll('button') || []
    expect(buttons.length).toBeGreaterThanOrEqual(3)

    const incrementButton = buttons[2] // Third button is the increment (+)
    await user.click(incrementButton)

    expect(onTranspose).toHaveBeenCalledWith(1)
  })

  it('should transpose down', async () => {
    const user = userEvent.setup()
    const onTranspose = vi.fn()
    render(
      <TransposeControl {...defaultProps} onSaveTranspose={vi.fn()} transpose={0} onTranspose={onTranspose} />
    )

    const transposeControls = screen.getByText('Transponer').closest('[data-testid="settings-row"]')
    const decrementButton = transposeControls?.querySelector(':scope > div:last-child')?.querySelectorAll('button')[0]
    if (decrementButton) {
      await user.click(decrementButton)
      expect(onTranspose).toHaveBeenCalledWith(-1)
    }
  })

  it('should reset transpose', async () => {
    const user = userEvent.setup()
    const onResetTranspose = vi.fn()
    render(
      <TransposeControl
        {...defaultProps}
        onSaveTranspose={vi.fn()}
        transpose={3}
        onResetTranspose={onResetTranspose}
      />
    )

    const transposeControls = screen.getByText('Transponer').closest('[data-testid="settings-row"]')
    const resetButton = transposeControls?.querySelector(':scope > div:last-child')?.querySelectorAll('button')[1]
    if (resetButton) {
      await user.click(resetButton)
      expect(onResetTranspose).toHaveBeenCalledTimes(1)
    }
  })

  it('should show transpose reset button when transpose is not zero', () => {
    render(<PlayerControls {...defaultProps} transpose={3} />)

    expect(screen.getByTitle('Restablecer transposición')).toBeInTheDocument()
  })

  it('should not show transpose reset button when transpose is zero', () => {
    render(<PlayerControls {...defaultProps} transpose={0} />)

    expect(screen.queryByTitle('Restablecer transposición')).not.toBeInTheDocument()
  })

  it('should display the transpose target key name, not a raw semitone count', async () => {
    const user = userEvent.setup()
    const { rerender } = render(
      <TransposeControl {...defaultProps} onSaveTranspose={vi.fn()} transpose={3} transposeDisplay="D#" />
    )

    // The transpose target is displayed as a note name in a button
    expect(screen.getByText('D#')).toBeInTheDocument()

    rerender(<TransposeControl {...defaultProps} onSaveTranspose={vi.fn()} transpose={-2} transposeDisplay="Bb" />)
    expect(screen.getByText('Bb')).toBeInTheDocument()
  })

  it('should toggle the enharmonic spelling when the sharp/flat button is clicked', async () => {
    const user = userEvent.setup()
    const onToggleTransposeSpelling = vi.fn()
    render(
      <TransposeControl
        {...defaultProps}
        onSaveTranspose={vi.fn()}
        transpose={3}
        transposeDisplay="D#"
        isTransposeSpellingFlexible
        onToggleTransposeSpelling={onToggleTransposeSpelling}
      />
    )

    const transposeRow = screen.getByText('Transponer').closest('[data-testid="settings-row"]')
    const stepper = transposeRow?.querySelector(':scope > div:last-child')
    const spellingToggle = stepper?.querySelectorAll('button')[3]
    expect(spellingToggle).toBeTruthy()

    await user.click(spellingToggle!)
    expect(onToggleTransposeSpelling).toHaveBeenCalledTimes(1)
  })

  it('should disable the sharp/flat toggle when the target note has no alternative spelling', async () => {
    const user = userEvent.setup()
    render(
      <TransposeControl
        {...defaultProps}
        onSaveTranspose={vi.fn()}
        transpose={0}
        transposeDisplay="C"
        isTransposeSpellingFlexible={false}
      />
    )

    const transposeRow = screen.getByText('Transponer').closest('[data-testid="settings-row"]')
    const stepper = transposeRow?.querySelector(':scope > div:last-child')
    const spellingToggle = stepper?.querySelectorAll('button')[3]
    expect(spellingToggle).toBeDisabled()
  })
})
