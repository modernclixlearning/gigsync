import { describe, it, expect } from 'vitest'
import { NEW_SONG_TITLE, blankSongInput, buildBlankSong, isUntouchedNewSong } from '../newSong'

const fresh = { ...blankSongInput(), youtubeUrl: undefined }

describe('isUntouchedNewSong', () => {
  it('is true for a song exactly as "Add song" created it', () => {
    expect(fresh.title).toBe(NEW_SONG_TITLE)
    expect(isUntouchedNewSong(fresh)).toBe(true)
  })

  it.each([
    ['a title', { title: 'Seminare' }],
    ['an artist', { artist: 'Serú Girán' }],
    ['lyrics', { lyrics: '[E]Con el tiempo' }],
    ['notes', { notes: 'capo 2' }],
    ['a video', { youtubeUrl: 'https://youtu.be/x' }],
  ])('is false once it has %s', (_, change) => {
    expect(isUntouchedNewSong({ ...fresh, ...change })).toBe(false)
  })
})

describe('buildBlankSong', () => {
  it('is the song "Add song" creates, with the id and date it is given', () => {
    const now = new Date('2026-01-02T03:04:05Z')
    const song = buildBlankSong('abc', now)
    expect(song).toMatchObject({ id: 'abc', title: NEW_SONG_TITLE, artist: '', lyrics: '', bpm: 120, timeSignature: '4/4', timesPlayed: 0 })
    expect(song.createdAt).toBe(now)
    expect(song.updatedAt).toBe(now)
  })

  it('is untouched until something is written in it', () => {
    const song = buildBlankSong('abc')
    expect(isUntouchedNewSong(song)).toBe(true)
    expect(isUntouchedNewSong({ ...song, lyrics: '[C]Hola' })).toBe(false)
  })
})
