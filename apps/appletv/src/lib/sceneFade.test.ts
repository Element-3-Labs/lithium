import { describe, expect, it } from 'vitest'
import { sceneFade } from './sceneFade'

describe('sceneFade', () => {
  it('fades in a page that appears', () => {
    expect(sceneFade(false, true, true)).toBe(1)
    expect(sceneFade(false, false, true)).toBe(1)
  })
  it('fades out a page a new one is pushed over', () => expect(sceneFade(true, false, true)).toBe(0))
  it('leaves a popped page to the native fade', () => {
    // Popped by the stack itself (still focused) or by the app (already out of the stack).
    expect(sceneFade(true, true, true)).toBeNull()
    expect(sceneFade(true, false, false)).toBeNull()
  })
})
