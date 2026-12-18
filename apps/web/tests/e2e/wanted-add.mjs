// Wanted: Alex adds a movie and a show to his wanted list from TMDB and TVmaze, and follows an
// artist from their page, whose new albums then join Wanted. Each shows on the Wanted page. Then he
// follows an artist who isn't in his library (Justice), found on MusicBrainz from Add an artist.
// Usage: BASE_URL=http://localhost:18802 ARTIST=… MUSICBRAINZ_PORT=<the server's MusicBrainz> OUT_DIR=… node tests/e2e/wanted-add.mjs
// The server has a TMDB key, an `alex` owner, Movies, TV Shows and Music libraries, and the artist ARTIST
// (Daft Punk) matched to MusicBrainz. TMDB and TVmaze are live; MusicBrainz is a stand-in served
// here (the live one refuses busy CI runners). Chrome only.
import { mkdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const artist = process.env.ARTIST
const out = process.env.OUT_DIR ?? '.impeccable/review'
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• ${text}`)

// MusicBrainz: Justice, found by name and by id; no albums for anyone (the artists' checks find none).
const JUSTICE = { id: 'e2e-justice', name: 'Justice', score: 100, disambiguation: 'French electronic duo', 'life-span': { begin: '2003' } }
const musicbrainz = createServer((request, response) => {
  const url = new URL(request.url, 'http://musicbrainz')
  const answer = (status, body) => response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))
  if (url.pathname === '/artist') return answer(200, { artists: (url.searchParams.get('query') ?? '').includes('Justice') ? [JUSTICE] : [] })
  if (url.pathname === `/artist/${JUSTICE.id}`) return answer(200, JUSTICE)
  if (url.pathname === '/release-group') return answer(200, { 'release-groups': [] })
  answer(404, {})
})
await new Promise((ok) => musicbrainz.listen(Number(process.env.MUSICBRAINZ_PORT), '127.0.0.1', ok))

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))

/** Adds `title` (searched as `query`) from the Wanted page's `tab`, then waits for its page. */
async function add(tab, button, noun, query, title) {
  await page.getByRole('navigation', { name: 'Kind' }).getByRole('link', { name: tab }).click()
  await page.getByRole('main').getByRole('button', { name: button }).first().click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox').fill(query)
  await dialog.getByRole('button', { name: 'Search' }).click()
  await dialog.getByRole('button', { name: new RegExp(`^${title}\\b`) }).first().click({ timeout: 30_000 })
  // No sources are set up: nothing to search now.
  const now = dialog.getByRole('checkbox', { name: 'Start looking right away' })
  if (await now.count()) await now.uncheck()
  await dialog.getByRole('button', { name: `Add ${noun}`, exact: true }).click()
  await page.getByRole('main').getByRole('heading', { name: new RegExp(`^${title}\\b`) }).first().waitFor()
}

try {
  if (!artist) throw new Error('ARTIST is not set')
  step('sign in')
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)
  const key = (await (await fetch(`${base}/api/v1/health`)).json()).public_key
  const wanted = `${base}/server/${encodeURIComponent(key)}/wanted`

  step('add a movie: The Matrix, from TMDB')
  await page.goto(wanted)
  await add('Movies', /Add a movie/, 'movie', 'The Matrix', 'The Matrix')
  await page.screenshot({ path: `${out}/wanted-add-movie.png` })

  step('add a show: The Wire, from TVmaze, with its episodes')
  await page.goto(wanted)
  await add('Shows', /Add a show/, 'show', 'The Wire', 'The Wire')
  await page.getByRole('heading', { name: /^Season 1\b/ }).first().waitFor()

  step('follow an artist from their page: Monitored')
  await page.goto(`${base}/title/s-${key}-${artist}`)
  const monitored = page.getByRole('switch', { name: 'Monitored' })
  await monitored.waitFor()
  await monitored.click()
  await page.getByRole('switch', { name: 'Monitored', checked: true }).waitFor()

  step('the Wanted page lists all three')
  await page.goto(`${wanted}?kind=movie`)
  await page.getByRole('main').getByText('The Matrix').first().waitFor()
  await page.goto(`${wanted}?kind=show`)
  await page.getByRole('main').getByText('The Wire').first().waitFor()
  await page.goto(`${wanted}?kind=album`)
  const followed = page.getByRole('region', { name: 'Monitored artists' })
  await followed.getByText('Daft Punk').waitFor()
  await page.screenshot({ path: `${out}/wanted-add-artists.png` })

  step('unfollowed from the Wanted page, the artist page says so')
  await followed.getByRole('button', { name: 'Stop monitoring Daft Punk' }).click()
  await followed.waitFor({ state: 'detached' })
  await page.goto(`${base}/title/s-${key}-${artist}`)
  await page.getByRole('switch', { name: 'Monitored', checked: false }).waitFor()

  step('Add an artist on the Music tab: Justice, from MusicBrainz, new albums only')
  await page.goto(`${wanted}?kind=album`)
  await page.getByRole('main').getByRole('button', { name: 'Add an artist' }).first().click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox', { name: 'Artist name' }).fill('Justice')
  await dialog.getByRole('button', { name: 'Search' }).click()
  await dialog.getByRole('button', { name: /^Justice\b/ }).first().click({ timeout: 30_000 })
  await dialog.getByRole('radio', { name: 'Only new albums, from now on' }).check()
  await page.screenshot({ path: `${out}/wanted-add-artist-dialog.png` })
  await dialog.getByRole('button', { name: 'Add artist', exact: true }).click()
  await dialog.waitFor({ state: 'detached' })
  const listed = page.getByRole('region', { name: 'Monitored artists' })
  await listed.getByRole('button', { name: 'Stop monitoring Justice' }).waitFor()
  await page.screenshot({ path: `${out}/wanted-add-artist.png` })

  step('searched again, Justice is already monitored; stopped, the list empties')
  await page.getByRole('main').getByRole('button', { name: 'Add an artist' }).first().click()
  await dialog.getByRole('textbox', { name: 'Artist name' }).fill('Justice')
  await dialog.getByRole('button', { name: 'Search' }).click()
  await dialog.getByRole('button', { name: /^Justice\b.*Already monitored/ }).first().waitFor({ timeout: 30_000 })
  await page.keyboard.press('Escape')
  await listed.getByRole('button', { name: 'Stop monitoring Justice' }).click()
  await listed.waitFor({ state: 'detached' })

  if (errors.length) throw new Error(`page errors: ${errors.join('; ')}`)
  console.log('wanted-add: ok')
} finally {
  await browser.close()
  musicbrainz.close()
}
