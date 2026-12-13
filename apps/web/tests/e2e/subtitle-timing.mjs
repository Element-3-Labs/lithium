// Subtitle timing: a subtitle file made for another release (2.4 s early) is synced to the voices when
// chosen, with a notice at the top right while it runs; nudged later by hand, kept for the next playback
// (shared on the server), and reset. Chrome.
// Usage: BASE_URL=http://localhost:18802 OUT_DIR=… node tests/e2e/subtitle-timing.mjs (an `alex` owner, FFmpeg on the PATH)
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
const step = (text) => console.log(`• ${text}`)

// A 100 s film that "speaks" (a tone) where its lines are, and its subtitle next to it, 2.4 s early.
const folder = join(out, 'talking', 'Talking (2021)')
mkdirSync(folder, { recursive: true })
const lines = []
for (let at = 3, n = 0; at < 90; n++) {
  const long = 1 + ((n * 7) % 5) * 0.6
  lines.push([at, at + long])
  at += long + 0.8 + ((n * 13) % 7) * 0.9
}
const spoken = lines.map(([a, b]) => `between(t,${a.toFixed(2)},${b.toFixed(2)})`).join('+')
execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=black:s=320x180:d=100:r=10', '-f', 'lavfi', '-i', 'sine=frequency=300:duration=100', '-af', `volume=0:enable='not(${spoken})'`, '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', '-shortest', join(folder, 'Talking (2021).mp4')])
const time = (t) => {
  const ms = Math.round((t - 2.4) * 1000)
  return `00:${String(Math.floor(ms / 60000)).padStart(2, '0')}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`
}
writeFileSync(join(folder, 'Talking (2021).en.srt'), lines.map(([a, b], i) => `${i + 1}\n${time(a)} --> ${time(b)}\nLine ${i + 1}\n`).join('\n'))

const login = await fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'alex', password: 'a long password' }) })
const { token } = await login.json()
const call = (method, path, body) =>
  fetch(`${base}/api/v1${path}`, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) }).then((r) => r.json())
const library = await call('POST', '/libraries', { name: 'Talking', kind: 'movies', folders: [join(out, 'talking')] })
let film
for (let i = 0; i < 120 && !film; i++) {
  film = (await call('GET', `/libraries/${library.id}/items?limit=5`)).items?.[0]
  if (!film) await new Promise((r) => setTimeout(r, 500))
}
if (!film) throw new Error('the film was not scanned')

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
await page.goto(`${base}/login`)
await page.getByLabel('Username').fill('alex')
await page.getByLabel('Password').fill('a long password')
await page.getByRole('button', { name: 'Sign in' }).click()
await page.waitForURL(`${base}/`)
await shown(page)
// The sync of a 100 s film is quicker than the notice's delay: held a moment, as a film's on a NAS would take.
await page.route('**/subtitles/*/sync', async (route) => {
  await new Promise((r) => setTimeout(r, 1500))
  await route.continue()
})

const player = page.getByRole('dialog', { name: /^Playing / })
const settings = page.getByRole('dialog', { name: 'Settings' })
/** The shown track's first cue start (s), once it has cues. */
const firstCue = () =>
  page.waitForFunction(() => [...document.querySelector('video').textTracks].find((t) => t.mode === 'showing' && t.cues?.length)?.cues[0].startTime, null, { timeout: 15_000 }).then((h) => h.jsonValue())
const cueNear = async (want) => {
  await page.waitForFunction((w) => Math.abs(([...document.querySelector('video').textTracks].find((t) => t.mode === 'showing' && t.cues?.length)?.cues[0].startTime ?? -9) - w) < 0.12, want, { timeout: 15_000 }).catch(async () => {
    throw new Error(`the first cue starts at ${await firstCue()} s, not ${want} s`)
  })
}
async function playAndChoose() {
  await page.goto(`${base}/items/${film.id}`)
  await page.locator('main').getByRole('button', { name: /^(Resume|Play|From the start)\b/ }).first().click()
  await page.waitForFunction(() => (document.querySelector('video')?.currentTime ?? 0) > 0.3, null, { timeout: 30_000 })
  await page.mouse.move(600, 400)
  await player.getByRole('button', { name: 'Settings' }).click()
  await settings.getByRole('radiogroup', { name: 'Subtitles' }).getByRole('radio').filter({ hasNotText: 'Off' }).first().click()
}

step('chosen, the subtitle file is synced to the voices, with a notice at the top right')
await playAndChoose()
await page.keyboard.press('Escape')
const notice = page.getByRole('status').filter({ hasText: 'Syncing subtitles to the voices' })
await notice.waitFor({ timeout: 5_000 })
const box = await notice.boundingBox()
if (!box || box.x + box.width < 1440 - 60 || box.y > 120) throw new Error(`the notice isn't at the top right: ${JSON.stringify(box)}`)
await page.screenshot({ path: `${out}/subtitle-timing-syncing.png` })
await page.getByRole('status').filter({ hasText: 'Subtitles synced to the voices (+2.4 s)' }).waitFor({ timeout: 30_000 })
await cueNear(3.0)

step('nudged 0.5 s later by hand')
await page.mouse.move(600, 400)
await player.getByRole('button', { name: 'Settings' }).click()
const timing = settings.getByRole('region', { name: 'Subtitle timing' })
await timing.getByText('Synced to the voices').waitFor()
for (let i = 0; i < 5; i++) await timing.getByRole('button', { name: 'Subtitles 0.1 s later' }).click()
await timing.getByText('+2.9 s').waitFor()
await timing.getByText('Set by hand').waitFor()
await page.screenshot({ path: `${out}/subtitle-timing-settings.png` })
await cueNear(3.5)
await page.keyboard.press('Escape')
await page.keyboard.press('Escape')
await player.waitFor({ state: 'detached' })

step('kept for the next playback, with no sync again; Reset gives the file’s timing')
await playAndChoose()
await settings.getByRole('region', { name: 'Subtitle timing' }).getByText('+2.9 s').waitFor()
await settings.getByRole('region', { name: 'Subtitle timing' }).getByText('Set by hand').waitFor()
if (await page.getByRole('status').filter({ hasText: 'Syncing subtitles' }).count()) throw new Error('synced again')
await cueNear(3.5)
await settings.getByRole('region', { name: 'Subtitle timing' }).getByRole('button', { name: 'Reset' }).click()
await settings.getByRole('region', { name: 'Subtitle timing' }).getByText('As the file has it').waitFor()
await cueNear(0.6)

if (errors.length) throw new Error(errors.join('\n'))
await browser.close()
console.log('✓ subtitle-timing')
