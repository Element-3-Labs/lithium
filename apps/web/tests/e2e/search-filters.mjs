// Search's filters: a kind (only those the libraries have), a decade and a streaming service, kept in the address;
// All finds albums and songs too, and a song found plays, naming its artist and album with links; Music has its own sections.
// The pills and the year are used with the keyboard alone.
// Usage: BASE_URL=http://localhost:18802 OUT_DIR=… node tests/e2e/search-filters.mjs
// The web build has a TMDB key. TMDB, which the page reads itself, is a stand-in here (context.route); every other outside host is closed.
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { session } from './fixture.mjs'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• ${text}`)
const expect = (ok, message) => {
  if (!ok) throw new Error(message)
}

// ---- The stand-in TMDB: two services, Heat (in the library) on Netflix, Heat Wave (not) on Prime Video ----
const NETFLIX = 8
const PRIME = 9
const services = [
  { provider_id: PRIME, provider_name: 'Prime Video', logo_path: null, display_priorities: { US: 2 } },
  { provider_id: NETFLIX, provider_name: 'Netflix', logo_path: null, display_priorities: { US: 1 } },
]
const film = (id, title, year) => ({ id, title, release_date: `${year}-01-01`, vote_average: 8, vote_count: 10, poster_path: null })
const streams = { '/movie/949/watch/providers': NETFLIX, '/movie/5001/watch/providers': PRIME }
async function tmdb(route) {
  const url = new URL(route.request().url())
  const path = url.pathname.replace(/^\/3/, '')
  const query = url.searchParams.get('query') ?? ''
  const body = path.startsWith('/watch/providers/')
    ? { results: services }
    : streams[path]
      ? { results: { US: { flatrate: [services.find((s) => s.provider_id === streams[path])] } } }
      : path === '/search/movie'
        ? { results: /heat/i.test(query) ? [film(949, 'Heat', 1995), film(5001, 'Heat Wave', 2022)] : [], total_pages: 1 }
        : path === '/search/tv'
          ? { results: [], total_pages: 1 }
          : null
  await route.fulfill({ status: body ? 200 : 404, json: body ?? {}, headers: { 'access-control-allow-origin': '*' } })
}

const alex = await session(base)
const libraryKinds = new Set((await alex.get('/libraries')).map((l) => l.kind))
const offered = ['All', ...[['movies', 'Movies'], ['shows', 'TV Shows'], ['music', 'Music'], ['other', 'Videos'], ['radio', 'Radio']].filter(([k]) => libraryKinds.has(k)).map(([, label]) => label)]

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
await context.route((url) => url.origin !== new URL(base).origin && url.protocol.startsWith('http'), (route) => route.abort())
await context.route('https://api.themoviedb.org/**', tmdb)
const page = await context.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const box = page.getByRole('searchbox', { name: 'Search every library' })
const kinds = page.getByRole('group', { name: 'Kind' })
const pill = (label) => kinds.getByRole('button', { name: label, exact: true })
const year = page.getByRole('combobox', { name: 'Year' })
const platform = page.getByRole('combobox', { name: 'Streaming on' })
const region = (name) => page.getByRole('region', { name, exact: true })
const pressed = (label) => kinds.locator('button[aria-pressed="true"]', { hasText: label }).waitFor({ timeout: 5000 })

step('sign in')
await page.goto(`${base}/login`)
await page.getByLabel('Username').fill('alex')
await page.getByLabel('Password').fill('a long password')
await page.getByRole('button', { name: 'Sign in' }).click()
await page.waitForURL(`${base}/`)
await shown(page)

step('the kinds offered are All and those the libraries have, All chosen')
await page.goto(`${base}/search`)
await shown(page)
await kinds.waitFor()
const labels = await kinds.getByRole('button').allInnerTexts()
expect(JSON.stringify(labels) === JSON.stringify(offered), `kinds offered: ${labels.join(', ')}; expected ${offered.join(', ')}`)
await pressed('All')
await platform.waitFor()

step('All finds an album in its own row, with its artist')
await box.fill('Discovery')
await region('Albums').getByRole('link', { name: /Discovery/ }).waitFor()

step('All finds a song: it names its artist and album with links, and plays')
await box.fill('One More')
const songs = region('Songs')
await songs.getByText('One More Time').waitFor()
await songs.getByRole('link', { name: 'Daft Punk' }).waitFor()
await songs.getByRole('link', { name: 'Discovery' }).waitFor()
await page.screenshot({ path: `${out}/search-filters-all.png` })
await songs.getByRole('button', { name: 'Play One More Time' }).click()
await songs.getByRole('button', { name: 'Pause One More Time' }).waitFor()
await songs.getByRole('button', { name: 'Pause One More Time' }).click()

step('keys: from All, Right and Enter choose Music: Artists, Albums and Songs')
await pill('All').focus()
for (let i = 0; i < offered.indexOf('Music'); i++) await page.keyboard.press('ArrowRight')
expect(await pill('Music').evaluate((el) => el === document.activeElement), 'Right from All did not reach Music')
await page.keyboard.press('Enter')
await page.waitForURL(/kind=music/)
await pressed('Music')
await region('Songs').getByText('One More Time').waitFor()
expect(!(await region('Artists').count()), 'an Artists section for a query no artist matches')
await box.fill('Daft')
await region('Artists').getByRole('link', { name: /Daft Punk/ }).waitFor()
await page.screenshot({ path: `${out}/search-filters-music.png` })

step('MusicBrainz not answering: the page says so, not "nothing matches"; Try again finds the band')
// A stand-in MusicBrainz, failing first (502: a busy 503 would be retried for half a minute).
let musicbrainzUp = false
await context.route('https://musicbrainz.org/ws/2/**', (route) => {
  const headers = { 'access-control-allow-origin': '*' }
  if (!musicbrainzUp) return route.fulfill({ status: 502, json: { error: 'busy' }, headers })
  const artists = new URL(route.request().url()).pathname.endsWith('/artist')
  return route.fulfill({ status: 200, headers, json: artists ? { artists: [{ id: '078a9376-3c04-4280-b7d7-b20e158f345d', name: 'A Perfect Circle' }] } : { 'release-groups': [], count: 0 } })
})
await box.fill('A Perfect Circle')
await page.getByText('MusicBrainz didn’t answer (it’s busy right now), so titles you could add aren’t shown.').waitFor({ timeout: 20000 })
expect(!(await page.getByText('Nothing matches “A Perfect Circle”.', { exact: true }).count()), 'said nothing matches while MusicBrainz didn’t answer')
await page.screenshot({ path: `${out}/search-filters-musicbrainz-busy.png` })
musicbrainzUp = true
await page.getByRole('button', { name: 'Try again' }).click()
await page.getByRole('link', { name: /A Perfect Circle/ }).first().waitFor({ timeout: 20000 })
expect(!(await page.getByText(/didn’t answer/).count()), 'still says MusicBrainz didn’t answer once it did')
await box.fill('Daft')

step('Movies: the film in the library, and one more from TMDB')
await pill('Movies').click()
await box.fill('Heat')
await page.waitForURL(/kind=movie/)
const own = region('In your libraries')
await own.getByRole('link', { name: /Heat/ }).waitFor()
await region('More titles').getByRole('link', { name: /Heat Wave/ }).waitFor()
expect(!(await songs.count()), 'songs under Movies')

step('keys: the 1990s keep Heat (1995) and leave Heat Wave (2022) out')
await year.focus()
await page.keyboard.press('Enter')
await page.getByRole('option', { name: '1990s' }).waitFor()
while (!(await page.getByRole('option', { name: '1990s' }).evaluate((el) => el.hasAttribute('data-highlighted')))) await page.keyboard.press('ArrowDown')
await page.keyboard.press('Enter')
await page.waitForURL(/year=1990s/)
await own.getByRole('link', { name: /Heat/ }).waitFor()
await region('More titles').waitFor({ state: 'detached' })

step('the filters stay in the address: open Heat, Back')
await own.getByRole('link', { name: /Heat/ }).click()
await page.waitForURL(/\/title\//)
await page.goBack()
await page.waitForURL(/kind=movie/)
await shown(page)
expect((await box.inputValue()) === 'Heat', 'the query is lost after Back')
await pressed('Movies')
expect((await year.innerText()).includes('1990s'), 'the year is lost after Back')
await own.getByRole('link', { name: /Heat/ }).waitFor()

step('a decade with nothing says so, with the filters')
await year.click()
await page.getByRole('option', { name: '2010s' }).click()
await page.getByText('Nothing matches “Heat” with these filters.').waitFor({ timeout: 20000 })

step('Netflix keeps Heat, which streams there, with the JustWatch credit; music isn’t offered')
await year.click()
await page.getByRole('option', { name: 'Any year' }).click()
await platform.click()
await page.getByRole('option', { name: 'Netflix' }).click()
await page.waitForURL(/platform=8/)
await own.getByRole('link', { name: /Heat/ }).waitFor({ timeout: 20000 })
await page.getByText('Where titles stream: JustWatch, through TMDB.').waitFor()
expect(!(await region('More titles').count()), 'Heat Wave, on Prime Video, kept with Netflix')
expect(!(await pill('Music').count()), 'Music offered with a streaming service')
await page.screenshot({ path: `${out}/search-filters-platform.png` })

step('Prime Video: Heat Wave, not Heat')
await platform.click()
await page.getByRole('option', { name: 'Prime Video' }).click()
await page.waitForURL(/platform=9/)
await region('More titles').getByRole('link', { name: /Heat Wave/ }).waitFor({ timeout: 20000 })
expect(!(await own.count()), 'Heat kept with Prime Video')

expect(!errors.length, `page errors:\n${errors.join('\n')}`)
console.log('✓ search filters test passed')
await browser.close()
