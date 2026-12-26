// "Import media": files on this computer go into a library. A documentary TMDB doesn't know, described by hand with a
// poster (its page, and its NFO and poster on the disk); a film matched on the stand-in TMDB; two episodes of a show and
// an untagged album by hand; an upload cut in the middle that goes on by itself, with the dialog closed; an unfinished
// upload picked up again after the page is reloaded; a video dropped on the window; and all of it from the keyboard once.
// Usage: BASE_URL=… TMDB_URL=<where the server looks for TMDB> MEDIA=<the fixture's media> OUT_DIR=… node tests/e2e/import-media.mjs
// The server is the golden fixture (owner `alex`, and `sam`, who isn't an admin).
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { session } from './fixture.mjs'
import { shown } from './lib/pages.mjs'
import { signIn, until } from './lib/torrents.mjs'

const base = process.env.BASE_URL
const out = process.env.OUT_DIR ?? '.impeccable/review'
const step = (text) => console.log(`• ${text}`)
const expect = (ok, message) => {
  if (!ok) throw new Error(message)
}

// ---- The stand-in TMDB: a film with the documentary's very name, and Dusk Patrol ----
const FILMS = [
  { id: 501, title: 'The Lost Valley', release_date: '2019-01-01', overview: 'A blockbuster with dragons.' },
  { id: 502, title: 'Dusk Patrol', release_date: '2004-03-05', overview: 'Night shift on the coast.' },
]
const searches = []
const tmdb = createServer((req, res) => {
  const url = new URL(req.url, 'http://x')
  const query = (url.searchParams.get('query') ?? '').toLowerCase()
  if (url.pathname === '/search/movie') searches.push(query)
  const film = FILMS.find((f) => url.pathname === `/movie/${f.id}`)
  const body = url.pathname === '/search/movie' ? { results: FILMS.filter((f) => query && f.title.toLowerCase().includes(query)) } : film
  res.statusCode = body ? 200 : 404
  res.setHeader('content-type', 'application/json')
  res.end(JSON.stringify(body ?? {}))
})
await new Promise((ok) => tmdb.listen(Number(new URL(process.env.TMDB_URL).port), '127.0.0.1', ok))

// ---- The files on this computer, and the server's libraries, empty ----
const mine = join(out, 'computer')
mkdirSync(mine, { recursive: true })
const file = (name) => join(mine, name)
const clip = join(process.env.MEDIA, 'Movies/Heat (1995)/Heat (1995).mp4')
for (const name of ['The.Lost.Valley.2019.1080p.mp4', 'Dusk.Patrol.2004.mp4', 'Our Garden S01E01 Spring.mp4', 'Our Garden S01E02 Summer.mp4', 'Harbour.mp4', 'Lighthouse.mp4']) copyFileSync(clip, file(name))
writeFileSync(file('The.Lost.Valley.2019.1080p.en.srt'), '1\n00:00:01,000 --> 00:00:03,000\nThe valley\n')
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x00a000:s=600x900', '-frames:v', '1', file('poster.png')])
for (const [n, tone] of [330, 440].entries()) execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `sine=f=${tone}:d=5`, '-map_metadata', '-1', '-c:a', 'libmp3lame', file(`0${n + 1} - ${['Dawn', 'Dusk'][n]}.mp3`)])

const api = await session(base)
await api.put('/settings/metadata', { tmdb_api_key: 'e2e-key' })
const folder = (name) => {
  const path = join(out, 'server', name)
  mkdirSync(path, { recursive: true })
  return path
}
const libraries = {}
for (const [name, kind] of [['Documentaries', 'movies'], ['Series', 'shows'], ['Home videos', 'other'], ['Records', 'music']])
  libraries[name] = { ...(await api.post('/libraries', { name, kind, folders: [folder(name)] })), path: folder(name) }
const key = (await (await fetch(`${base}/api/v1/health`)).json()).public_key
const tree = (dir) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name).slice(dir.length + 1)).sort()
const items = async (name) => (await api.get(`/libraries/${libraries[name].id}/items?limit=50`)).items

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const errors = []
let page
try {
  page = await signIn(browser, base, errors)
  const dialog = page.getByRole('dialog')
  const openLibrary = async (name) => {
    await page.goto(`${base}/libraries/${encodeURIComponent(key)}/${libraries[name].id}`)
    await shown(page)
    await page.getByRole('button', { name: 'Import media' }).click()
    await dialog.getByRole('heading', { name: 'Import media' }).waitFor()
  }
  const choose = (...names) => dialog.locator('[data-import-files]').setInputFiles(names.map(file))
  const added = async (title, library) => page.getByText(`${title} is in ${library}`).waitFor({ timeout: 30_000 })

  step('from a library’s page: two films chosen, the first a documentary TMDB takes for another film')
  await openLibrary('Documentaries')
  await page.screenshot({ path: `${out}/import-choose.png` })
  await choose('The.Lost.Valley.2019.1080p.mp4', 'The.Lost.Valley.2019.1080p.en.srt', 'Dusk.Patrol.2004.mp4')
  // By name: Dusk Patrol comes first.
  await dialog.getByText('1 of 2').waitFor()

  step('Dusk Patrol is found on TMDB and matched')
  expect((await dialog.getByLabel('Title').inputValue()) === 'Dusk Patrol 2004', 'the search isn’t the file’s title and year')
  await dialog.getByRole('option', { name: /Dusk Patrol/ }).waitFor()
  await page.keyboard.press('Enter')
  await dialog.getByText('Its info and artwork come from TMDB.').waitFor()
  await page.screenshot({ path: `${out}/import-matched.png` })
  await until('the button that adds it has the focus', () => page.evaluate(() => document.activeElement?.textContent === 'Add to Documentaries'))
  await page.keyboard.press('Enter')

  step('the documentary is described by hand, with a poster')
  await dialog.getByText('2 of 2').waitFor()
  await dialog.getByRole('option', { name: /A blockbuster with dragons/ }).waitFor()
  await dialog.getByRole('tab', { name: 'Describe it myself' }).click()
  expect((await dialog.getByLabel('Title').inputValue()) === 'The Lost Valley', 'the title isn’t the file’s')
  expect((await dialog.getByLabel('Year').inputValue()) === '2019', 'the year isn’t the file’s')
  await dialog.getByLabel('Summary').fill('The people & the river <as they were>.')
  await dialog.getByLabel('Genres').fill('Documentary, Nature')
  await dialog.getByLabel('Studios').fill('Our club')
  await dialog.locator('[data-import-poster]').setInputFiles(file('poster.png'))
  await dialog.getByRole('img', { name: 'The poster chosen' }).waitFor()
  await page.screenshot({ path: `${out}/import-by-hand.png` })
  await dialog.getByRole('button', { name: 'Add to Documentaries' }).click()
  await dialog.waitFor({ state: 'detached' })
  await added('Dusk Patrol', 'Documentaries')
  await added('The Lost Valley', 'Documentaries')

  step('its page opens from the message, and the disk is clean')
  await page.getByRole('listitem').filter({ hasText: 'The Lost Valley is in Documentaries' }).getByRole('button', { name: 'Open' }).click()
  await page.waitForURL(/\/title\//)
  await shown(page)
  const main = page.getByRole('main')
  await main.getByRole('heading', { name: 'The Lost Valley', level: 1 }).waitFor()
  await main.getByText('The people & the river <as they were>.').first().waitFor()
  await main.getByText('Documentary').first().waitFor()
  expect(!(await main.getByText('dragons').count()), 'TMDB’s film took its place')
  const valley = 'The Lost Valley (2019)/The Lost Valley (2019)'
  const disk = tree(libraries.Documentaries.path)
  const has = (pattern) => disk.find((path) => pattern.test(path)) ?? (() => { throw new Error(`no ${pattern} in ${disk.join(', ')}`) })()
  has(/^The Lost Valley \(2019\)\/.*\.mp4$/)
  has(/^The Lost Valley \(2019\)\/.*\.en\.srt$/)
  has(/^The Lost Valley \(2019\)\/.*-poster\.jpg$/)
  const nfo = readFileSync(join(libraries.Documentaries.path, has(/^The Lost Valley \(2019\)\/.*\.nfo$/)), 'utf8')
  expect(nfo.includes('<title>The Lost Valley</title>') && nfo.includes('river &lt;as they were') && nfo.includes('<lockdata>true</lockdata>'), `the NFO of ${valley}: ${nfo}`)
  await until('its poster is the green one', () =>
    page.evaluate(() => [...document.querySelectorAll('main img')].some((image) => {
      if (!image.complete || !image.naturalWidth) return false
      const context = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d')
      try {
        context.drawImage(image, 0, 0, 1, 1)
        const [r, g, b] = context.getImageData(0, 0, 1, 1).data
        return r < 60 && g > 120 && b < 60
      } catch {
        return false
      }
    })),
  )
  await page.screenshot({ path: `${out}/import-page.png` })
  const films = await items('Documentaries')
  const byTitle = (title) => films.find((i) => i.title === title) ?? (() => { throw new Error(`no ${title}: ${films.map((i) => i.title).join(', ')}`) })()
  expect((await api.get(`/items/${byTitle('The Lost Valley').id}`)).metadata_status === 'local', 'the documentary was matched')
  expect((await api.get(`/items/${byTitle('Dusk Patrol').id}`)).external_ids.tmdb === '502', 'Dusk Patrol isn’t matched to TMDB')

  step('its info edited in the app: the NFO follows')
  await api.patch(`/items/${byTitle('The Lost Valley').id}/metadata`, { tagline: 'Before the dam' })
  expect(readFileSync(join(libraries.Documentaries.path, has(/^The Lost Valley \(2019\)\/.*\.nfo$/)), 'utf8').includes('Before the dam'), 'the NFO kept the old info')

  step('two episodes of a show, by hand')
  await openLibrary('Series')
  await choose('Our Garden S01E01 Spring.mp4', 'Our Garden S01E02 Summer.mp4')
  await dialog.getByRole('tab', { name: 'Describe it myself' }).click()
  expect((await dialog.getByLabel('Title', { exact: true }).first().inputValue()) === 'Our Garden', 'the show’s title isn’t the files’')
  expect((await dialog.getByLabel('Episode of Our Garden S01E02 Summer.mp4').inputValue()) === '2', 'the episode isn’t the file’s')
  await dialog.getByLabel('Title of Our Garden S01E02 Summer.mp4').fill('High summer')
  await page.screenshot({ path: `${out}/import-show.png` })
  await dialog.getByRole('button', { name: 'Add to Series' }).click()
  await added('Our Garden', 'Series')
  const [show] = await items('Series')
  const [season] = await api.get(`/items/${show.id}/children`)
  const titles = (await api.get(`/items/${season.id}/children`)).map((e) => e.title)
  expect(titles.join() === 'Spring,High summer', `the episodes are ${titles.join()}`)
  expect(tree(libraries.Series.path).some((p) => p.endsWith('tvshow.nfo')), 'no tvshow.nfo')

  step('an album without tags: its tracks are named, and its tags written')
  await openLibrary('Records')
  await choose('01 - Dawn.mp3', '02 - Dusk.mp3')
  await dialog.getByRole('tab', { name: 'Describe it myself' }).click()
  await dialog.getByLabel('Title', { exact: true }).first().fill('Field Notes')
  await dialog.getByLabel('Artist').fill('The Neighbours')
  await dialog.getByLabel('Year').fill('2021')
  await page.screenshot({ path: `${out}/import-album.png` })
  await dialog.getByRole('button', { name: 'Add to Records' }).click()
  await added('Field Notes', 'Records')
  const records = tree(libraries.Records.path)
  const dawn = records.find((p) => /Dawn\.mp3$/.test(p))
  expect(dawn?.startsWith('The Neighbours/') && records.some((p) => p.endsWith('album.nfo')), `the album’s files: ${records.join(', ')}`)
  const tags = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format_tags', '-of', 'json', join(libraries.Records.path, dawn)], { encoding: 'utf8' })).format.tags
  expect(tags.album === 'Field Notes' && tags.title === 'Dawn', `the tags: ${JSON.stringify(tags)}`)

  step('the connection drops in the middle: the upload goes on by itself, with the dialog closed')
  let cut = true
  await page.route(/\/imports\/[^/]+\/files\//, (route) => (cut ? route.abort('connectionreset') : route.continue()))
  await openLibrary('Home videos')
  await choose('Harbour.mp4')
  await dialog.getByText(/Connection lost/).waitFor()
  await dialog.getByLabel('Title').fill('The harbour')
  await dialog.getByRole('button', { name: 'Add to Home videos' }).click()
  await dialog.waitFor({ state: 'detached' })
  await page.getByText(/^Uploading \d+ %$/).waitFor()
  cut = false
  await added('The harbour', 'Home videos')
  await page.unroute(/\/imports\/[^/]+\/files\//)

  step('the page reloaded with an upload unfinished: the same file goes on from there')
  const video = readFileSync(file('Lighthouse.mp4'))
  const half = Math.floor(video.length / 2)
  const left = await api.post('/imports', { library_id: libraries['Home videos'].id, files: [{ name: 'Lighthouse.mp4', size: video.length }] })
  const sent = await fetch(`${base}/api/v1/imports/${left.id}/files/0?offset=0`, { method: 'PUT', headers: { authorization: `Bearer ${api.token}` }, body: video.subarray(0, half) })
  expect(sent.ok, `the first half: ${sent.status}`)
  const offsets = []
  page.on('request', (r) => r.method() === 'PUT' && r.url().includes(left.id) && offsets.push(Number(new URL(r.url()).searchParams.get('offset'))))
  await page.goto(`${base}/`)
  await shown(page)

  step('dropped on the window: the import opens with it; done from the keyboard alone')
  const dropped = await page.evaluateHandle((bytes) => {
    const dt = new DataTransfer()
    dt.items.add(new File([Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0))], 'Lighthouse.mp4', { type: 'video/mp4' }))
    return dt
  }, video.toString('base64'))
  await page.dispatchEvent('body', 'dragover', { dataTransfer: dropped })
  await page.getByText('Drop media to import it, or .torrent files to download them').waitFor()
  await page.dispatchEvent('body', 'drop', { dataTransfer: dropped })
  await dialog.getByRole('heading', { name: 'Import media' }).waitFor()
  const focus = () => page.evaluate(() => document.activeElement?.textContent?.trim() || document.activeElement?.id)
  const tabTo = async (what) => {
    for (let i = 0; i < 40; i++) {
      if (what.test((await focus()) ?? '')) return
      await page.keyboard.press('Tab')
    }
    throw new Error(`Tab never reached ${what}`)
  }
  await tabTo(/^Documentaries|^Movies|^Home videos|^Clips/)
  await page.keyboard.press('Enter')
  await page.getByRole('option', { name: 'Home videos' }).waitFor()
  // The list takes the focus, then moves it, a moment after each key: on a slow machine, keys pressed before that are lost.
  await until('the list has the focus', () => page.evaluate(() => document.activeElement?.getAttribute('role') === 'option'))
  for (let i = 0, at; i < 20 && (at = await focus()) !== 'Home videos'; i++) {
    await page.keyboard.press('ArrowDown')
    await until(`the arrow moves on from ${at}`, async () => (await focus()) !== at)
  }
  await page.keyboard.press('Enter')
  await until('Home videos is chosen', async () => (await dialog.getByRole('combobox').innerText()) === 'Home videos')
  await tabTo(/^Upload$/)
  await page.keyboard.press('Enter')
  await dialog.getByRole('heading', { name: 'What is this video?' }).waitFor()
  await until('the title has the focus', async () => (await focus()) === 'import-title')
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('The lighthouse')
  await page.keyboard.press('Enter')
  await added('The lighthouse', 'Home videos')
  expect(offsets[0] === half, `the upload went on from ${offsets[0]}, not ${half}`)
  const lighthouse = tree(libraries['Home videos'].path).find((p) => /lighthouse.*\.mp4$/i.test(p))
  expect(readFileSync(join(libraries['Home videos'].path, lighthouse)).equals(video), 'the file isn’t the one sent')

  step('nothing is left of the uploads, the files here are untouched, and only admins import')
  expect((await api.get('/imports')).length === 0, 'an import is left')
  const { folder: downloads } = await api.get('/settings/downloads')
  expect(!existsSync(join(downloads, '.imports')) || !readdirSync(join(downloads, '.imports')).length, 'upload folders are left')
  expect(readFileSync(file('Lighthouse.mp4')).equals(video), 'the original changed')
  const sam = await session(base, 'sam')
  const refused = await fetch(`${base}/api/v1/imports`, { headers: { authorization: `Bearer ${sam.token}` } })
  expect(refused.status === 403, `sam got ${refused.status}`)

  expect(!errors.length, `page errors: ${errors.join(' | ')}`)
  console.log('✓ import media')
} catch (e) {
  await page?.screenshot({ path: `${out}/import-failed.png` }).catch(() => {})
  throw e
} finally {
  await browser.close()
  tmdb.close()
}
