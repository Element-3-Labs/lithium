import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GRACE_MS, markReachable, messages, reachable, setMessage, socketClosed, socketOpened } from '@/lib/reachability'

describe('reachability', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    reachable.set({})
  })
  afterEach(() => vi.useRealTimers())

  it('rides out a socket that reopens within the grace time', () => {
    const check = vi.fn()
    socketOpened('a')
    socketClosed('a', check)
    vi.advanceTimersByTime(GRACE_MS - 1)
    socketOpened('a')
    vi.advanceTimersByTime(GRACE_MS)
    expect(check).not.toHaveBeenCalled()
    expect(reachable.get().a).toBe(true)
  })

  it('checks the server once the socket stayed closed', () => {
    const check = vi.fn(() => markReachable('a', false))
    socketClosed('a', check)
    vi.advanceTimersByTime(GRACE_MS)
    expect(check).toHaveBeenCalledOnce()
    expect(reachable.get().a).toBe(false)
  })

  it('records answers per server', () => {
    markReachable('a', false)
    markReachable('b', true)
    expect(reachable.get()).toEqual({ a: false, b: true })
    markReachable('a', true)
    expect(reachable.get().a).toBe(true)
  })

  it('keeps each server message on the device, and forgets an empty one', () => {
    setMessage('a', 'The NAS sleeps from 1 to 7 am.')
    expect(messages.get().a).toBe('The NAS sleeps from 1 to 7 am.')
    expect(JSON.parse(localStorage.getItem('lithium.unavailableMessages')!)).toEqual({ a: 'The NAS sleeps from 1 to 7 am.' })
    setMessage('a', '')
    expect(messages.get().a).toBeUndefined()
  })
})
