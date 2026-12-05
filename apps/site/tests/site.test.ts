import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { downloads, releaseLinks } from '../src/data/downloads'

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

describe('release links', () => {
  it('point at the release the site was built for, or nowhere', () => {
    expect(releaseLinks(undefined)).toBeNull()
    const links = releaseLinks('0.2.0')!
    const base = 'https://github.com/Element-3-Labs/lithium/releases'
    expect(links.macOS).toEqual({ href: `${base}/download/v0.2.0/Lithium_0.2.0_aarch64.dmg`, alt: { label: 'Intel Mac', href: `${base}/download/v0.2.0/Lithium_0.2.0_x64.dmg` } })
    expect(links.Windows!.href).toBe(`${base}/download/v0.2.0/Lithium_0.2.0_x64_en-US.msi`)
    expect(links.Linux!.alt!.href).toBe(`${base}/download/v0.2.0/Lithium_0.2.0_amd64.deb`)
    expect(links.Server!.href).toBe(`${base}/tag/v0.2.0`)
  })

  it('link only the files the release has', () => {
    const links = releaseLinks('0.2.0', ['Lithium_0.2.0_aarch64.dmg', 'Lithium_0.2.0_amd64.deb'])!
    expect(links.macOS!.alt).toBeUndefined()
    expect(links.Windows).toBeUndefined()
    expect(links.Linux!.href).toMatch(/Lithium_0\.2\.0_amd64\.deb$/)
    expect(links.Linux!.alt).toBeUndefined()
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

  it('states the real license and has the Downloads page', () => {
    const home = readFileSync('dist/index.html', 'utf8')
    expect(home).not.toMatch(/AGPL/)
    expect(home).toContain('FSL-1.1-ALv2')
    expect(exists('/features/downloads/')).toBe(true)
  })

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
