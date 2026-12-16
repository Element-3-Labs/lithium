// Rename and organize, on a folder of films the script makes (never the shared fixture): the owner sets a
// naming pattern, previews (nothing on disk moves), applies from the keyboard, and undoes. At each step every
// file is compared by content. Files that share the start of a name keep to their own film, a film not
// identified and a copy whose new name is taken stay put, and a file that turns up at a target after the
// preview (or at an old place before the undo) is never overwritten: what goes with the film stays with it.
// Usage: BASE_URL=… DB=…/lithium.db MEDIA=<the fixture's media> OUT_DIR=… node tests/e2e/organize.mjs
// The server is the golden fixture (owner `alex`, a TMDB key: the films are matched there).
import { execFileSync } from 'node:child_process'
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { chromium } from 'playwright-core'
import { session, waitIdle } from './fixture.mjs'
import { shown } from './lib/pages.mjs'
import { playsPast, signIn, until } from './lib/torrents.mjs'

const base = process.env.BASE_URL
const out = process.env.OUT_DIR ?? '.impeccable/review'
const step = (text) => console.log(`• ${text}`)
const fail = (message) => {
  throw new Error(message)
}

const root = join(out, 'films')
const put = (path, text) => {
  mkdirSync(dirname(join(root, path)), { recursive: true })
  writeFileSync(join(root, path), text)
}
/** A playable film; its name at the end of the file tells copies apart. */
const film = (path) => {
  mkdirSync(dirname(join(root, path)), { recursive: true })
  copyFileSync(join(process.env.MEDIA, 'Movies/Heat (1995)/Heat (1995).mp4'), join(root, path))
  appendFileSync(join(root, path), `\nfilm:${path}`)
}
const subtitle = (path) => put(path, `1\n00:00:01,000 --> 00:00:05,000\n${path}\n`)
/** Every file under the folder: path → what's in it (a film by its mark). */
const disk = () => {
  const files = {}
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) {
        walk(path)
        continue
      }
      const bytes = readFileSync(path)
      files[relative(root, path)] = path.endsWith('.mp4') ? `${bytes.length}:${bytes.subarray(-200).toString('latin1').split('\nfilm:').at(-1)}` : bytes.toString()
    }
  }
  walk(root)
  return files
}
const compare = (got, want, what) => {
  const paths = [...new Set([...Object.keys(got), ...Object.keys(want)])].sort()
  const wrong = paths.filter((p) => got[p] !== want[p]).map((p) => `  ${p}: ${!(p in got) ? 'gone' : !(p in want) ? 'unexpected' : 'not the same file'}`)
  if (wrong.length) fail(`${what}:\n${wrong.join('\n')}`)
}

// Two films in one folder, the name of one starting the other's, each with its subtitles.
film('Alien.mp4')
subtitle('Alien - English.srt')
film('Alien-trailer.mp4')
film('Alien.Resurrection.1997.mp4')
subtitle('Alien.Resurrection.1997.en.srt')
// A folder of its own: the poster follows.
film('old stuff/the.matrix.1999.1080p.mp4')
subtitle('old stuff/the.matrix.1999.1080p.fr.srt')
copyFileSync(join(process.env.MEDIA, 'Music/Daft Punk/Discovery/cover.jpg'), join(root, 'old stuff/poster.jpg'))
// In place already, and a second copy that would take its name.
film('Gladiator (2000)/Gladiator (2000).mp4')
film('gladiator.2000.mp4')
subtitle('gladiator.2000.en.srt')
// Someone puts a file where this one goes, once the preview is made.
film('casablanca.1942/casablanca.1942.mp4')
subtitle('casablanca.1942/casablanca.1942.en.srt')
put('casablanca.1942/notes.txt', 'seen in 2019')
// Nothing knows this one.
film('zzqx holiday tape 7.mp4')
subtitle('zzqx holiday tape 7.srt')
const before = disk()

const api = await session(base)
const library = await api.post('/libraries', { name: 'Attic', kind: 'movies', folders: [root] })
const films = () => api.get(`/libraries/${library.id}/items?limit=50`).then((page) => page.items)
await until('the films are scanned', async () => (await films()).length >= 6)
await waitIdle(api)
const titled = async (title) => (await films()).find((f) => f.title === title) ?? fail(`“${title}” isn’t in the library: ${(await films()).map((f) => `${f.title} (${f.year})`).join(', ')}`)
const alien = await titled('Alien')
await titled('Alien Resurrection')
const matrix = await titled('The Matrix')
await api.put(`/items/${matrix.id}/watched`)
compare(disk(), before, 'adding the library changed the folder')
const key = (await (await fetch(`${base}/api/v1/health`)).json()).public_key
const server = (path) => `${base}/server/${encodeURIComponent(key)}${path}`

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const errors = []
let page
try {
  page = await signIn(browser, base, errors)
  const dialog = page.getByRole('dialog')
  const tab = (name) => dialog.getByRole('tab', { name })
  const count = async (name) => Number((await tab(name).innerText()).match(/\d+$/)[0])
  const row = (from) => dialog.getByRole('listitem').filter({ has: page.getByText(from, { exact: true }) })
  const open = async () => {
    await page.goto(server('/libraries'))
    await page.getByRole('button', { name: 'Options for Attic' }).click()
    await page.getByRole('menuitem', { name: 'Organize files…' }).click()
    await dialog.getByRole('button', { name: 'Preview changes' }).waitFor()
  }

  step('a naming pattern: a bad one says so, then “Title (Year)/Title (Year)”')
  await page.goto(server('/settings/downloads'))
  await page.getByText('File names', { exact: true }).click()
  const pattern = page.getByRole('combobox', { name: 'Movies' })
  await pattern.fill('{movie.nope}')
  await page.getByRole('alert').first().waitFor()
  await pattern.fill('{movie.title} ({movie.year})/{movie.title} ({movie.year})')
  await page.getByTitle('Dune (2021)/Dune (2021).mkv').waitFor()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await until('the pattern is saved', async () => (await api.get('/settings/downloads')).movie_template === '{movie.title} ({movie.year})/{movie.title} ({movie.year})')

  step('the preview: where each file goes, and why some stay; nothing on disk moved')
  await open()
  await dialog.getByRole('button', { name: 'Preview changes' }).click()
  await dialog.getByText('Preview: nothing has changed yet.').waitFor()
  const moves = {
    'Alien.mp4': 'Alien (1979)/Alien (1979).mp4',
    'Alien - English.srt': 'Alien (1979)/Alien (1979) - English.srt',
    'Alien-trailer.mp4': 'Alien (1979)/Alien (1979)-trailer.mp4',
    'Alien.Resurrection.1997.mp4': 'Alien Resurrection (1997)/Alien Resurrection (1997).mp4',
    'Alien.Resurrection.1997.en.srt': 'Alien Resurrection (1997)/Alien Resurrection (1997).en.srt',
    'old stuff/the.matrix.1999.1080p.mp4': 'The Matrix (1999)/The Matrix (1999).mp4',
    'old stuff/the.matrix.1999.1080p.fr.srt': 'The Matrix (1999)/The Matrix (1999).fr.srt',
    'old stuff/poster.jpg': 'The Matrix (1999)/poster.jpg',
    'casablanca.1942/casablanca.1942.mp4': 'Casablanca (1943)/Casablanca (1943).mp4',
    'casablanca.1942/casablanca.1942.en.srt': 'Casablanca (1943)/Casablanca (1943).en.srt',
    'casablanca.1942/notes.txt': 'Casablanca (1943)/notes.txt',
  }
  // TMDB's release year of Casablanca, whichever it says today.
  const casablanca = await titled('Casablanca')
  for (const [from, to] of Object.entries(moves)) moves[from] = to.replaceAll('(1943)', `(${casablanca.year})`)
  const entries = (await dialog.getByRole('listitem').allInnerTexts()).join(' | ')
  for (const [from, to] of Object.entries(moves)) {
    const text = await row(from).innerText({ timeout: 5000 }).catch(() => fail(`the preview doesn’t move ${from}: it lists ${entries}`))
    if (!text.split('\n').includes(to)) fail(`${from} goes to ${text.split('\n').slice(1).join(' ')}, not ${to}`)
  }
  const toMove = await count('To move')
  if (toMove !== Object.keys(moves).length) fail(`${toMove} files to move, not ${Object.keys(moves).length}`)
  await page.screenshot({ path: `${out}/organize-preview.png` })
  await tab('Skipped').click()
  await row('gladiator.2000.mp4').getByText(/already there|gets this name/).waitFor()
  await row('zzqx holiday tape 7.mp4').getByText('not identified yet').waitFor()
  await tab('Already in place').click()
  await row('Gladiator (2000)/Gladiator (2000).mp4').waitFor()
  compare(disk(), before, 'the preview changed the folder')

  step('closed without applying: still nothing moved')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await dialog.waitFor({ state: 'detached' })
  compare(disk(), before, 'closing the preview changed the folder')

  step('applied from the keyboard, after someone put a file where Casablanca goes')
  await open()
  await page.keyboard.press('Tab')
  await dialog.getByRole('button', { name: 'Preview changes' }).focus()
  await page.keyboard.press('Enter')
  await dialog.getByText('Preview: nothing has changed yet.').waitFor()
  const taken = moves['casablanca.1942/casablanca.1942.mp4']
  film(taken)
  await dialog.getByRole('button', { name: `Apply ${toMove} changes` }).focus()
  await page.keyboard.press('Enter')
  await dialog.getByText(`Move and rename ${toMove} files in Attic?`).waitFor()
  compare(disk(), { ...before, [taken]: disk()[taken] }, 'asking changed the folder')
  await dialog.getByRole('button', { name: 'Yes, move them' }).focus()
  await page.keyboard.press('Enter')
  await dialog.getByText(/^Done\./).waitFor({ timeout: 30_000 })

  const after = { [taken]: disk()[taken] }
  for (const [path, content] of Object.entries(before)) after[path.startsWith('casablanca') ? path : (moves[path] ?? path)] = content
  compare(disk(), after, 'organized')
  if (existsSync(join(root, 'old stuff'))) fail('the emptied folder is still there')
  if ((await count('Moved')) !== 8) fail(`it says ${await count('Moved')} moved, not 8`)
  await tab('Skipped').click()
  await row('casablanca.1942/casablanca.1942.mp4').getByText('a file is there now').waitFor()
  for (const file of ['casablanca.1942.en.srt', 'notes.txt']) await row(`casablanca.1942/${file}`).getByText('its video stays here').waitFor()
  await page.screenshot({ path: `${out}/organize-done.png` })

  step('the same titles, still watched, playing from their new place with their own subtitles')
  await api.post(`/libraries/${library.id}/scan`)
  await waitIdle(api)
  const now = await api.get(`/items/${matrix.id}`)
  if (!now.watched) fail('The Matrix isn’t watched any more')
  const at = execFileSync('sqlite3', ['-cmd', '.timeout 5000', process.env.DB, `SELECT path FROM media_files WHERE item_id = ${matrix.id}`]).toString().trim()
  if (at !== join(root, moves['old stuff/the.matrix.1999.1080p.mp4'])) fail(`The Matrix’s file is ${at}`)
  await page.goto(`${base}/title/s-${encodeURIComponent(key)}-${alien.id}`)
  await shown(page)
  await page.locator('main').getByRole('button', { name: /^Play\b/ }).first().click()
  await playsPast(page, 0.5)
  await page.mouse.move(600, 400)
  await page.getByRole('dialog', { name: /^Playing / }).getByRole('button', { name: 'Settings' }).click()
  const tracks = page.getByRole('radiogroup', { name: 'Subtitles' }).getByRole('radio')
  await tracks.filter({ hasText: 'English' }).click()
  await page.waitForFunction(() => [...(document.querySelector('video')?.textTracks ?? [])].some((t) => t.mode === 'showing' && t.cues?.[0]?.text.includes('Alien - English.srt')), null, { timeout: 10_000 }).catch(() => fail('Alien doesn’t show its own subtitles'))

  step('undo, after someone put a new file where Alien was: it keeps its place, everything else goes back')
  film('Alien.mp4')
  appendFileSync(join(root, 'Alien.mp4'), ', another cut')
  const newcomer = disk()['Alien.mp4']
  await open()
  await dialog.getByText(/Last organized .*: 8 files moved\./).waitFor()
  await dialog.getByRole('button', { name: 'Undo…' }).click()
  await dialog.getByRole('heading', { name: 'Put back files in Attic' }).waitFor()
  const organized = disk()
  await dialog.getByRole('button', { name: 'Put back 8 files' }).click()
  compare(disk(), organized, 'the undo’s preview changed the folder')
  await dialog.getByRole('button', { name: 'Yes, put them back' }).click()
  await dialog.getByText(/^Done\./).waitFor({ timeout: 30_000 })
  const undone = { ...before, [taken]: after[taken], 'Alien.mp4': newcomer }
  for (const path of ['Alien.mp4', 'Alien - English.srt', 'Alien-trailer.mp4']) {
    undone[moves[path]] = before[path]
    if (path !== 'Alien.mp4') delete undone[path]
  }
  compare(disk(), undone, 'undone')
  await tab('Skipped').click()
  await row(moves['Alien.mp4']).getByText('a file is there now').waitFor()
  await page.screenshot({ path: `${out}/organize-undone.png` })
  await api.post(`/libraries/${library.id}/scan`)
  await waitIdle(api)
  if (!(await api.get(`/items/${matrix.id}`)).watched) fail('The Matrix isn’t watched any more, after the undo')

  if (errors.length) fail(`page errors: ${errors.join(' | ')}`)
  step('done')
} catch (e) {
  await page?.screenshot({ path: `${out}/organize-failed.png` }).catch(() => {})
  throw e
} finally {
  await browser.close()
}
