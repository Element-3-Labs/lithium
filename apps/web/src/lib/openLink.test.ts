import { describe, expect, it, vi } from 'vitest'

vi.mock('./servers', () => ({ servers: { get: () => [] }, inUse: (s: { user?: unknown }) => !!s.user }))
vi.mock('./connection', () => ({ shell: () => null }))
const { linkTarget } = await import('./openLink')

const page = '/title/s-abc-42'
const link = `https://lithium.stream/open#https://media.example.com${page}`

describe('linkTarget', () => {
  it('opens the page on a server this device is signed in to', () => {
    expect(linkTarget(link, [{ key: 'abc', url: 'https://media.example.com', name: 'Den', token: 't', user: { id: 1 } as never }])).toBe(page)
  })
  it('signs in to an unknown server first, then opens the page', () => {
    expect(linkTarget(link, [])).toBe(`/connect?address=${encodeURIComponent('https://media.example.com')}&next=${encodeURIComponent(page)}`)
  })
  it('ignores what isn’t a Lithium page link', () => {
    expect(linkTarget('https://lithium.stream/open#https://evil.example/login', [])).toBeNull()
  })
})
