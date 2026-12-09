import { describe, expect, it } from 'vitest'
import { SHARE_TEXT, SHARE_URL, shareLinks } from '../src/share'

describe('shareLinks', () => {
  it('gives each network its share page for the address', () => {
    const links = Object.fromEntries(shareLinks(SHARE_URL, SHARE_TEXT).map((l) => [l.id, l.href]))
    expect(Object.keys(links)).toEqual(['x', 'facebook', 'linkedin', 'reddit', 'bluesky', 'whatsapp', 'telegram', 'email'])
    const u = encodeURIComponent(SHARE_URL)
    expect(links.x).toBe(`https://x.com/intent/post?text=${encodeURIComponent(SHARE_TEXT)}&url=${u}`)
    expect(links.facebook).toBe(`https://www.facebook.com/sharer/sharer.php?u=${u}`)
    expect(links.whatsapp).toBe(`https://wa.me/?text=${encodeURIComponent(`${SHARE_TEXT} ${SHARE_URL}`)}`)
    expect(links.email?.startsWith('mailto:?subject=Lithium&body=')).toBe(true)
  })

  it('encodes what would break the address', () => {
    const [x] = shareLinks('https://lithium.stream/docs/?a=1&b=2#top', 'Ça & ça 🍿')
    const params = new URL(x!.href).searchParams
    expect(params.get('url')).toBe('https://lithium.stream/docs/?a=1&b=2#top')
    expect(params.get('text')).toBe('Ça & ça 🍿')
  })
})
