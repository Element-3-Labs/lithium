// The artwork and NFO files people already have: a film's and a show's own poster, backdrop, title and story show
// instead of the providers', in the library and on their pages, and stay through "Replace all info"; a home video no
// provider knows is named by its NFO; a broken NFO doesn't keep its film from being found; a poster or an NFO
// changed, then taken away, is followed. Through it all, not one file in the folders is written, moved or removed.
// Usage: BASE_URL=… MEDIA=<the fixture's media> OUT_DIR=… node tests/e2e/own-artwork.mjs
// The server is the golden fixture (owner `alex`, a TMDB key: the films are matched there).
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, join } from 'node:path'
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

const root = join(out, 'mine')
const at = (path) => {
  mkdirSync(dirname(join(root, path)), { recursive: true })
  return join(root, path)
}
const put = (path, text) => writeFileSync(at(path), text)
const video = (path) => copyFileSync(join(process.env.MEDIA, 'Movies/Heat (1995)/Heat (1995).mp4'), at(path))
const COLORS = { green: [0, 160, 0], magenta: [200, 0, 200], orange: [240, 130, 0], cyan: [0, 190, 190], blue: [20, 20, 220], yellow: [230, 220, 0] }
/** An image of one colour, told apart on screen by it. */
const picture = (path, color, size) =>
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `color=c=0x${COLORS[color].map((c) => c.toString(16).padStart(2, '0')).join('')}:s=${size}`, '-frames:v', '1', at(path)])
const nfo = (kind, fields) => `<?xml version="1.0" encoding="UTF-8"?>\n<!-- typed by hand -->\n<${kind}>\n${Object.entries(fields).map(([k, v]) => `  <${k}>${v}</${k}>\n`).join('')}</${kind}>\n`

const HEAT = 'Films/Heat (1995)'
video(`${HEAT}/Heat (1995).mp4`)
picture(`${HEAT}/poster.jpg`, 'green', '600x900')
picture(`${HEAT}/fanart.jpg`, 'blue', '1280x720')
put(`${HEAT}/movie.nfo`, nfo('movie', { title: 'Heat, the long cut', year: 1995, plot: 'A story I wrote myself.', genre: 'Sunday heist' }))
video('Films/IMG_2041/IMG_2041.mp4')
picture('Films/IMG_2041/IMG_2041-poster.jpg', 'magenta', '600x900')
put('Films/IMG_2041/IMG_2041.nfo', nfo('movie', { title: 'Summer in Brittany', year: 2021, plot: 'The boat, the rain, the crepes.' }))
video('Films/Ronin (1998)/Ronin (1998).mp4')
put('Films/Ronin (1998)/movie.nfo', '<movie><title>Ronin, half writ')
video('Shows/Severance/Season 01/Severance - S01E01.mp4')
picture('Shows/Severance/poster.png', 'orange', '600x900')
picture('Shows/Severance/season01-poster.jpg', 'cyan', '600x900')
put('Shows/Severance/tvshow.nfo', nfo('tvshow', { title: 'Severance at home', plot: 'My notes about the office.' }))
picture('Shows/Severance/Season 01/Severance - S01E01-thumb.jpg', 'yellow', '640x360')
put('Shows/Severance/Season 01/Severance - S01E01.nfo', nfo('episodedetails', { title: 'The first day, as I tell it', season: 1, episode: 1, plot: 'She wakes up on a table.' }))

/** Every file: its content and when it was last written. */
const disk = () =>
  readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => join(f.parentPath, f.name))
    .sort()
    .map((path) => `${path.slice(root.length)} ${createHash('sha1').update(readFileSync(path)).digest('hex')} ${statSync(path).mtimeMs}`)
const untouched = (before, when) => {
  const now = disk()
  const changed = [...now.filter((f) => !before.includes(f)).map((f) => `  now: ${f}`), ...before.filter((f) => !now.includes(f)).map((f) => `  was: ${f}`)]
  if (changed.length) fail(`${when}, the folders changed:\n${changed.join('\n')}`)
}
let before = disk()

const api = await session(base)
const key = (await (await fetch(`${base}/api/v1/health`)).json()).public_key
const films = await api.post('/libraries', { name: 'My films', kind: 'movies', folders: [join(root, 'Films')] })
const shows = await api.post('/libraries', { name: 'My shows', kind: 'shows', folders: [join(root, 'Shows')] })
const items = async (library) => (await api.get(`/libraries/${library.id}/items?limit=50`)).items
await until('the films and the show are scanned', async () => (await items(films)).length === 3 && (await items(shows)).length === 1)
await waitIdle(api)
const titled = async (library, title) => (await items(library)).find((i) => i.title === title) ?? fail(`no “${title}” in ${library.name}: ${(await items(library)).map((i) => i.title).join(', ')}`)

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const errors = []
let page
try {
  page = await signIn(browser, base, errors)
  /** Waits for a picture of that colour inside `where`. */
  const pictured = async (where, color, timeout = 15_000) => {
    let seen
    await until('', async () => {
      seen = await where.locator('img').evaluateAll((images) =>
        images.filter((i) => i.complete && i.naturalWidth).map((image) => {
          const canvas = Object.assign(document.createElement('canvas'), { width: 1, height: 1 })
          const context = canvas.getContext('2d')
          context.drawImage(image, 0, 0, 1, 1)
          try {
            return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)]
          } catch {
            return [-999, -999, -999]
          }
        }),
      )
      return seen.some((rgb) => rgb.every((c, i) => Math.abs(c - COLORS[color][i]) < 40))
    }, timeout).catch(() => fail(`no ${color} picture: ${JSON.stringify(seen)}`))
  }
  const open = async (item) => {
    await page.goto(`${base}/title/s-${encodeURIComponent(key)}-${item.id}`)
    await shown(page)
  }
  const main = page.getByRole('main')
  const says = (text) => main.getByText(text).first().waitFor({ timeout: 15_000 })

  step('the library shows the films under their own titles and posters')
  await page.goto(`${base}/libraries/${encodeURIComponent(key)}/${films.id}`)
  await shown(page)
  await pictured(main.getByRole('link').filter({ hasText: 'Heat, the long cut' }).first(), 'green')
  await pictured(main.getByRole('link').filter({ hasText: 'Summer in Brittany' }).first(), 'magenta')
  await page.screenshot({ path: `${out}/own-artwork-library.png` })

  step('Heat’s page: its own story, genre, poster and backdrop, with TMDB’s cast')
  await open(await titled(films, 'Heat, the long cut'))
  await says('A story I wrote myself.')
  await says('Sunday heist')
  await says('Al Pacino')
  await pictured(main, 'green')
  await pictured(page.locator('body'), 'blue')
  await page.screenshot({ path: `${out}/own-artwork-title.png` })

  step('a home video no provider knows has its name and story; Ronin, whose NFO is broken, is found all the same')
  await open(await titled(films, 'Summer in Brittany'))
  await says('The boat, the rain, the crepes.')
  await open(await titled(films, 'Ronin'))
  await says('Robert De Niro')

  step('the show: its poster, its season’s, its episode’s picture and title')
  const show = await titled(shows, 'Severance at home')
  await open(show)
  await says('My notes about the office.')
  await pictured(main, 'orange')
  await pictured(main, 'cyan')
  const [season] = await api.get(`/items/${show.id}/children`)
  await open(season)
  await pictured(main, 'cyan')
  await says('The first day, as I tell it')
  await pictured(main, 'yellow')
  untouched(before, 'after the libraries were added')

  step('Replace all info, from the keyboard: yours stay')
  const heat = await titled(films, 'Heat, the long cut')
  await open(heat)
  await page.getByRole('button', { name: 'More actions' }).focus()
  await page.keyboard.press('Enter')
  const replace = page.getByRole('menuitem', { name: 'Replace all info' })
  await replace.waitFor()
  for (let i = 0; i < 20 && !(await replace.evaluate((o) => o === document.activeElement)); i++) await page.keyboard.press('ArrowDown')
  const asked = page.waitForResponse((r) => r.url().includes('/metadata/refresh') && r.ok())
  await page.keyboard.press('Enter')
  await asked
  await waitIdle(api)
  await open(await titled(films, 'Heat, the long cut'))
  await says('A story I wrote myself.')
  await pictured(main, 'green')
  untouched(before, 'after Replace all info')

  step('another poster and another story put in the folder: the page follows')
  picture(`${HEAT}/poster.jpg`, 'orange', '600x900')
  put(`${HEAT}/movie.nfo`, nfo('movie', { title: 'Heat, the short cut', year: 1995, plot: 'I changed my mind.' }))
  before = disk()
  await until('the new title is read', async () => (await items(films)).some((i) => i.title === 'Heat, the short cut'), 60_000)
  await waitIdle(api)
  await open(heat)
  await says('I changed my mind.')
  await pictured(main, 'orange')

  step('both taken away: TMDB’s title, story and poster come back')
  rmSync(join(root, HEAT, 'poster.jpg'))
  rmSync(join(root, HEAT, 'movie.nfo'))
  before = disk()
  await until('TMDB’s title is back', async () => (await items(films)).some((i) => i.title === 'Heat'), 60_000)
  await waitIdle(api)
  await open(heat)
  await main.getByRole('heading', { name: 'Heat', exact: true, level: 1 }).waitFor()
  if (await main.getByText('I changed my mind.').count()) fail('the story taken away is still there')
  const [poster] = await page.locator('main img').evaluateAll((images) => images.filter((i) => i.naturalHeight > i.naturalWidth).map((i) => i.src))
  if (!poster) fail('Heat has no poster')
  await page.screenshot({ path: `${out}/own-artwork-back.png` })
  untouched(before, 'at the end')

  if (errors.length) fail(`page errors: ${errors.join(' | ')}`)
  step('done')
} catch (e) {
  await page?.screenshot({ path: `${out}/own-artwork-failed.png`, fullPage: true }).catch(() => {})
  throw e
} finally {
  await browser.close()
}
