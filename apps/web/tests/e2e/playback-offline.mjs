// The Keep offline benchmark, as the apps run (the UI bundled on its own origin, the server elsewhere):
// the 6-minute film and the "Long Play" album are kept on this device; then, with the server out of
// reach (a tunnel: the device thinks it's online, requests hang a minute), the app starts cold and the
// film plays from the device at once; the album plays with the device offline; and once the server is
// back, the progress made without it reaches it, with no "online" event (the device never went offline).
// Usage: APP_URL=… SERVER=host:port OUT_DIR=… node tests/e2e/playback-offline.mjs (run.mjs: app mode).
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { benchApi, measure, network, now, probeScript, report, samplesSince } from './lib/network.mjs'
import { shown } from './lib/pages.mjs'

const app = process.env.APP_URL ?? 'http://localhost:4173'
const server = `http://${process.env.SERVER ?? 'localhost:18802'}`
const out = process.env.OUT_DIR ?? '.'
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• ${text}`)
/** A browser call that may never answer (a page stuck in a tunnel): given up after `ms`. */
const within = (ms, what, promise) => Promise.race([promise, new Promise((_, no) => setTimeout(() => no(new Error(`${what}: no answer in ${ms / 1000} s`)), ms))])

const api = await benchApi(server)
await api('PUT', '/settings/server', { downloads: true })
const films = (await api('GET', '/libraries')).find((l) => l.name === 'Bench films')
const listing = await api('GET', `/libraries/${films.id}/items`)
const film = (listing.items ?? listing).find((i) => /Long Run/.test(i.title))
const artist = await api('GET', `/search?q=${encodeURIComponent('Bench Band')}`).then((r) => (r.items ?? r).find((i) => i.title === 'Bench Band'))
const album = await api('GET', `/items/${artist.id}/children`).then((r) => (r.items ?? r).find((i) => i.title === 'Long Play'))
await api('PUT', `/items/${film.id}/progress`, { position: 0, duration: 360 })

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] })
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
// A smart TV's shell (webOS): the app's UI on its own origin, Keep offline in the browser's files (OPFS).
await context.addInitScript(() => { window.lithiumShell = { platform: 'webos', tv: true } })
await context.addInitScript(probeScript)
const page = await context.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(`${e.message} ${(e.stack ?? '').split('\n').find((l) => l.includes(' at ')) ?? ''}`.trim()))
const playbacks = []
page.on('request', (r) => r.method() === 'POST' && /\/playback$/.test(r.url()) && playbacks.push(r.url()))
const net = await network(page, server, { hang: 60_000 })
const rows = []
const row = (scenario) => {
  const r = { scenario: `chrome · ${scenario}`, failures: [] }
  rows.push(r)
  return r
}

step('connect the app to the server and sign in')
await page.goto(`${app}/`)
await page.getByRole('button', { name: /Connect to a server/ }).click()
await page.getByLabel('Server address').fill(server.replace('http://', ''))
await page.getByRole('button', { name: 'Connect' }).click()
await page.getByLabel('Username').fill('alex')
await page.getByLabel('Password').fill('a long password')
await page.getByRole('button', { name: 'Sign in' }).click()
await page.waitForURL(`${app}/`)
await shown(page)

/** Moves inside the app, as a person does: a reload would cut short what the page is saving. */
const go = (path) => page.evaluate((path) => {
  history.pushState(null, '', path)
  dispatchEvent(new PopStateEvent('popstate'))
}, path)
const titleUrl = (id) => `${app}/title/s-${encodeURIComponent(api.key)}-${id}`
const keep = row('keep the film and the album')
try {
  step('keep the film and the album on this device')
  const started = Date.now()
  await page.goto(titleUrl(film.id))
  await shown(page)
  await page.getByRole('button', { name: 'Keep offline' }).click()
  const choices = page.getByRole('dialog', { name: /^Keep “.+” offline$/ })
  await choices.getByRole('button', { name: 'Keep offline' }).click()
  // Saved on the device (its button now says how far it is) before the page is left.
  await page.getByRole('button', { name: /^Offline:/ }).waitFor()
  await go(new URL(titleUrl(album.id)).pathname)
  await page.getByRole('heading', { level: 1, name: 'Long Play' }).waitFor()
  await page.getByRole('button', { name: 'Keep offline' }).click()
  await page.getByRole('button', { name: /^Offline:/ }).waitFor()
  await go('/offline')
  for (const title of ['Long Run', 'Long Play']) await page.locator('li', { hasText: title }).getByText(/On this device/).waitFor({ timeout: 300_000 })
  keep.keptSeconds = Math.round((Date.now() - started) / 1000)
} catch (e) {
  const rows = await page.locator('main li').allInnerTexts().catch(() => [])
  keep.failures.push(`not kept: ${e.message.split('\n')[0]} (${rows.map((r) => r.replace(/\s+/g, ' ')).join(' | ').slice(0, 300)})`)
  await page.screenshot({ path: `${out}/keep.png` }).catch(() => {})
}

const cold = row('server out of reach: cold start, the film plays from the device')
let played = 0
try {
  step('the server goes out of reach; the app starts again and plays the film from the device')
  // The app's own files load (an app has them on the device); the server's requests hang.
  await net.tunnel({ stall: false })
  playbacks.length = 0
  const reloaded = Date.now()
  await page.goto(`${app}/offline`)
  await page.locator('li', { hasText: 'Long Run' }).getByRole('button', { name: /^Play .*Long Run/ }).click({ timeout: 60_000 })
  await page.waitForFunction(() => window.__bench.samples.some((x) => !x.none && !x.paused && x.time > 0.3), null, { timeout: 90_000 })
  cold.firstFrameSeconds = Math.round((Date.now() - reloaded) / 100) / 10
  const from = await now(page)
  await page.waitForTimeout(20_000)
  const m = measure(await samplesSince(page, from))
  Object.assign(cold, m, { sessions: playbacks.length })
  played = (await samplesSince(page, from)).filter((x) => !x.none).at(-1)?.time ?? 0
  if (cold.firstFrameSeconds > 15) cold.failures.push(`took ${cold.firstFrameSeconds} s to play`)
  if (playbacks.length) cold.failures.push('asked the server to play')
  // A pause under a second is the runner decoding 1080p in software, not the network: nothing is fetched here.
  if (m.longestStallSeconds > 1) cold.failures.push('stalled')
  if (m.errorSeen) cold.failures.push('an error was shown')
  await page.keyboard.press('Escape')
} catch (e) {
  cold.failures.push(`did not play: ${e.message.split('\n')[0]}`)
  await page.screenshot({ path: `${out}/cold-start.png` }).catch(() => {})
}

const music = row('device offline: the album plays across a song change')
try {
  step('the device goes offline; the album plays across a song change')
  await net.offline(true)
  // Within the app (a reload offline would fail for its own files too, which an app has on the device).
  await go('/offline')
  await page.locator('li', { hasText: 'Long Play' }).getByRole('button', { name: /^Play .*Long Play/ }).click({ timeout: 30_000 })
  await page.waitForFunction(() => window.__bench.samples.some((x) => !x.none && !x.paused && x.time > 0.3), null, { timeout: 30_000 })
  const from = await now(page)
  await page.evaluate(() => {
    const a = [...window.__bench.media].find((m) => !m.paused)
    if (a) a.currentTime = 38
  })
  await page.waitForTimeout(15_000)
  const m = measure(await samplesSince(page, from))
  Object.assign(music, m)
  if (m.longestStallSeconds > 1.5) music.failures.push('a gap between songs')
  if (!m.endedPlaying) music.failures.push('the queue stopped')
  if (m.errorSeen) music.failures.push('an error was shown')
} catch (e) {
  music.failures.push(`did not play: ${e.message.split('\n')[0]}`)
}

const progress = row('server back: the progress made without it reaches it')
try {
  step('the server is back (the device never went offline): the film’s progress reaches it')
  await within(10_000, 'pause', page.evaluate(() => [...window.__bench.media].forEach((m) => m.pause())))
  await within(10_000, 'online', context.setOffline(false))
  // Back from the tunnel only: no "online" event, as in a real tunnel.
  await within(10_000, 'tunnel end', net.clear())
  const back = Date.now()
  let position = 0
  while (Date.now() - back < 60_000 && Math.abs(position - played) > 15) {
    await page.waitForTimeout(2000)
    position = (await api('GET', `/items/${film.id}`)).position
  }
  progress.recoverySeconds = Math.round((Date.now() - back) / 1000)
  progress.progressSaved = Math.abs(position - played) <= 15
  if (!progress.progressSaved) progress.failures.push(`the server has ${position} s, the device played ${Math.round(played)} s`)
  else if (progress.recoverySeconds > 30) progress.failures.push(`reached the server after ${progress.recoverySeconds} s`)
} catch (e) {
  progress.failures.push(e.message.split('\n')[0])
}
errors.push(...(await within(5000, 'unhandled', page.evaluate(() => window.__bench.unhandled)).catch(() => [])))
if (errors.length) rows[0].failures.push(`page errors: ${errors.slice(0, 4).join(' | ')}`)

await within(20_000, 'close', browser.close()).catch((e) => console.log(e.message))
const failed = report('playback-offline', out, rows)
if (failed.length && !process.env.BENCH_NO_FAIL) {
  console.error(`${failed.length} of ${rows.length} scenarios below their bar`)
  process.exit(1)
}
console.log('playback-offline: all scenarios passed')
