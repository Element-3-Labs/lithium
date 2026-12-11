import { beforeEach, expect, it, vi } from 'vitest'

const DELETE = vi.fn().mockResolvedValue({})
vi.mock('../src/lib/servers', () => ({
  absolute: (url: string) => `http://server${url}`,
  api: () => ({ POST: async () => ({ data: { session_id: 'next', method: 'direct', url: '/playback/next/file' }, response: new Response(null) }), DELETE }),
}))
vi.mock('../src/lib/offline/player', () => ({ localSession: async () => null }))
vi.mock('../src/lib/capabilities', () => ({ browserCapabilities: () => ({}) }))

const { claimNextUp, clearNextUp, continueIn, peekNextUp, prepareNext } = await import('../src/lib/nextUp')
const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})

beforeEach(() => {
  clearNextUp()
  play.mockClear()
})

it('plays the ready next song on in the element that just ended, which its player then takes', async () => {
  await prepareNext('b', 'server', 2, 20)
  const ready = peekNextUp('b')!.element
  const ended = new Audio()
  ended.src = 'http://server/playback/this/file'

  expect(continueIn(ended, 'b')).toBe(true)
  expect(ended.src).toBe('http://server/playback/next/file')
  expect(play).toHaveBeenCalledTimes(1)
  expect(play.mock.contexts[0]).toBe(ended)
  // The prepared element went back to the pool, emptied; the song waits in `ended` for its player, its session kept.
  expect(ready.getAttribute('src')).toBeNull()
  expect(peekNextUp('b')).toMatchObject({ element: ended, session: { session_id: 'next' } })
  expect(DELETE).not.toHaveBeenCalled()
  claimNextUp('b')
  expect(peekNextUp('b')).toBeNull()
})

it('does nothing when the next song isn’t ready', async () => {
  const ended = new Audio()
  ended.src = 'http://server/playback/this/file'
  expect(continueIn(ended, 'b')).toBe(false)
  expect(ended.src).toBe('http://server/playback/this/file')
  expect(play).not.toHaveBeenCalled()
})

it('keeps a ready song’s session alive until it plays', async () => {
  vi.useFakeTimers()
  const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null))
  await prepareNext('c', 'server', 3, 30)
  await vi.advanceTimersByTimeAsync(30_000)
  expect(fetch).toHaveBeenCalledWith('http://server/playback/next/file', { method: 'HEAD' })
  claimNextUp('c')
  fetch.mockClear()
  await vi.advanceTimersByTimeAsync(60_000)
  expect(fetch).not.toHaveBeenCalled()
  vi.useRealTimers()
})
