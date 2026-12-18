import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { KEY, urlsOf } from '../scripts/indexnow.mjs'

describe('indexnow', () => {
  it('reads the page URLs of a sitemap', () => {
    const xml = '<urlset><url><loc>https://lithium.stream/</loc></url><url><loc> https://lithium.stream/features/ </loc></url></urlset>'
    expect(urlsOf(xml)).toEqual(['https://lithium.stream/', 'https://lithium.stream/features/'])
  })

  it('publishes its key where IndexNow checks it', () => {
    expect(readFileSync(new URL(`../public/${KEY}.txt`, import.meta.url), 'utf8')).toBe(KEY)
  })
})
