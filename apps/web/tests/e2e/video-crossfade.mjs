// Crossfade between videos: music clips played one after another never fall silent. With a 4 s
// crossfade set in Settings → Playback, the next clip's sound starts under the last 4 s of the one
// playing, whose picture stays to its end; then the next clip shows, already about 4 s in. Off, the
// clips follow one at a time. A TV's browser, which plays one video at a time, says the setting isn't for it.
// Usage: BASE_URL=http://localhost:18802 OUT_DIR=… node tests/e2e/video-crossfade.mjs
// The server has `alex` / "a long password"; the script adds a library of two 12 s clips with sound.
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { PASSWORD, session, video } from './fixture.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.'
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• [chrome] ${text}`)

step('a library of two music clips')
const folder = join(out, 'Music videos')
video(join(folder, 'First clip.mp4'), 12, { hue: 120 })
video(join(folder, 'Second clip.mp4'), 12, { hue: 240 })
const api = await session(base)
const library = await api.post('/libraries', { name: 'Music videos', kind: 'other', folders: [folder] })
for (let i = 0; ; i++) {
  const listed = await api.get(`/libraries/${library.id}/items`)
  if ((listed.items ?? listed).length >= 2) break
  if (i > 60) throw new Error('the clips were never listed')
  await new Promise((r) => setTimeout(r, 1000))
}
const key = (await (await fetch(`${base}/api/v1/health`)).json()).public_key

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] })
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const page = await context.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))

/** The video elements playing now: their volume, time, and whether the fading layer holds them. */
const videos = () =>
  page.evaluate(() =>
    [...document.querySelectorAll('video')].filter((v) => !v.paused && !v.ended).map((v) => ({ volume: v.volume, time: v.currentTime, fading: !!v.closest('[data-video-fading]') })),
  )

async function setCrossfade(seconds) {
  await page.goto(`${base}/settings/playback`)
  const card = page.getByRole('button', { name: /^Crossfade between videos/ })
  if ((await card.getAttribute('aria-expanded')) !== 'true') await card.click()
  await page.getByRole('slider', { name: 'Crossfade between videos' }).fill(String(seconds))
  await page.getByRole('button', { name: new RegExp(`^Crossfade between videos.*${seconds ? `${seconds} seconds` : 'Off'}`) }).waitFor()
}

async function playLibrary() {
  await page.goto(`${base}/libraries/${encodeURIComponent(key)}/${library.id}`)
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await page.waitForFunction(() => [...document.querySelectorAll('video')].some((v) => !v.paused && v.currentTime > 0), null, { timeout: 30_000 })
}

try {
  step('sign in')
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL((url) => !url.pathname.startsWith('/login'))

  step('a 4 s crossfade between videos, set in Settings → Playback')
  await setCrossfade(4)
  await page.screenshot({ path: `${out}/video-crossfade-setting.png` })

  step('the last seconds of the first clip: both sound, only the first one shows')
  await playLibrary()
  let overlap = null
  for (const end = Date.now() + 25_000; Date.now() < end && !overlap; await page.waitForTimeout(100)) {
    const playing = await videos()
    if (playing.length === 2) overlap = playing
  }
  if (!overlap) throw new Error('the two clips never played together')
  const fading = overlap.find((v) => v.fading)
  const rising = overlap.find((v) => !v.fading)
  if (!fading || !rising) throw new Error(`the first clip's picture didn't stay on top: ${JSON.stringify(overlap)}`)
  await page.screenshot({ path: `${out}/video-crossfade-overlap.png` })
  await page.waitForTimeout(1500)
  const later = await videos()
  const out1 = later.find((v) => v.fading)
  const in1 = later.find((v) => !v.fading)
  if (!out1 || !in1 || !(out1.volume < fading.volume) || !(in1.volume > rising.volume)) throw new Error(`the sound didn't cross: ${JSON.stringify({ overlap, later })}`)

  step('at its end the next clip shows, already seconds in, and the first one is gone')
  await page.waitForFunction(() => !document.querySelector('[data-video-fading]'), null, { timeout: 10_000 })
  const shown = await videos()
  if (shown.length !== 1 || shown[0].time < 2.5) throw new Error(`after the switch: ${JSON.stringify(shown)}`)
  await page.screenshot({ path: `${out}/video-crossfade-after.png` })

  step('crossfade off: one clip at a time')
  await setCrossfade(0)
  await playLibrary()
  let most = 0
  for (const end = Date.now() + 16_000; Date.now() < end; await page.waitForTimeout(100)) most = Math.max(most, (await videos()).length)
  if (most > 1) throw new Error('two clips played at once with the crossfade off')

  step('on a TV, the setting says it is not for this device')
  // A TV's own browser (Tizen's), on the server's page.
  const tizen = 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.5) AppleWebKit/537.36 (KHTML, like Gecko) 85.0.4183.93/6.5 TV Safari/537.36'
  const tv = await browser.newContext({ viewport: { width: 1920, height: 1080 }, userAgent: tizen, storageState: await context.storageState() })
  const tvPage = await tv.newPage()
  await tvPage.goto(`${base}/settings/playback`)
  // A TV's splash lasts longer.
  const card = tvPage.getByRole('button', { name: /^Crossfade between videos/ })
  await card.waitFor({ timeout: 60_000 })
  if ((await card.getAttribute('aria-expanded')) !== 'true') await card.click()
  await tvPage.getByText('Not on this device: it plays one video at a time').waitFor()

  if (errors.length) throw new Error(`page errors: ${errors.join(' | ')}`)
  console.log('video-crossfade: passed')
} finally {
  await browser.close()
}
