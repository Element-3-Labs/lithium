import { describe, expect, it } from 'vitest'
import { arrange, DEFAULT_SIDEBAR, moved } from '../src/lib/sidebar'

const entries = ['home', 'lib:a:1', 'lib:a:2', 'lib:b:9', 'playlists'].map((id) => ({ id }))
const ids = (list: { id: string }[]) => list.map((e) => e.id)

describe('the sidebar', () => {
  it('is the default order until arranged', () => {
    expect(ids(arrange(entries, DEFAULT_SIDEBAR).shown)).toEqual(ids(entries))
  })
  it('follows the person’s order, hides what they hid, and adds new libraries at the end', () => {
    const prefs = { order: ['lib:b:9', 'home', 'gone:1', 'playlists'], hidden: ['lib:a:2'], playlists_open: true }
    const { all, shown } = arrange(entries, prefs)
    expect(ids(all)).toEqual(['lib:b:9', 'home', 'playlists', 'lib:a:1', 'lib:a:2'])
    expect(ids(shown)).toEqual(['lib:b:9', 'home', 'playlists', 'lib:a:1'])
  })
  it('moves an entry up or down, within the ends', () => {
    expect(moved(['a', 'b', 'c'], 'c', -1)).toEqual(['a', 'c', 'b'])
    expect(moved(['a', 'b', 'c'], 'a', -1)).toEqual(['a', 'b', 'c'])
    expect(moved(['a', 'b', 'c'], 'a', 5)).toEqual(['b', 'c', 'a'])
  })
})
