// The languages a person understands, in the player. A film with an English and a French audio track is really heard
// in the language chosen in Settings, and shows the subtitles asked for, whether they're inside the file or next to
// it; the keyboard switches them. Others are found on OpenSubtitles: no key, a wrong key, no result, a slow answer
// to a language left meanwhile and the day's limit are each handled, and nothing is written in the media folder.
// With languages to get automatically, a film that arrives from a download has the ones it lacks, and only those.
// Usage: BASE_URL=… SEEDER_URL=… FILMS=<an empty folder> SUBTITLES_PORT=<where the server looks for OpenSubtitles>
//        OUT_DIR=… node tests/e2e/subtitles.mjs
// The server is the golden fixture (owner `alex`, a TMDB key); the seeder a second server. OpenSubtitles is the
// script's stand-in (LITHIUM_OPENSUBTITLES_URL).
import { execFileSync } from 'node:child_process'
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { session } from './fixture.mjs'
import { shown } from './lib/pages.mjs'
import { playsPast, seeder, signIn, swarm, until } from './lib/torrents.mjs'

const base = process.env.BASE_URL
const films = process.env.FILMS
const out = process.env.OUT_DIR ?? '.impeccable/review'
const step = (text) => console.log(`• ${text}`)
const fail = (message) => {
  throw new Error(message)
}

const SECONDS = 60
const srt = (text) => `1\n00:00:00,100 --> 00:00:${SECONDS - 1},000\n${text}\n`
/** English (300 Hz) and French (1500 Hz) audio, English subtitles inside. */
const film = (path) => {
  mkdirSync(join(path, '..'), { recursive: true })
  const inside = join(out, 'inside.srt')
  writeFileSync(inside, srt('Inside, in English'))
  const tone = (hz) => ['-f', 'lavfi', '-i', `sine=f=${hz}:d=${SECONDS}`]
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=s=640x360:r=24:d=${SECONDS}`, ...tone(300), ...tone(1500), '-i', inside,
    '-map', '0', '-map', '1', '-map', '2', '-map', '3', '-c:v', 'libx264', '-preset', 'ultrafast', '-b:v', '300k', '-g', '48', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-c:s', 'mov_text',
    '-metadata:s:a:0', 'language=eng', '-metadata:s:a:1', 'language=fre', '-metadata:s:s:0', 'language=eng', '-disposition:a:1', '0', '-disposition:s:0', '0', '-movflags', '+faststart', path])
  return path
}
const folder = join(films, 'Heat (1995)')
film(join(folder, 'Heat (1995).mp4'))
writeFileSync(join(folder, 'Heat (1995).fr.srt'), srt('À côté, en français'))
const files = () => readdirSync(films, { recursive: true }).sort().join()
const before = files()

// ---- OpenSubtitles: Spanish for any film, English slowly, French for a film it knows by its id, nothing else ----
const asked = []
let full = false
let slow = null
const opensubtitles = createServer(async (request, response) => {
  let raw = ''
  for await (const chunk of request) raw += chunk
  const url = new URL(request.url, 'http://opensubtitles')
  const answer = (status, body) => response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))
  if (url.pathname.startsWith('/file/')) return response.end(srt({ 1: 'Encontrado, en español', 2: 'Found, in English', 3: 'Trouvé, en français' }[url.pathname.at(-1)]))
  if (request.headers['api-key'] !== 'good-key') return answer(403, { message: 'You cannot consume this service' })
  if (url.pathname === '/download') return full ? answer(406, { message: 'You have downloaded your allowed 20 subtitles' }) : answer(200, { link: `http://${request.headers.host}/file/${JSON.parse(raw).file_id}` })
  const language = url.searchParams.get('languages')
  asked.push({ language, imdb: url.searchParams.get('imdb_id'), tmdb: url.searchParams.get('tmdb_id') })
  const found = (id, release) => ({ data: [{ attributes: { language, download_count: 12, release, files: [{ file_id: id }] } }] })
  if (language === 'en') {
    await new Promise((ok) => (slow = ok))
    return answer(200, found(2, 'Heat.in.English'))
  }
  if (language === 'es') return answer(200, found(1, 'Heat.en.espanol'))
  if (language === 'fr' && url.searchParams.get('tmdb_id')) return answer(200, found(3, 'The.Matrix.en.francais'))
  answer(200, { data: [] })
})
await new Promise((ok) => opensubtitles.listen(Number(process.env.SUBTITLES_PORT), '127.0.0.1', ok))

const net = await swarm()
const matrix = net.torrent(film(join(out, 'made', 'The.Matrix.1999.1080p.WEB-DL.x264-LITH.mp4')))
const source = await seeder(process.env.SEEDER_URL, net)
await source.seed(matrix)

const api = await session(base)
const library = await api.post('/libraries', { name: 'Languages', kind: 'movies', folders: [films] })
const titled = async (title) => (await api.get(`/libraries/${library.id}/items?limit=50`)).items.find((i) => i.title === title)
const heat = await until('Heat is in the library', () => titled('Heat'))
const key = (await (await fetch(`${base}/api/v1/health`)).json()).public_key
const server = (path) => `${base}/server/${encodeURIComponent(key)}${path}`

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const errors = []
let page
try {
  page = await signIn(browser, base, errors)
  const player = page.getByRole('dialog', { name: /^Playing / })
  const play = async (item) => {
    await page.goto(`${base}/title/s-${encodeURIComponent(key)}-${item.id}`)
    await shown(page)
    await page.getByRole('main').getByRole('button', { name: /^(Play|Resume)\b/ }).first().click()
    await playsPast(page, 0.5)
  }
  /** The loudest tone the film makes now (0: none yet, as while another track opens). */
  const heard = () =>
    page.evaluate(async () => {
      const sound = document.querySelector('[role=dialog] video').captureStream().getAudioTracks()
      if (!sound.length) return 0
      const context = new AudioContext()
      const analyser = context.createAnalyser()
      analyser.fftSize = 8192
      context.createMediaStreamSource(new MediaStream(sound)).connect(analyser)
      const levels = new Float32Array(analyser.frequencyBinCount)
      for (const end = Date.now() + 10_000; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) {
        analyser.getFloatFrequencyData(levels)
        const loudest = levels.indexOf(Math.max(...levels))
        if (levels[loudest] > -60) return (context.close(), (loudest * context.sampleRate) / analyser.fftSize)
      }
      return 0
    })
  const hears = async (language) => {
    const hz = { English: 300, French: 1500 }[language]
    let got
    await until('', async () => Math.abs((got = await heard()) - hz) < 30, 20_000).catch(() => fail(`it plays a ${Math.round(got)} Hz tone, not the ${language} track’s ${hz} Hz`))
  }
  /** The subtitle on screen now (null: none). */
  const reads = async (text) => {
    const now = () => page.evaluate(() => [...(document.querySelector('[role=dialog] video')?.textTracks ?? [])].filter((t) => t.mode === 'showing').flatMap((t) => [...(t.activeCues ?? [])].map((c) => c.text)).join(' / ') || null)
    await until('', async () => (await now()) === text, 15_000).catch(async () => fail(`the subtitles read “${await now()}”, not “${text}”`))
  }
  const openSettings = async () => {
    await page.mouse.move(400, 400)
    await page.mouse.move(500, 450)
    await player.getByRole('button', { name: 'Settings' }).click()
  }
  const track = (group, name) => page.getByRole('radiogroup', { name: group, exact: true }).getByRole('radio', { name })
  const prefer = async ({ audio, subtitles, language }) => {
    await page.goto(`${base}/settings/languages`)
    const choose = async (label, option) => {
      await page.getByRole('combobox', { name: label, exact: true }).click()
      await page.getByRole('option', { name: option, exact: true }).click()
    }
    if (audio) await choose('Audio', audio)
    await page.getByRole('radio', { name: subtitles, exact: true }).check()
    if (language) await choose('Subtitle language', language)
    await page.getByRole('button', { name: 'Save languages' }).click()
    await page.getByRole('button', { name: 'Saved', exact: true }).waitFor()
  }

  step('nothing chosen: the film is heard in its own language, without subtitles')
  await play(heat)
  await hears('English')
  await reads(null)

  step('audio in French, no subtitles: the French track is heard')
  await prefer({ audio: 'French', subtitles: 'Off' })
  await play(heat)
  await hears('French')
  await reads(null)
  await openSettings()
  await track('Audio', /French/).and(page.locator('[aria-checked=true]')).waitFor()

  step('always French subtitles: the file next to the film; always English: the ones inside it')
  await prefer({ subtitles: 'Always', language: 'French' })
  await play(heat)
  await reads('À côté, en français')
  await prefer({ subtitles: 'Always', language: 'English' })
  await play(heat)
  await reads('Inside, in English')
  await hears('French')

  step('languages the film doesn’t have: it plays as it is, without subtitles')
  await prefer({ audio: 'German', subtitles: 'Always', language: 'Spanish' })
  await play(heat)
  await hears('English')
  await reads(null)

  step('from the keyboard, in the player: French subtitles, then the French track')
  await openSettings()
  await track('Subtitles', 'Off').focus()
  for (let i = 0; i < 5 && !(await track('Subtitles', /French/).evaluate((o) => o === document.activeElement)); i++) await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await reads('À côté, en français')
  if (!(await track('Audio', /French/).isVisible())) await openSettings()
  await track('Audio', /French/).focus()
  await page.keyboard.press('Enter')
  await hears('French')
  await page.screenshot({ path: `${out}/subtitles-player.png` })

  const find = page.getByRole('dialog', { name: 'Find subtitles' })
  const search = async () => {
    if (!(await page.getByRole('button', { name: 'Find subtitles…' }).isVisible())) await openSettings()
    await page.getByRole('button', { name: 'Find subtitles…' }).click()
    await find.waitFor()
  }
  const searchIn = async (language) => {
    await find.getByRole('combobox', { name: 'Language' }).click()
    await page.getByRole('option', { name: language, exact: true }).click()
  }
  const giveKey = async (text) => {
    await page.goto(server('/settings/subtitles'))
    const card = page.getByRole('region', { name: 'OpenSubtitles', exact: true })
    const save = card.getByRole('button', { name: 'Save key' })
    await card.getByText(/^Searching (needs|uses)/).waitFor({ timeout: 3000 }).catch(() => card.getByRole('button', { name: /^OpenSubtitles/ }).click())
    const replace = card.getByRole('button', { name: 'Replace the OpenSubtitles API key' })
    if (await replace.count()) await replace.click()
    await card.locator('input').fill(text)
    await save.click()
    await card.getByText('Searching uses your OpenSubtitles API key.').waitFor()
  }

  step('find others: without a key, then with a wrong one, it says what to do')
  await search()
  await find.getByRole('alert').filter({ hasText: /need an OpenSubtitles API key/i }).waitFor()
  await giveKey('bad-key')
  await play(heat)
  await search()
  await find.getByRole('alert').filter({ hasText: 'refused the key' }).waitFor()

  step('with a good one: none in German; a slow answer for a language left meanwhile isn’t shown')
  await giveKey('good-key')
  await play(heat)
  await search()
  await searchIn('German')
  await find.getByText('None found in German.').waitFor()
  await searchIn('English')
  await until('English is searched', () => slow)
  await searchIn('Spanish')
  await find.getByText('Heat.en.espanol').waitFor()
  const late = page.waitForResponse((r) => r.url().includes('/subtitles/search?language=eng'))
  slow()
  await late
  await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))))
  if (await find.getByText('Heat.in.English').count()) fail('searching Spanish, the English subtitles found before are listed')

  step('the day’s limit is reached: it says so; later, “Use” shows them at once, and at the next playback')
  full = true
  await find.getByRole('button', { name: 'Use' }).click()
  await find.getByRole('alert').filter({ hasText: 'quota is used up for today' }).waitFor()
  await page.screenshot({ path: `${out}/subtitles-quota.png` })
  full = false
  await find.getByRole('button', { name: 'Search again' }).click()
  await find.getByRole('button', { name: 'Use' }).click()
  await find.waitFor({ state: 'detached' })
  await reads('Encontrado, en español')
  await play(heat)
  // Spanish is still the language Alex always wants.
  await reads('Encontrado, en español')
  if (files() !== before) fail(`the media folder changed: ${files()}`)

  step('English and French to get automatically: a film downloaded gets French, the one it lacks')
  await page.goto(server('/settings/subtitles'))
  const automatic = page.getByRole('region', { name: 'Get automatically' })
  await automatic.getByRole('button', { name: /^Get automatically/ }).click()
  for (const language of ['English', 'French']) await automatic.getByText(language, { exact: true }).click()
  await automatic.getByRole('button', { name: 'Save languages' }).click()
  await until('the languages are saved', async () => (await api.get('/settings/subtitles')).languages.length === 2)
  asked.length = 0
  await page.goto(server('/downloads'))
  await page.getByRole('button', { name: 'Add a torrent' }).click()
  await page.getByLabel('Magnet link or .torrent URL').fill(matrix.magnet)
  await page.keyboard.press('Enter')
  const place = page.getByRole('dialog', { name: 'Add to a library' })
  await place.getByText(/^The Matrix → /).waitFor({ timeout: 30_000 })
  await place.getByRole('combobox', { name: 'Library' }).click()
  await page.getByRole('option', { name: 'Languages', exact: true }).click()
  await place.getByRole('button', { name: 'Download', exact: true }).click()
  await page.getByRole('main').getByRole('listitem').filter({ hasText: 'The.Matrix' }).getByText('Added to Languages').waitFor({ timeout: 60_000 })
  const added = await until('The Matrix is in the library', () => titled('The Matrix'))
  const [file] = (await api.get(`/items/${added.id}`)).files
  await until('its French subtitles arrive', async () => (await api.get(`/files/${file.id}/subtitles`)).length === 1)
  if (asked.some((a) => a.language !== 'fr')) fail(`it looked for ${asked.map((a) => a.language)}: English is in the file`)
  const copy = readdirSync(films, { recursive: true }).filter((f) => f.includes('Matrix') && f.endsWith('.srt'))
  if (copy.length) fail(`subtitles were written in the media folder: ${copy}`)
  await prefer({ subtitles: 'Always', language: 'French' })
  await play(added)
  await reads('Trouvé, en français')
  if (!readFileSync(join(folder, 'Heat (1995).fr.srt'), 'utf8').includes('À côté')) fail('the film’s own subtitles changed')

  if (errors.length) fail(`page errors: ${errors.join(' | ')}`)
  step('done')
} catch (e) {
  await page?.screenshot({ path: `${out}/subtitles-failed.png` }).catch(() => {})
  throw e
} finally {
  await browser.close()
  net.close()
  opensubtitles.close()
  opensubtitles.closeAllConnections()
}
