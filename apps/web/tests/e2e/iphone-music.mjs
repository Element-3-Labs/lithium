// Music in the iPhone app, which plays its songs itself (a fake `audio` port in Chrome's phone
// emulation, played by an audio element of its own, stands in for NativeAudioPlugin): nothing plays in
// the web view, the songs of an album follow one another, the lock screen always says what plays, its
// buttons work, and a call pauses the song and gives it back.
// Usage: APP_URL=… SERVER=localhost:18802 USER_NAME=alex USER_PASSWORD=… node tests/e2e/iphone-music.mjs
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const app = process.env.APP_URL ?? 'http://localhost:4173'
const step = (s) => console.log('•', s)
const fail = (m) => {
  throw new Error(m)
}

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] })
try {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
  })
  await context.addInitScript(() => {
    const heard = { audio: [], action: [], bass: [], spectrum: [] }
    const songs = new Map()
    /** Elements the web view itself plays with sound: there must be none. */
    window.webSongs = []
    const play = HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play = function () {
      if (this instanceof HTMLAudioElement && ![...songs.values()].some((s) => s.player === this)) window.webSongs.push(this.src)
      return play.call(this)
    }
    const say = (song, type) =>
      heard.audio.forEach((l) => l({ id: song.id, load: song.load, turn: song.turn, type, time: song.player.currentTime, ...(Number.isFinite(song.player.duration) && { duration: song.player.duration }) }))
    const drop = (id) => {
      const song = songs.get(id)
      songs.delete(id)
      song?.player.pause()
    }
    const on = (work) => async (options) => {
      const song = songs.get(options.id)
      if (!song) return
      if (options.turn !== undefined) song.turn = options.turn
      work(song, options)
    }
    window.lithiumShell = {
      platform: 'ios', tv: false, form: 'phone',
      audio: {
        addListener: async (event, listener) => void heard[event].push(listener),
        load: async ({ id, load, turn, url }) => {
          drop(id)
          const player = new Audio(url)
          const song = { id, load, turn, url, player, playing: false }
          songs.set(id, song)
          player.addEventListener('loadedmetadata', () => say(song, 'ready'))
          player.addEventListener('playing', () => say(song, 'playing'))
          player.addEventListener('timeupdate', () => song.playing && say(song, 'time'))
          player.addEventListener('ended', () => ((song.playing = false), say(song, 'ended')))
        },
        play: on((song) => ((song.playing = true), void song.player.play())),
        pause: on((song) => ((song.playing = false), song.player.pause())),
        seek: on((song, { to }) => (song.player.currentTime = to)),
        // The cover's bass (the app's audio tap): nothing to hear in this stand-in.
        startBass: async () => {},
        stopBass: async () => {},
        startSpectrum: async () => {},
        stopSpectrum: async () => {},
        mute: on((song, { muted }) => (song.player.muted = muted)),
        release: async ({ id }) => drop(id),
        reset: async () => [...songs.keys()].forEach(drop),
        update: async (state) => (window.iphone.lock = state),
        stop: async () => (window.iphone.lock = null),
      },
    }
    const now = () => [...songs.values()].filter((s) => s.playing)
    window.iphone = {
      lock: null,
      sounding: () => now().length,
      url: () => now()[0]?.url,
      // Near its end, as if listened through.
      finish: () => (now()[0].player.currentTime = now()[0].player.duration - 0.3),
      // A call: iOS pauses the song by itself, then gives it back.
      call: () => {
        const song = now()[0]
        song.playing = false
        song.player.pause()
        say(song, 'paused')
        return () => ((song.playing = true), void song.player.play())
      },
      press: (action, seekTime) => heard.action.forEach((l) => l({ action, seekTime })),
    }
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => !/plugin is not implemented on web/.test(e.message) && errors.push(e.message))

  step('the app signs in')
  await page.goto(`${app}/`)
  await page.getByRole('button', { name: /Connect to a server/ }).tap()
  await page.getByLabel('Server address').fill(process.env.SERVER)
  await page.getByRole('button', { name: 'Connect' }).tap()
  await page.getByRole('heading', { name: /^Sign in to / }).waitFor()
  await page.getByLabel('Username').fill(process.env.USER_NAME)
  await page.getByLabel('Password').fill(process.env.USER_PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).tap()
  await page.waitForURL(`${app}/`)
  await shown(page)

  const key = await page.evaluate(() => JSON.parse(localStorage.getItem('lithium-servers'))[0].key)
  // Its songs as their original files: Chrome's element plays those (it has no HLS).
  const { album } = await page.evaluate(async () => {
    const server = JSON.parse(localStorage.getItem('lithium-servers'))[0]
    const call = async (path, init) => (await fetch(`${server.url}/api/v1${path}`, { ...init, headers: { authorization: `Bearer ${server.token}`, 'content-type': 'application/json' } })).json().catch(() => null)
    await call('/me/equalizer', { method: 'PUT', body: JSON.stringify({ enabled: false, preset: 'flat', bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], preamp: 0, leveling: 'off' }) })
    const found = await call('/search?q=Bench%20Band')
    const artist = (found.items ?? found).find((i) => i.title === 'Bench Band')
    const albums = await call(`/items/${artist.id}/children`)
    return { album: (albums.items ?? albums)[0].id }
  })
  /** The lock screen shows `title`, playing or not, and that's what sounds. */
  const lock = async (title, playing = true) => {
    await page
      .waitForFunction(([title, playing]) => window.iphone.lock?.title === title && window.iphone.lock.playing === playing && window.iphone.sounding() === (playing ? 1 : 0), [title, playing], { timeout: 15000 })
      .catch(async () => fail(`the lock screen should show ${title} ${playing ? 'playing' : 'paused'}: ${JSON.stringify(await page.evaluate(() => ({ ...window.iphone.lock, artwork: undefined, sounding: window.iphone.sounding() })))}`))
  }

  step('an album plays, in the app')
  await page.goto(`${app}/title/s-${key}-${album}`)
  await shown(page)
  await page.getByRole('button', { name: 'Play', exact: true }).first().tap()
  await lock('Track 1')
  if (await page.evaluate(() => window.iphone.lock.artist) !== 'Bench Band') fail('no artist on the lock screen')

  step('each song gives way to the next, by itself')
  for (const next of ['Track 2', 'Track 3', 'Track 4']) {
    // The next song is made ready ahead.
    await page.waitForTimeout(1500)
    await page.evaluate(() => window.iphone.finish())
    await lock(next)
  }

  step('the lock screen’s buttons')
  await page.evaluate(() => window.iphone.press('seekto', 20))
  await page.waitForFunction(() => document.querySelector('audio').currentTime >= 20 && window.iphone.lock.position >= 19)
  // Past its first seconds, Previous starts the song again; pressed once more, it goes back.
  await page.evaluate(() => window.iphone.press('previoustrack'))
  await page.waitForFunction(() => document.querySelector('audio').currentTime < 5)
  await page.evaluate(() => window.iphone.press('previoustrack'))
  await lock('Track 3')
  await page.evaluate(() => window.iphone.press('nexttrack'))
  await lock('Track 4')

  step('a call pauses the song, then gives it back')
  const call = await page.evaluateHandle(() => window.iphone.call())
  await lock('Track 4', false)
  await page.getByRole('button', { name: /^Play( Track 4)?$/ }).first().waitFor()
  await call.evaluate((over) => over())
  await lock('Track 4')
  await page.getByRole('button', { name: /^Pause/ }).first().waitFor()

  step('Pause and Play in the app')
  await page.getByRole('button', { name: /^Pause/ }).first().tap()
  await lock('Track 4', false)
  await page.getByRole('button', { name: /^Play( Track 4)?$/ }).first().tap()
  await lock('Track 4')

  const web = await page.evaluate(() => window.webSongs)
  if (web.length) fail(`the web view played a song itself: ${web}`)
  if (errors.length) fail(`page errors: ${errors.join(' | ')}`)
  console.log('✓ iphone-music')
} finally {
  await browser.close()
}
