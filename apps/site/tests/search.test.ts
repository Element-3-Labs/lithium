import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { features, readDocument } from '../src/lib/openapi'
import { buildIndex, type Entry, expand, highlights, type Index, score, search } from '../src/lib/search'

const htmlFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? htmlFiles(join(dir, f)) : f === 'index.html' ? [join(dir, f)] : []))

const e = (t: string, k: Entry['k'] = 'page', extra: Partial<Entry> = {}): Entry => ({ k, t, u: `/${t}/`, ...extra })

describe('search ranking', () => {
  it('puts an exact title first, then its start, then a word inside', () => {
    const entries = [e('Playback settings'), e('Fast playback'), e('Playback', 'api'), e('Play back later')]
    expect(search(entries, 'playback').flatMap((g) => g.entries.map((x) => x.t))).toEqual(['Playback', 'Playback settings', 'Fast playback', 'Play back later'])
  })

  it('needs every word, found in the title, context or extra words', () => {
    const op = e('All accounts', 'api', { c: '/users', m: 'GET', s: 'list_users' })
    expect(score(op, 'list users')).toBeGreaterThan(score(e('Users & invites'), 'list users'))
    expect(score(e('Users & invites'), 'list users')).toBe(0)
    expect(score(op, 'get users')).toBeGreaterThan(0)
  })

  it('forgives missing letters and accents, but not noise', () => {
    expect(score(e('Subsonic music apps'), 'subsnic')).toBeGreaterThan(0)
    expect(score(e('Café playlists'), 'cafe')).toBeGreaterThan(0)
    expect(score(e('Libraries the signed-in user can see'), 'users')).toBe(0)
    expect(score(e('Anything'), '   ')).toBe(0)
  })

  it('caps each kind and leads with the kind of the best match', () => {
    const many = Array.from({ length: 20 }, (_, i) => e(`Users ${i}`, 'api'))
    const groups = search([...many, e('Our users', 'doc')], 'users')
    expect(groups.map((g) => g.kind)).toEqual(['api', 'doc'])
    expect(groups[0]!.entries).toHaveLength(8)
  })

  it('marks the matched words in the title', () => {
    expect(highlights('Request a feature', 'feat req')).toEqual([[0, 3], [10, 14]])
    expect(highlights('Café', 'cafe')).toEqual([[0, 4]])
    expect(highlights('Music apps', 'zzz')).toEqual([])
  })
})

describe('search index', () => {
  it('holds every API feature and operation, at its anchor', () => {
    const api = features(readDocument())
    const entries = expand(buildIndex({ pages: [], docs: [], api, cards: [] }))
    for (const f of api) {
      expect(entries).toContainEqual(expect.objectContaining({ k: 'api', t: f.name, u: `/docs/api/${f.slug}/` }))
      for (const op of f.operations) expect(entries.find((x) => x.u === `/docs/api/${f.slug}/#${op.id}`), op.id).toMatchObject({ m: op.method, s: op.id })
    }
  })

  // The built index (pnpm test builds first) against the built pages.
  const index = JSON.parse(readFileSync('dist/search.json', 'utf8')) as Index
  const entries = expand(index.entries)

  it('links only to pages and anchors that exist', () => {
    const pages = new Map<string, string>()
    for (const entry of entries.filter((x) => x.u)) {
      const [path, anchor] = entry.u!.split('#')
      const file = join('dist', path!, 'index.html')
      expect(existsSync(file), entry.u).toBe(true)
      if (!pages.has(file)) pages.set(file, readFileSync(file, 'utf8'))
      if (anchor) expect(pages.get(file), entry.u).toContain(`id="${anchor}"`)
    }
  })

  it('holds every page of the site', () => {
    const urls = new Set(entries.map((x) => x.u?.split('#')[0]))
    // The open-a-shared-link page isn't one to search for.
    const skip = new Set(['/docs/api/reference/', '/open/'])
    for (const file of htmlFiles('dist')) {
      const url = file.replace(/^dist/, '').replace(/index\.html$/, '')
      if (!skip.has(url)) expect(urls.has(url), url).toBe(true)
    }
  })

  it('has an icon for every entry, and stays lean', () => {
    for (const entry of entries) if (entry.i) expect(index.icons[entry.i], entry.i).toBeTruthy()
    expect(readFileSync('dist/search.json').length).toBeLessThan(120_000)
  })

  it('finds what the e2e test types', () => {
    expect(search(entries, 'subsonic')[0]!.entries[0]!.u).toBe('/docs/music-apps/')
    expect(search(entries, 'list users')[0]!.entries[0]!.u).toBe('/docs/api/users/#list_users')
    expect(search(entries, 'request a feature')[0]!.entries[0]!.a).toBe('feature')
  })
})
