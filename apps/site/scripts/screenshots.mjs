// Captures the app's screens for the site from a fresh demo server.
// 1. scripts/demo-media.sh <media-dir>
// 2. Start a release server on its own port with an empty data dir, e.g.
//    target/release/lithium-server --data-dir <scratch>/data --port 18900 --ui-dir apps/web/dist
// 3. BASE_URL=http://localhost:18900 MEDIA_DIR=<media-dir> TMDB_API_KEY=… node scripts/screenshots.mjs
// Writes JPEGs to src/assets/screenshots/ (or OUT_DIR). Review every capture: only credited works may appear.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

const base = process.env.BASE_URL ?? 'http://localhost:18900'
const media = process.env.MEDIA_DIR
const tmdb = process.env.TMDB_API_KEY
if (!media) throw new Error('MEDIA_DIR is required (TMDB_API_KEY too on a new demo server)')
// OUT_DIR: somewhere else, e.g. a release's captures to review (scripts/release-clip.mjs, lithium-production.yml).
const out = process.env.OUT_DIR ? `${process.env.OUT_DIR.replace(/\/$/, '')}/` : new URL('../src/assets/screenshots/', import.meta.url).pathname
mkdirSync(out, { recursive: true })
const user = { username: 'demo', display_name: 'Alex', password: 'a long demo password' }

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
const page = await context.newPage()
// The demo media has no upcoming releases: an empty "Coming this week" would open Home.
await context.addInitScript(() => localStorage.setItem('lithium-home', JSON.stringify({ ...JSON.parse(localStorage.getItem('lithium-home') ?? '{}'), coming: false })))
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

// The player needs a real picture: turn Sintel's file into a still of its backdrop (CC BY, Blender Foundation).
step('give Sintel a real picture for the player')
const movies = (await api(`/api/v1/libraries/${libs.find((l) => l.name === 'Movies').id}/items`)).body
const sintel = (movies.items ?? movies).find((m) => m.title === 'Sintel')
const backdrop = await page.request.get(base + sintel.backdrop_url)
const sintelFile = `${media}/Movies/Sintel (2010)/Sintel (2010).mkv`
// Only once: the demo file is tiny until it has been replaced.
if (statSync(sintelFile).size < 1_000_000) {
const still = join(mkdtempSync(join(tmpdir(), 'lithium-shots-')), 'sintel.jpg')
writeFileSync(still, await backdrop.body())
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-loop', '1', '-i', still, '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo',
  '-t', '888', '-vf', 'scale=1920:-2,format=yuv420p', '-r', '1', '-c:v', 'libx264', '-tune', 'stillimage', '-c:a', 'aac', '-shortest',
  sintelFile])
}
const moviesId = libs.find((l) => l.name === 'Movies').id
await api(`/api/v1/libraries/${moviesId}/scan`, 'POST')
for (let i = 0; i < 60; i++) {
  const list = (await api(`/api/v1/libraries/${moviesId}/items`)).body
  if (((list.items ?? list).find((m) => m.title === 'Sintel')?.length ?? 0) > 100) break
  await page.waitForTimeout(1000)
}

// Earlier runs leave resume points; start every capture from a clean state.
for (const m of movies.items ?? movies) await api(`/api/v1/items/${m.id}/progress`, 'PUT', { position: 0, duration: m.length ?? 1 })

step('a month of film nights, for Top watched')
// Past plays sent the way offline ones are (played_at, played_seconds), most played first. Position 0:
// no resume point, so no Continue watching row and no progress bars.
const favourites = ['Sprite Fright', 'Agent 327: Operation Barbershop', 'Cosmos Laundromat', 'Nosferatu', 'Tears of Steel', 'The Cabinet of Dr. Caligari',
  'Sintel', 'Elephants Dream', 'Charge', 'Spring', 'Wing It!', 'Caminandes: Llamigos', 'Battleship Potemkin', 'The Great Train Robbery', 'A Trip to the Moon']
const night = (d) => new Date(Date.now() - d * 86400000).toISOString().slice(0, 10) + 'T20:00:00Z'
for (const [i, title] of favourites.entries()) {
  const m = (movies.items ?? movies).find((x) => x.title === title)
  if (!m) { console.log(`  not in the library: ${title}`); continue }
  const length = m.length || 1
  for (let n = 0; n < favourites.length - i; n++) {
    await api(`/api/v1/items/${m.id}/progress`, 'PUT', { position: 0, duration: length, played_at: night(1 + ((i * 3 + n * 2) % 28)), played_seconds: length })
  }
}

// No job chips in the captures: wait until matching, pictures and loudness are done (10 min at most).
for (let i = 0; i < 300 && ((await api('/api/v1/activity')).body?.jobs ?? []).length; i++) await page.waitForTimeout(2000)
// No warning banner in a capture that isn't about it: "Got it" on every server warning.
for (const w of (await api('/api/v1/server/warnings')).body ?? []) await api('/api/v1/server/warnings/ack', 'POST', { kind: w.kind, text: w.text })

const shoot = async (name, clip) => {
  await page.waitForLoadState('networkidle')
  await page.waitForTimeout(600) // artwork theme eases in over 200 ms
  await page.screenshot({ path: `${out}${name}.jpg`, type: 'jpeg', quality: 88, clip })
  step(`captured ${name}`)
}
// The app reopens the last page on load, which can interrupt a navigation: retry once settled.
const go = async (path) => {
  await page.goto(base + path).catch(() => {})
  await page.waitForLoadState('networkidle')
  if (new URL(page.url()).pathname !== path.split('?')[0]) await page.goto(base + path)
}
const open = async (link) => {
  await page.getByRole('link', { name: link, exact: true }).first().click()
  await page.waitForLoadState('networkidle')
}

await go('/')
await page.getByRole('button', { name: 'Hide setup checklist' }).click().catch(() => {})
await shoot('home')

await open('Movies')
await page.evaluate(() => scrollTo(0, 0))
await shoot('library')

await page.getByRole('link', { name: /Sintel/ }).first().click()
await shoot('title')

await page.getByRole('button', { name: /^(Play|Resume from .*)$/ }).first().click()
await page.locator('video').waitFor()
await page.evaluate(() => { const v = document.querySelector('video'); v.currentTime = 312; v.pause() })
await page.waitForTimeout(1500)
await page.mouse.move(700, 500)
await shoot('player')
await page.keyboard.press('Escape')

await go('/')
await open('Music')
await page.getByRole('link', { name: /Josh Woodward/ }).first().click()
await page.getByRole('link', { name: /The Simple Life/ }).first().click()
await shoot('music', { x: 0, y: 0, width: 1440, height: 430 }) // the album's header

await go('/?tv=1')
await open('Home') // the app reopens on the last page
await page.keyboard.press('ArrowDown')
await page.keyboard.press('ArrowRight')
await shoot('tv')
await go('/?tv=0')

await go('/settings')
await shoot('settings')

step('people at home, for "Who\'s watching?"')
// The family's profiles belong to the account; fixed uids, so a rerun updates them.
for (const [uid, display_name, extra] of [['demo-sam', 'Sam', { pin: '2468' }], ['demo-mia', 'Mia', { max_age: 10 }], ['demo-leo', 'Leo', { max_age: 12 }]]) {
  await api(`/api/v1/me/profiles/${uid}`, 'PUT', { display_name, library_ids: libs.map((l) => l.id), ...extra })
}
await go('/profiles')
await shoot('household', { x: 320, y: 140, width: 800, height: 450 })

step('a wanted list of Blender shorts (no search, nothing is downloaded)')
const moviesLib = libs.find((l) => l.name === 'Movies').id
// Title and year must both match: a title alone can find someone else's film.
for (const [q, year] of [['Coffee Run', 2020], ['Glass Half', 2015], ['Caminandes: Llama Drama', 2013], ['Caminandes: Gran Dillama', 2013]]) {
  const found = (await api(`/api/v1/discover/search?kind=movie&q=${encodeURIComponent(q)}`)).body ?? []
  const hit = (found.items ?? found).find((f) => f.title === q && f.year === year)
  if (hit) await api('/api/v1/wanted', 'POST', { library_id: moviesLib, kind: 'movie', provider_id: String(hit.provider_id ?? hit.id ?? hit.tmdb_id), search: false })
  else console.log(`  not found: ${q}`)
}
const serverKey = (await api('/api/v1/health')).body.public_key
await page.goto(`${base}/server/${encodeURIComponent(serverKey)}/wanted`)
await page.waitForLoadState('networkidle')
console.log('  wanted page:', page.url())
await shoot('wanted')

// A single element, e.g. a settings card or a dialog.
const shootEl = async (name, locator) => {
  await page.waitForTimeout(600)
  await locator.screenshot({ path: `${out}${name}.jpg`, type: 'jpeg', quality: 88 })
  step(`captured ${name}`)
}

step('equalizer, switched on')
await go('/settings/playback')
const eqCard = page.getByRole('region', { name: /^Equalizer/ })
await eqCard.getByRole('button', { name: /^Equalizer/ }).click()
const eqSwitch = eqCard.getByRole('switch', { name: 'Equalizer' })
if ((await eqSwitch.getAttribute('aria-checked')) !== 'true') await eqSwitch.click()
await eqCard.getByRole('combobox', { name: 'Preset for all music' }).click()
await page.getByRole('option', { name: 'Jazz', exact: true }).click()
await shootEl('equalizer', eqCard)

step('the play queue')
await go('/')
await open('Music')
await page.getByRole('link', { name: /Josh Woodward/ }).first().click()
await page.getByRole('link', { name: /The Simple Life/ }).first().click()
await page.getByRole('button', { name: 'Play', exact: true }).first().click()
await page.getByRole('button', { name: 'Queue (Q)' }).click()
await shoot('queue')
await page.keyboard.press('Escape')

step('a smart playlist')
await go('/playlists')
await page.getByRole('button', { name: /New playlist/ }).first().click()
await page.getByLabel('Playlist name').fill('Recently added')
await page.getByRole('button', { name: /Smart: fills itself/ }).click()
await page.getByRole('list', { name: 'First titles' }).waitFor()
await shoot('playlist')
await page.keyboard.press('Escape')

step('Fix match')
await go('/')
await open('Movies')
await page.getByRole('link', { name: /Sintel/ }).first().click()
await page.getByRole('button', { name: 'More actions' }).click()
await page.getByRole('menuitem', { name: /Fix match/ }).click()
await page.getByRole('dialog').waitFor()
await shoot('fix-match')
await page.keyboard.press('Escape')

step('player settings')
await page.getByRole('button', { name: /^(Play|Resume from .*)$/ }).first().click()
await page.locator('video').waitFor()
await page.evaluate(() => { const v = document.querySelector('video'); v.currentTime = 200; v.pause() })
await page.waitForTimeout(1500)
await page.mouse.move(700, 500)
await page.getByRole('button', { name: 'Settings', exact: true }).click()
await shoot('subtitles')
await page.keyboard.press('Escape')

step('the command palette')
await go('/')
await page.getByRole('button', { name: 'Search or jump to' }).click()
await page.keyboard.type('play sin', { delay: 60 })
await page.getByRole('option').first().waitFor()
await page.waitForTimeout(800)
await shoot('palette', { x: 280, y: 60, width: 880, height: 440 })
await page.keyboard.press('Escape')

// No TV library: no series free to show everywhere matched (TVmaze gave Caminandes to another show), so the TV page uses diagrams.
await browser.close()
