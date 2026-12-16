// CarPlay and Android Auto: the Android phone app (a fake `window.lithiumShell`, in Chrome's phone
// emulation) whose car port stands in for the car's screen. The car lists Recently played,
// Playlists, Artists and Radios; an artist opens its albums; picking an album plays it in the
// app's queue, as Now Playing on the car shows it, with Shuffle, Repeat, the Favorites heart, the
// equalizer's presets, Up next and the playing artist's albums.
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
        player: (state) => (window.carPlayer = state),
      },
    }
    window.car = {
      list: (parent) => new Promise((resolve) => {
        const request = String(++n)
        waiting.set(request, resolve)
        listeners.children.forEach((l) => l({ request, parent }))
      }),
      // As CarPlay picks: answered once it plays, or with why it can't.
      play: (id) => new Promise((resolve) => {
        const request = String(++n)
        waiting.set(request, resolve)
        listeners.play.forEach((l) => l({ id, request }))
      }),
      // A button of the player: no answer waited for.
      press: (id) => listeners.play.forEach((l) => l({ id })),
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
  const played = await page.evaluate((id) => window.car.play(id), album.id)
  if (played.error) fail(played.error)
  // Answered only once it sounds: CarPlay's Now Playing opened before that stays empty.
  if (!(await page.evaluate(() => [...document.querySelectorAll('audio')].some((a) => a.currentSrc && !a.paused && a.currentTime > 0)))) fail('answered before the sound started')
  await page.waitForTimeout(500)
  await page.screenshot({ path: `${out}/car-playing.png` })

  const press = (id) => page.evaluate((id) => window.car.press(id), id)
  const playerIs = (key, value) =>
    page.waitForFunction(([key, value]) => window.carPlayer?.[key] === value, [key, value], { timeout: 5000 }).catch(async () => fail(`the player's ${key} isn't ${value}: ${JSON.stringify(await page.evaluate(() => window.carPlayer))}`))
  const pick = async (id) => {
    const { error } = await page.evaluate((id) => window.car.play(id), id)
    if (error) fail(`${id}: ${error}`)
  }

  step('the car’s Shuffle button turns shuffle on and off')
  await playerIs('shuffled', false)
  await press('shuffle')
  await playerIs('shuffled', true)
  await press('shuffle')
  await playerIs('shuffled', false)

  step('Repeat: the queue, the song, off')
  for (const mode of ['off', 'all', 'one', 'off']) {
    await playerIs('repeat', mode)
    if (mode !== 'off' || !(await page.evaluate(() => window.seenRepeat))) await press('repeat')
    await page.evaluate(() => (window.seenRepeat = true))
  }

  step('the heart adds the song to Favorites, and takes it out')
  await playerIs('favorite', false)
  await press('favorite')
  await playerIs('favorite', true)
  await press('favorite')
  await playerIs('favorite', false)

  step('Equalizer lists the presets; picking one plays with it and marks it')
  const marked = async () => (await list('equalizer')).items.filter((i) => i.current).map((i) => i.title).join(', ')
  await pick('equalizer:off')
  await playerIs('equalizer', false)
  if ((await marked()) !== 'Off') fail(`marked: ${await marked()}`)
  await pick('equalizer:bass-boost')
  await playerIs('equalizer', true)
  if ((await marked()) !== 'Bass boost') fail(`marked: ${await marked()}`)
  await page.waitForTimeout(1000)
  const token = await page.evaluate(() => JSON.parse(localStorage.getItem('lithium-servers'))[0].token)
  const url = server.startsWith('http') ? server : `http://${server}`
  const saved = await (await page.request.get(`${url}/api/v1/me/equalizer`, { headers: { authorization: `Bearer ${token}` } })).json()
  if (!saved.enabled || saved.preset !== 'bass-boost') fail(`not saved: ${JSON.stringify(saved)}`)
  await pick('equalizer:off')

  step('Android Auto’s Equalizer button turns it on and off, keeping the preset')
  await playerIs('equalizer', false)
  await press('equalizer')
  await playerIs('equalizer', true)
  if ((await marked()) !== 'Bass boost') fail(`on again with: ${await marked()}`)
  await press('equalizer')
  await playerIs('equalizer', false)

  step('Up next lists the songs to come; picking one plays it')
  const next = (await list('queue')).items
  if (next.length < 2 || !next[0].id.startsWith('queue:')) fail(`Up next: ${JSON.stringify(next)}`)
  await pick(next[1].id)
  // Attached, not visible: the phone's full player covers its bar.
  await page.locator(`[role=region][aria-label="Now playing: ${next[1].title}"]`).waitFor({ state: 'attached', timeout: 10000 })
  await page.waitForFunction((was) => window.carPlayer.queue[0]?.id !== was, next[0].id, { timeout: 5000 })

  step('the playing artist’s albums open from the player')
  const from = await page.evaluate(() => window.carPlayer.artist?.id)
  if (from !== artist.id) fail(`the player's artist is ${from}, not ${artist.id}`)
  if (!(await list(from)).items.some((i) => i.id === album.id)) fail('the artist’s list lacks the playing album')

  step('a pick with nothing to play says so on the car')
  const nothing = await page.evaluate(() => window.car.play('album:999999'))
  if (!nothing.error) fail('no reason given for a pick that can’t play')

  if (errors.length) fail(`page errors: ${errors.join(' | ')}`)
  console.log('✓ car')
} finally {
  await browser.close()
}
