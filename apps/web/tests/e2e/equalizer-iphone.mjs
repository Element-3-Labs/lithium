// The equalizer on an iPhone (its user agent, in Chrome's phone emulation), where the server applies
// it: a song starts converted through the person's curve, a new preset restarts it where it was, the
// next song is made ready with it, and with the equalizer off songs play as their original files.
// Usage: BASE_URL=http://localhost:18802 node tests/e2e/equalizer-iphone.mjs (run.mjs adds "Bench music")
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const step = (s) => console.log('•', s)
const fail = (m) => {
  throw new Error(m)
}
const FLAT = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] })
try {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  /** What each song was asked with, and how the server plays it. */
  const asked = []
  page.on('response', async (response) => {
    const file = /\/files\/(\d+)\/playback$/.exec(new URL(response.url()).pathname)
    if (!file || response.request().method() !== 'POST') return
    const body = response.request().postDataJSON()
    const session = await response.json().catch(() => ({}))
    asked.push({ file: file[1], start: body.start, equalizer: body.equalizer, method: session.method, reasons: session.reasons ?? [] })
  })
  const until = async (what, test) => {
    for (let i = 0; i < 80; i++) {
      const found = asked.find(test)
      if (found) return found
      await page.waitForTimeout(250)
    }
    fail(`${what}: ${JSON.stringify(asked)}`)
  }
  const put = (change) => page.request.put(`${base}/api/v1/me/equalizer`, { data: { enabled: true, preset: 'flat', bands: FLAT, preamp: 0, ...change } })

  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)

  const local = await page.evaluate(() => JSON.parse(localStorage.getItem('lithium-servers') ?? '[]')[0]?.key)
  // The benchmark's album: four songs of 45 s (run.mjs adds "Bench music").
  const found = await (await page.request.get(`${base}/api/v1/search?q=Bench%20Band`)).json()
  const artist = (found.items ?? found).find((i) => i.title === 'Bench Band') ?? fail('the bench artist is missing')
  const albums = await (await page.request.get(`${base}/api/v1/items/${artist.id}/children`)).json()
  const album = (albums.items ?? albums)[0] ?? fail('the bench album is missing')
  const time = () => page.evaluate(() => document.querySelector('audio')?.currentTime ?? 0)
  const play = async () => {
    asked.length = 0
    await page.goto(`${base}/title/s-${local}-${album.id}`)
    await shown(page)
    await page.getByRole('button', { name: 'Play', exact: true }).first().click()
    await page.waitForFunction(() => (document.querySelector('audio')?.currentTime ?? 0) > 1.5, null, { timeout: 20000 })
  }

  await put({ preset: 'bass-boost' })
  step('a song starts converted through the curve, once')
  await play()
  const first = await until('no song asked', () => true)
  if (first.equalizer?.bands[0] !== 7 || first.equalizer.preamp !== -6) fail(`without the curve: ${JSON.stringify(first)}`)
  if (first.method === 'direct' || !first.reasons.some((r) => /equalizer/.test(r))) fail(`not converted: ${JSON.stringify(first)}`)

  step('the next song is made ready with it')
  const second = await until('the next song wasn’t made ready', (a) => a.file !== first.file)
  if (second.equalizer?.bands[0] !== 7) fail(`the next song lacks the curve: ${JSON.stringify(second)}`)
  if (asked.filter((a) => a.file === first.file).length !== 1) fail('the song started twice')

  step('another preset, picked in Settings: the song goes on from where it was, through it')
  const before = await time()
  asked.length = 0
  // Within the app, so the song goes on.
  await page.getByRole('button', { name: 'Close the player', exact: true }).click()
  await page.getByRole('link', { name: 'You', exact: true }).click()
  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  await page.waitForURL(`${base}/settings`)
  await shown(page)
  await page.getByRole('list', { name: 'Settings sections' }).getByRole('link', { name: 'Playback' }).click()
  await page.waitForURL(`${base}/settings/playback`)
  await shown(page)
  await page.getByRole('button', { name: /^Equalizer/ }).click()
  const wide = await page.evaluate(() => document.documentElement.scrollWidth)
  if (wide > 390) fail(`the sliders make the page ${wide} px wide`)
  await page.getByRole('combobox', { name: 'Preset for all music' }).click()
  await page.getByRole('option', { name: 'Treble boost' }).click()
  const again = await until('the song didn’t restart', (a) => a.file === first.file)
  if (again.equalizer?.bands[9] !== 7 || again.start < before) fail(`restarted wrong: ${JSON.stringify(again)} (was at ${before})`)
  await page.waitForFunction(() => [...document.querySelectorAll('audio')].some((a) => !a.paused && a.currentTime > 0.5), null, { timeout: 20000 })
  await until('the next song wasn’t made again', (a) => a.file === second.file && a.equalizer?.bands[9] === 7)

  step('off: songs play as their original files, with volume leveling off too')
  await page.getByRole('switch', { name: 'Equalizer' }).click()
  await page.waitForTimeout(1200)
  const saved = await (await page.request.get(`${base}/api/v1/me/equalizer`)).json()
  if (saved.enabled) fail('the switch wasn’t saved')
  // Volume leveling converts songs too on an iPhone: off, to see the equalizer alone.
  await put({ enabled: false, leveling: 'off' })
  await play()
  const plain = await until('no song asked', (a) => a.file === first.file)
  if (plain.equalizer || plain.method !== 'direct') fail(`still converted: ${JSON.stringify(plain)}`)

  if (errors.length) fail(`page errors: ${errors.join(' | ')}`)
  console.log('✓ equalizer-iphone')
} finally {
  await browser.close()
}
