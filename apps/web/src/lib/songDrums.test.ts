import { afterEach, expect, it, vi } from 'vitest'

let ready: ((element: HTMLAudioElement) => void) | undefined
vi.mock('@/lib/nextUp', () => ({ onReadySong: (see: typeof ready) => ((ready = see), () => (ready = undefined)) }))
const { readAhead, songDrums } = await import('./songDrums')
const song = (src: string, readyState = 1) => Object.assign(new EventTarget(), { src, currentSrc: '', duration: 60, readyState }) as unknown as HTMLAudioElement

afterEach(() => vi.unstubAllGlobals())

it('reads the song waiting to play once, ahead, and keeps the one playing', async () => {
  const fetched = vi.fn(async (_url: string) => new Response(new ArrayBuffer(8)))
  vi.stubGlobal('fetch', fetched)
  vi.stubGlobal('OfflineAudioContext', class { decodeAudioData = async () => ({ numberOfChannels: 1, getChannelData: () => new Float32Array(8000) }) })
  await songDrums(song('blob:now'))
  const end = readAhead()
  const next = song('blob:next', 0)
  ready!(next)
  expect(fetched).toHaveBeenCalledTimes(1)
  next.dispatchEvent(new Event('loadedmetadata'))
  expect(fetched).toHaveBeenCalledTimes(2)
  // Its turn: known already, and the one before still is.
  expect(await songDrums(song('blob:next'))).not.toBeNull()
  await songDrums(song('blob:now'))
  expect(fetched).toHaveBeenCalledTimes(2)
  // The oldest goes, and is read again when it comes back.
  for (const src of ['blob:a', 'blob:b', 'blob:c', 'blob:now']) await songDrums(song(src))
  expect(fetched).toHaveBeenCalledTimes(6)
  end()
  expect(ready).toBeUndefined()
})
