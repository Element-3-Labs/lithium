// CarPlay and Android Auto: the Android phone app (a fake `window.lithiumShell`, in Chrome's phone
// emulation) whose car port stands in for the car's screen. The car lists Recently played,
// Playlists, Artists and Radios; an artist opens its albums; picking an album plays it in the
// app's queue, as Now Playing on the car shows it.
// Usage: APP_URL=… SERVER=localhost:18802 USER_NAME=alex USER_PASSWORD=… OUT=… node tests/e2e/car.mjs
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const server = process.env.SERVER ?? 'localhost:18802'
const app = process.env.APP_URL ?? 'http://localhost:4173'
const out = process.env.OUT ?? '.'
const step = (s) => console.log('•', s)
const fail = (m) => {
  throw new Error(m)
}

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] })
try {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36',
  })
  // The car's side, as CarPlugin is: it asks for a list and waits for the page's answer, and plays a pick.
  await context.addInitScript(() => {
    const listeners = { children: [], play: [] }
    const waiting = new Map()
    let n = 0
    window.lithiumShell = {
      platform: 'android', tv: false, form: 'phone',
      car: {
        onChildren: (l) => listeners.children.push(l),
        onPlay: (l) => listeners.play.push(l),
        answer: (request, items, error) => waiting.get(request)?.({ items, error }),
      },
    }
    window.car = {
      list: (parent) => new Promise((resolve) => {
        const request = String(++n)
        waiting.set(request, resolve)
        listeners.children.forEach((l) => l({ request, parent }))
      }),
      play: (id) => listeners.play.forEach((l) => l({ id })),
    }
  })
  const page = await context.newPage()
  const errors = []
  const expected = /favicon|status of 401|listenbrainz|net::ERR_FAILED|plugin is not implemented on web/
  page.on('pageerror', (e) => !expected.test(e.message) && errors.push(e.message))

  step('the phone app connects and signs in')
  await page.goto(`${app}/`)
  await page.getByRole('button', { name: /Connect to a server/ }).tap()
  await page.getByLabel('Server address').fill(server)
  await page.getByRole('button', { name: 'Connect' }).tap()
  await page.getByRole('heading', { name: /^Sign in to / }).waitFor()
  await page.getByLabel('Username').fill(process.env.USER_NAME)
  await page.getByLabel('Password').fill(process.env.USER_PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).tap()
  await page.waitForURL(`${app}/`)
  await shown(page)

  step('the car lists Recently played, Playlists, Artists and Radios')
  const list = (parent) => page.evaluate((p) => window.car.list(p), parent)
  const root = await list('root')
  if (root.error) fail(root.error)
  const names = root.items.map((i) => i.title).join(', ')
  if (names !== 'Recently played, Playlists, Artists, Radios') fail(`the car's lists: ${names}`)

  step('Artists open an artist, an artist opens its albums')
  const artists = await list('artists')
  const artist = artists.items[0] ?? fail(`no artist: ${JSON.stringify(artists)}`)
  if (!artist.browsable || artist.playable || !artist.id.startsWith('artist:')) fail(`an artist: ${JSON.stringify(artist)}`)
  const albums = await list(artist.id)
  const album = albums.items[0] ?? fail(`no album for ${artist.title}`)
  if (!album.playable || !album.id.startsWith('album:')) fail(`an album: ${JSON.stringify(album)}`)
  for (const parent of ['recent', 'playlists', 'radios']) {
    const answer = await list(parent)
    if (answer.error) fail(`${parent}: ${answer.error}`)
  }

  step(`picking ${album.title} plays it in the app`)
  await page.evaluate((id) => window.car.play(id), album.id)
  await page.waitForFunction(() => [...document.querySelectorAll('audio')].some((a) => a.currentSrc && !a.paused), null, { timeout: 15_000 })
  await page.waitForTimeout(500)
  await page.screenshot({ path: `${out}/car-playing.png` })

  if (errors.length) fail(`page errors: ${errors.join(' | ')}`)
  console.log('✓ car')
} finally {
  await browser.close()
}
