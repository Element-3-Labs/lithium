// Wanted: Alex adds a movie and a show to his wanted list from TMDB and TVmaze, and follows an
// artist from their page, whose new albums then join Wanted. Each shows on the Wanted page, music as
// one artist tile each (opened, their wanted albums and their monitoring). He adds an album by an
// artist of his library (its picture and page come along), then follows an artist who isn't in his
// library (Justice), found on MusicBrainz from Add an artist. The search above the list filters it.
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

// MusicBrainz: Justice, found by name and by id; one album, Homework by Daft Punk, found by its title.
// The artists' checks find no albums.
const JUSTICE = { id: 'e2e-justice', name: 'Justice', score: 100, disambiguation: 'French electronic duo', 'life-span': { begin: '2003' } }
const HOMEWORK = { id: 'e2e-homework', title: 'Homework', score: 100, 'first-release-date': '1997-01-20', 'artist-credit': [{ name: 'Daft Punk', joinphrase: '' }] }
const musicbrainz = createServer((request, response) => {
  const url = new URL(request.url, 'http://musicbrainz')
  const answer = (status, body) => response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))
  if (url.pathname === '/artist') return answer(200, { artists: (url.searchParams.get('query') ?? '').includes('Justice') ? [JUSTICE] : [] })
  if (url.pathname === `/artist/${JUSTICE.id}`) return answer(200, JUSTICE)
  if (url.pathname === '/release-group') {
    const query = url.searchParams.get('query') ?? ''
    return answer(200, { 'release-groups': query.includes('Homework') && !query.includes('arid:') ? [HOMEWORK] : [] })
  }
  if (url.pathname === `/release-group/${HOMEWORK.id}`) return answer(200, HOMEWORK)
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

  step('the Wanted page lists all three, the artist as a tile')
  await page.goto(`${wanted}?kind=movie`)
  await page.getByRole('main').getByText('The Matrix').first().waitFor()
  await page.goto(`${wanted}?kind=show`)
  await page.getByRole('main').getByText('The Wire').first().waitFor()
  await page.goto(`${wanted}?kind=album`)
  const artists = page.getByRole('list', { name: 'Artists' })
  await artists.getByRole('link', { name: /^Daft Punk\b/ }).waitFor()
  await page.screenshot({ path: `${out}/wanted-add-artists.png` })

  step('opened, the artist says they are monitored; stopped there, the artist page says so')
  await artists.getByRole('link', { name: /^Daft Punk\b/ }).click()
  const view = page.getByRole('region', { name: 'Daft Punk' })
  await view.getByText(/^Monitored:/).waitFor()
  await view.getByRole('button', { name: 'Stop monitoring' }).click()
  // No albums wanted and no longer monitored: back to the artists.
  await view.waitFor({ state: 'detached' })
  await page.goto(`${base}/title/s-${key}-${artist}`)
  await page.getByRole('switch', { name: 'Monitored', checked: false }).waitFor()

  step('an album by an artist of the library: its tile has their picture, its name their page')
  await page.goto(wanted)
  await add('Music', /Add an album/, 'album', 'Homework', 'Homework')
  await page.goto(`${wanted}?kind=album`)
  const tile = artists.getByRole('link', { name: /^Daft Punk\b.*1 album wanted/ })
  await tile.waitFor()
  const src = await tile.locator('img').getAttribute('src')
  // The library's picture (theirs, or their newest album's), not the wanted album's cover.
  if (!src?.includes('/api/v1/items/')) throw new Error(`the artist tile's picture isn't from the library: ${src}`)
  await tile.click()
  const daft = page.getByRole('region', { name: 'Daft Punk' })
  await daft.getByText(/^Not monitored/).waitFor()
  await daft.getByRole('link', { name: /^Homework\b/ }).waitFor()
  await page.screenshot({ path: `${out}/wanted-add-artist-albums.png` })
  await daft.getByRole('heading').getByRole('link', { name: 'Daft Punk' }).click()
  await page.waitForURL(new RegExp(`/title/s-.*-${artist}$`))
  await page.goBack()
  await page.getByRole('link', { name: 'All artists' }).click()
  await artists.waitFor()

  step('the search above the list filters it as you type, kept in the address and across kinds')
  await page.goto(`${wanted}?kind=movie`)
  const search = page.getByRole('searchbox', { name: 'Search Wanted' })
  await search.focus()
  await page.keyboard.type('mat')
  // Kept in the address, in place (no page load).
  const address = (kind) => page.waitForFunction((kind) => new URLSearchParams(location.search).get('q') === 'mat' && new URLSearchParams(location.search).get('kind') === kind, kind)
  await address('movie')
  await page.getByRole('main').getByRole('link', { name: /^The Matrix\b/ }).waitFor()
  await page.getByRole('navigation', { name: 'Kind' }).getByRole('link', { name: 'Shows' }).click()
  await address('show')
  await page.getByText('Nothing wanted matches “mat”.').waitFor()
  await page.screenshot({ path: `${out}/wanted-add-search-none.png` })
  await page.getByRole('button', { name: 'Clear search' }).click()
  await page.getByRole('main').getByRole('link', { name: /^The Wire\b/ }).waitFor()
  if (new URL(page.url()).searchParams.has('q')) throw new Error(`Clear search left the search in the address: ${page.url()}`)
  // An artist is found by one of their albums.
  await page.goto(`${wanted}?kind=album`)
  await search.fill('homework')
  await artists.getByRole('link', { name: /^Daft Punk\b/ }).waitFor()
  await search.fill('zzz')
  await page.getByText('Nothing wanted matches “zzz”.').waitFor()
  await search.fill('')
  await artists.getByRole('link', { name: /^Daft Punk\b/ }).waitFor()

  step('Add an artist on the Music tab: Justice, from MusicBrainz, new albums only')
  await page.getByRole('main').getByRole('button', { name: 'Add an artist' }).first().click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox', { name: 'Artist name' }).fill('Justice')
  await dialog.getByRole('button', { name: 'Search' }).click()
  await dialog.getByRole('button', { name: /^Justice\b/ }).first().click({ timeout: 30_000 })
  await dialog.getByRole('radio', { name: 'Only new albums, from now on' }).check()
  await page.screenshot({ path: `${out}/wanted-add-artist-dialog.png` })
  await dialog.getByRole('button', { name: 'Add artist', exact: true }).click()
  await dialog.waitFor({ state: 'detached' })
  await artists.getByRole('link', { name: /^Justice\b.*New albums/ }).waitFor()
  await page.screenshot({ path: `${out}/wanted-add-artist.png` })

  step('searched again, Justice is already monitored; stopped from their tile, it goes')
  await page.getByRole('main').getByRole('button', { name: 'Add an artist' }).first().click()
  await dialog.getByRole('textbox', { name: 'Artist name' }).fill('Justice')
  await dialog.getByRole('button', { name: 'Search' }).click()
  await dialog.getByRole('button', { name: /^Justice\b.*Already monitored/ }).first().waitFor({ timeout: 30_000 })
  await page.keyboard.press('Escape')
  await artists.getByRole('link', { name: /^Justice\b/ }).click()
  await page.getByRole('region', { name: 'Justice' }).getByRole('button', { name: 'Stop monitoring' }).click()
  await artists.getByRole('link', { name: /^Justice\b/ }).waitFor({ state: 'detached' })
  await artists.getByRole('link', { name: /^Daft Punk\b/ }).waitFor()

  if (errors.length) throw new Error(`page errors: ${errors.join('; ')}`)
  console.log('wanted-add: ok')
} finally {
  await browser.close()
  musicbrainz.close()
}
