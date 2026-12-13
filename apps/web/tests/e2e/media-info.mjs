// Media info from the media menus: a movie tile's menu shows what the movie is and what its file
// holds (container, resolution, codecs, bitrate); a track row's menu shows the song's; Escape closes it.
// Usage: BASE_URL=http://localhost:18802 OUT_DIR=… node tests/e2e/media-info.mjs
// The server is the golden fixture: an `alex` owner, Movies (Night Sky) and Music (Daft Punk, Discovery).
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.'
const step = (text) => console.log(`• ${text}`)

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
await page.goto(`${base}/login`)
await page.getByLabel('Username').fill('alex')
await page.getByLabel('Password').fill('a long password')
await page.getByRole('button', { name: 'Sign in' }).click()
await page.waitForURL(`${base}/`)
await shown(page)

/** The dialog's value for `label` in its `section`. */
const row = (dialog, section, label) => dialog.getByRole('region', { name: section }).locator('dt', { hasText: new RegExp(`^${label}$`) }).locator('xpath=following-sibling::dd[1]')

step('a movie tile’s menu: Media info shows the movie and its file’s streams')
await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Movies', exact: true }).click()
await page.waitForURL(/\/libraries\//)
await shown(page)
await page.locator('main a[data-media]:not([inert] a)', { hasText: 'Night Sky' }).first().click({ button: 'right' })
await page.getByRole('menuitem', { name: 'Media info' }).click()
const dialog = page.getByRole('dialog', { name: 'Night Sky' })
await dialog.waitFor()
await row(dialog, 'About', 'Kind').filter({ hasText: 'Movie' }).waitFor()
// The streams come once the server has read the file.
const video = row(dialog, 'File', 'Video')
await video.waitFor()
const container = (await row(dialog, 'File', 'Container').textContent())?.trim()
const videoLine = (await video.textContent())?.trim() ?? ''
if (container !== 'MP4') throw new Error(`the container shows “${container}”, expected MP4`)
if (!/^H264 · \d+×\d+/.test(videoLine)) throw new Error(`the video shows “${videoLine}”, expected its codec and resolution`)
await row(dialog, 'File', 'Bitrate').filter({ hasText: /Mb\/s$/ }).waitFor()
await row(dialog, 'File', 'Audio').waitFor()
await page.screenshot({ path: `${out}/media-info-movie.png` })

step('Escape closes it, and the page is still there')
await page.keyboard.press('Escape')
await dialog.waitFor({ state: 'detached' })
if (!/\/libraries\//.test(page.url())) throw new Error(`Escape left the library: ${page.url()}`)

step('a track row’s menu: Media info shows the song and its audio stream')
// The album from Home's rows (the Music library opens on its artists).
await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Home', exact: true }).click()
await page.waitForURL(`${base}/`)
await shown(page)
await page.locator(':is([data-page-top],main:not(:has([data-page-top]))) [data-media][href^="/title/mb-"]').filter({ hasText: 'Discovery' }).first().click()
await page.waitForURL(/\/title\//)
await shown(page)
const firstTrack = page.locator(':is([data-page-top],main:not(:has([data-page-top]))) button[aria-label^="Play "]').first()
const song = (await firstTrack.getAttribute('aria-label'))?.replace(/^Play /, '')
await firstTrack.click({ button: 'right' })
await page.getByRole('menuitem', { name: 'Media info' }).click()
const songDialog = page.getByRole('dialog', { name: song })
await row(songDialog, 'About', 'Kind').filter({ hasText: 'Track' }).waitFor()
await row(songDialog, 'File', 'Audio').waitFor()
await page.screenshot({ path: `${out}/media-info-track.png` })
await page.keyboard.press('Escape')
await songDialog.waitFor({ state: 'detached' })

if (errors.length) throw new Error(`page errors: ${errors.join('; ')}`)
await browser.close()
console.log('passed')
