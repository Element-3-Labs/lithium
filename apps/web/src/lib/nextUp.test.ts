import { afterEach, describe, expect, it, vi } from 'vitest'
import { heldWhole, wholeConverted } from './nextUp'

const files: Record<string, string> = {
  'http://s/p/1/index.m3u8': '#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXT-X-MAP:URI="init.mp4"\n#EXTINF:4,\nseg0.m4s\n#EXTINF:4,\nseg1.m4s\n#EXT-X-ENDLIST\n',
  'http://s/p/2/master.m3u8': '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nv/index.m3u8\n',
  'http://s/p/2/v/index.m3u8': '#EXTM3U\n#EXT-X-MAP:URI="init.mp4"\n#EXTINF:4,\nseg0.m4s\n#EXT-X-ENDLIST\n',
  'http://s/p/3/index.m3u8': '#EXTM3U\n#EXT-X-MAP:URI="init.mp4"\n#EXTINF:4,\nseg0.m4s\n',
}
const fetched: string[] = []

describe('wholeConverted', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    fetched.length = 0
  })
  it('joins a song’s init part and fragments, in order, from its media playlist', async () => {
    stub()
    const url = await wholeConverted('http://s/p/1/index.m3u8')
    expect(url).toMatch(/^blob:/)
    expect(heldWhole(url!)).toBe(true)
    expect(fetched.slice(1)).toEqual(['http://s/p/1/init.mp4', 'http://s/p/1/seg0.m4s', 'http://s/p/1/seg1.m4s'])
  })

  it('follows a master playlist to its variant', async () => {
    stub()
    expect(await wholeConverted('http://s/p/2/master.m3u8')).toMatch(/^blob:/)
    expect(fetched).toContain('http://s/p/2/v/seg0.m4s')
  })

  it('resolves a relative session URL against the page', async () => {
    stub()
    vi.stubGlobal('location', { href: 'http://s/title/1' })
    expect(await wholeConverted('/p/1/index.m3u8')).toMatch(/^blob:/)
    expect(fetched).toContain('http://s/p/1/seg1.m4s')
  })

  it('gives up on a playlist still growing', async () => {
    stub()
    expect(await wholeConverted('http://s/p/3/index.m3u8')).toBeNull()
  })
})

function stub() {
  vi.stubGlobal('fetch', async (url: string) => {
    fetched.push(url)
    if (url in files) return new Response(files[url])
    if (/\.(mp4|m4s)$/.test(url)) return new Response(new Uint8Array([1, 2, 3]))
    return new Response('', { status: 404 })
  })
}
