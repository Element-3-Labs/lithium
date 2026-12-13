// Volume leveling: the server measures every song's loudness (the "Measuring loudness" job) and
// gives each its gain; Settings → Playback → Volume leveling starts on Auto and keeps a change
// (it's the person's, so it survives a reload); a song plays through the gain (Web Audio, even with
// the equalizer off); a device that can't apply it gets the song converted with it.
// Usage: BASE_URL=http://localhost:18802 ALBUM=<album id> OUT_DIR=… node tests/e2e/volume-leveling.mjs
// The server has `alex` / "a long password" and a music album (ALBUM) of MP3 songs.
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const album = process.env.ALBUM
const out = process.env.OUT_DIR ?? '.'
if (!album) throw new Error('ALBUM is required')
const step = (text) => console.log(`• ${text}`)

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] })
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
// Counts the elements routed into Web Audio (where the gain is applied).
await context.addInitScript(() => {
  window.__routed = 0
  const create = AudioContext.prototype.createMediaElementSource
  AudioContext.prototype.createMediaElementSource = function (element) {
    window.__routed++
    return create.call(this, element)
  }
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
// The equalizer off: only the leveling gain goes through Web Audio.
await page.request.put(`${base}/api/v1/me/equalizer`, { data: { enabled: false, preset: 'flat', bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], preamp: 0 } })

step('every song of the album is measured, and given a gain')
let songs = []
for (let tries = 0; ; tries++) {
  songs = await (await page.request.get(`${base}/api/v1/items/${album}/children`)).json()
  if (songs.length && songs.every((s) => typeof s.track_gain === 'number' && typeof s.album_gain === 'number')) break
  if (tries > 120) throw new Error(`not measured: ${JSON.stringify(songs.map((s) => [s.title, s.track_gain, s.album_gain]))}`)
  await page.waitForTimeout(1000)
}
// The fixture's tones are quiet (about −23 LUFS): brought up, the same album gain for all.
if (!songs.every((s) => s.track_gain > 0 && s.album_gain === songs[0].album_gain)) throw new Error(`unexpected gains: ${JSON.stringify(songs.map((s) => [s.track_gain, s.album_gain]))}`)

step('Settings → Playback: Auto by default, a change kept after a reload')
const openCard = async () => {
  await page.goto(`${base}/settings/playback`)
  await shown(page)
  await page.getByRole('button', { name: /^Volume leveling/ }).click()
}
await openCard()
if (!(await page.getByRole('radio', { name: /^Auto/ }).isChecked())) throw new Error('Volume leveling isn’t on Auto')
await page.getByRole('radio', { name: /^Each song/ }).check()
await page.waitForTimeout(1000)
if ((await (await page.request.get(`${base}/api/v1/me/equalizer`)).json()).leveling !== 'track') throw new Error('the choice wasn’t saved')
await openCard()
if (!(await page.getByRole('radio', { name: /^Each song/ }).isChecked())) throw new Error('the choice came back changed')
await page.screenshot({ path: `${out}/volume-leveling.png`, fullPage: true })
await page.getByRole('radio', { name: /^Auto/ }).check()
await page.waitForTimeout(1000)

step('a song plays through its gain, with the equalizer off')
await page.goto(`${base}/`)
await shown(page)
await page.getByRole('link', { name: 'Music', exact: true }).first().click()
await page.waitForURL(/\/libraries\//)
await shown(page)
await page.locator('main a[href^="/title/"]:not([inert] a)').first().click()
await page.waitForURL(/\/title\//)
await shown(page)
await page.getByRole('button', { name: 'Play', exact: true }).first().click()
await page.waitForFunction(() => (document.querySelector('audio')?.currentTime ?? 0) > 1.5, null, { timeout: 20000 })
if ((await page.evaluate(() => window.__routed)) < 1) throw new Error('the song didn’t go through its gain')

step('a device that can’t apply the gain gets the song converted with it')
const file = (await (await page.request.get(`${base}/api/v1/items/${songs[0].id}`)).json()).files[0].id
const capabilities = { containers: ['mp3', 'mp4'], video_codecs: [], audio_codecs: ['mp3', 'aac'], hls: true }
const play = async (gain_db) => {
  const response = await page.request.post(`${base}/api/v1/files/${file}/playback`, { data: { capabilities, start: 0, gain_db } })
  if (!response.ok()) throw new Error(`playback refused: ${response.status()} ${await response.text()}`)
  const session = await response.json()
  await page.request.delete(`${base}/api/v1/playback/${session.session_id}`)
  return session
}
if ((await play(null)).method !== 'direct') throw new Error('without a gain the song should play as it is')
const leveled = await play(songs[0].track_gain)
if (leveled.method === 'direct' || !leveled.reasons.some((r) => r.includes('level its volume'))) throw new Error(`not converted with the gain: ${JSON.stringify(leveled)}`)

if (errors.length) throw new Error(`page errors: ${errors.join(' | ')}`)
console.log('✓ volume leveling')
await browser.close()
