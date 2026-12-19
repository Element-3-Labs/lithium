// A release all the way, with real bytes: Alex writes release rules (720p or 1080p, stop at 1080p, a movie
// size range, a required word, a minimum confidence), adds The Matrix to Wanted, sees which releases fit,
// how sure Lithium is of each, and why the others don't, and grabs one (Grab the best
// match first, removed by hand before it finished: it is found again). It downloads from a
// real seeder, is filed under its own name in the library, and plays. A 1080p release then comes out: it
// replaces the 720p file, the title leaves Wanted, and 4K is never taken. A file already in the library
// under the same name is never overwritten.
// Usage: BASE_URL=… SEEDER_URL=… FILMS=<an empty folder> OUT_DIR=… node tests/e2e/release-to-library.mjs
// The server is the golden fixture (owner `alex`, a TMDB key: The Matrix is looked up there); the seeder is a
// second server. The feed, the tracker and the films are the script's own (lib/torrents.mjs).
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { session } from './fixture.mjs'
import { shown } from './lib/pages.mjs'
import { film, lookUp, playsPast, seeder, signIn, swarm, until } from './lib/torrents.mjs'

const base = process.env.BASE_URL
const films = process.env.FILMS
const out = process.env.OUT_DIR ?? '.impeccable/review'
const step = (text) => console.log(`• ${text}`)
const fail = (message) => {
  throw new Error(message)
}
const same = (a, b) => readFileSync(a).equals(readFileSync(b))

const net = await swarm()
const make = (name, options) => net.torrent(film(join(out, 'made', `${name}.mp4`), options))
const sd = make('The.Matrix.1999.720p.WEB-DL.x264-LITH', { seconds: 20 })
const hd = make('The.Matrix.1999.1080p.WEB-DL.x264-LITH', { seconds: 24, hue: 90 })
const uhd = make('The.Matrix.1999.2160p.WEB-DL.x265-LITH', { seconds: 4, hue: 180 })
const heat = make('Heat.1995.1080p.WEB-DL.x264-LITH', { seconds: 12, hue: 270 })
const source = await seeder(process.env.SEEDER_URL, net)
// The 720p is seeded only after the step that removes it before it finished.
await source.seed(hd, heat)
net.releases = [
  net.release(sd),
  net.release(uhd, { seeders: 90 }),
  net.release(uhd, { title: 'The.Matrix.1999.720p.HC.WEB-DL.x264-SUBS' }),
  net.release(uhd, { title: 'The.Matrix.1999.720p.WEB-DL.x264-LONELY', seeders: 1 }),
  net.release(uhd, { title: 'The.Matrix.1999.720p.WEB-DL.x264-TINY', size: 3e8 }),
  net.release(uhd, { title: 'The.Matrx.1999.720p.WEB-DL.x264-TYPO' }),
]

const api = await session(base)
const library = await api.post('/libraries', { name: 'Films', kind: 'movies', folders: [films] })
await api.post('/indexers', { name: 'Local feed', kind: 'torznab', url: net.feed })
const key = (await (await fetch(`${base}/api/v1/health`)).json()).public_key
const server = (path) => `${base}/server/${encodeURIComponent(key)}${path}`
const folder = join(films, 'The Matrix (1999)')
const file = (quality) => join(folder, `The Matrix (1999) - ${quality}.mp4`)

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const errors = []
let page
try {
  page = await signIn(browser, base, errors)

  step('release rules: 720p or 1080p, stop at 1080p, 1 to 3 GB a movie, two seeders, no hardcoded subtitles, x264 only, sure at 75')
  await page.goto(server('/settings/quality'))
  await page.getByRole('button', { name: 'New profile' }).click()
  await page.getByLabel('Name', { exact: true }).fill('Up to 1080p')
  for (const quality of ['WEB-DL 720p', 'WEB-DL 1080p']) await page.getByRole('checkbox', { name: quality, exact: true }).check()
  await page.getByRole('checkbox', { name: 'Blu-ray 1080p', exact: true }).uncheck()
  await page.getByRole('combobox', { name: 'Stop upgrading at' }).getByText('WEB-DL 1080p').waitFor()
  await page.getByLabel('Smallest movie').fill('1')
  await page.getByLabel('Largest movie').fill('3')
  await page.getByLabel('Fewest seeders').fill('2')
  await page.getByLabel(/^Rejected words/).fill('HC')
  await page.getByLabel(/^Required words/).fill('x264')
  await page.getByLabel('Grab on its own from a confidence of').fill('75')
  await page.getByRole('button', { name: 'Save profile' }).click()
  await page.getByText(/WEB-DL 720p, WEB-DL 1080p · stops at WEB-DL 1080p/).waitFor()

  step('The Matrix joins Wanted, in Films, with those rules')
  await page.goto(server('/wanted'))
  await page.getByRole('main').getByRole('button', { name: /Add a movie/ }).first().click()
  const dialog = page.getByRole('dialog')
  await lookUp(dialog, 'The Matrix', /^The Matrix \(1999\)/)
  for (const [field, option] of [['Library', 'Films'], ['Quality', 'Up to 1080p']]) {
    await dialog.getByRole('combobox', { name: field }).click()
    await page.getByRole('option', { name: option, exact: true }).click()
  }
  await dialog.getByRole('checkbox', { name: 'Start looking right away' }).uncheck()
  await dialog.getByRole('button', { name: 'Add movie', exact: true }).click()
  await page.getByRole('heading', { name: /^The Matrix 1999/ }).waitFor()
  await page.getByText('Looking for a release', { exact: true }).waitFor()

  step('every release says whether it fits, or why not, and how sure Lithium is of the title')
  const releases = page.getByRole('region', { name: 'Releases' })
  const row = (title) => releases.getByRole('listitem').filter({ hasText: title })
  for (const [title, verdict] of [
    ['720p.WEB-DL.x264-LITH', 'Fits the profile · webdl-720p'],
    ['720p.WEB-DL.x264-LITH', 'Confidence 100: title matches · year matches · size fits · not an episode'],
    ['2160p', 'Not an allowed quality: WEB-DL 2160p · Missing a required word: x264'],
    ['-SUBS', 'Contains a rejected word: HC'],
    ['-LONELY', 'Fewer than 2 seeders'],
    ['-TINY', 'Too small for a movie (0.3 GB, at least 1 GB)'],
    ['-TYPO', "Not sure it's this title (confidence 65, needs 75)"],
    ['-TYPO', 'Confidence 65: title spelled close'],
  ]) {
    await row(title).getByText(verdict).waitFor({ timeout: 15_000 }).catch(async () => fail(`${title} should say "${verdict}"; the list says: ${await releases.innerText()}`))
  }
  await page.screenshot({ path: `${out}/releases.png` })

  step('Grab the best match, then removed by hand before it finished: it is found again')
  // Nobody seeds it yet, so the download is still under way when it's removed.
  const title = page.url()
  const inDownloads = async () => (await api.get('/downloads')).downloads.filter((d) => d.info_hash === sd.hash)
  await page.getByRole('button', { name: 'Grab the best match' }).click()
  await page.getByText('Added to Downloads').waitFor()
  await page.goto(server('/downloads'))
  await shown(page)
  const grabbed = page.getByRole('main').getByRole('listitem').filter({ hasText: sd.name.replace('.mp4', '') })
  await grabbed.getByRole('button', { name: /^More for / }).click()
  await page.getByRole('menuitem', { name: 'Remove…' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove', exact: true }).click()
  await until('the download leaves Downloads', async () => (await inDownloads()).length === 0)
  await page.goto(title)
  await page.getByRole('button', { name: 'Grab the best match' }).click()
  await page.getByText('Added to Downloads').waitFor()
  const again = await until('the same release is grabbed again', async () => (await inDownloads())[0])
  // Back to the start, now seeded, for the grab from the list.
  await api.del(`/downloads/${again.id}`)
  await source.seed(sd)
  await page.goto(title)

  step('Grab the one that fits, from the keyboard: it downloads, and is added to Films')
  await row('720p.WEB-DL.x264-LITH').getByRole('button', { name: 'Grab' }).focus()
  await page.keyboard.press('Enter')
  await row('720p.WEB-DL.x264-LITH').getByRole('button', { name: 'Added' }).waitFor()
  await page.getByRole('button', { name: 'Open Downloads' }).click()
  await page.waitForURL(/\/downloads$/)
  await shown(page)
  const download = page.getByRole('main').getByRole('listitem').filter({ hasText: sd.name.replace('.mp4', '') })
  await download.getByText('Added to Films · The Matrix').waitFor({ timeout: 60_000 })
  await download.getByText(/^Seeding/).waitFor()
  await page.screenshot({ path: `${out}/downloaded.png` })

  step('the file is in the library under its own name, byte for byte')
  if (!existsSync(file('WEB-DL 720p'))) fail(`the film isn't at ${file('WEB-DL 720p')}: ${readdirSync(films, { recursive: true }).join(', ')}`)
  if (!same(file('WEB-DL 720p'), sd.path)) fail('the imported film differs from the one seeded')

  step('it plays, from its page in the library')
  await page.goto(`${base}/libraries/${encodeURIComponent(key)}/${library.id}`)
  await page.getByRole('link', { name: /The Matrix/ }).first().click()
  await page.getByRole('main').getByRole('button', { name: /^Play\b/ }).first().click()
  await playsPast(page, 2)
  const seconds = await page.evaluate(() => document.querySelector('[role=dialog] video').duration)
  if (Math.abs(seconds - 20) > 1) fail(`the film playing lasts ${seconds} s, not 20`)
  await page.screenshot({ path: `${out}/playing.png` })
  await page.keyboard.press('Escape')

  step('still wanted, for better: today nothing beats the 720p file')
  await page.goto(server('/wanted'))
  await page.getByRole('main').getByRole('link', { name: /The Matrix/ }).click()
  await page.getByText('In Films, looking for better · WEB-DL 720p').waitFor()
  await row('720p.WEB-DL.x264-LITH').getByRole('button', { name: 'In Downloads' }).waitFor()
  await page.getByRole('button', { name: 'Grab the best match' }).click()
  await page.getByText('Nothing to grab right now').waitFor()

  step('a 1080p release comes out: Grab the best match takes it, and it replaces the 720p file')
  net.releases.push(net.release(hd))
  await page.getByRole('button', { name: 'Grab the best match' }).click()
  await page.getByText('Added to Downloads').waitFor()
  await until('the 1080p film is in the library', () => existsSync(file('WEB-DL 1080p')), 60_000)
  await until('the 720p file is gone', () => !existsSync(file('WEB-DL 720p')))
  if (!same(file('WEB-DL 1080p'), hd.path)) fail('the upgrade differs from the one seeded')

  step('at its cutoff, it leaves Wanted; the 4K release was never taken')
  await page.goto(server('/wanted'))
  await page.getByText('No movies wanted yet.').waitFor({ timeout: 15_000 })
  const { downloads } = await api.get('/downloads')
  if (downloads.length !== 2) fail(`downloads: ${downloads.map((d) => d.name).join(', ')}`)

  step('a file of yours already has the name: the import takes another, yours is untouched')
  const mine = join(films, 'Heat (1995)', 'Heat (1995) - WEB-DL 1080p.mp4')
  mkdirSync(join(films, 'Heat (1995)'))
  writeFileSync(mine, 'my own cut of Heat')
  await page.goto(server('/downloads'))
  await page.getByRole('button', { name: 'Add a torrent' }).click()
  await page.getByLabel('Magnet link or .torrent URL').fill(heat.magnet)
  await page.keyboard.press('Enter')
  const place = page.getByRole('dialog', { name: 'Add to a library' })
  await place.getByText(/^Heat → /).waitFor({ timeout: 30_000 })
  await place.getByRole('combobox', { name: 'Library' }).click()
  await page.getByRole('option', { name: 'Films', exact: true }).click()
  await place.getByRole('button', { name: 'Download', exact: true }).click()
  await page.getByRole('main').getByRole('listitem').filter({ hasText: 'Heat.1995' }).getByText('Added to Films').waitFor({ timeout: 60_000 })
  if (readFileSync(mine, 'utf8') !== 'my own cut of Heat') fail('your file was overwritten')
  if (!same(join(films, 'Heat (1995)', 'Heat (1995) - WEB-DL 1080p (2).mp4'), heat.path)) fail('the download next to yours differs from the one seeded')

  if (errors.length) fail(`page errors: ${errors.join(' | ')}`)
  step('done')
} catch (e) {
  await page?.screenshot({ path: `${out}/failed.png`, fullPage: true })
  throw e
} finally {
  await browser.close()
  net.close()
}
