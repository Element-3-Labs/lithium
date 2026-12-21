// Share links: "Copy link" on a film, a show, an album, an artist and a person copies
// https://lithium.stream/open#<the page>; a server at a home address offers none; on a TV, "Share link…"
// shows a QR code; lithium.stream/open (the built site) goes on to the page when no app takes it, and
// refuses what isn't a Lithium page.
// Usage: BASE_URL=http://localhost:18802 OUT_DIR=… node tests/e2e/share-links.mjs
// The server is the golden fixture: an `alex` owner, Movies, TV Shows (Breaking Bad), Music (Daft Punk, Discovery).
// The browser reaches it as https://media.e2e.test (a public address), routed to BASE_URL.
import { readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.'
const site = fileURLToPath(new URL('../../../site/dist', import.meta.url))
const PUBLIC = 'https://media.e2e.test'
const step = (text) => console.log(`• [chrome] ${text}`)
const fail = (text) => {
  throw new Error(text)
}

// The API as alex, to find the titles.
const { token } = await (await fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'alex', password: 'a long password' }) })).json()
const api = async (path) => (await fetch(`${base}/api/v1${path}`, { headers: { authorization: `Bearer ${token}` } })).json()
const key = (await api('/health')).public_key
const find = async (title, kind) => (await api(`/search/everything?q=${encodeURIComponent(title)}`)).items.find(({ item }) => item.title === title && item.kind === kind)?.item ?? fail(`no ${kind} ${title}`)
const movies = (await api('/libraries')).find((l) => l.kind === 'movies')
const [movie] = (await api(`/libraries/${movies.id}/items?limit=1`)).items
const show = await find('Breaking Bad', 'show')
const album = await find('Discovery', 'album')
const artist = await find('Daft Punk', 'artist')
const credit = (await api(`/items/${movie.id}`)).credits?.[0] ?? (await api(`/items/${show.id}`)).credits?.[0]

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' }
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: PUBLIC })
// The server at a public address, and lithium.stream from the built site.
await context.route(`${PUBLIC}/**`, async (route) => {
  const url = new URL(route.request().url())
  const response = await route.fetch({ url: `${base}${url.pathname}${url.search}` })
  await route.fulfill({ response })
})
await context.route('https://lithium.stream/**', (route) => {
  const path = new URL(route.request().url()).pathname
  const file = join(site, path.endsWith('/') ? `${path}index.html` : extname(path) ? path : `${path}/index.html`)
  try {
    return route.fulfill({ body: readFileSync(file), contentType: TYPES[extname(file)] ?? 'application/octet-stream' })
  } catch {
    return route.fulfill({ status: 404, body: 'not found' })
  }
})
const errors = []
const page = await context.newPage()
page.on('pageerror', (e) => errors.push(e.message))
await page.goto(`${PUBLIC}/login`)
await page.getByLabel('Username').fill('alex')
await page.getByLabel('Password').fill('a long password')
await page.getByRole('button', { name: 'Sign in' }).click()
await page.waitForURL(`${PUBLIC}/`)
await shown(page)

const copied = async (path, menu) => {
  await page.goto(`${PUBLIC}${path}`)
  await menu().click()
  await page.getByRole('menuitem', { name: 'Copy link' }).click()
  await page.getByText('Link copied').first().waitFor()
  const text = await page.evaluate(() => navigator.clipboard.readText())
  const want = `https://lithium.stream/open#${PUBLIC}${path}`
  if (text !== want) fail(`copied ${text}, not ${want}`)
}
const more = () => page.getByRole('main').getByRole('button', { name: 'More actions' }).first()

step('Copy link on a film, a show, an album and an artist')
for (const item of [movie, show, album, artist]) await copied(`/title/s-${key}-${item.id}`, more)
await page.screenshot({ path: `${out}/share-links-copied.png` })

if (credit) {
  step('Copy link on a person')
  await copied(`/people/${key}/${credit.person_id}`, more)
} else step('no credits in this fixture (no TMDB key): the person is skipped')

step('a server at a home address offers no link')
const local = await context.newPage()
await local.goto(`${base}/title/s-${key}-${movie.id}`)
await local.getByRole('main').getByRole('button', { name: 'More actions' }).first().click()
await local.getByRole('menuitem').first().waitFor()
if (await local.getByRole('menuitem', { name: /Copy link|Share link/ }).count()) fail(`${base} is a home address, yet a link is offered`)
await local.close()

step('on a TV, Share link… shows a QR code')
const tv = await context.newPage()
tv.on('pageerror', (e) => errors.push(e.message))
await tv.goto(`${PUBLIC}/title/s-${key}-${movie.id}?tv=1`)
await tv.getByRole('main').getByRole('button', { name: 'More actions' }).first().click()
await tv.getByRole('menuitem', { name: 'Share link…' }).click()
const dialog = tv.getByRole('dialog')
await dialog.getByRole('img', { name: /^QR code of the link to / }).waitFor()
await dialog.getByText(`https://lithium.stream/open#${PUBLIC}/title/s-${key}-${movie.id}`).waitFor()
await tv.screenshot({ path: `${out}/share-links-tv.png` })
await tv.close()

step('lithium.stream/open goes on to the page when no app takes it')
const visitor = await context.newPage()
visitor.on('pageerror', (e) => errors.push(e.message))
const target = `${PUBLIC}/title/s-${key}-${movie.id}`
await visitor.goto(`https://lithium.stream/open#${target}`)
await visitor.getByRole('link', { name: 'Continue to media.e2e.test' }).waitFor()
await visitor.waitForURL(target, { timeout: 10_000 })
await visitor.getByRole('heading', { level: 1, name: movie.title }).waitFor()

step('lithium.stream/open refuses what isn’t a Lithium page')
await visitor.goto('https://lithium.stream/open#https://evil.example/login')
await visitor.getByRole('heading', { name: 'This link doesn’t open a Lithium page' }).waitFor()
await visitor.waitForTimeout(2000)
if (!visitor.url().startsWith('https://lithium.stream/open')) fail(`it went on to ${visitor.url()}`)
await visitor.close()

if (errors.length) fail(`page errors: ${errors.join(' | ')}`)
console.log('✓ [chrome] share links')
await browser.close()
