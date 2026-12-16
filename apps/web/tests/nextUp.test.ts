import { beforeEach, expect, it, vi } from 'vitest'

const sent: unknown[] = []
const DELETE = vi.fn().mockResolvedValue({})
vi.mock('../src/lib/servers', () => ({
  absolute: (url: string) => `http://server${url}`,
  api: () => ({ POST: async (_path: string, options: { body: { equalizer: unknown } }) => (sent.push(options.body.equalizer), { data: { session_id: 'next', method: 'direct', url: '/playback/next/file' }, response: new Response(null) }), DELETE }),
}))
vi.mock('../src/lib/offline/player', () => ({ localSession: async () => null }))
vi.mock('../src/lib/capabilities', () => ({ appleMobile: false, browserCapabilities: () => ({}) }))

const { claimNextUp, clearNextUp, continueIn, fromStart, peekNextUp, prepareNext, unstick } = await import('../src/lib/nextUp')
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

it('makes a ready song again when the equalizer changed, and not otherwise', async () => {
  const curve = { bands: [6, 0, 0, 0, 0, 0, 0, 0, 0, 0], preamp: -6 }
  sent.length = 0
  await prepareNext('e', 'server', 5, 50)
  await prepareNext('e', 'server', 5, 50, 0, curve)
  await prepareNext('e', 'server', 5, 50, 0, { ...curve })
  expect(sent).toEqual([null, curve])
  expect(peekNextUp('e')?.curve).toEqual(curve)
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

it('starts a swapped-in song again once when it sits silent at its start, and leaves one that plays', () => {
  vi.useFakeTimers()
  const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
  const media = (time: number) => {
    const element = new Audio('http://server/playback/next/file')
    Object.defineProperty(element, 'paused', { value: false })
    Object.defineProperty(element, 'currentTime', { value: time })
    return element
  }
  const stuck = media(0)
  const moving = media(1.4)
  unstick(stuck, stuck.src)
  unstick(moving, moving.src)
  vi.advanceTimersByTime(2500)
  expect(pause.mock.contexts).toEqual([stuck])
  expect(play.mock.contexts).toEqual([stuck])
  pause.mockRestore()
  vi.useRealTimers()
})

it('brings a converted song Safari joined further on back to its start, once, and leaves one that starts at 0', () => {
  const joined = (time: number) => {
    const element = new Audio('http://server/playback/next/index.m3u8')
    let at = time
    Object.defineProperty(element, 'currentTime', { get: () => at, set: (to: number) => void (at = to) })
    fromStart(element)
    element.dispatchEvent(new Event('loadedmetadata'))
    return element
  }
  expect(joined(9.4).currentTime).toBe(0)
  expect(joined(0.2).currentTime).toBe(0.2)
})
