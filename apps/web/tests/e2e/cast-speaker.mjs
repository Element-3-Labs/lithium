// Music to a speaker: an album plays, "Play on…" in the music bar picks a Sonos, the remote bar shows the
// track and drives the queue there (Next, a jump from the queue, the next track when one ends), then stops it.
// Usage: BASE_URL=… SPEAKER_URL=<the stand-in Sonos> BROWSER=chrome OUT_DIR=… node tests/e2e/cast-speaker.mjs
// The golden fixture (owner `alex`, Daft Punk's "Discovery"); the server knows the stand-in Sonos ("Kitchen")
// from LITHIUM_DLNA_RENDERERS (the runner starts both).
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { PASSWORD, session } from './fixture.mjs'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18850'
const speaker = process.env.SPEAKER_URL
if (!speaker) throw new Error('SPEAKER_URL: the stand-in Sonos (the runner starts it)')
const out = process.env.OUT_DIR ?? '.impeccable/review'
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• ${text}`)
const fail = (message) => {
  throw new Error(message)
}
const received = async () => (await fetch(`${speaker}/received`)).json()
async function until(what, check, timeout = 15000) {
  const end = Date.now() + timeout
  while (Date.now() < end) {
    if (await check()) return
    await new Promise((r) => setTimeout(r, 250))
  }
  fail(`timed out: ${what}`)
}
const sentTitle = (sent) => sent?.metadata.match(/<dc:title>([^<]*)<\/dc:title>/)?.[1]

const api = await session(base)
const found = await api.get(`/search?q=${encodeURIComponent('Daft Punk')}`)
const artist = (found.items ?? found).find((i) => i.kind === 'artist') ?? fail('no Daft Punk')
const album = (await api.get(`/items/${artist.id}/children`)).find((i) => i.title === 'Discovery') ?? fail('no Discovery')

const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)

  step('Discovery plays in the music bar')
  await page.goto(`${base}/items/${album.id}`)
  await page.getByRole('button', { name: /^Play / }).first().click()
  const music = page.getByRole('region', { name: /^Now playing: One More Time/ })
  await music.waitFor()

  step('"Play on…" in the music bar lists the Sonos as a speaker, and the keyboard picks it')
  const playOn = music.getByRole('button', { name: 'Play on another screen' })
  await playOn.focus()
  await page.keyboard.press('Enter')
  const picker = page.getByRole('dialog', { name: 'Play on…' })
  const sonos = picker.getByRole('button', { name: /Sonos · Kitchen/ })
  await sonos.waitFor()
  if (!(await sonos.textContent()).includes('Speaker')) fail(`not shown as a speaker: ${await sonos.textContent()}`)
  await page.screenshot({ path: `${out}/cast-speaker-picker.png` })
  await sonos.focus()
  await page.keyboard.press('Enter')
  await picker.waitFor({ state: 'detached' })

  step('the speaker gets the song as music, the remote bar shows it, the music bar goes')
  const bar = page.getByRole('region', { name: /^Playing on Sonos · Kitchen/ })
  await bar.getByText('On Sonos · Kitchen').waitFor()
  await bar.getByRole('link', { name: 'One More Time' }).waitFor()
  await bar.getByRole('link', { name: 'Daft Punk' }).waitFor()
  await music.waitFor({ state: 'detached' })
  let speakerState = await received()
  const first = speakerState.sent.at(-1) ?? fail('nothing sent to the speaker')
  if (sentTitle(first) !== 'One More Time') fail(`sent ${first.metadata}`)
  for (const part of ['object.item.audioItem.musicTrack', '<upnp:artist>Daft Punk</upnp:artist>', '<upnp:album>Discovery</upnp:album>', 'http-get:*:audio/mpeg:']) {
    if (!first.metadata.includes(part)) fail(`${part} missing from ${first.metadata}`)
  }
  if (!first.uri.endsWith('/file.mp3')) fail(`sent ${first.uri}`)
  // The cover, as the speaker reads it: no sign-in.
  const cover = first.metadata.match(/<upnp:albumArtURI>([^<]*)<\/upnp:albumArtURI>/)?.[1] ?? fail('no cover')
  const image = await fetch(cover.replace(/&amp;/g, '&'))
  if (!image.ok || !image.headers.get('content-type')?.startsWith('image/')) fail(`cover ${cover}: ${image.status}`)
  await page.screenshot({ path: `${out}/cast-speaker-bar.png` })

  step('Next plays the next song there')
  const next = bar.getByRole('button', { name: 'Next track' })
  await next.focus()
  await page.keyboard.press('Enter')
  await bar.getByRole('link', { name: 'Aerodynamic' }).waitFor()
  await until('Aerodynamic sent', async () => sentTitle((await received()).sent.at(-1)) === 'Aerodynamic')

  step('the queue opens on the song playing; picking one plays it')
  await bar.getByRole('button', { name: 'Queue' }).click()
  const queue = page.getByRole('dialog', { name: 'Queue on Sonos · Kitchen' })
  await queue.waitFor()
  const playing = queue.locator('[aria-current="true"]')
  if (!(await playing.textContent()).includes('Aerodynamic')) fail(`current: ${await playing.textContent()}`)
  if ((await page.evaluate(() => document.activeElement?.getAttribute('aria-current'))) !== 'true') fail('focus is not on the song playing')
  await page.screenshot({ path: `${out}/cast-speaker-queue.png` })
  await queue.getByRole('button', { name: /Digital Love/ }).click()
  await queue.waitFor({ state: 'detached' })
  await bar.getByRole('link', { name: 'Digital Love' }).waitFor()

  step('a song that plays to its end moves the queue on')
  await fetch(`${speaker}/end`)
  await bar.getByRole('link', { name: 'Harder, Better, Faster, Stronger' }).waitFor({ timeout: 15000 })
  speakerState = await received()
  if (sentTitle(speakerState.sent.at(-1)) !== 'Harder, Better, Faster, Stronger') fail(`sent ${speakerState.sent.at(-1)?.metadata}`)

  step('Stop ends it on the speaker')
  await bar.getByRole('button', { name: 'Stop playing on Sonos · Kitchen' }).click()
  await bar.waitFor({ state: 'detached' })
  await until('the speaker stopped', async () => (await received()).actions.at(-1) === 'Stop' || (await received()).transport === 'STOPPED')
  if (errors.length) fail(`page errors: ${errors.join('; ')}`)
  console.log('✓ cast-speaker')
} finally {
  await browser.close()
}
