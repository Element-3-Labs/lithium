// "Because you watched…" on Discover, from what each person really watched:
// - Alex finishes Heat in the player: his Movies get "Because you watched Heat" (TMDB's recommendations, without the
//   film he has), and nothing for a film he never started; a show he follows does the same on Shows;
// - Sam, who watched nothing, has no such row; then he starts Night Sky, and gets his own, not Alex's;
// - Alex's kid is recommended only what suits her age;
// - TMDB without recommendations, or failing: the row is left out, the others stay.
// A recommendation opens with the keyboard alone.
// Usage: BASE_URL=http://localhost:18802 DB=…/lithium.db OUT_DIR=… node tests/e2e/because-you-watched.mjs
// The web build has a TMDB key. TMDB, which the page reads itself, is a stand-in here (page.route); every other outside host is closed.
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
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
const sql = (statement) => execFileSync('sqlite3', ['-cmd', '.timeout 5000', process.env.DB, statement]).toString().trim()

// ---- The stand-in TMDB ----
const entry = (id, title, rating = 'PG') => ({ id, title, name: title, release_date: '2001-01-01', first_air_date: '2001-01-01', vote_average: 8, vote_count: 10, rating })
const HEAT = 949
const SKY = 412756
const lists = {
  '/trending/movie/week': [entry(1, 'Everyone’s Film')],
  '/discover/movie': [entry(1, 'Everyone’s Film')],
  '/trending/tv/week': [entry(2, 'Everyone’s Show')],
  // Night Sky is in the library: left out.
  [`/movie/${HEAT}/recommendations`]: [entry(101, 'Thief', 'R'), entry(SKY, 'Night Sky'), entry(102, 'The Paper Chase', 'PG')],
  [`/movie/${SKY}/recommendations`]: [entry(103, 'Desert Road')],
  '/tv/1396/recommendations': [entry(104, 'Ozark')],
}
const films = Object.values(lists).flat()
let broken = false
const asked = []
async function tmdb(route) {
  const url = new URL(route.request().url())
  const path = url.pathname.replace(/^\/3/, '')
  asked.push(path)
  const [, kind, id, what] = path.split('/')
  const film = films.find((f) => String(f.id) === id)
  const body = lists[path]
    ? { results: lists[path], total_pages: 1 }
    : path === '/find/81189' ? { tv_results: [{ id: 1396 }] }
    : what === 'external_ids' ? { tvdb_id: 900000 + Number(id) }
    : what === 'release_dates' && film ? { results: [{ iso_3166_1: 'US', release_dates: [{ certification: film.rating }] }] }
    : kind === 'movie' && film && !what ? { ...film, overview: `About ${film.title}.`, genres: [], release_dates: { results: [{ iso_3166_1: 'US', release_dates: [{ certification: film.rating }] }] } }
    : null
  if (broken && path.endsWith('/recommendations')) return route.fulfill({ status: 503, json: {} })
  await route.fulfill({ status: body ? 200 : 404, json: body ?? {}, headers: { 'access-control-allow-origin': '*' } })
}

const alex = await session(base)
const libraries = await alex.get('/libraries')
const movies = libraries.find((l) => l.name === 'Movies').id
const inLibrary = Object.fromEntries((await alex.get(`/libraries/${movies}/items`)).items.map((i) => [i.title, i]))
const users = await alex.get('/users')
const idOf = (name) => users.find((u) => u.username === name).id
await alex.put(`/users/${idOf('sam')}/libraries`, { library_ids: libraries.map((l) => l.id) })
await alex.put(`/items/${inLibrary['Night Sky'].id}/rating`, { content_rating: 'PG' })

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const errors = []
async function signedIn(username) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  await context.route((url) => url.origin !== new URL(base).origin && url.protocol.startsWith('http'), (route) => route.abort())
  await context.route('https://api.themoviedb.org/**', tmdb)
  const page = await context.newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)
  return page
}
/** Discover's rows of a kind, once they're all there: `{ title: its tiles' names }`. */
async function discover(page, kind, general) {
  await page.goto(`${base}/discover?kind=${kind}`)
  await shown(page)
  await page.getByRole('main').getByRole('heading', { name: general }).waitFor()
  return page.getByRole('main').getByRole('heading', { level: 2 }).allInnerTexts()
}
const rowOf = (page, title) => page.getByRole('main').getByRole('region', { name: title })
async function play(page, item, until) {
  await page.goto(`${base}/items/${item.id}`)
  await page.getByRole('main').getByRole('button', { name: /^(Play|Resume|From the start)\b/ }).first().click()
  await until()
}

const pages = []
try {
  step('before anyone watched anything, no “Because you watched”')
  const page = await signedIn('alex')
  pages.push(page)
  let rows = await discover(page, 'movie', 'Trending this week')
  expect(!rows.some((r) => r.startsWith('Because')), `Alex, who watched nothing, is told: ${rows.filter((r) => r.startsWith('Because')).join(', ')}`)

  step('Alex watches Heat to its end: recommendations from it, without the film he has')
  await play(page, inLibrary.Heat, async () => {
    await page.waitForFunction(() => (document.querySelector('video')?.currentTime ?? 0) > 0.3, null, { timeout: 30_000 })
    for (let i = 0; i < 100 && !(await alex.get(`/items/${inLibrary.Heat.id}`)).watched; i++) await page.waitForTimeout(250)
  })
  expect((await alex.get(`/items/${inLibrary.Heat.id}`)).watched, 'Heat played to its end isn’t watched')
  rows = await discover(page, 'movie', 'Trending this week')
  expect(rows.filter((r) => r.startsWith('Because')).join() === 'Because you watched Heat', `after Heat, the rows are: ${rows.join(', ')}`)
  const heats = rowOf(page, 'Because you watched Heat')
  await heats.getByRole('link', { name: /Thief/ }).first().waitFor()
  await heats.getByRole('link', { name: /The Paper Chase/ }).first().waitFor()
  expect(!(await heats.getByRole('link', { name: /Night Sky/ }).count()), 'a film he has is recommended')
  await page.screenshot({ path: `${out}/because-movies.png`, fullPage: true })

  step('a recommendation opens with the keyboard')
  const paper = heats.getByRole('link', { name: /The Paper Chase/ }).first()
  await heats.getByRole('link', { name: /Thief/ }).first().focus()
  await page.keyboard.press('ArrowRight')
  expect(await paper.evaluate((e) => e === document.activeElement), '→ doesn’t go to the next recommendation')
  await page.keyboard.press('Enter')
  await page.waitForURL(`${base}/title/tmdb-102`)
  await page.getByText('Not in your libraries yet').waitFor()

  step('a show he’s following does the same on Shows')
  sql(`INSERT INTO user_item_state (user_id, item_id, watched, last_played_at) SELECT ${idOf('alex')}, e.id, 1, strftime('%Y-%m-%dT%H:%M:%SZ', 'now') FROM items e WHERE e.title = 'Pilot' AND e.kind = 'episode'`)
  rows = await discover(page, 'show', 'Trending this week')
  expect(rows.filter((r) => r.startsWith('Because')).join() === 'Because you watched Breaking Bad', `on Shows, the rows are: ${rows.join(', ')}`)
  await rowOf(page, 'Because you watched Breaking Bad').getByRole('link', { name: /Ozark/ }).first().waitFor()

  step('Sam has none, then his own once he starts Night Sky')
  const sam = await signedIn('sam')
  pages.push(sam)
  rows = await discover(sam, 'movie', 'Trending this week')
  expect(!rows.some((r) => r.startsWith('Because')), `Sam is told what others watched: ${rows.join(', ')}`)
  const sams = await session(base, 'sam')
  await play(sam, inLibrary['Night Sky'], async () => {
    await sam.waitForFunction(() => (document.querySelector('video')?.currentTime ?? 0) > 1, null, { timeout: 30_000 })
    await sam.evaluate(() => (document.querySelector('video').currentTime = 20))
    // Played (a short film keeps no resume, but the play counts).
    for (let i = 0; i < 100 && !(await sams.get(`/items/${inLibrary['Night Sky'].id}`)).last_played_at; i++) await sam.waitForTimeout(250)
  })
  rows = await discover(sam, 'movie', 'Trending this week')
  expect(rows.filter((r) => r.startsWith('Because')).join() === 'Because you watched Night Sky', `after Night Sky, Sam’s rows are: ${rows.join(', ')}`)
  await rowOf(sam, 'Because you watched Night Sky').getByRole('link', { name: /Desert Road/ }).first().waitFor()

  step('a kid is recommended only what suits her age')
  const uid = randomUUID()
  await alex.put(`/me/profiles/${uid}`, { display_name: 'Mia', max_age: 12, library_ids: [movies] })
  await alex.put(`/items/${inLibrary.Heat.id}/rating`, { content_rating: 'PG' })
  sql(`INSERT INTO user_item_state (user_id, item_id, watched, last_played_at) SELECT id, ${inLibrary.Heat.id}, 1, strftime('%Y-%m-%dT%H:%M:%SZ', 'now') FROM users WHERE uid = '${uid}'`)
  const kid = await signedIn('alex')
  pages.push(kid)
  await kid.goto(`${base}/profiles`)
  await kid.getByRole('button', { name: 'Mia' }).click()
  await kid.waitForURL(`${base}/`)
  await shown(kid)
  await discover(kid, 'movie', 'Popular')
  const mias = rowOf(kid, 'Because you watched Heat')
  await mias.getByRole('link', { name: /The Paper Chase/ }).first().waitFor()
  expect(!(await mias.getByText('Thief').count()), 'an R film is recommended to a kid')

  step('TMDB’s recommendations down: the row is left out, the others stay')
  broken = true
  rows = await discover(page, 'movie', 'Trending this week')
  expect(asked.at(-1) && !rows.some((r) => r.startsWith('Because')), `with no recommendations, the rows are: ${rows.join(', ')}`)
  await rowOf(page, 'Trending this week').getByRole('link', { name: /Everyone’s Film/ }).first().waitFor()

  expect(!errors.length, `page errors: ${errors.join('\n')}`)
  console.log('✓ because-you-watched')
} catch (e) {
  for (const [i, p] of pages.entries()) await p.screenshot({ path: `${out}/failed-${i}.png` }).catch(() => {})
  throw e
} finally {
  await browser.close()
}
