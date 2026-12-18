// One show, one artist: a show whose files are named two ways ("Bluey.S01E01", "Bluey.2018.S03E01"), and
// one whose season folders carry its name ("Dexter Saison3"), each show once in the library with all their
// seasons; an artist written with and without accents, or with and without "The", shows once with all their albums.
// Usage: BASE_URL=http://localhost:18803 MEDIA=<the fixture media> FOLDER=<an empty folder> OUT_DIR=… node tests/e2e/one-of-each.mjs
// A server with the owner `alex` and no library (see run.mjs).
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { chromium } from 'playwright-core'
import { session } from './fixture.mjs'
import { signIn } from './lib/torrents.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18803'
const out = process.env.OUT_DIR ?? '.'
const { MEDIA: media, FOLDER: folder } = process.env
const step = (text) => console.log(`• [chrome] ${text}`)
const fail = (message) => {
  throw new Error(message)
}

const clip = join(media, 'Movies/Heat (1995)/Heat (1995).mp4')
const video = (rel) => {
  mkdirSync(dirname(join(folder, rel)), { recursive: true })
  cpSync(clip, join(folder, rel))
}
// Untagged songs: their folders name artist and album.
const song = (rel) => {
  mkdirSync(dirname(join(folder, rel)), { recursive: true })
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'sine=d=1', '-map_metadata', '-1', join(folder, rel)])
}
video('Shows/Bluey/Season 1/Bluey.S01.E01.VFF.1080p.WEBRIP.H264.mp4')
video('Shows/Bluey/Season 3/Bluey.2018.S03E01.MULTi.1080p.WEB.H264-FW.mp4')
video('Shows/Dexter/Dexter/Dexter Saison1/1x01 - Pilote.mp4')
video('Shows/Dexter/Dexter/Dexter Saison3/3x01 - Nickel Chrome.mp4')
song('Music/Celine Dion/Falling into You/01 - Because You Loved Me.mp3')
song("Music/Céline Dion/D'eux/01 - Pour que tu m'aimes encore.mp3")
song('Music/The Fugees/The Score/01 - Ready or Not.mp3')
song('Music/Fugees/Blunted on Reality/01 - Nappy Heads.mp3')

const api = await session(base)
const library = async (name, kind) => {
  const { id } = await api.post('/libraries', { name, kind, folders: [join(folder, name)] })
  for (let i = 0; i < 100 && (await api.get(`/libraries/${id}/items`)).total === 0; i++) await new Promise((r) => setTimeout(r, 200))
  return id
}
const shows = await library('Shows', 'shows')
const music = await library('Music', 'music')

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const errors = []
const page = await signIn(browser, base, errors)
// A library's page, by its link in the sidebar.
const tiles = async (id) => {
  await page.locator('nav a[href^="/libraries/"]', { hasText: id === shows ? 'Shows' : 'Music' }).first().click()
  const tile = page.locator('[data-media]')
  await tile.first().waitFor()
  await page.waitForTimeout(500)
  return (await tile.allInnerTexts()).map((t) => t.split('\n').find((line) => line.trim() && !/^\d+$/.test(line.trim()))?.trim())
}

step('each show is in the library once')
const shown = await tiles(shows)
await page.screenshot({ path: `${out}/one-of-each-shows.png` })
if (JSON.stringify([...shown].sort()) !== JSON.stringify(['Bluey', 'Dexter'])) fail(`shows listed: ${JSON.stringify(shown)}`)

step('Bluey holds the seasons of both namings, opened with the keys')
await page.locator('[data-media]', { hasText: 'Bluey' }).first().focus()
await page.keyboard.press('Enter')
await page.getByText('Season 3', { exact: true }).first().waitFor()
await page.getByText('Season 1', { exact: true }).first().waitFor()
await page.screenshot({ path: `${out}/one-of-each-bluey.png` })

step("Dexter's season folders are its seasons, not shows")
await tiles(shows)
await page.locator('[data-media]', { hasText: 'Dexter' }).first().click()
await page.getByText('Season 3', { exact: true }).first().waitFor()
await page.getByText('Season 1', { exact: true }).first().waitFor()

step('each artist is in the library once, with all their albums')
const artists = await tiles(music)
await page.screenshot({ path: `${out}/one-of-each-artists.png` })
if (artists.length !== 2) fail(`artists listed: ${JSON.stringify(artists)}`)
await page.locator('[data-media]', { hasText: /Dion/ }).first().click()
await page.getByText('Falling into You').first().waitFor()
await page.getByText("D'eux").first().waitFor()
await tiles(music)
await page.locator('[data-media]', { hasText: /Fugees/ }).first().click()
await page.getByText('The Score').first().waitFor()
await page.getByText('Blunted on Reality').first().waitFor()
await page.screenshot({ path: `${out}/one-of-each-artist.png` })

await browser.close()
if (errors.length) fail(`page errors: ${errors.join('; ')}`)
console.log('one-of-each: all steps passed')
