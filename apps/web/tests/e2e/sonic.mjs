// Sonic analysis: on Daft Punk's page, "Sounds like this" lists the songs and artists that sound
// alike (Muse); "Radio by sound" plays a radio of them; a Muse song's "Path here from the song playing"
// queues the songs that lead there.
// Usage: BASE_URL=http://localhost:18802 DB=…/lithium.db ARTIST=… OUT_DIR=… node tests/e2e/sonic.mjs
// The server has `alex` / "a long password" and the fixture's music (Daft Punk, Muse); DB is its
// database (sqlite3 on the PATH). The songs' sounds are seeded here, as the analysis would store
// them: Muse's close to Daft Punk's. Chrome only.
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const db = process.env.DB
const artist = process.env.ARTIST
const out = process.env.OUT_DIR ?? '.'
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• [chrome] ${text}`)
const sql = (query) => execFileSync('sqlite3', ['-cmd', '.timeout 5000', db, query], { encoding: 'utf8' }).trim()

/** A song's sound as the server stores it: 960 signed bytes, here pointing along `axes`. */
const sound = (axes) => `X'${Array.from({ length: 960 }, (_, i) => (axes.includes(i) ? '7f' : '00')).join('')}'`

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))

try {
  if (!db || !artist) throw new Error('DB and ARTIST are required')
  step('the songs have been listened to')
  sql(`INSERT OR REPLACE INTO track_sounds (item_id, file_id, model, vector, analyzed_at)
       SELECT t.id, (SELECT max(id) FROM media_files WHERE item_id = t.id), 'efficientat-mn10-v1',
         CASE ar.title WHEN 'Muse' THEN ${sound([0, 5])} ELSE ${sound([0])} END, datetime('now')
       FROM items t JOIN items al ON al.id = t.parent_id JOIN items ar ON ar.id = al.parent_id WHERE t.kind = 'track'`)
  if (sql(`SELECT count(*) FROM track_sounds`) === '0') throw new Error('no songs to seed')

  step('sign in')
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)
  const key = (await (await fetch(`${base}/api/v1/health`)).json()).public_key

  step("Daft Punk's page: Muse's songs sound like it")
  await page.goto(`${base}/title/s-${key}-${artist}`)
  await shown(page)
  const like = page.getByRole('region', { name: 'Sounds like this' })
  await like.waitFor({ timeout: 20_000 })
  await like.getByRole('listitem').first().getByText(/^Muse ·/).waitFor()
  if (await like.getByRole('listitem').getByText(/^Daft Punk ·/).count()) throw new Error('its own songs are listed')
  await like.getByRole('heading', { name: 'Artists that sound alike' }).waitFor()
  await like.getByRole('link', { name: /Muse/ }).first().waitFor()
  if (await like.getByRole('link', { name: /Daft Punk/ }).count()) throw new Error('the artist is listed as sounding like itself')
  await like.scrollIntoViewIfNeeded()
  await page.screenshot({ path: `${out}/sonic-sounds-like.png` })

  step('Radio by sound plays songs that sound like Daft Punk')
  const radio = page.waitForResponse((r) => r.url().endsWith('/api/v1/radio/next') && r.request().postDataJSON()?.source?.sound === Number(artist))
  await page.getByRole('button', { name: 'More actions' }).click()
  await page.getByRole('menuitem', { name: 'Radio by sound' }).click()
  const songs = await (await radio).json()
  if (!songs.length) throw new Error('the radio by sound found nothing')
  const playing = page.getByRole('region', { name: /^(Now playing|Loading): / })
  await playing.waitFor()
  // The radio starts on any song that sounds alike: the path goes to another one.
  const current = (await playing.getAttribute('aria-label')).replace(/^(Now playing|Loading): /, '')

  step('a path from the song playing to a Muse song')
  const album = sql(`SELECT al.id FROM items al JOIN items ar ON ar.id = al.parent_id WHERE al.kind = 'album' AND ar.title = 'Muse' LIMIT 1`)
  await page.goto(`${base}/title/s-${key}-${album}`)
  await shown(page)
  const row = page.getByRole('main').getByRole('listitem').filter({ hasNotText: current }).first()
  await row.getByRole('button').first().click({ button: 'right' })
  const path = page.waitForResponse((r) => r.url().endsWith('/api/v1/sonic/path'))
  await page.getByRole('menuitem', { name: 'Path here from the song playing' }).click()
  const ok = await path
  if (!ok.ok()) throw new Error(`path: ${ok.status()} ${await ok.text()}`)
  const way = await ok.json()
  if (way.at(-1)?.artist !== 'Muse') throw new Error('the path doesn’t end on the Muse song')
  await page.getByText(/songs on the way/).waitFor()
  await page.screenshot({ path: `${out}/sonic-path.png` })

  if (errors.length) throw new Error(`page errors: ${errors.join('; ')}`)
  console.log('✓ [chrome] sonic')
} catch (e) {
  await page.screenshot({ path: `${out}/sonic-failed.png` }).catch(() => {})
  console.error(e)
  process.exitCode = 1
} finally {
  await browser.close()
}
