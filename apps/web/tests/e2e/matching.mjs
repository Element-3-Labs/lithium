// Matching, on films the script makes: a title matched wrong is fixed in two clicks (nothing found and an id that
// doesn't exist are said; the right film then gives its year, its plot and a note next to the file, and stays when the
// library is added again), from the menu and from the keyboard. A file name that says nothing is matched by an AI
// model, only once one is chosen: the model gets the end of the path, its failures leave the title as it was, and
// TMDB still decides. Films of one box set make its collection as they are matched.
// Usage: BASE_URL=… MEDIA=<the fixture's media> OUT_DIR=… node tests/e2e/matching.mjs
// The server is the golden fixture (owner `alex`, a TMDB key: the films are matched there); the model is the script's own.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { session, waitIdle } from './fixture.mjs'
import { failure, fakeModel, json } from './lib/model.mjs'
import { shown } from './lib/pages.mjs'
import { signIn, until } from './lib/torrents.mjs'

const base = process.env.BASE_URL
const out = process.env.OUT_DIR ?? '.impeccable/review'
const step = (text) => console.log(`• ${text}`)
const fail = (message) => {
  throw new Error(message)
}

const root = join(out, 'films')
const source = join(process.env.MEDIA, 'Movies/Heat (1995)/Heat (1995).mp4')
const film = (name) => {
  mkdirSync(join(root, name), { recursive: true })
  copyFileSync(source, join(root, name, `${name}.mp4`))
}
film('Solaris')
film('The Matrix (1999)')
film('mtrxrvlx')
film('zzqxhomecut')

let answer = () => failure(503, { error: { message: 'The engine is loading' } })
const model = await fakeModel(({ question }) => answer(JSON.parse(question)))

const api = await session(base)
const key = (await (await fetch(`${base}/api/v1/health`)).json()).public_key
const server = (path) => `${base}/server/${encodeURIComponent(key)}${path}`
let library
const add = async () => {
  library = await api.post('/libraries', { name: 'Films', kind: 'movies', folders: [root] })
  await until('the four films are scanned', async () => (await films()).length === 4)
  await waitIdle(api)
}
const films = async () => (await api.get(`/libraries/${library.id}/items?limit=50`)).items
const titled = async (title) => (await films()).find((f) => f.title === title) ?? fail(`no “${title}” in the library: ${(await films()).map((f) => `${f.title} (${f.year})`).join(', ')}`)
const titlePage = (id) => `${base}/title/s-${encodeURIComponent(key)}-${id}`
await add()

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const errors = []
let page
try {
  page = await signIn(browser, base, errors)
  const heading = page.getByRole('heading', { level: 1 }).first()

  step('Solaris is one of two films, and the wrong one; two clicks open Fix match, with what TMDB has')
  const solaris = await titled('Solaris')
  const [wrong, right] = solaris.year === 2002 ? [2002, 1972] : [1972, 2002]
  if (solaris.year !== wrong) fail(`Solaris is from ${solaris.year}`)
  await page.goto(titlePage(solaris.id))
  await shown(page)
  await page.getByText(new RegExp(`^${wrong}\\b`)).first().waitFor()
  const plot = (await api.get(`/items/${solaris.id}`)).overview
  await page.getByText(plot.slice(0, 40)).first().waitFor()
  await page.getByRole('button', { name: 'More actions' }).click()
  await page.getByRole('menuitem', { name: 'Fix match…' }).click()
  const dialog = page.getByRole('dialog', { name: /^Fix match/ })
  const results = dialog.getByRole('option')
  await dialog.getByLabel('Year').fill('')
  await results.filter({ hasText: 'Current, looks right' }).filter({ hasText: String(wrong) }).waitFor()
  await results.filter({ hasText: String(right) }).first().waitFor()

  step('a title TMDB doesn’t have, and an id that doesn’t exist: it says so, and changes nothing')
  await dialog.getByLabel('Title').fill('zzqxv nothing has this name')
  await dialog.getByText('Nothing found. Try another title, or no year.').waitFor()
  await dialog.getByLabel('Or enter the TMDB id').fill('999999999')
  await dialog.getByRole('button', { name: 'Match', exact: true }).click()
  await page.locator('[data-sonner-toast]').first().waitFor({ timeout: 15_000 })
  await page.screenshot({ path: `${out}/matching-wrong-id.png` })
  if ((await api.get(`/items/${solaris.id}`)).year !== wrong) fail('an id that doesn’t exist changed the film')

  step('the right one: its page says its year and its plot')
  await dialog.getByLabel('Title').fill('Solaris')
  await results.filter({ hasText: /^Solaris/ }).filter({ hasText: String(right) }).first().click()
  await dialog.waitFor({ state: 'detached' })
  await page.getByText(new RegExp(`^${right}\\b`)).first().waitFor()
  const fixed = await until('its details are the right film’s', async () => {
    const now = await api.get(`/items/${solaris.id}`)
    return now.year === right && now.overview && now.overview !== plot && now
  })
  await page.getByText(fixed.overview.slice(0, 40)).first().waitFor()
  if (await page.getByText(plot.slice(0, 40)).count()) fail('the wrong film’s plot is still there')
  await page.screenshot({ path: `${out}/matching-fixed.png` })

  step('the fix is a small NFO next to the film, which is as it was; added again, the library keeps it')
  const nfo = join(root, 'Solaris/Solaris.nfo')
  if (!existsSync(nfo) || !readFileSync(nfo, 'utf8').includes(fixed.external_ids.tmdb)) fail(`no NFO with the film’s id: ${readdirSync(join(root, 'Solaris'))}`)
  if (!readFileSync(join(root, 'Solaris/Solaris.mp4')).equals(readFileSync(source))) fail('the film’s file changed')
  await api.del(`/libraries/${library.id}`)
  await add()
  if ((await titled('Solaris')).year !== right) fail('added again, Solaris is the wrong film')
  if (model.asked.length) fail('a model was asked before one was chosen')

  const matches = async () => {
    await page.goto(server('/matches'))
    await page.getByRole('combobox', { name: 'Library' }).click()
    await page.getByRole('option', { name: 'Films', exact: true }).click()
    // Closed, the menu gives focus back to its button: what comes next would lose it.
    await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Library')
  }
  const row = (file) => page.getByRole('main').getByRole('listitem').filter({ hasText: file })

  step('Matches lists the file names that say nothing; add an AI model from there')
  await matches()
  for (const name of ['mtrxrvlx.mp4', 'zzqxhomecut.mp4']) await row(name).getByText('Not matched: no provider entry found for the file’s name.').waitFor()
  const ai = page.getByRole('region', { name: 'Match with AI' })
  await ai.getByRole('link', { name: 'Set up an AI model' }).click()
  await page.getByRole('button', { name: 'Add a model' }).click()
  await page.getByRole('combobox', { name: 'Service' }).click()
  await page.getByRole('option', { name: /OpenAI-compatible|compatible/i }).first().click()
  await page.getByLabel('Name', { exact: true }).fill('House model')
  await page.getByLabel('Address').fill(model.url)
  await page.getByRole('combobox', { name: 'Model', exact: true }).click()
  await page.getByRole('option', { name: 'fake-1' }).click()
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByRole('listitem').filter({ hasText: 'House model' }).getByText('Not used yet').waitFor()

  const run = ai.getByRole('button', { name: 'Match 2 titles with AI' })
  step('the model fails: both titles are as they were, and it can be asked again')
  await matches()
  await ai.getByRole('combobox', { name: 'AI model that helps matching' }).click()
  await page.getByRole('option', { name: 'House model' }).click()
  await run.click()
  await until('the model is asked for both', () => model.asked.length >= 2)
  await run.waitFor({ timeout: 30_000 })
  for (const name of ['mtrxrvlx.mp4', 'zzqxhomecut.mp4']) await row(name).getByText(/^Not matched/).waitFor()
  await page.screenshot({ path: `${out}/matching-model-fails.png` })

  step('it works again: the film it recognizes is matched; the one it can’t tell stays')
  model.asked.length = 0
  // A slow model, as a real one: the top-right pill says how long matching has left.
  answer = async ({ path }) => {
    await new Promise((done) => setTimeout(done, 4000))
    return json(path.includes('mtrxrvlx') ? { title: 'The Matrix Revolutions', year: 2003, confidence: 92 } : { title: '', year: null, confidence: 0 })
  }
  await run.click()
  const pills = page.getByRole('link', { name: /: open Jobs$/ })
  const seen = new Set()
  await until('a job pill says the time left', async () => {
    const names = await pills.evaluateAll((links) => links.map((a) => a.getAttribute('aria-label')))
    for (const n of names) seen.add(n)
    return names.some((n) => / left: open Jobs$/.test(n))
  }).catch((e) => fail(`${e.message}; pills seen: ${[...seen].join(' | ') || 'none'}`))
  await row('mtrxrvlx.mp4').getByText(/^Not matched/).waitFor({ state: 'detached', timeout: 60_000 })
  await row('zzqxhomecut.mp4').getByText(/^Not matched/).waitFor()
  await waitIdle(api)
  model.check()
  const paths = model.asked.map((turn) => JSON.parse(turn.question).path).sort()
  if (paths.join() !== 'films/mtrxrvlx/mtrxrvlx.mp4,films/zzqxhomecut/zzqxhomecut.mp4') fail(`the model was told ${paths}`)

  step('AI matches shows how sure the model is; Looks right settles it')
  await page.goto(server('/ai-matches'))
  const found = row('mtrxrvlx.mp4')
  await found.getByText(/^92% sure, says the model/).waitFor()
  await found.getByRole('link', { name: /The Matrix Revolutions/ }).waitFor()
  await page.screenshot({ path: `${out}/matching-ai.png` })
  await found.getByRole('button', { name: 'Looks right' }).click()
  await found.waitFor({ state: 'detached' })

  step('the two Matrix films made their box set: on a film’s page, in the library, by year')
  await page.goto(titlePage((await titled('The Matrix')).id))
  await shown(page)
  await page.getByText('Part of').waitFor()
  await page.getByRole('link', { name: 'The Matrix Collection' }).click()
  await page.waitForURL(/\/collections\//)
  await shown(page)
  await page.getByRole('heading', { name: 'The Matrix Collection' }).waitFor()
  const inSet = page.getByRole('main').getByRole('link').filter({ hasText: /Matrix/ })
  await inSet.filter({ hasText: 'Revolutions' }).first().waitFor()
  const names = (await inSet.allInnerTexts()).map((t) => (t.includes('Revolutions') ? 'third' : 'first'))
  if (names.join() !== 'first,third') fail(`the collection lists ${await inSet.allInnerTexts()}`)
  await page.screenshot({ path: `${out}/matching-box-set.png` })
  await page.goto(`${base}/libraries/${encodeURIComponent(key)}/${library.id}`)
  await shown(page)
  await page.getByRole('link', { name: /The Matrix Collection/ }).waitFor()

  step('the last one, from the keyboard: Fix one by one, type its name, ↓ and Enter')
  await matches()
  await row('zzqxhomecut.mp4').getByRole('button', { name: 'Fix match' }).focus()
  await page.keyboard.press('Enter')
  await dialog.getByText('Nothing found. Try another title, or no year.').waitFor()
  await page.evaluate(() => document.querySelector('[aria-label="Library"]').focus())
  if (!(await dialog.getByLabel('Title').evaluate((el) => el === document.activeElement))) fail('focus left the open dialog for the page behind it')
  await page.keyboard.type('The Matrix Reloaded')
  await results.filter({ hasText: 'The Matrix Reloaded' }).first().waitFor()
  const at = (await results.allInnerTexts()).findIndex((t) => /^The Matrix Reloaded\s+2003/.test(t))
  if (at < 0) fail(`no The Matrix Reloaded (2003) in ${await results.allInnerTexts()}`)
  for (let i = 0; i < at; i++) await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await until('the film is The Matrix Reloaded', async () => (await films()).some((f) => f.title === 'The Matrix Reloaded'))
  await dialog.waitFor({ state: 'detached' })
  await page.getByText('Every match looks right.').waitFor()
  // Nothing is left for the model either.
  await ai.waitFor({ state: 'detached' })
  await until('the box set has the three films', async () => (await api.get(`/libraries/${library.id}/collections`)).find((c) => c.name === 'The Matrix Collection')?.item_count === 3)

  if (errors.length) fail(`page errors: ${errors.join(' | ')}`)
  step('done')
} catch (e) {
  await page?.screenshot({ path: `${out}/matching-failed.png`, fullPage: true }).catch(() => {})
  throw e
} finally {
  await browser.close()
  model.close()
}
