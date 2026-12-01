import type { Schemas } from '@lithium/api-client'
import { afterEach, describe, expect, it } from 'vitest'
import { isCurrent, isMusic, music, musicToggle, playTrack, type QueuedTrack, step, stepIndex, stopMusic } from '../src/lib/music'

const track = (id: number, server = 'a'): QueuedTrack => ({
  server,
  item: { id, title: `Track ${id}`, kind: 'track' } as Schemas['Item'],
})
const album = [track(1), track(2), track(3)]

afterEach(() => {
  stopMusic()
  musicToggle.current = null
})

describe('music queue', () => {
  it('steps within the queue and stops at either end', () => {
    expect(stepIndex(3, 0, 1)).toBe(1)
    expect(stepIndex(3, 2, 1)).toBeNull()
    expect(stepIndex(3, 0, -1)).toBeNull()
    expect(stepIndex(0, 0, 1)).toBeNull()
  })

  it('plays from a track, then next and previous move through the album', () => {
    playTrack(album, 1, { subtitle: 'Album' })
    expect(music.get()).toMatchObject({
      index: 1,
      paused: false,
      subtitle: 'Album',
    })
    expect(step(1)).toBe(true)
    expect(music.get()?.index).toBe(2)
    // End of the album: nothing after the last track.
    expect(step(1)).toBe(false)
    expect(music.get()?.index).toBe(2)
    expect(step(-1)).toBe(true)
    expect(music.get()?.index).toBe(1)
  })

  it('pauses the current track instead of restarting it', () => {
    let toggled = 0
    playTrack(album, 0)
    musicToggle.current = () => toggled++
    playTrack(album, 0)
    expect(toggled).toBe(1)
    expect(music.get()?.index).toBe(0)
    // Another track switches.
    playTrack(album, 2)
    expect(toggled).toBe(1)
    expect(music.get()?.index).toBe(2)
  })

  it('tells the current track by server and id', () => {
    playTrack(album, 0)
    expect(isCurrent(music.get(), track(1))).toBe(true)
    expect(isCurrent(music.get(), track(1, 'b'))).toBe(false)
    expect(isCurrent(null, track(1))).toBe(false)
  })

  it('knows the music kinds', () => {
    expect(['artist', 'album', 'track'].every(isMusic)).toBe(true)
    expect(['movie', 'show', 'season', 'episode', 'video'].some(isMusic)).toBe(false)
  })
})
