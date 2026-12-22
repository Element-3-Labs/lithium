// No account, no tracking: a person signs in on a fresh browser and opens every main page, settings and server pages
// included, with each request that leaves for another address than the server's recorded (and answered here: nothing
// goes out). Each must be one the docs or the press of a button explain; none may carry who they are.
// - with the internet down: every page opens, a film plays, Discover says what it can't reach;
// - Discover, a film and an album no server has: TMDB, TVmaze, ListenBrainz, MusicBrainz, iTunes and their pictures;
// - only once pressed: the trailer (YouTube), "Check for updates" (GitHub), "Send" (lithium.stream).
// What the server itself contacts isn't seen here: docs/networking lists it.
// Usage: BASE_URL=http://localhost:18802 MUSICBRAINZ_PORT=<the server's MusicBrainz> OUT_DIR=… node tests/e2e/no-tracking.mjs
// The web build has a TMDB key (VITE_TMDB_KEY), and the server the fixture's libraries. MusicBrainz, which the
// apps read through the server, is answered here too.
import { mkdirSync } from 'node:fs'
import { createServer } from 'node:http'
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

// ---- Who may be contacted, where, and why ----
const UPCOMING = { 'api.themoviedb.org': 'upcoming movies', 'api.tvmaze.com': 'this week’s episodes', 'api.listenbrainz.org': 'new albums', 'musicbrainz.org': 'their details' }
const PICTURES = { 'image.tmdb.org': 'posters', 'static.tvmaze.com': 'posters', 'coverartarchive.org': 'covers' }
const TITLE = {
  'api.tvmaze.com': 'a show’s next episode',
  // Not asked for by the person: Chrome looks for Chromecasts on a title's page, to offer "Play on…".
  'www.gstatic.com': 'Google’s Cast SDK',
}
const allowed = (path) => {
  if (path === '/' || path === '/calendar') return { ...UPCOMING, ...PICTURES }
  if (path === '/discover') return { ...UPCOMING, ...PICTURES }
  if (path === '/search') return { 'api.themoviedb.org': 'titles no server has', 'api.tvmaze.com': 'shows no server has', 'musicbrainz.org': 'music no server has', ...PICTURES }
  if (path.startsWith('/title/')) return TITLE
  return {}
}

// ---- The outside, answered here ----
const DUSK = { id: 424242, title: 'Dusk', release_date: '2001-05-04', overview: 'The light goes.', poster_path: '/dusk.jpg', genres: [], videos: { results: [{ site: 'YouTube', type: 'Trailer', key: 'm4tr1x', official: true }] } }
const ALBUM = '48140466-cff6-3222-bd55-63c27e43190d'
const answers = [
  [/^api\.themoviedb\.org\/3\/movie\/424242$/, DUSK],
  [/^api\.themoviedb\.org/, { results: [DUSK], genres: [] }],
  [/^api\.listenbrainz\.org/, { payload: { release_groups: [{ release_group_mbid: ALBUM, release_group_name: 'Nightfall', artist_name: 'The Dusks' }], releases: [], artists: [] } }],
  [/^musicbrainz\.org\/ws\/2\/release-group\//, { id: ALBUM, title: 'Nightfall', 'first-release-date': '2001', 'artist-credit': [{ name: 'The Dusks', artist: { id: ALBUM, name: 'The Dusks' } }] }],
  [/^musicbrainz\.org|^itunes\.apple\.com/, { results: [], releases: [], 'release-groups': [] }],
  [/^api\.tvmaze\.com|^api\.github\.com/, []],
  [/^lithium\.stream/, { ok: true }],
]
/** The server's MusicBrainz: the same answers. */
const musicbrainz = createServer((request, response) => {
  const body = answers.find(([pattern]) => pattern.test(`musicbrainz.org/ws/2${request.url.split('?')[0]}`))?.[1] ?? {}
  response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body))
})
await new Promise((ok) => musicbrainz.listen(Number(process.env.MUSICBRAINZ_PORT), '127.0.0.1', ok))
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

const alex = await session(base)
const key = encodeURIComponent((await (await fetch(`${base}/api/v1/health`)).json()).public_key)
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' })
/** Host → the pages it was contacted from, and why. */
const contacted = new Map()
const wrong = []
const secrets = []
let internet = false
let place = '/'
let reasons = allowed(place)
await context.route((url) => url.origin !== base, async (route) => {
  const request = route.request()
  const url = new URL(request.url())
  const why = reasons[url.host]
  if (why) contacted.set(url.host, (contacted.get(url.host) ?? new Set()).add(`${why} (${place})`))
  else wrong.push(`${url.host}${url.pathname} from ${place}`)
  // The page's address (Origin, Referer) goes with any request between sites; nothing else may say whose server it is.
  const { origin, referer, ...headers } = request.headers()
  const sent = `${decodeURIComponent(url.href)} ${JSON.stringify(headers)} ${url.host === 'lithium.stream' ? '' : (request.postData() ?? '')}`
  for (const secret of secrets) if (sent.includes(secret)) wrong.push(`${url.host} is sent “${secret.slice(0, 6)}…” from ${place}`)
  if (!internet) return route.abort('internetdisconnected')
  if (request.resourceType() === 'image') return route.fulfill({ contentType: 'image/png', body: PIXEL })
  const answer = answers.find(([match]) => match.test(url.host + url.pathname))?.[1]
  return answer ? route.fulfill({ json: answer, headers: { 'access-control-allow-origin': '*' } }) : route.abort()
})
const page = await context.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(`${place}: ${e.message}`))
page.on('websocket', (ws) => new URL(ws.url()).host === new URL(base).host || wrong.push(`a WebSocket to ${ws.url()} from ${place}`))

/** Requests under way, to any address; when the last one ended. */
let under = 0
let quietSince = Date.now()
context.on('request', () => under++)
for (const end of ['requestfinished', 'requestfailed']) context.on(end, () => (under--, (quietSince = Date.now())))

/** Opens `path` (by its link when the page has one), lets it finish loading, and checks what it contacted. */
async function visit(path, why = allowed(path.split('?')[0])) {
  place = path.replaceAll(key, '…')
  reasons = why
  const link = page.locator(`:is(main, [data-nav-side]) a[href="${path}"]`).first()
  if (await link.count()) await link.click()
  else await page.goto(base + path)
  await settled()
}
async function settled() {
  await shown(page)
  for (quietSince = Date.now(); under > 0 || Date.now() - quietSince < 400; await page.waitForTimeout(50)) expect(Date.now() - quietSince < 30_000, `${place} never stops loading`)
  expect((await page.locator('body').innerText()).trim(), `${place} shows nothing`)
  expect(!wrong.length, `unexplained: ${[...new Set(wrong)].join('; ')}`)
}

try {
  step('signs in on a fresh browser, with the internet down: only the session’s cookie is kept')
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  expect(!contacted.size && !wrong.length, `the sign-in page contacts ${[...contacted.keys(), ...wrong]}`)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await settled()
  const cookies = await context.cookies()
  expect(cookies.map((c) => c.name).join() === 'lithium_session', `cookies: ${cookies.map((c) => c.name)}`)
  secrets.push(cookies[0].value, 'alex', decodeURIComponent(key), (await (await fetch(`${base}/api/v1/health`)).json()).server_id)

  step('every library, kind of title, list and people page')
  const found = async (title, kind) => (await alex.get(`/search/everything?q=${encodeURIComponent(title)}`)).items.map((h) => h.item).find((i) => i.kind === kind).id
  const titles = [await found('Heat', 'movie'), await found('Breaking Bad', 'show'), await found('Pilot', 'episode'), await found('Daft Punk', 'artist'), await found('Discovery', 'album')]
  for (const path of [...(await alex.get('/libraries')).map((l) => `/libraries/${key}/${l.id}`), ...titles.map((id) => `/title/s-${key}-${id}`), '/search?q=Heat', '/calendar', '/playlists', '/requests', '/home/rediscover', '/profiles', '/you', '/about']) await visit(path)

  step('a film plays, and nobody outside is told')
  await visit(`/title/s-${key}-${titles[0]}`)
  await page.getByRole('main').getByRole('button', { name: /^(Play|Resume)\b/ }).first().click()
  await page.waitForFunction(() => document.querySelector('video')?.currentTime > 1, null, { timeout: 30_000 })
  await settled()

  step('every page of Settings and of the server’s settings')
  for (const root of ['/settings', `/server/${key}`]) {
    // A page's links lead to the next ones.
    const pages = [root]
    for (const path of pages) {
      await visit(path)
      const links = await page.locator('main a[href]').evaluateAll((all) => all.map((a) => a.getAttribute('href').split(/[?#]/)[0]))
      pages.push(...new Set(links.filter((h) => h.startsWith(`${root}/`) && !pages.includes(h))))
    }
    expect(pages.includes(root === '/settings' ? '/settings/agents' : `${root}/settings/backups`), `pages found under ${root.replace(key, '…')}: ${pages.map((p) => p.replace(key, '…'))}`)
  }

  step('Discover says it can’t reach its sources; once the internet is back, it shows what they have')
  await visit('/discover')
  await page.screenshot({ path: `${out}/no-tracking-offline.png` })
  await page.getByRole('main').getByText(/can’t be reached|couldn’t|try again/i).first().waitFor()
  internet = true
  await page.reload()
  await settled()
  await page.getByRole('main').getByRole('link', { name: /Dusk/ }).first().waitFor()

  step('a film no server has: TMDB; its trailer, with the keyboard, is what brings YouTube')
  await visit('/title/tmdb-424242', { 'api.themoviedb.org': 'a film no server has', ...PICTURES })
  const trailer = page.getByRole('main').getByRole('button', { name: /trailer/i })
  await trailer.focus()
  reasons = { ...reasons, 'www.youtube.com': 'a trailer, once pressed', 'www.youtube-nocookie.com': 'a trailer, once pressed' }
  await page.keyboard.press('Enter')
  await page.getByRole('dialog', { name: 'Dusk: trailer' }).waitFor()
  await settled()
  expect(contacted.has('www.youtube.com'), 'the trailer asked YouTube for nothing')

  step('an album no server has: MusicBrainz, its cover, and iTunes’ previews')
  await visit(`/title/mb-${ALBUM}`, { 'musicbrainz.org': 'an album no server has', 'itunes.apple.com': 'its songs’ previews', 'api.listenbrainz.org': 'an album no server has', ...PICTURES })
  await page.getByRole('heading', { level: 1, name: 'Nightfall' }).waitFor()

  step('GitHub hears of "Check for updates", and lithium.stream of "Send", only once pressed')
  await visit('/about')
  reasons = { 'api.github.com': 'Check for updates, once pressed' }
  await page.getByRole('button', { name: 'Check for updates' }).focus()
  await page.keyboard.press('Enter')
  await page.getByText('Lithium is up to date.').waitFor()
  expect(contacted.has('api.github.com'), 'it says it’s up to date without asking')
  await visit('/settings')
  await page.getByRole('button', { name: /profile, settings and servers/ }).click()
  await page.getByRole('menuitem', { name: 'Request a feature' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Title').fill('A sleep timer')
  await dialog.getByRole('textbox').nth(1).fill('It stops the music after a while.')
  await settled()
  reasons = { 'lithium.stream': 'a message, once sent' }
  await dialog.getByRole('button', { name: 'Send' }).click()
  await page.waitForFunction(() => !document.querySelector('[role=dialog] form'), null, { timeout: 10_000 })
  expect(contacted.has('lithium.stream') && !wrong.length, `sent to ${[...contacted.keys()]}; unexplained: ${wrong}`)

  expect(!errors.length, `page errors: ${errors.join('\n')}`)
  for (const [host, why] of [...contacted].sort()) console.log(`  ${host}: ${[...why].join(', ')}`)
  console.log('✓ no-tracking')
} catch (e) {
  await page.screenshot({ path: `${out}/failed.png` }).catch(() => {})
  throw e
} finally {
  musicbrainz.close()
  await browser.close()
}
