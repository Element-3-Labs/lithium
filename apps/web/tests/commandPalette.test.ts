import { afterEach, describe, expect, it, vi } from 'vitest'
import { actions, filterItems, fuzzyScore, libraryViews, type PaletteContext, parseVerb, places, reportedRows, recentTitles, rememberTitle, withRecent } from '../src/lib/commandPalette'

const user = (role: 'owner' | 'admin' | 'user', requests = 'allowed') => ({ role, requests }) as never
const context = (role: 'owner' | 'user', requests = 'allowed'): PaletteContext => ({
  servers: [{ key: 'den', name: 'Den', url: '', token: null, user: user(role, requests) }],
  libraries: [{ server: 'den', id: 1, name: 'Movies', kind: 'movies' }],
  playlists: { den: [{ id: 4, name: 'Road trip' }] },
  advanced: false,
  canSwitch: false,
  music: null,
})

describe('fuzzy matching', () => {
  it('finds letters in order, word starts first, ignoring case and accents', () => {
    expect(fuzzyScore('mov', 'Movies')).not.toBeNull()
    expect(fuzzyScore('xyz', 'Movies')).toBeNull()
    expect(fuzzyScore('dl set', 'Download settings')).not.toBeNull()
    expect(fuzzyScore('amelie', 'Amélie')).not.toBeNull()
    // Word starts and letters in a row, not letters scattered through the text.
    expect(fuzzyScore('se', 'Settings')!).toBeGreaterThan(fuzzyScore('se', 'Search settings')! - 1)
    expect(fuzzyScore('se', 'Base')).toBeNull()
    expect(fuzzyScore('test', 'Turn advanced settings on')).toBeNull()
    expect(fuzzyScore('libr', 'Libraries')).not.toBeNull()
  })

  it('keeps the best few matches', () => {
    const items = ['Settings', 'Server', 'Search', 'Subtitles'].map((label) => ({ id: label, group: 'Go to' as const, label }))
    expect(filterItems('se', items, 2).map((i) => i.label)).toEqual(['Settings', 'Server'])
  })
})

describe('places and actions', () => {
  it('shows administration only to admins', () => {
    const owner = places(context('owner')).map((i) => i.label)
    expect(owner).toEqual(expect.arrayContaining(['Home', 'Movies', 'Road trip', 'Download settings', 'Users']))
    expect(actions(context('owner')).map((i) => i.label)).toContain('Scan all libraries')
    const person = places(context('user')).map((i) => i.label)
    expect(person).not.toContain('Users')
    expect(actions(context('user')).map((i) => i.label)).not.toContain('Scan all libraries')
  })

  it('offers Requests only to people who may ask, and music only when queued', () => {
    expect(places(context('user', 'none')).map((i) => i.label)).not.toContain('Requests')
    expect(places(context('user')).map((i) => i.label)).toContain('Requests')
    expect(actions(context('user')).map((i) => i.label)).not.toContain('Play music')
    expect(actions({ ...context('user'), music: { paused: true } }).map((i) => i.label)).toContain('Play music')
  })
})

describe('rows other apps and agents may run', () => {
  it('are the places, views and actions, without those that need someone at the screen', () => {
    const ids = reportedRows({ ...context('owner'), music: { paused: false } }).map((r) => r.id)
    expect(ids).toEqual(expect.arrayContaining(['go:/', 'go:/settings', 'go:/libraries/den/1', 'view:den:1:unwatched', 'do:toggle-music', 'do:scan-all']))
    for (const local of ['do:sign-out', 'do:feedback-feature', 'do:feedback-issue', 'do:remote']) expect(ids).not.toContain(local)
  })

  it('leave administration to admins', () => {
    expect(reportedRows(context('user')).map((r) => r.id)).not.toContain('do:scan-all')
  })
})

describe('recent titles', () => {
  afterEach(() => {
    localStorage.clear()
    vi.restoreAllMocks()
  })

  it('keeps the last five, newest first, each once', () => {
    let list = withRecent([], { ref: 'a', title: 'A', server: 'den' })
    for (const ref of ['b', 'c', 'd', 'e', 'f']) list = withRecent(list, { ref, title: ref, server: 'den' })
    list = withRecent(list, { ref: 'd', title: 'D again', server: 'den' })
    expect(list.map((t) => t.ref)).toEqual(['d', 'f', 'e', 'c', 'b'])
  })

  it('survives storage that fails or holds something else', () => {
    localStorage.setItem('lithium-recent-titles', '{not json')
    expect(recentTitles()).toEqual([])
    rememberTitle({ ref: 'heat', title: 'Heat', server: 'den' })
    expect(recentTitles().map((t) => t.ref)).toEqual(['heat'])
    // Restored by hand: restoreAllMocks doesn't reach happy-dom's localStorage.
    const denied = vi.spyOn(localStorage, 'getItem').mockImplementation(() => {
      throw new Error('denied')
    })
    expect(recentTitles()).toEqual([])
    denied.mockRestore()
  })
})

describe('verbs', () => {
  it('reads a leading verb and the title after it, the longest verb first', () => {
    expect(parseVerb('play muse')).toEqual({ verb: 'play', rest: 'muse' })
    expect(parseVerb('Play next Origin of Symmetry')).toEqual({ verb: 'play next', rest: 'Origin of Symmetry' })
    expect(parseVerb('shuffle  origin')).toEqual({ verb: 'shuffle', rest: 'origin' })
    expect(parseVerb('playlist')).toBeNull()
    expect(parseVerb('play ')).toBeNull()
    expect(parseVerb('muse')).toBeNull()
  })
})

describe('library views and switching', () => {
  it('offers unwatched (not for music), recently added and by rating, as library addresses', () => {
    const views = libraryViews({
      servers: [{ key: 'den', name: 'Den', url: '', token: null, user: null }],
      libraries: [
        { server: 'den', id: 1, name: 'Movies', kind: 'movies' },
        { server: 'den', id: 2, name: 'Music', kind: 'music' },
      ],
    })
    expect(views.map((v) => v.label)).toEqual(['Unwatched Movies', 'Recently added Movies', 'Movies by rating', 'Recently added Music', 'Music by rating'])
    expect(views[0]!.to).toBe('/libraries/den/1?unwatched=1')
    expect(views[1]!.to).toBe('/libraries/den/1?sort=added')
  })

  it('offers switching servers only when there are several', () => {
    const one = context('user')
    expect(actions(one).some((a) => a.action === 'switch-server')).toBe(false)
    const two = { ...one, servers: [...one.servers, { key: 'mum', name: 'Mum', url: 'http://mum', token: 't', user: one.servers[0]!.user }] }
    expect(actions(two).filter((a) => a.action === 'switch-server').map((a) => a.label)).toEqual(['Switch to Den', 'Switch to Mum'])
  })
})

describe('recent titles keep their item', () => {
  afterEach(() => localStorage.clear())

  it('remembers the id and kind, for → on a recent row; older entries still read', () => {
    rememberTitle({ ref: 's-den-3', title: 'Origin of Symmetry', server: 'den', id: 3, kind: 'album' })
    expect(recentTitles()[0]).toMatchObject({ id: 3, kind: 'album' })
    localStorage.setItem('lithium-recent-titles', JSON.stringify([{ ref: 'old', title: 'Old', server: 'den' }]))
    expect(recentTitles()[0]?.id).toBeUndefined()
  })
})
