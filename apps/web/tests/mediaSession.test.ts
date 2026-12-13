import { describe, expect, it, vi } from 'vitest'
import { actionHandlers, applyMediaSession, jumped, leaveMediaSession, type NowPlaying, positionState } from '@/lib/mediaSession'

const playing = (over: Partial<NowPlaying> = {}): NowPlaying => ({ title: 'One More Time', paused: false, position: 40, duration: 300, toggle: vi.fn(), seek: vi.fn(), ...over })

/** A stand-in for `navigator.mediaSession` that records what's set. */
function fakeSession() {
  const handlers = new Map<string, unknown>()
  const session = {
    playbackState: 'none' as MediaSessionPlaybackState,
    position: undefined as MediaPositionState | undefined,
    setActionHandler: (action: string, handler: unknown) => handlers.set(action, handler),
    setPositionState: (state?: MediaPositionState) => void (session.position = state),
  }
  return { session: session as unknown as MediaSession, raw: session, handlers }
}

describe('media keys', () => {
  it('plays only when paused and pauses only when playing', () => {
    const now = playing()
    actionHandlers(now).play!({ action: 'play' })
    expect(now.toggle).not.toHaveBeenCalled()
    actionHandlers(now).pause!({ action: 'pause' })
    expect(now.toggle).toHaveBeenCalledOnce()
    const paused = playing({ paused: true })
    actionHandlers(paused).play!({ action: 'play' })
    expect(paused.toggle).toHaveBeenCalledOnce()
  })

  it('follows the sound itself, not the last render’s copy (iOS paused it while the app slept)', () => {
    // The copy says playing, the sound is paused: the lock screen's Play plays, its Pause does nothing.
    const stale = playing({ paused: false, playing: () => false })
    actionHandlers(stale).pause!({ action: 'pause' })
    expect(stale.toggle).not.toHaveBeenCalled()
    actionHandlers(stale).play!({ action: 'play' })
    expect(stale.toggle).toHaveBeenCalledOnce()
    // The other way round.
    const started = playing({ paused: true, playing: () => true })
    actionHandlers(started).play!({ action: 'play' })
    expect(started.toggle).not.toHaveBeenCalled()
    actionHandlers(started).pause!({ action: 'pause' })
    expect(started.toggle).toHaveBeenCalledOnce()
  })

  it('greys next at the queue’s end; previous always restarts or goes back', () => {
    expect(actionHandlers(playing()).nexttrack).toBeNull()
    // Previous stays: on the first song it starts it again.
    expect(actionHandlers(playing()).previoustrack).toBeTypeOf('function')
    const next = vi.fn()
    actionHandlers(playing({ next })).nexttrack!({ action: 'nexttrack' })
    expect(next).toHaveBeenCalledOnce()
  })

  it('seeks to a time, back 10 s and forward 30 s unless told otherwise', () => {
    const now = playing({ position: 5 })
    const h = actionHandlers(now)
    h.seekto!({ action: 'seekto', seekTime: 120 })
    h.seekbackward!({ action: 'seekbackward' })
    h.seekforward!({ action: 'seekforward' })
    h.seekforward!({ action: 'seekforward', seekOffset: 15 })
    expect(now.seek).toHaveBeenNthCalledWith(1, 120)
    expect(now.seek).toHaveBeenNthCalledWith(2, 0)
    expect(now.seek).toHaveBeenNthCalledWith(3, 35)
    expect(now.seek).toHaveBeenNthCalledWith(4, 20)
  })

  it('gives a song previous and next, not ⟲ / ⟳ (iOS shows one pair or the other)', () => {
    const h = actionHandlers(playing({ kind: 'music', next: vi.fn() }))
    expect(h.seekbackward).toBeNull()
    expect(h.seekforward).toBeNull()
    expect(h.nexttrack).toBeTypeOf('function')
    expect(h.previoustrack).toBeTypeOf('function')
    expect(h.seekto).toBeTypeOf('function')
  })

  it('skips through the player’s own skip when it has one', () => {
    const skip = vi.fn()
    const now = playing({ position: 50, skip })
    const h = actionHandlers(now)
    h.seekbackward!({ action: 'seekbackward' })
    h.seekforward!({ action: 'seekforward' })
    expect(skip.mock.calls).toEqual([[-10], [30]])
    expect(now.seek).not.toHaveBeenCalled()
  })

  it('clamps the time bar, and leaves it out while the length is unknown', () => {
    expect(positionState(400, 300)).toEqual({ duration: 300, position: 300, playbackRate: 1 })
    expect(positionState(-2, 300)?.position).toBe(0)
    expect(positionState(10, 0)).toBeNull()
    expect(positionState(10, Infinity)).toBeNull()
  })

  it('claims the keys while playing and gives them all back when cleared (the setting off)', () => {
    const { session, raw, handlers } = fakeSession()
    applyMediaSession(session, playing({ next: () => {} }))
    expect(raw.playbackState).toBe('playing')
    expect(raw.position).toEqual({ duration: 300, position: 40, playbackRate: 1 })
    expect(handlers.get('play')).toBeTypeOf('function')
    expect(handlers.get('nexttrack')).toBeTypeOf('function')
    expect(handlers.get('previoustrack')).toBeTypeOf('function')
    applyMediaSession(session, null)
    expect(raw.playbackState).toBe('none')
    expect([...handlers.values()].every((h) => h === null)).toBe(true)
  })
})

describe('between two songs', () => {
  it('keeps the keys answered (doing nothing) until the next player, then gives them back if none came', () => {
    vi.useFakeTimers()
    const { session, handlers } = fakeSession()
    applyMediaSession(session, playing())
    leaveMediaSession(session)
    // No gap: the system's engine never acts by itself on a song left in memory.
    expect(typeof handlers.get('play')).toBe('function')
    expect(typeof handlers.get('nexttrack')).toBe('function')
    vi.advanceTimersByTime(10_000)
    expect(handlers.get('play')).toBeNull()
    vi.useRealTimers()
  })

  it('leaves the next player’s keys alone', () => {
    vi.useFakeTimers()
    const { session, handlers } = fakeSession()
    leaveMediaSession(session)
    const next = playing({ paused: true })
    applyMediaSession(session, next)
    vi.advanceTimersByTime(10_000)
    ;(handlers.get('play') as () => void)()
    expect(next.toggle).toHaveBeenCalledOnce()
    vi.useRealTimers()
  })
})

describe('telling remotes about a seek', () => {
  it('counts a jump away from where playback should be, not playing on', () => {
    const mark = { position: 40, at: 0, paused: false }
    // 10 s later, playing: about 50.
    expect(jumped(mark, 50.5, 10_000)).toBe(false)
    expect(jumped(mark, 600, 10_000)).toBe(true)
    expect(jumped(mark, 0, 10_000)).toBe(true)
    // Paused, it stays put.
    expect(jumped({ ...mark, paused: true }, 40, 10_000)).toBe(false)
    expect(jumped({ ...mark, paused: true }, 50, 10_000)).toBe(true)
  })
})
