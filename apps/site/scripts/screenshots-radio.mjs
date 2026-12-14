// Captures the Radio library (its radios and Made for you) for the site's Radio page, from a demo
// server. Same setup as screenshots.mjs, music only (no TMDB key needed):
// 1. scripts/demo-media.sh <media-dir>
// 2. target/release/lithium-server --data-dir <scratch>/data --port 18900 --ui-dir apps/web/dist
// 3. BASE_URL=http://localhost:18900 MEDIA_DIR=<media-dir> node scripts/screenshots-radio.mjs
// No web stations: their names and logos belong to the stations. Writes src/assets/screenshots/radio.jpg.
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'

const base = process.env.BASE_URL ?? 'http://localhost:18900'
const media = process.env.MEDIA_DIR
if (!media) throw new Error('MEDIA_DIR is required')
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

step('server name, Music and Radio libraries')
await api('/api/v1/settings/server', 'PUT', { name: 'Home' })
const existing = (await api('/api/v1/libraries')).body ?? []
if (!existing.some((l) => l.name === 'Music')) await api('/api/v1/libraries', 'POST', { name: 'Music', kind: 'music', folders: [`${media}/Music`] })
if (!existing.some((l) => l.name === 'Radio')) {
  const r = await api('/api/v1/libraries', 'POST', { name: 'Radio', kind: 'radio', folders: [] })
  if (r.status >= 300) throw new Error(`Radio library: ${r.status} ${JSON.stringify(r.body)}`)
}
const libs = (await api('/api/v1/libraries')).body
const music = libs.find((l) => l.name === 'Music')
const radio = libs.find((l) => l.name === 'Radio')

step('wait for covers')
const children = async (id) => { const b = (await api(`/api/v1/items/${id}/children`)).body; return b?.items ?? b ?? [] }
const listOf = (b) => b?.items ?? b ?? []
let albums = []
for (let i = 0; i < 120; i++) {
  albums = []
  for (const artist of listOf((await api(`/api/v1/libraries/${music.id}/items`)).body)) albums.push(...await children(artist.id))
  if (albums.length >= 7 && albums.every((a) => a.poster_url)) break
  if (i % 10 === 0) console.log(`  ${albums.filter((a) => a.poster_url).length}/${albums.length} albums with covers`)
  await page.waitForTimeout(2000)
}

step('wait for matching with MusicBrainz')
for (let i = 0; i < 300; i++) {
  const jobs = (await api('/api/v1/activity')).body?.jobs ?? []
  if (!jobs.some((j) => /match/i.test(j.id + j.name))) break
  if (i % 15 === 0) console.log(`  ${jobs.map((j) => `${j.name}: ${j.left} left`).join(', ')}`)
  await page.waitForTimeout(2000)
}

step('a few weeks of listening, for Made for you')
const tracks = []
for (const album of albums) tracks.push(...await children(album.id))
const day = (d) => new Date(Date.now() - d * 86400000).toISOString().slice(0, 10) + 'T19:00:00Z'
for (const [i, t] of tracks.filter((t) => t.kind === 'track').entries()) {
  const length = t.length || 2
  for (let n = 0; n < 1 + (i % 4); n++) await api(`/api/v1/items/${t.id}/progress`, 'PUT', { position: 0, duration: length, played_at: day(2 + ((i + n * 5) % 40)), played_seconds: length })
}

// No job chips in the captures: wait until matching, pictures and loudness are done (10 min at most).
for (let i = 0; i < 300 && ((await api('/api/v1/activity')).body?.jobs ?? []).length; i++) await page.waitForTimeout(2000)
// No warning banner in a capture that isn't about it: "Got it" on every server warning.
for (const w of (await api('/api/v1/server/warnings')).body ?? []) await api('/api/v1/server/warnings/ack', 'POST', { kind: w.kind, text: w.text })

step('three radios')
// Made again on each run: a radio's cover is composed from its albums' covers when it is saved.
for (const old of listOf((await api(`/api/v1/libraries/${radio.id}/items`)).body)) await api(`/api/v1/mixes/${old.id}`, 'DELETE')
const mixes = [
  { name: 'Evening calm', rules: { year_to: 2009, discovery: 20 } },
  { name: 'The 2010s', rules: { year_from: 2010, year_to: 2019, discovery: 40 } },
  { name: 'New to you', rules: { discovery: 100 } },
]
for (const m of mixes) {
  const r = await api(`/api/v1/libraries/${radio.id}/mixes`, 'POST', m)
  if (r.status >= 300) throw new Error(`${m.name}: ${r.status} ${JSON.stringify(r.body)}`)
}

const go = async (path) => {
  await page.goto(base + path).catch(() => {})
  await page.waitForLoadState('networkidle')
  if (new URL(page.url()).pathname !== path.split('?')[0]) await page.goto(base + path)
}
await go('/')
await page.getByRole('link', { name: 'Radio', exact: true }).first().click()
await page.getByText('Made for you').waitFor()
await page.waitForLoadState('networkidle')
await page.mouse.move(1430, 890)
await page.waitForTimeout(800)
await page.screenshot({ path: `${out}radio.jpg`, type: 'jpeg', quality: 88 })
step('captured radio')
await browser.close()
