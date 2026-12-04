import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { downloads } from '../src/data/downloads'

const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : [join(dir, f)]))

describe('content', () => {
  it('names no tracker, indexer or debrid service', () => {
    // Content-neutral core (AGENTS.md): the site describes tools, never content sources.
    const banned = /\b(the ?pirate ?bay|1337x|rarbg|yts|eztv|nyaa|torrentgalaxy|rutracker|jackett|prowlarr|real-?debrid|alldebrid|premiumize|torbox|usenet)\b/i
    for (const file of [...files('src/content'), ...files('src/pages'), ...files('src/data')]) {
      expect(readFileSync(file, 'utf8'), file).not.toMatch(banned)
    }
  })

  it('shows no working download button without a store link', () => {
    const html = readFileSync('dist/download/index.html', 'utf8')
    for (const d of downloads) expect(html).toContain(d.name.replace(/&/g, '&amp;'))
    expect(html.match(/data-placeholder/g)?.length).toBe(downloads.filter((d) => !d.href).length)
    expect(html).not.toMatch(/href="(#|)"/)
  })
})

describe('built site', () => {
  const pages = files('dist').filter((f) => f.endsWith('.html'))
  const exists = (path: string) => {
    const clean = path.split(/[?#]/)[0]!
    return [join('dist', clean), join('dist', clean, 'index.html')].some((p) => {
      try { return statSync(p).isFile() } catch { return false }
    })
  }

  it('has every internal link resolve', () => {
    for (const page of pages) {
      for (const [, href] of readFileSync(page, 'utf8').matchAll(/href="(\/[^"]*)"/g)) {
        expect(exists(href!), `${page} → ${href}`).toBe(true)
      }
    }
  })

  it('links the legal pages from every footer', () => {
    for (const page of pages) {
      const html = readFileSync(page, 'utf8')
      for (const path of ['/privacy/', '/terms/', '/cookies/', '/legal/', '/credits/']) expect(html, page).toContain(`href="${path}"`)
    }
  })
})
