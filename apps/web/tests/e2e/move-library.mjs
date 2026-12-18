// Moving titles to another library: Alex has Movies (three films) and Kids, both movies libraries, and Songs.
// Heat moves to Kids from its title page's menu, with the keyboard: its file is now in Kids' folder, it's listed
// in Kids and not in Movies, and it's still watched. Then the two other films move at once from the selection
// bar. A movie is never offered a music library.
// Usage: BASE_URL=… MEDIA=<the fixture media> FOLDER=<an empty folder> OUT_DIR=… node tests/e2e/move-library.mjs
// A server with the owner `alex` and no library, that reaches nothing on the internet (see run.mjs). The films
// are copies of the fixture's clip, in this script's own folder: the media other scripts share isn't moved.
import { cpSync, existsSync, mkdirSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { session } from './fixture.mjs'
import { shown } from './lib/pages.mjs'
import { signIn, until } from './lib/torrents.mjs'

const base = process.env.BASE_URL
const { MEDIA: media, FOLDER: folder } = process.env
const out = process.env.OUT_DIR ?? '.'
const step = (text) => console.log(`• ${text}`)
const fail = (message) => {
  throw new Error(message)
}

const [filmsFolder, kidsFolder, songsFolder] = ['Films', 'Kids', 'Songs'].map((name) => join(folder, name))
for (const [title, year] of [['Heat', 1995], ['Night Sky', 2004], ['Test Pattern', 2010]]) {
  mkdirSync(join(filmsFolder, `${title} (${year})`), { recursive: true })
  cpSync(join(media, 'Clips/Sunset clip.mp4'), join(filmsFolder, `${title} (${year})`, `${title} (${year}).mp4`))
}
mkdirSync(kidsFolder, { recursive: true })
cpSync(join(media, 'Music/Muse'), join(songsFolder, 'Muse'), { recursive: true })
const api = await session(base)
const movies = await api.post('/libraries', { name: 'Movies', kind: 'movies', folders: [filmsFolder] })
const kids = await api.post('/libraries', { name: 'Kids', kind: 'movies', folders: [kidsFolder] })
await api.post('/libraries', { name: 'Songs', kind: 'music', folders: [songsFolder] })
const titlesIn = async (library) => (await api.get(`/libraries/${library.id}/items`)).items.map((i) => i.title).sort()
await until('the three films in Movies', async () => (await titlesIn(movies)).length === 3, 60_000)
const heat = (await api.get(`/libraries/${movies.id}/items`)).items.find((i) => i.title === 'Heat') ?? fail('no Heat')
await api.put(`/items/${heat.id}/watched`)
const heatFile = join(filmsFolder, 'Heat (1995)/Heat (1995).mp4')
const kidsFiles = () => readdirSync(kidsFolder, { recursive: true }).filter((f) => f.endsWith('.mp4'))

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const errors = []
let page
try {
  page = await signIn(browser, base, errors)

  step('Heat’s menu: Move to library…, chosen with the keyboard')
  const openMovies = async () => {
    await page.goto(`${base}/`)
    await shown(page)
    const href = await page.locator('a[href*="/libraries/"]').filter({ has: page.getByText('Movies', { exact: true }) }).first().getAttribute('href')
    await page.goto(`${base}${href}`)
    await shown(page)
  }
  await openMovies()
  await page.locator('main').getByRole('link', { name: /^Heat/ }).first().click()
  await page.getByRole('heading', { name: 'Heat', level: 1 }).waitFor()
  await page.getByRole('button', { name: 'More actions' }).focus()
  await page.keyboard.press('Enter')
  const move = page.getByRole('menuitem', { name: 'Move to library…' })
  await move.focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('heading', { name: 'Move Heat' }).waitFor()

  step('only another movies library is offered: Kids, not Movies nor a music library')
  await dialog.getByRole('combobox', { name: 'Library' }).click()
  const offered = (await page.getByRole('option').allInnerTexts()).map((t) => t.trim())
  if (offered.join() !== 'Kids') fail(`offered: ${offered.join(', ')}`)
  await page.keyboard.press('Escape')
  await page.screenshot({ path: `${out}/move-dialog.png` })
  await dialog.getByRole('button', { name: 'Move', exact: true }).focus()
  await page.keyboard.press('Enter')
  await page.getByText('Heat moved to Kids').waitFor()
  await dialog.waitFor({ state: 'detached' })

  step('Heat’s file is in Kids’ folder; Heat is in Kids, not in Movies, and still watched')
  if (existsSync(heatFile)) fail(`${heatFile} is still there`)
  if (kidsFiles().length !== 1) fail(`Kids’ folder holds ${kidsFiles().join(', ')}`)
  await until('Heat in Kids', async () => (await titlesIn(kids)).join() === 'Heat')
  if ((await titlesIn(movies)).includes('Heat')) fail('Heat is still listed in Movies')
  if (!(await api.get(`/items/${heat.id}`)).watched) fail('Heat is no longer watched')

  step('Movies: the two other films, selected, move together from the bar')
  await openMovies()
  await page.locator('main').getByRole('button', { name: 'Select', exact: true }).first().click()
  const bar = page.getByRole('toolbar', { name: 'Selected items' })
  await bar.getByRole('button', { name: 'Select all' }).click()
  await bar.getByText('2 selected').waitFor()
  const inBar = bar.getByRole('button', { name: 'Move to library…' })
  if (await inBar.count()) await inBar.click()
  else {
    await bar.getByRole('button', { name: 'More' }).click()
    await page.getByRole('menuitem', { name: 'Move to library…' }).click()
  }
  await dialog.getByRole('heading', { name: 'Move 2 titles' }).waitFor()
  await dialog.getByRole('button', { name: 'Move', exact: true }).click()
  await page.getByText('2 titles moved to Kids').waitFor()
  await until('all three in Kids', async () => (await titlesIn(kids)).join() === 'Heat,Night Sky,Test Pattern')
  if ((await titlesIn(movies)).length) fail(`Movies still lists ${await titlesIn(movies)}`)
  if (kidsFiles().length !== 3) fail(`Kids’ folder holds ${kidsFiles().join(', ')}`)

  if (errors.length) fail(`page errors: ${errors.join(' | ')}`)
  step('done')
} catch (e) {
  await page?.screenshot({ path: `${out}/failed.png`, fullPage: true })
  throw e
} finally {
  await browser.close()
}
