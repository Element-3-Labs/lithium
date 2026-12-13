// Downloading media: the server switch, a person's permission, a movie and an album.
// Usage: BASE_URL=http://localhost:18870 MOVIE=1 MOVIE_FILE=…/Heat\ (1995).mp4 ALBUM=3 FRIEND_TOKEN=… OUT_DIR=… node tests/e2e/downloads.mjs
// The server has a movie (MOVIE, "Heat", whose file is MOVIE_FILE), an album of four tracks (ALBUM), the owner `alex` and a local
// account `sam` ("a long password"), both with access to them; FRIEND_TOKEN signs in a friend.
// MOVIE_LIBRARY names the movie's library (default Movies).
import { execFileSync } from 'node:child_process'
import { mkdirSync, statSync } from 'node:fs'
import { basename } from 'node:path'
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18870'
const movie = process.env.MOVIE ?? '1'
const movieFile = process.env.MOVIE_FILE
if (!movieFile) throw new Error('MOVIE_FILE is required')
const album = process.env.ALBUM ?? '3'
const out = process.env.OUT_DIR ?? '.impeccable/review'
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• ${text}`)

async function signIn(browser, username) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })
  const page = await context.newPage()
  page.on('pageerror', (e) => console.error(`[${username}] ${e.message}`))
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)
  return page
}


async function saveDownload(page, button) {
  const [download] = await Promise.all([page.waitForEvent('download'), button.click()])
  const path = `${out}/${download.suggestedFilename()}`
  await download.saveAs(path)
  return { name: download.suggestedFilename(), path, size: statSync(path).size }
}

const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const alex = await signIn(browser, 'alex')
  const key = encodeURIComponent((await (await fetch(`${base}/api/v1/health`)).json()).public_key)

  step('off by default: Sam sees no Download')
  const sam = await signIn(browser, 'sam')
  await sam.goto(`${base}/items/${movie}`)
  await sam.getByRole('heading', { name: 'Heat' }).waitFor()
  if (await sam.getByRole('button', { name: /^Download/ }).count()) throw new Error('Download shown while the server switch is off')

  step('the owner allows downloads on the server')
  await alex.goto(`${base}/server/${key}/settings/server`)
  await alex.getByRole('button', { name: /^Downloads/ }).click()
  const allow = alex.getByRole('switch', { name: /Allow people to download media/ })
  await allow.waitFor()
  if ((await allow.getAttribute('aria-checked')) !== 'false') throw new Error('downloads are on by default')
  await allow.click()
  await alex.getByRole('switch', { name: /Allow people to download media/, checked: true }).waitFor()
  await alex.screenshot({ path: `${out}/downloads-server-switch.png` })

  step('Sam downloads the movie: its original file')
  await sam.reload()
  const movieButton = sam.getByRole('button', { name: /^Download · / })
  await movieButton.waitFor()
  await sam.screenshot({ path: `${out}/downloads-title.png` })
  const file = await saveDownload(sam, movieButton)
  if (file.name !== basename(movieFile) || file.size !== statSync(movieFile).size) throw new Error(`movie: ${JSON.stringify(file)}`)

  step('Sam downloads the album: one ZIP of its tracks')
  await sam.goto(`${base}/items/${album}`)
  const albumButton = sam.getByRole('button', { name: /^Download all · 4 files/ })
  await albumButton.waitFor()
  const zip = await saveDownload(sam, albumButton)
  if (!zip.name.endsWith('.zip')) throw new Error(`album: ${zip.name}`)
  try {
    const listed = execFileSync('unzip', ['-Z1', zip.path]).toString().trim().split('\n')
    execFileSync('unzip', ['-t', zip.path])
    if (listed.length !== 4 || !listed.every((name) => name.endsWith('.mp3'))) throw new Error(`album entries: ${listed}`)
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
  }

  step('the owner turns downloads off for the movie’s library: no Download, and the server refuses')
  const movieLibrary = process.env.MOVIE_LIBRARY ?? 'Movies'
  await alex.goto(`${base}/server/${key}/libraries`)
  await alex.getByRole('button', { name: `Options for ${movieLibrary}` }).click()
  await alex.getByRole('menuitem', { name: 'Edit name and folders' }).click()
  const libraryDialog = alex.getByRole('dialog')
  const allowLibrary = libraryDialog.getByRole('checkbox', { name: /Allow people to download media/ })
  if (!(await allowLibrary.isChecked())) throw new Error('downloads should be on for a library by default')
  await allowLibrary.uncheck()
  await alex.screenshot({ path: `${out}/downloads-library-switch.png` })
  await libraryDialog.getByRole('button', { name: 'Save' }).click()
  await libraryDialog.waitFor({ state: 'detached' })
  await sam.goto(`${base}/items/${movie}`)
  await sam.getByRole('heading', { name: 'Heat' }).waitFor()
  await sam.waitForTimeout(500)
  if (await sam.getByRole('button', { name: /^Download/ }).count()) throw new Error('Download shown while the library is off')
  const refused = await sam.request.post(`${base}/api/v1/items/${movie}/download`)
  if (refused.status() !== 403) throw new Error(`the server answered ${refused.status()} for a library with downloads off`)
  await alex.goto(`${base}/server/${key}/libraries`)
  await alex.getByRole('button', { name: `Options for ${movieLibrary}` }).click()
  await alex.getByRole('menuitem', { name: 'Edit name and folders' }).click()
  await alex.getByRole('dialog').getByRole('checkbox', { name: /Allow people to download media/ }).check()
  await alex.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await alex.getByRole('dialog').waitFor({ state: 'detached' })

  step('the owner switches Sam off: no more Download for Sam')
  await alex.goto(`${base}/server/${key}/users`)
  await alex.getByRole('listitem').filter({ hasText: 'Sam' }).getByRole('button', { name: 'Edit' }).click()
  const dialog = alex.getByRole('dialog')
  const canDownload = dialog.getByRole('switch', { name: /Can download media/ })
  if ((await canDownload.getAttribute('aria-checked')) !== 'true') throw new Error('Sam is not allowed by default')
  await canDownload.click()
  await alex.screenshot({ path: `${out}/downloads-user-switch.png` })
  await dialog.getByRole('button', { name: 'Save' }).click()
  await dialog.waitFor({ state: 'detached' })
  // Sam's app learns it at its next start.
  await sam.goto(`${base}/`)
  await sam.reload()
  await sam.goto(`${base}/items/${movie}`)
  await sam.getByRole('heading', { name: 'Heat' }).waitFor()
  await sam.waitForTimeout(500)
  if (await sam.getByRole('button', { name: /^Download/ }).count()) throw new Error('Sam still sees Download')

  if (process.env.FRIEND_TOKEN) {
    step('a friend can’t download until allowed')
    const status = await alex.evaluate(
      async ([token, id]) => (await fetch(`/api/v1/items/${id}/download`, { method: 'POST', credentials: 'omit', headers: { authorization: `Bearer ${token}` } })).status,
      [process.env.FRIEND_TOKEN, movie],
    )
    if (status !== 403) throw new Error(`a friend got ${status}`)
  }
  console.log('downloads: all passed')
} finally {
  await browser.close()
}
