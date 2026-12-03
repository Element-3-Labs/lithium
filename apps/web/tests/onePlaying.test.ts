import { describe, expect, it } from 'vitest'
import { othersToPause } from '@/lib/onePlaying'

const media = (paused = false, fading = false) => ({ paused, pause() {}, dataset: fading ? { fading: '1' } : {} }) as unknown as HTMLMediaElement

describe('othersToPause', () => {
  it('pauses everything else that plays', () => {
    const [a, b, c, d] = [media(), media(), media(true), media()]
    expect(othersToPause(a, [a, b, c, d])).toEqual([b, d])
  })
  it('lets a fading song overlap the one song taking over, and no other', () => {
    const [fading, next, other] = [media(false, true), media(), media()]
    expect(othersToPause(next, [fading, next])).toEqual([])
    // The song taking over starting again still keeps the fade.
    expect(othersToPause(next, [fading, next])).toEqual([])
    // Anything else starting (Next during the fade) stops it.
    expect(othersToPause(other, [fading, next, other])).toEqual([fading, next])
  })
  it('ignores elements only being unlocked', () => {
    const [a, unlocking] = [media(), media()]
    expect(othersToPause(a, [a, unlocking], (m) => m === unlocking)).toEqual([])
  })
})
