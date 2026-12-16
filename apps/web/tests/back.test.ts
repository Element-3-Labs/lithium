import { afterEach, describe, expect, it, vi } from 'vitest'
import { canGoBack, goBack } from '../src/lib/back'

describe('goBack', () => {
  afterEach(() => {
    history.replaceState(null, '')
    vi.restoreAllMocks()
  })

  it('goes back to the page visited before, whatever it is', () => {
    history.replaceState({ idx: 2 }, '')
    const back = vi.spyOn(history, 'back').mockImplementation(() => {})
    const navigate = vi.fn()
    expect(goBack('/title/s-s-9', navigate)).toBe(true)
    expect(back).toHaveBeenCalledOnce()
    expect(navigate).not.toHaveBeenCalled()
  })

  it('goes to Home in place of a page opened first', () => {
    history.replaceState({ idx: 0 }, '')
    const back = vi.spyOn(history, 'back').mockImplementation(() => {})
    const navigate = vi.fn()
    expect(goBack('/title/s-s-9', navigate)).toBe(true)
    expect(navigate).toHaveBeenCalledWith('/', { replace: true })
    expect(back).not.toHaveBeenCalled()
  })

  it('goes nowhere from Home opened first, nor from the tray window', () => {
    history.replaceState({ idx: 0 }, '')
    const navigate = vi.fn()
    expect(goBack('/', navigate)).toBe(false)
    expect(goBack('/tray', navigate)).toBe(false)
    expect(navigate).not.toHaveBeenCalled()
  })

  it('shows Back everywhere but Home and the tray window', () => {
    expect(canGoBack('/')).toBe(false)
    expect(canGoBack('/tray')).toBe(false)
    expect(canGoBack('/libraries/s/3')).toBe(true)
  })
})
