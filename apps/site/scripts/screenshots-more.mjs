// Captures the server screens added to the site later (overview, network-share form) from a demo
// server, without retaking the others. Same setup as screenshots.mjs:
// 1. scripts/demo-media.sh <media-dir>
// 2. target/release/lithium-server --data-dir <scratch>/data --port 18900 --ui-dir apps/web/dist
// 3. BASE_URL=http://localhost:18900 MEDIA_DIR=<media-dir> TMDB_API_KEY=… node scripts/screenshots-more.mjs
// Writes JPEGs to src/assets/screenshots/. Review every capture: only credited works may appear.
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'

const base = process.env.BASE_URL ?? 'http://localhost:18900'
const media = process.env.MEDIA_DIR
const tmdb = process.env.TMDB_API_KEY
if (!media) throw new Error('MEDIA_DIR is required (TMDB_API_KEY too on a new demo server)')
const out = new URL('../src/assets/screenshots/', import.meta.url).pathname
mkdirSync(out, { recursive: true })
const user = { username: 'demo', display_name: 'Alex', password: 'a long demo password' }

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
const page = await context.newPage()
await context.addInitScript(() => addEventListener('DOMContentLoaded', () => { document.getElementById('splash')?.remove(); document.head.append(Object.assign(document.createElement('style'), { textContent: '[aria-label$=": open Jobs"] { display: none !important }' })) })) // no splash, no job pills in captures
const step = (t) => console.log(`• ${t}`)
const api = (path, method = 'GET', body) =>
  page.evaluate(async ([path, method, body]) => {
    const r = await fetch(path, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined })
    return { status: r.status, body: await r.json().catch(() => null) }
  }, [path, method, body])

step('set up the owner and sign in')
await page.goto(base + '/')
await api('/api/v1/setup', 'POST', user) // 409 once the demo server is set up
await page.goto(base + '/login')
if (await page.getByLabel('Username').waitFor({ timeout: 5000 }).then(() => true, () => false)) {
  await page.getByLabel('Username').fill(user.username)
  await page.getByLabel('Password').fill(user.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL((u) => !u.pathname.startsWith('/login'))
}
await page.goto(base + '/')

step('metadata key, server name and libraries')
if (tmdb) await api('/api/v1/settings/metadata', 'PUT', { tmdb_api_key: tmdb })
await api('/api/v1/settings/server', 'PUT', { name: 'Home' })
const existing = (await api('/api/v1/libraries')).body ?? []
for (const [name, kind] of [['Movies', 'movies'], ['Music', 'music']]) {
  if (!existing.some((l) => l.name === name)) await api('/api/v1/libraries', 'POST', { name, kind, folders: [`${media}/${name}`] })
}

step('wait for posters')
const libs = (await api('/api/v1/libraries')).body
for (let i = 0; i < 120; i++) {
  const items = await Promise.all(libs.map(async (l) => (await api(`/api/v1/libraries/${l.id}/items`)).body))
  const flat = items.flatMap((x) => x?.items ?? x ?? [])
  const pending = flat.filter((it) => !it.poster_url)
  if (flat.length && !pending.length) break
  if (i % 10 === 0) console.log(`  ${flat.length - pending.length}/${flat.length} with artwork`)
  await page.waitForTimeout(2000)
}

const serverKey = (await api('/api/v1/health')).body.public_key
const go = async (path) => {
  await page.goto(`${base}/server/${encodeURIComponent(serverKey)}${path}`)
  await page.waitForLoadState('networkidle')
  await page.waitForTimeout(800)
}

// No job chips in the captures: wait until matching, pictures and loudness are done (10 min at most).
for (let i = 0; i < 300 && ((await api('/api/v1/activity')).body?.jobs ?? []).length; i++) await page.waitForTimeout(2000)
// No warning banner in a capture that isn't about it: "Got it" on every server warning.
for (const w of (await api('/api/v1/server/warnings')).body ?? []) await api('/api/v1/server/warnings/ack', 'POST', { kind: w.kind, text: w.text })

step('server overview: totals and recently added (the gauges show the capturing machine, and Disks its paths)')
await go('')
const box = await page.evaluate(() => {
  const panel = (t) => [...document.querySelectorAll('h2, h3')].find((h) => h.textContent.trim() === t)?.closest('.rounded-xl')?.getBoundingClientRect()
  const [a, b] = [panel('Collection'), panel('Recently added')]
  return { x: a.left - 12, y: a.top + window.scrollY - 12, width: b.right - a.left + 24, height: b.bottom - a.top + 24 }
})
await page.screenshot({ path: `${out}overview.jpg`, type: 'jpeg', quality: 88, fullPage: true, clip: box })

step('the network-share form, filled in (never submitted)')
await go('/settings/shares')
await page.getByRole('button', { name: 'Add a network share' }).click()
await page.getByLabel('Address').fill('smb://nas.local/media')
await page.getByLabel('Username').fill('alex')
await page.getByLabel('Password').fill('a demo password')
await page.waitForTimeout(400)
await page.screenshot({ path: `${out}network-share.jpg`, type: 'jpeg', quality: 88 })

await browser.close()
step('done: review each capture')
