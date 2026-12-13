import { describe, expect, it } from 'vitest'
import { gainSplit, levelGain } from '../src/leveling'

const song = (index: number, parent: number | null = 1, track_gain: number | null = -6, album_gain: number | null = -4) => ({
  parent_id: parent,
  index_number: index,
  track_gain,
  album_gain,
})

describe('levelGain', () => {
  it('takes the album gain while the album plays in order, else the song’s own (Auto)', () => {
    expect(levelGain('auto', song(2), song(1), song(3))).toBe(-4)
    expect(levelGain('auto', song(1), null, song(2))).toBe(-4)
    expect(levelGain('auto', song(3), song(2), null)).toBe(-4)
    // Alone, shuffled, or between songs of other albums: its own.
    expect(levelGain('auto', song(2))).toBe(-6)
    expect(levelGain('auto', song(5), song(7), song(1))).toBe(-6)
    expect(levelGain('auto', song(2), song(1, 9), song(3, 8))).toBe(-6)
    expect(levelGain(undefined, song(2), song(1), song(3))).toBe(-4)
  })

  it('follows the person’s choice', () => {
    expect(levelGain('track', song(2), song(1), song(3))).toBe(-6)
    expect(levelGain('album', song(2))).toBe(-4)
    expect(levelGain('off', song(2), song(1), song(3))).toBe(0)
    // A song without an album gain: its own; not measured yet: nothing.
    expect(levelGain('album', song(2, 1, -6, null))).toBe(-6)
    expect(levelGain('auto', song(2, 1, null, null), song(1))).toBe(0)
  })
})

describe('gainSplit', () => {
  it('turns down on the device, and leaves a boost to the server when the device can’t', () => {
    expect(gainSplit(-6, false).server).toBe(0)
    expect(gainSplit(-6, false).volume).toBeCloseTo(0.501, 3)
    expect(gainSplit(6, false)).toEqual({ volume: 1, server: 6 })
    expect(gainSplit(6, true).volume).toBeCloseTo(1.995, 3)
    expect(gainSplit(6, true).server).toBe(0)
    expect(gainSplit(0, false)).toEqual({ volume: 1, server: 0 })
  })
})
