// A person's music, from files that only carry names: artists and albums are found on MusicBrainz and get their cover
// from the Cover Art Archive, only once MusicBrainz is reachable again; an album without a cover there and one
// MusicBrainz doesn't know keep working with what the files say. Each track's row shows its format; a FLAC, played
// from the keyboard, reaches the browser byte for byte as it is on the disk, and the MP3 after it plays on.
// Usage: BASE_URL=… MUSICBRAINZ_PORT=<where the server looks for MusicBrainz and the covers> OUT_DIR=… node tests/e2e/lossless-covers.mjs
// The server is the golden fixture (owner `alex`); MusicBrainz and the Cover Art Archive are the script's stand-in
// (LITHIUM_MUSICBRAINZ_URL, LITHIUM_COVER_ART_URL).
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { session, waitIdle } from './fixture.mjs'
import { shown } from './lib/pages.mjs'
import { signIn, until } from './lib/torrents.mjs'

const base = process.env.BASE_URL
const out = process.env.OUT_DIR ?? '.impeccable/review'
const step = (text) => console.log(`• ${text}`)
const fail = (message) => {
  throw new Error(message)
}
const sha1 = (bytes) => createHash('sha1').update(bytes).digest('hex')

const root = join(out, 'music')
const song = (artist, album, number, title, kind) => {
  const folder = join(root, artist, album)
  mkdirSync(folder, { recursive: true })
  const path = join(folder, `0${number} - ${title}.${kind}`)
  const tags = { title, artist, album_artist: artist, album, track: number }
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `sine=f=${300 + number * 70}:d=8:sample_rate=96000`, ...Object.entries(tags).flatMap(([k, v]) => ['-metadata', `${k}=${v}`]),
    ...(kind === 'flac' ? ['-ar', '96000', '-sample_fmt', 's32', '-c:a', 'flac'] : ['-ar', '44100', '-c:a', 'libmp3lame', '-b:a', '192k']), path])
  return path
}
const flac = song('Nova Band', 'First Light', 1, 'Morning', 'flac')
song('Nova Band', 'First Light', 2, 'Evening', 'mp3')
song('Nova Band', 'Second Dawn', 1, 'Again', 'flac')
song('Nobody Knows Them', 'Garage Tape', 1, 'Untuned', 'mp3')
const listing = () => readdirSync(root, { recursive: true }).sort().join()
const before = listing()

// ---- MusicBrainz and its covers ----
const cover = execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=0xc81ec8:s=500x500', '-frames:v', '1', '-f', 'image2pipe', '-c:v', 'mjpeg', '-'])
const NOVA = { id: '11111111-1111-4111-8111-111111111111', name: 'Nova Band', score: 100, disambiguation: 'the one from Oslo', 'life-span': { begin: '1994' }, genres: [{ name: 'dream pop' }], tags: [] }
const group = (n, title, date) => ({ id: `2222222${n}-2222-4222-8222-222222222222`, title, score: 100, 'first-release-date': date, genres: [{ name: 'dream pop' }], tags: [], 'artist-credit': [{ name: NOVA.name, joinphrase: '' }] })
const FIRST = group(1, 'First Light', '1997-03-04')
const SECOND = group(2, 'Second Dawn', '2001-09-10')
let down = true
let refused = 0
const musicbrainz = createServer((request, response) => {
  const url = new URL(request.url, 'http://musicbrainz')
  const answer = (status, body) => response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))
  if (down) {
    refused++
    return answer(500, { error: 'out of order' })
  }
  const query = url.searchParams.get('query') ?? ''
  if (/\/front/.test(url.pathname)) return url.pathname.includes(FIRST.id) ? response.writeHead(200, { 'content-type': 'image/jpeg' }).end(cover) : answer(404, {})
  if (url.pathname === '/artist') return answer(200, { artists: query.includes(NOVA.name) ? [NOVA] : [] })
  if (url.pathname === `/artist/${NOVA.id}`) return answer(200, NOVA)
  if (url.pathname === '/release-group') return answer(200, { 'release-groups': [FIRST, SECOND].filter((g) => query.includes(g.title) || url.searchParams.get('artist') === NOVA.id) })
  const one = [FIRST, SECOND].find((g) => url.pathname === `/release-group/${g.id}`)
  answer(one ? 200 : 404, one ?? {})
})
await new Promise((ok) => musicbrainz.listen(Number(process.env.MUSICBRAINZ_PORT), '127.0.0.1', ok))

const api = await session(base)
const key = (await (await fetch(`${base}/api/v1/health`)).json()).public_key
const library = await api.post('/libraries', { name: 'Records', kind: 'music', folders: [root] })
const find = async (title) => {
  for (const artist of (await api.get(`/libraries/${library.id}/items?limit=50`)).items)
    for (const item of [artist, ...(await api.get(`/items/${artist.id}/children`))]) if (item.title === title) return item
}
const titlePage = (item) => `${base}/title/s-${encodeURIComponent(key)}-${item.id}`

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const errors = []
let page
try {
  page = await signIn(browser, base, errors)
  const main = page.getByRole('main')
  const open = async (item) => {
    await page.goto(titlePage(item))
    await shown(page)
  }
  /** Whether a picture in `where` is the stand-in's cover (one magenta). */
  const covered = (where) =>
    where.locator('img').evaluateAll((images) =>
      images.filter((i) => i.complete && i.naturalWidth).some((image) => {
        const canvas = Object.assign(document.createElement('canvas'), { width: 1, height: 1 })
        const context = canvas.getContext('2d')
        context.drawImage(image, 0, 0, 1, 1)
        const [r, g, b] = context.getImageData(0, 0, 1, 1).data
        return Math.abs(r - 200) < 30 && g < 70 && Math.abs(b - 200) < 30
      }),
    )
  const row = (title) => main.getByRole('button', { name: new RegExp(`^(Play|Pause) ${title}$`) })

  step('MusicBrainz is out of order: the album is there, with its tracks and no cover')
  const first = await until('the album is scanned', () => find('First Light'))
  await until('MusicBrainz was asked', () => refused > 0)
  await open(first)
  await row('Morning').waitFor()
  if (await covered(main)) fail('a cover came from nowhere')

  step('it’s back, and Fill in missing info finds the rest: the cover, the year, the genre, the artist')
  down = false
  await page.goto(`${base}/server/${encodeURIComponent(key)}/libraries`)
  await page.getByRole('button', { name: 'Options for Records' }).click()
  await page.getByRole('menuitem', { name: 'Fill in missing info' }).click()
  await until('the album has its year', async () => (await find('First Light')).year === 1997, 60_000)
  await waitIdle(api)
  await open(first)
  await until('the cover shows', () => covered(main), 20_000)
  await main.getByText(/1997/).first().waitFor()
  await main.getByText('dream pop', { exact: false }).first().waitFor()
  await page.screenshot({ path: `${out}/covers-album.png` })
  const ids = (await api.get(`/items/${first.id}`)).external_ids
  if (ids.musicbrainz !== FIRST.id) fail(`the album’s MusicBrainz id is ${ids.musicbrainz}`)
  await page.goto(`${base}/libraries/${encodeURIComponent(key)}/${library.id}`)
  await shown(page)
  await main.getByRole('link', { name: /Nova Band/ }).first().click()
  await page.waitForURL(/\/title\//)
  await shown(page)
  await main.getByText('the one from Oslo').waitFor()
  await until('the album’s cover shows on its artist’s page', () => covered(main.getByRole('link').filter({ hasText: 'First Light' }).first()), 20_000)

  step('no cover there, or not known at all: the albums keep their names and play')
  const second = await find('Second Dawn')
  if (second.year !== 2001) fail('Second Dawn isn’t matched')
  await open(second)
  await row('Again').waitFor()
  if (await covered(main)) fail('Second Dawn wears another album’s cover')
  if (await main.locator('img').evaluateAll((images) => images.some((i) => i.complete && !i.naturalWidth && i.checkVisibility({ opacityProperty: true })))) fail('a broken picture shows')
  await page.screenshot({ path: `${out}/covers-none.png` })
  await open(await find('Garage Tape'))
  await row('Untuned').waitFor()

  step('each row shows its format, with the details')
  await open(first)
  for (const [title, format] of [['Morning', 'FLAC'], ['Evening', 'MP3']]) {
    const text = await row(title).innerText()
    if (!text.split('\n').includes(format)) fail(`${title}’s row doesn’t say ${format}: ${text}`)
  }
  await row('Morning').getByText(/^FLAC/).hover()
  await row('Morning').getByRole('tooltip').filter({ hasText: /96 kHz · Mono/ }).waitFor()

  step('the FLAC plays from the keyboard, its bytes those of the file')
  await row('Morning').focus()
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => document.querySelector('audio')?.currentTime > 0.5, null, { timeout: 20_000 })
  const got = await page.evaluate(async () => {
    const response = await fetch(document.querySelector('audio').src)
    const digest = await crypto.subtle.digest('SHA-1', await response.arrayBuffer())
    return { type: response.headers.get('content-type'), sha1: [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('') }
  })
  if (!/flac/.test(got.type)) fail(`the browser gets ${got.type}`)
  if (got.sha1 !== sha1(readFileSync(flac))) fail('what plays isn’t the file')
  await page.screenshot({ path: `${out}/lossless.png` })

  step('at its end, the MP3 plays on')
  await page.waitForFunction(() => /^Pause Evening/.test(document.querySelector('main [aria-pressed=true]')?.getAttribute('aria-label') ?? '') && document.querySelector('audio')?.currentTime > 0.3, null, { timeout: 30_000 })
  if (listing() !== before) fail(`the music folder changed: ${listing()}`)

  if (errors.length) fail(`page errors: ${errors.join(' | ')}`)
  step('done')
} catch (e) {
  await page?.screenshot({ path: `${out}/lossless-covers-failed.png`, fullPage: true }).catch(() => {})
  throw e
} finally {
  await browser.close()
  musicbrainz.close()
  musicbrainz.closeAllConnections()
}
