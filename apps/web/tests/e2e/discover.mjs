// Discover: Rita browses movie, show and music rows, opens titles no server has, requests them, and
// finds them under Requests; a title that is here opens its normal page. She plays an album's track
// preview, searches, opens a row's "Show all" page and comes back with Back; a show lists its seasons.
// Usage: BASE_URL=http://localhost:18802 DB=…/lithium.db BROWSERS=chrome,webkit OUT_DIR=… node tests/e2e/discover.mjs
// The web build has a TMDB key (VITE_TMDB_KEY). The server has an `alex` owner, a `rita` user and a
// Music library with Daft Punk's Discovery, and TV shows (Severance, Breaking Bad, The Bear).
// TMDB, TVmaze, ListenBrainz, MusicBrainz and iTunes are live.
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { chromium, webkit } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const db = process.env.DB
const out = process.env.OUT_DIR ?? '.impeccable/review'
const browsers = (process.env.BROWSERS ?? 'chrome,webkit').split(',')
mkdirSync(out, { recursive: true })
const sql = (statement) => execFileSync('sqlite3', ['-cmd', '.timeout 5000', db, statement]).toString().trim()

async function signIn(page, username, password) {
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)
}

/** Covers come from the Cover Art Archive through archive.org: give them a moment before a screenshot. */
const covers = (page) =>
  page.waitForFunction(() => [...document.querySelectorAll('main img')].some((i) => i.complete && i.naturalWidth > 0), null, { timeout: 20000 }).catch(() => {})

/** A tile in `where` shows a TMDB rating pill ("Rated 7.4 out of 10"). */
async function hasRating(where) {
  const mark = where.getByRole('img', { name: /^Rated \d+\.\d out of 10$/ }).first()
  await mark.waitFor({ timeout: 30000 })
  if (!/^\d+\.\d$/.test((await mark.textContent()).trim())) throw new Error(`the rating pill reads “${await mark.textContent()}”`)
}

/** Every rated tile in `where` is rated at least `min` (once some show). */
async function allRatedAtLeast(where, min) {
  const marks = where.getByRole('img', { name: /^Rated \d+\.\d out of 10$/ })
  await marks.first().waitFor({ timeout: 30000 })
  for (const label of await marks.evaluateAll((all) => all.map((m) => m.getAttribute('aria-label')))) {
    if (Number(label.match(/[\d.]+/)[0]) < min) throw new Error(`a tile reads “${label}” with a minimum of ${min}`)
  }
}

async function run(name) {
  let current = ''
  const step = (text) => console.log(`• [${name}] ${(current = text)}`)
  sql(`DELETE FROM requests`)
  sql(`UPDATE users SET requests = 'allowed' WHERE username = 'rita'`)
  const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
  const errors = []

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const rita = await context.newPage()
  rita.on('pageerror', (e) => errors.push(`${current} @ ${rita.url()}: ${e.message}\n${e.stack}`))
  // ListenBrainz rate-limits shared CI machines: after many calls it may refuse the trending lists.
  let listenBrainzRefused = false
  rita.on('response', (r) => r.url().includes('listenbrainz.org') && r.status() >= 400 && (listenBrainzRefused = true))
  rita.on('requestfailed', (r) => r.url().includes('listenbrainz.org') && (listenBrainzRefused = true))
  // MusicBrainz refuses busy addresses too, then answers again a moment later.
  let musicBrainzRefused = false
  // Asked through the server, which answers 503 when MusicBrainz stays busy.
  const fromMusicBrainz = (url) => url.includes('musicbrainz.org') || url.includes('/api/v1/musicbrainz')
  rita.on('response', (r) => fromMusicBrainz(r.url()) && r.status() >= 400 && (musicBrainzRefused = true))
  rita.on('requestfailed', (r) => fromMusicBrainz(r.url()) && r.failure()?.errorText !== 'net::ERR_ABORTED' && (musicBrainzRefused = true))
  // Refused calls are tried again after the wait ListenBrainz asks for (a few times), so its rows rarely miss.
  await context.route(/^https:\/\/api\.listenbrainz\.org\//, async (route) => {
    for (let i = 0; ; i++) {
      const answer = await route.fetch().catch(() => null)
      if (answer && (answer.status() < 400 || i === 4)) return route.fulfill({ response: answer })
      listenBrainzRefused = true // Waiting for it may take longer than a step does.
      if (!answer && i === 4) return route.abort()
      const wait = Math.min(10, Number(answer?.headers()['x-ratelimit-reset-in'] ?? 1) + 1)
      await new Promise((done) => setTimeout(done, wait * 1000))
    }
  })
  await signIn(rita, 'rita', 'a long password')
  const nav = rita.getByRole('navigation', { name: 'Main' })

  /**
   * Opens the first title of `row` that isn't here or asked for (with the keyboard), and requests it.
   * The server looks the title up itself: without its own TMDB key it refuses movies, and says so.
   */
  async function requestFrom(row, label, refused) {
    // Tiles (not the "Show all" link) that aren't here or asked for.
    const tiles = row.getByRole('link').filter({ has: rita.locator('p') }).filter({ hasNotText: /Available|Requested/ })
    const listed = rita.url()
    let title
    for (let n = 0; ; n++) {
      const tile = tiles.nth(n)
      title = (await tile.locator('p').first().textContent()).trim()
      await tile.focus()
      await rita.keyboard.press('Enter')
      const unknown = rita.getByText('This isn’t available')
      await rita
        .getByText('Not in your libraries yet')
        .or(unknown)
        .first()
        // MusicBrainz, when busy, is tried again for about half a minute.
        .waitFor({ timeout: 60000 })
        .catch(async (e) => {
          await rita.screenshot({ path: `${out}/discover-${name}-${label}-failed.png` })
          throw e
        })
      if (!(await unknown.isVisible())) break
      // TMDB's trends may hold a show TVmaze doesn't know yet: the next one, then.
      console.log(`• [${name}] “${title}” is unknown to its provider (${new URL(rita.url()).pathname})`)
      if (n === 4) throw new Error('five titles in a row are unknown to their provider')
      await rita.goto(listed)
      await tiles.first().waitFor({ timeout: 30000 })
    }
    // The tile's name is TMDB's, the page's may be TVmaze's ("Maxton Hall – The World Between Us" and "Maxton Hall"): one
    // holds the other. The request keeps the page's.
    const heading = (await rita.getByRole('heading', { level: 1 }).first().textContent()).trim()
    // Accents aside: one may write "Eşref Tek", the other "Esref Tek" or "Eshref Tek".
    const plain = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replaceAll('sh', 's')
    if (!plain(title).includes(plain(heading)) && !plain(heading).includes(plain(title))) throw new Error(`the page is “${heading}”, the tile “${title}”`)
    await covers(rita)
    await rita.screenshot({ path: `${out}/discover-${name}-${label}-not-here.png` })
    if (label === 'show') {
      await rita.getByRole('heading', { name: 'Seasons' }).waitFor()
      await rita.screenshot({ path: `${out}/discover-${name}-show-seasons.png`, fullPage: true })
    }
    await rita.getByRole('button', { name: 'Request to add', exact: true }).click()
    const dialog = rita.getByRole('dialog')
    await dialog.getByRole('button', { name: 'Send my request' }).click()
    if (refused) {
      await dialog.getByRole('alert').getByText(refused).waitFor()
      await rita.screenshot({ path: `${out}/discover-${name}-${label}-refused.png` })
      await dialog.getByRole('button', { name: 'Cancel' }).click()
      return null
    }
    await rita.getByText('Waiting for an answer').waitFor()
    return heading
  }

  step('Rita opens Discover → Movies')
  await nav.getByRole('link', { name: 'Discover' }).click()
  const trending = rita.getByRole('region', { name: 'Trending this week' })
  await trending.waitFor({ timeout: 30000 })
  await rita.getByRole('navigation', { name: 'Genre' }).waitFor()
  await covers(rita)
  await rita.screenshot({ path: `${out}/discover-${name}-movies.png` })
  step('the row’s tiles show their rating on the artwork')
  await hasRating(trending)
  step('she requests a film that isn’t here')
  const serverKey = sql(`SELECT count(*) FROM settings WHERE key = 'tmdb_api_key' AND value != ''`) === '1'
  const film = await requestFrom(trending, 'movie', serverKey ? null : /TMDB key/)
  await rita.screenshot({ path: `${out}/discover-${name}-movie-requested.png` })

  step('Shows: she requests a show (by its TVmaze id)')
  await rita.goto(`${base}/discover?kind=show`)
  await trending.waitFor({ timeout: 30000 })
  await covers(rita)
  await rita.screenshot({ path: `${out}/discover-${name}-shows.png` })
  const series = await requestFrom(trending, 'show')

  // Discover's music is MetaBrainz's (ListenBrainz's charts, MusicBrainz's search), asked from the browser.
  // When a music step fails while MetaBrainz refuses calls, answers with its bot check or not at all, the step can't pass
  // anywhere: it says so and the test goes on. While MetaBrainz answers, a failure is a failure.
  const needsMetaBrainz = async (what, steps) => {
    listenBrainzRefused = musicBrainzRefused = false
    try {
      await steps()
    } catch (error) {
      const up = !listenBrainzRefused && !musicBrainzRefused && await rita.evaluate(async () => {
        for (const url of ['https://api.listenbrainz.org/1/stats/sitewide/release-groups?range=week&count=40', 'https://musicbrainz.org/ws/2/release-group?query=ok%20computer&fmt=json&limit=1']) {
          const r = await fetch(url).catch(() => null)
          if (!r?.ok || !(r.headers.get('content-type') ?? '').includes('json')) return false
        }
        return true
      })
      if (up) throw error
      console.log(`• [${name}] skipped: ${what} (MetaBrainz isn’t answering)`)
    }
  }
  const albums = rita.getByRole('region', { name: 'Trending albums' })
  let album
  await needsMetaBrainz('the music rows and their album', async () => {
    step('Music: rows render')
    await rita.goto(`${base}/discover`)
    await rita.getByRole('navigation', { name: 'Kind' }).getByRole('button', { name: 'Music' }).click()
    // ListenBrainz can miss one answer and give the next: the page is loaded once more.
    await albums.waitFor({ timeout: 30000 }).catch(async () => {
      await rita.goto(`${base}/discover?kind=music`)
      await albums.waitFor({ timeout: 30000 })
    })
    await rita.getByRole('heading', { name: 'Top artists' }).waitFor()
    await covers(rita)
    await rita.screenshot({ path: `${out}/discover-${name}-music.png` })
    step('she requests an album')
    album = await requestFrom(albums, 'album')

    step('the album lists its tracks like a library album, and a preview plays in the bar')
    await rita.getByRole('heading', { name: 'Tracks' }).waitFor({ timeout: 30000 })
    const tracks = rita.getByRole('list').filter({ has: rita.locator('button[aria-pressed]') }).last()
    const play = tracks.locator('button[aria-pressed]:not([disabled])').first()
    await play.waitFor({ timeout: 30000 })
    // The same row as a library album: one control and a length; its menu opens by right-click, no "⋯".
    const row = play.locator('xpath=ancestor::li[1]')
    if ((await row.getByRole('button', { name: /^More for / }).count()) !== 0) throw new Error('a Discover track row should have no "⋯"')
    const label = await play.getAttribute('aria-label')
    if (!/\(preview\)$/.test(label ?? '')) throw new Error(`row label: ${label}`)
    await play.click()
    const bar = rita.getByRole('region', { name: /^Now playing: .*\(preview\)$/ })
    await bar.getByText('Preview').waitFor()
    await rita.waitForFunction(() => {
      const audio = document.querySelector('audio')
      // Playing for real: the preview's time moves.
      return !!audio?.src && !audio.paused && audio.currentTime > 0
    }, null, { timeout: 20000 })
    await play.click()
    await rita.waitForFunction(() => document.querySelector('audio')?.paused === true)
    await rita.screenshot({ path: `${out}/discover-${name}-album-tracks.png` })
    await bar.getByRole('button', { name: 'Stop and close the player' }).click()

    step('Show all opens the row’s page, and Back returns')
    await rita.goto(`${base}/discover?kind=music`)
    await albums.getByRole('link', { name: 'Show all: Trending albums' }).click()
    await rita.waitForURL(/\/discover\/albums\?kind=music/)
    await shown(rita)
    await rita.getByRole('heading', { level: 1, name: 'Trending albums' }).waitFor()
    await rita.getByRole('main').getByRole('listitem').first().waitFor({ timeout: 30000 })
    await covers(rita)
    await rita.screenshot({ path: `${out}/discover-${name}-row-page.png` })
    await rita.getByRole('button', { name: 'Back' }).click()
    await albums.waitFor({ timeout: 30000 })
  })

  step('she keeps only titles rated 8 or more, and the choice stays')
  await rita.goto(`${base}/discover?kind=movie`)
  const minimum = rita.getByRole('navigation', { name: 'Minimum rating' })
  await minimum.getByRole('button', { name: '8+' }).click()
  const popular = rita.getByRole('region', { name: 'Popular' })
  await popular.waitFor({ timeout: 30000 })
  await allRatedAtLeast(popular, 8)
  // Trending can't be filtered: the rows come from TMDB's discover instead.
  if (await rita.getByRole('region', { name: 'Trending this week' }).count()) throw new Error('Trending still shows with a minimum rating')
  await rita.screenshot({ path: `${out}/discover-${name}-min-rating.png` })
  await rita.reload()
  await shown(rita)
  await minimum.getByRole('button', { name: '8+', pressed: true }).waitFor()
  await popular.getByRole('link', { name: 'Show all: Popular' }).click()
  await rita.getByRole('heading', { level: 1, name: 'Popular' }).waitFor()
  await allRatedAtLeast(rita.getByRole('main'), 8)
  await rita.goto(`${base}/discover?kind=movie`)
  await minimum.getByRole('button', { name: 'Any rating' }).click()
  await rita.getByRole('region', { name: 'Trending this week' }).waitFor({ timeout: 30000 })

  step('a TMDB row’s page loads more titles as she scrolls')
  await rita.goto(`${base}/discover/trending?kind=movie`)
  const tiles = rita.getByRole('main').getByRole('listitem')
  await tiles.first().waitFor({ timeout: 30000 })
  step('the row’s page shows the ratings too')
  await hasRating(rita.getByRole('main'))
  const first = await tiles.count()
  await rita.getByRole('button', { name: /Load more|Loading…/ }).scrollIntoViewIfNeeded()
  await rita.waitForFunction((n) => document.querySelectorAll('main li').length > n, first, { timeout: 30000 })
  await rita.screenshot({ path: `${out}/discover-${name}-endless.png` })
  await rita.goto(`${base}/discover?kind=music`)

  await needsMetaBrainz('the music search', async () => {
    step('she searches music')
    await rita.getByRole('searchbox', { name: 'Search albums and artists' }).fill('OK Computer')
    await rita.getByRole('heading', { name: '“OK Computer”', exact: false }).waitFor()
    await rita.getByRole('main').getByRole('link', { name: /OK Computer/ }).first().waitFor({ timeout: 60000 })
    await covers(rita)
    await rita.screenshot({ path: `${out}/discover-${name}-search.png` })
  })

  step('all three are under Requests')
  await nav.getByRole('link', { name: 'Requests' }).click()
  await rita.getByRole('heading', { name: 'What you asked for' }).waitFor()
  for (const title of [film, series, album].filter(Boolean)) await rita.locator('li', { hasText: title }).first().getByText('Waiting for an answer').waitFor()
  await rita.screenshot({ path: `${out}/discover-${name}-requests.png` })

  if (album) await needsMetaBrainz('the album marked requested', async () => {
    step('back on Discover, the album says it was requested')
    await rita.goto(`${base}/discover?kind=music`)
    await albums.getByRole('link', { name: new RegExp(album.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) }).first().getByText('Requested').waitFor({ timeout: 30000 })
  })

  step('a title that is here opens its normal page')
  const admin = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  admin.on('pageerror', (e) => errors.push(`admin ${current} @ ${admin.url()}: ${e.message}\n${e.stack}`))
  await signIn(admin, 'alex', 'a long password')
  // Home's own loads, cut short by leaving it at once, would end in WebKit's "Load failed".
  await admin.waitForLoadState('networkidle')
  const discovery = sql(`SELECT json_extract(external_ids, '$.musicbrainz') FROM items WHERE kind = 'album' AND title = 'Discovery'`)
  await admin.goto(`${base}/title/mb-${discovery}`)
  await admin.getByRole('heading', { level: 1, name: 'Discovery' }).waitFor()
  await admin.getByRole('heading', { name: 'Tracks' }).waitFor()
  if (await admin.getByText('Not in your libraries yet').count()) throw new Error('a title that is here shows the not-here view')

  step('a show TVmaze doesn’t list yet opens from TMDB, and says why it can’t be requested')
  // TVmaze doesn't know it; TMDB (direct with the app's key, or through the server) has it.
  const tmdbShow = {
    '/find/484572': { tv_results: [{ id: 338549 }] },
    '/tv/338549/season/1': { episodes: [{ season_number: 1, episode_number: 1, name: 'Épisode 1', air_date: '2026-11-20' }] },
    '/tv/338549': { name: 'Mascarade', first_air_date: '2026-11-20', overview: 'Un jeu télévisé.', poster_path: null, genres: [], seasons: [{ season_number: 1, air_date: '2026-11-20' }], external_ids: { imdb_id: 'tt43620104' } },
  }
  const answerTmdb = (route) => {
    const url = new URL(route.request().url())
    const path = url.pathname.startsWith('/api/v1/tmdb') ? url.searchParams.get('path') : url.pathname.replace(/^\/3/, '')
    const body = tmdbShow[path]
    return body ? route.fulfill({ json: body }) : route.continue()
  }
  await admin.route(/api\.tvmaze\.com\/lookup\/shows/, (route) => route.fulfill({ status: 404, body: '' }))
  await admin.route(/api\.themoviedb\.org\/3\/(find\/484572|tv\/338549)/, answerTmdb)
  await admin.route(/\/api\/v1\/tmdb\?/, answerTmdb)
  await admin.goto(`${base}/title/thetvdb-484572`)
  await admin.getByRole('heading', { level: 1, name: 'Mascarade' }).waitFor()
  await admin.getByText('It can be requested once TVmaze lists it.').waitFor()
  await admin.getByText('Épisode 1').first().waitFor()
  if (await admin.getByRole('button', { name: 'Request to add' }).count()) throw new Error('a show TVmaze doesn’t list offers a request')
  await admin.screenshot({ path: `${out}/discover-${name}-show-without-tvmaze.png` })
  await admin.unrouteAll()

  step('a library show says what airs next, when TVmaze knows')
  const shows = sql(`SELECT json_extract(external_ids, '$.thetvdb') FROM items WHERE kind = 'show' AND json_extract(external_ids, '$.thetvdb') IS NOT NULL`).split('\n').filter(Boolean)
  let airing = 0
  for (const tvdb of shows) {
    await admin.goto(`${base}/title/thetvdb-${tvdb}`)
    await admin.getByRole('heading', { level: 1 }).waitFor()
    const line = admin.getByText(/Next episode:|premieres|announced/).first()
    if (await line.waitFor({ timeout: 8000 }).then(() => true, () => false)) {
      airing++
      await admin.screenshot({ path: `${out}/discover-${name}-library-next-${tvdb}.png` })
    }
  }
  console.log(`  ${airing} of ${shows.length} library shows have something airing next`)

  step('phone width')
  await rita.setViewportSize({ width: 390, height: 844 })
  listenBrainzRefused = false
  await rita.goto(`${base}/discover?kind=music`)
  if (await albums.waitFor({ timeout: 30000 }).then(() => true, (e) => { if (!listenBrainzRefused) throw e; return false })) {
    await covers(rita)
    await rita.screenshot({ path: `${out}/discover-${name}-phone.png` })
  } else console.log('  ListenBrainz refused this machine: the phone check is skipped')

  if (errors.length) throw new Error(errors.join('\n'))
  await browser.close()
  console.log(`✓ [${name}] discover`)
}

for (const name of browsers) await run(name)
