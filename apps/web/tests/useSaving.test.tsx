import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SAVED_FOR_MS, type Saving, useSaving } from '@/hooks/useSaving'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let saving: Saving
function Probe() {
  saving = useSaving()
  return null
}

describe('useSaving', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    act(() => createRoot(document.createElement('div')).render(<Probe />))
  })
  afterEach(() => vi.useRealTimers())

  it('reads Saving… while the request runs, Saved for 2 s, then Save again', async () => {
    let finish!: (v: number) => void
    let result: Promise<number>
    act(() => {
      result = saving.track(new Promise<number>((r) => (finish = r)))
    })
    expect(saving.state).toBe('saving')
    await act(async () => finish(7))
    await expect(result!).resolves.toBe(7)
    expect(saving.state).toBe('saved')
    act(() => vi.advanceTimersByTime(SAVED_FOR_MS - 1))
    expect(saving.state).toBe('saved')
    act(() => vi.advanceTimersByTime(1))
    expect(saving.state).toBe('idle')
  })

  it('goes straight back to idle on an error, and passes the error on', async () => {
    let caught: unknown
    await act(async () => {
      await saving.track(Promise.reject(new Error('nope'))).catch((e) => (caught = e))
    })
    expect((caught as Error).message).toBe('nope')
    expect(saving.state).toBe('idle')
  })

  it('a second save while Saved restarts the 2 s', async () => {
    await act(async () => void (await saving.track(Promise.resolve())))
    act(() => vi.advanceTimersByTime(SAVED_FOR_MS - 500))
    await act(async () => void (await saving.track(Promise.resolve())))
    act(() => vi.advanceTimersByTime(1000))
    expect(saving.state).toBe('saved')
    act(() => vi.advanceTimersByTime(1000))
    expect(saving.state).toBe('idle')
  })
})
