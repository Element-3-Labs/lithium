// A converted song whose session the server stopped (unused for a minute: a song left paused, or
// restored at start and played later) plays on: the player finds its session gone when the stream
// stalls, and opens a new one from the same place, at once, instead of a spinner. Here the browser
// refuses MP3, so songs come converted (as on an iPhone with volume leveling), and the session is
// stopped while the song's data is held back.
// Usage: BASE_URL=http://localhost:18802 OUT_DIR=… node tests/e2e/stopped-session.mjs
// The server has `alex` / "a long password" and a music library of MP3 songs.
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.'
const step = (text) => console.log(`• ${text}`)

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] })
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
// No MP3 here, as a file or inside HLS: the server converts it (AAC over HLS).
await context.addInitScript(() => {
  const can = HTMLMediaElement.prototype.canPlayType
  HTMLMediaElement.prototype.canPlayType = function (type) {
    return /mpeg|mp3/i.test(type) ? '' : can.call(this, type)
  }
  const supported = MediaSource.isTypeSupported
  MediaSource.isTypeSupported = (type) => !/mpeg|mp3|mp4a\.(40\.34|69|6b)/i.test(type) && supported.call(MediaSource, type)
})
const page = await context.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
await page.goto(`${base}/login`)
await page.getByLabel('Username').fill('alex')
await page.getByLabel('Password').fill('a long password')
await page.getByRole('button', { name: 'Sign in' }).click()
await page.waitForURL(`${base}/`)
await shown(page)

step('a song starts converted, its data held back')
const sessions = []
page.on('response', async (response) => {
  const file = response.url().match(/\/api\/v1\/files\/(\d+)\/playback$/)?.[1]
  // The song's own sessions (the next one is prepared ahead too).
  if (file && response.request().method() === 'POST' && (!sessions.length || sessions[0].file === file)) sessions.push({ file, id: (await response.json()).session_id })
})
// Its media (not its playlists) waits until the session is gone.
const held = []
let release = false
await page.route(/\/api\/v1\/playback\/[^/]+\/(?!index\.m3u8|master\.m3u8)[^/]+$/, (route) => (release ? route.continue() : held.push(route)))
page.on('console', (m) => process.env.DEBUG && console.log('  console:', m.text()))
await page.getByRole('link', { name: 'Music', exact: true }).first().click()
await page.waitForURL(/\/libraries\//)
await shown(page)
await page.locator('main a[href^="/title/"]:not([inert] a)').first().click()
await page.waitForURL(/\/title\//)
await shown(page)
await page.getByRole('button', { name: 'Play', exact: true }).first().click()
await page.waitForFunction(() => document.querySelector('audio'))
for (let i = 0; i < 50 && !held.length; i++) await page.waitForTimeout(200)
if (!held.length || sessions.length !== 1) throw new Error(`the song didn’t start converted: ${sessions.length} sessions, ${held.length} requests held`)

step('the server stops its session; the player opens a new one and the song plays')
const response = await page.request.delete(`${base}/api/v1/playback/${sessions[0].id}`)
if (!response.ok()) throw new Error(`the session couldn’t be stopped: ${response.status()}`)
release = true
for (const route of held.splice(0)) await route.continue().catch(() => {})
await page.waitForFunction(() => (document.querySelector('audio')?.currentTime ?? 0) > 1.5, null, { timeout: 10000 }).catch(async (e) => {
  const state = await page.evaluate(() => [...document.querySelectorAll('audio')].map((a) => ({ paused: a.paused, time: a.currentTime, ready: a.readyState, src: a.src.slice(0, 40), error: a.error?.code })))
  throw new Error(`the song didn’t play on: ${JSON.stringify(state)}, ${sessions.length} sessions (${e.message})`)
})
if (sessions.length !== 2) throw new Error(`expected one new session, got ${sessions.length - 1}`)
if (await page.getByText(/Playback stopped|couldn’t be read/).count()) throw new Error('the player shows an error')
await page.screenshot({ path: `${out}/stopped-session.png` })

if (errors.length) throw new Error(`page errors: ${errors.join(' | ')}`)
console.log('✓ stopped session')
await browser.close()
