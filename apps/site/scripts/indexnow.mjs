// Tells the search engines that take IndexNow (Bing, Yandex, Seznam, Naver…) that the site's pages
// changed, after a deploy: every URL of the built sitemap, in one request. Google doesn't take
// IndexNow; it reads the sitemap registered in Search Console. See docs/RELEASING.md.
// Usage: node scripts/indexnow.mjs [dist-dir]   (after the deploy, so the key file is live)
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export const HOST = 'lithium.stream'
// Not a secret: IndexNow checks it by reading https://lithium.stream/<key>.txt (public/).
export const KEY = '5539fcd4df72949b94a0de058456b455'

/** The page URLs of a sitemap file (not a sitemap index). */
export const urlsOf = (xml) => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim())

if (import.meta.url === `file://${process.argv[1]}`) {
  const dist = process.argv[2] ?? 'dist'
  const urls = readdirSync(dist)
    .filter((f) => /^sitemap-\d+\.xml$/.test(f))
    .flatMap((f) => urlsOf(readFileSync(join(dist, f), 'utf8')))
  if (!urls.length) throw new Error(`no sitemap pages in ${dist}`)
  const r = await fetch('https://api.indexnow.org/indexnow', {
    method: 'POST',
    headers: { 'content-type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ host: HOST, key: KEY, keyLocation: `https://${HOST}/${KEY}.txt`, urlList: urls }),
  })
  // 200: taken; 202: taken, the key still being checked.
  console.log(`IndexNow: ${urls.length} pages sent, answer ${r.status} ${await r.text()}`)
  if (r.status !== 200 && r.status !== 202) process.exit(1)
}
