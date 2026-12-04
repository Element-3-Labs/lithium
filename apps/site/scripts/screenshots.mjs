// Captures the app's screens for the site from a fresh demo server.
// 1. scripts/demo-media.sh <media-dir>
// 2. Start a release server on its own port with an empty data dir, e.g.
//    target/release/lithium-server --data-dir <scratch>/data --port 18900 --ui-dir apps/web/dist
// 3. BASE_URL=http://localhost:18900 MEDIA_DIR=<media-dir> TMDB_API_KEY=… node scripts/screenshots.mjs
// Writes PNGs to src/assets/screenshots/. Review every capture: only credited works may appear.
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'

const base = process.env.BASE_URL ?? 'http://localhost:18900'
const media = process.env.MEDIA_DIR
const tmdb = process.env.TMDB_API_KEY
if (!media || !tmdb) throw new Error('MEDIA_DIR and TMDB_API_KEY are required')
const out = new URL('../src/assets/screenshots/', import.meta.url).pathname
mkdirSync(out, { recursive: true })
const user = { username: 'demo', password: 'a long demo password' }

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
const page = await context.newPage()
const step = (t) => console.log(`• ${t}`)
const api = (path, method = 'GET', body) =>
  page.evaluate(async ([path, method, body]) => {
    const r = await fetch(path, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined })
    return { status: r.status, body: await r.json().catch(() => null) }
  }, [path, method, body])

step('set up the owner and sign in')
await page.goto(base + '/')
const setup = await api('/api/v1/setup', 'POST', user)
if (setup.status === 409) {
  await page.goto(base + '/login')
  await page.getByLabel('Username').fill(user.username)
  await page.getByLabel('Password').fill(user.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
}
await page.goto(base + '/')

step('metadata key and libraries')
await api('/api/v1/settings/metadata', 'PUT', { tmdb_api_key: tmdb })
const existing = (await api('/api/v1/libraries')).body ?? []
for (const [name, kind] of [['Movies', 'movies'], ['Music', 'music']]) {
  if (!existing.some((l) => l.name === name)) await api('/api/v1/libraries', 'POST', { name, kind, folders: [`${media}/${name}`] })
}

step('wait for posters')
const libs = (await api('/api/v1/libraries')).body
for (let i = 0; i < 120; i++) {
  const items = await Promise.all(libs.map(async (l) => (await api(`/api/v1/libraries/${l.id}/items`)).body))
  const flat = items.flatMap((x) => x?.items ?? x ?? [])
  const pending = flat.filter((it) => !it.poster && !it.artwork && !it.poster_url)
  if (flat.length && !pending.length) break
  if (i % 10 === 0) console.log(`  ${flat.length - pending.length}/${flat.length} with artwork`)
  await page.waitForTimeout(2000)
}

const shoot = async (name) => {
  await page.waitForLoadState('networkidle')
  await page.waitForTimeout(600) // artwork theme eases in over 200 ms
  await page.screenshot({ path: `${out}${name}.png` })
  step(`captured ${name}`)
}
const open = async (link) => {
  await page.getByRole('link', { name: link, exact: true }).first().click()
  await page.waitForLoadState('networkidle')
}

await page.goto(base + '/')
await shoot('home')

await open('Movies')
await page.getByRole('link', { name: /Sintel/ }).first().hover()
await shoot('library')

await page.getByRole('link', { name: /Sintel/ }).first().click()
await shoot('title')

await page.getByRole('button', { name: /^Play/ }).first().click()
await page.waitForTimeout(800)
await page.mouse.move(700, 500)
await shoot('player')
await page.keyboard.press('Escape')

await page.goto(base + '/')
await open('Music')
await page.getByRole('link', { name: /Out of It/ }).first().click()
await shoot('music')

await page.goto(base + '/?tv=1')
await page.keyboard.press('ArrowDown')
await shoot('tv')
await page.goto(base + '/?tv=0')

await page.goto(base + '/settings')
await shoot('settings')

await browser.close()
