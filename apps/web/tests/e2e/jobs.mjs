// Server → Jobs: a metadata refresh shows as a running job with what's left, pauses, resumes,
// and once cancelled is listed in the last 24 hours. While a film plays, Playing now names it and
// the file-reading job says it waits for it; once playback ends, the section goes.
// Usage: BASE_URL=http://localhost:18802 BROWSERS=chrome OUT_DIR=… DB=…/lithium.db node tests/e2e/jobs.mjs
// The server has an `alex` / "a long password" owner account, a TV shows library (matched without a
// key) and the film Night Sky; DB is its database (read and changed with the sqlite3 CLI).
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { chromium, webkit } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
const browsers = (process.env.BROWSERS ?? 'chrome').split(',')
const db = process.env.DB
const sql = (query) => execFileSync('sqlite3', [db, query], { encoding: 'utf8' }).trim()
mkdirSync(out, { recursive: true })

async function run(name) {
  const step = (text) => console.log(`• [${name}] ${text}`)
  const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)
  const key = (await (await fetch(`${base}/api/v1/health`)).json()).public_key
  const login = await fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'alex', password: 'a long password' }) })
  const { token } = await login.json()
  const api = (path, init = {}) => fetch(`${base}/api/v1${path}`, { ...init, headers: { authorization: `Bearer ${token}`, ...(init.headers ?? {}) } })

  /** A full refresh of a library, its matching job paused at once (the test library is small). */
  async function queuePaused() {
    const libraries = await (await api('/libraries')).json()
    const library = libraries.find((l) => l.kind === 'shows') ?? libraries[0]
    const refresh = await api(`/libraries/${library.id}/metadata/refresh?mode=replace`, { method: 'POST' })
    if (!refresh.ok) throw new Error(`refresh: ${refresh.status}`)
    for (let i = 0; i < 100; i++) {
      if ((await api('/activity/matching/pause', { method: 'POST' })).ok) return
      await new Promise((r) => setTimeout(r, 50))
    }
    throw new Error('matching never showed as a job')
  }

  step('a full refresh shows as "Matching titles", here paused, with what is left')
  await queuePaused()
  await page.goto(`${base}/server/${encodeURIComponent(key)}/jobs`)
  const job = page.getByRole('article', { name: 'Matching titles' })
  await job.getByText(/^Paused · \d+ items? left/).waitFor()
  await page.screenshot({ path: `${out}/jobs-${name}.png` })

  step('cancelled, it is listed in the last 24 hours')
  await job.getByRole('button', { name: 'Cancel' }).click()
  const recent = page.getByRole('region', { name: 'Last 24 hours' })
  await recent.getByText(/Cancelled after/).first().waitFor({ timeout: 30_000 })

  step('resumed, it goes on')
  await queuePaused()
  await job.getByRole('button', { name: 'Resume' }).click()
  await job.getByText(/^Paused/).waitFor({ state: 'detached', timeout: 30_000 })

  step('a film playing holds file reading back: Playing now names it, and the waiting job says so')
  const [fileId, itemId, libraryId] = sql("SELECT f.id, i.id, f.library_id FROM media_files f JOIN items i ON i.id = f.item_id WHERE i.title = 'Night Sky'").split('|').map(Number)
  const capabilities = { containers: ['mp4'], video_codecs: ['h264'], audio_codecs: ['aac'], hls: true }
  const started = await api(`/files/${fileId}/playback`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ capabilities }) })
  if (!started.ok) throw new Error(`playback: ${started.status}`)
  const { session_id: session } = await started.json()
  // Its media info read again: a finished scan wakes the worker, which finds something playing.
  sql(`UPDATE media_files SET probe = NULL, probe_error = NULL WHERE id = ${fileId}`)
  const scan = await api(`/libraries/${libraryId}/scan`, { method: 'POST' })
  if (!scan.ok) throw new Error(`scan: ${scan.status}`)
  await page.goto(`${base}/server/${encodeURIComponent(key)}/jobs`)
  const playing = page.getByRole('region', { name: 'Playing now' })
  const film = playing.getByRole('link', { name: 'Night Sky' })
  await film.waitFor({ timeout: 30_000 })
  if (!(await film.getAttribute('href'))?.endsWith(`-${itemId}`)) throw new Error(`the title links to ${await film.getAttribute('href')}`)
  await playing.getByText(/Background jobs wait while anything plays/).waitFor()
  await page.getByRole('article', { name: 'Reading files' }).getByText(/^Starts after .+ is done playing Night Sky · 1 item waiting/).waitFor({ timeout: 30_000 })
  await page.screenshot({ path: `${out}/jobs-playing-${name}.png` })

  step('playback ends: the section goes')
  const ended = await api(`/playback/${session}`, { method: 'DELETE' })
  if (!ended.ok) throw new Error(`stop: ${ended.status}`)
  await playing.waitFor({ state: 'detached', timeout: 30_000 })

  if (errors.length) throw new Error(`page errors:\n${errors.join('\n')}`)
  console.log(`✓ [${name}] jobs test passed`)
  await browser.close()
}

for (const name of browsers) await run(name)
