// Scores: a key OMDb doesn't know is refused with why; a good one fills in IMDb, Rotten Tomatoes and
// Metacritic, a few titles until the day's limit, then the rest; one scored 90 days ago is asked again. A
// film's page shows them; its library sorts by Rotten Tomatoes (from the keyboard), keeps only fresh titles,
// and its "Rating" sort follows the one source chosen in Settings.
// Usage: BASE_URL=… DB=…/lithium.db OMDB_PORT=<where the server looks for OMDb> OUT_DIR=… node tests/e2e/scores.mjs
// The server is the golden fixture (owner `alex`; Heat, Night Sky and Test Pattern, and three shows, matched), its OMDb
// this script's stand-in (LITHIUM_OMDB_URL).
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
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
const sql = (statement) => execFileSync('sqlite3', ['-cmd', '.timeout 5000', process.env.DB, statement]).toString().trim()

// Each source puts the three films in another order.
const scores = {
  Heat: { imdb: '8.3', tomatoes: '84%', metacritic: '76/100' },
  'Night Sky': { imdb: '9.1', tomatoes: '40%' },
  'Test Pattern': { imdb: '5.9', tomatoes: '97%', metacritic: '80/100' },
}
const titles = Object.fromEntries(sql(`SELECT json_extract(external_ids, '$.imdb') || '|' || title FROM items WHERE kind IN ('movie', 'show') AND json_extract(external_ids, '$.imdb') IS NOT NULL`).split('\n').map((l) => l.split('|')))
for (const title of Object.keys(scores)) if (!Object.values(titles).includes(title)) fail(`${title} has no IMDb id: is it matched?`)
const asked = []
/** How many more titles OMDb answers for today. */
let left = 2
const omdb = createServer((request, response) => {
  const url = new URL(request.url, 'http://omdb')
  const answer = (status, body) => response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))
  if (url.searchParams.get('apikey') !== 'good-key') return answer(401, { Response: 'False', Error: 'Invalid API key!' })
  const title = titles[url.searchParams.get('i')]
  if (!title) return answer(200, { Response: 'False', Error: 'Incorrect IMDb ID.' })
  if (left <= 0) return answer(401, { Response: 'False', Error: 'Request limit reached!' })
  left--
  asked.push(title)
  const s = scores[title] ?? { imdb: '7.0', tomatoes: '70%', metacritic: '70/100' }
  answer(200, {
    Response: 'True', Title: title, imdbRating: s.imdb, imdbVotes: '1,234',
    Ratings: [{ Source: 'Internet Movie Database', Value: `${s.imdb}/10` }, { Source: 'Rotten Tomatoes', Value: s.tomatoes }, ...(s.metacritic ? [{ Source: 'Metacritic', Value: s.metacritic }] : [])],
  })
})
await new Promise((ok) => omdb.listen(Number(process.env.OMDB_PORT), '127.0.0.1', ok))

const api = await session(base)
const key = (await (await fetch(`${base}/api/v1/health`)).json()).public_key
const server = (path) => `${base}/server/${encodeURIComponent(key)}${path}`
const library = (await api.get('/libraries')).find((l) => l.name === 'Movies')
const total = Object.keys(titles).length

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const errors = []
let page
try {
  page = await signIn(browser, base, errors)
  const card = page.getByRole('region', { name: 'Scores (OMDb)' })
  const openCard = async () => {
    await page.goto(server('/settings/metadata'))
    await card.getByRole('button', { name: /^Scores \(OMDb\)/ }).click()
  }
  const save = async (text) => {
    const replace = card.getByRole('button', { name: 'Replace the OMDb API key' })
    if (await replace.count()) await replace.click()
    await card.getByRole('textbox', { name: 'OMDb API key' }).or(card.locator('input[type=password]')).first().fill(text)
    await card.getByRole('button', { name: 'Save', exact: true }).click()
  }

  step('a mistyped key: it says OMDb doesn’t know it, and keeps nothing')
  await openCard()
  await card.getByText('1,000 titles a day', { exact: false }).waitFor()
  await save('god-key')
  await page.getByRole('alert').filter({ hasText: 'OMDb doesn’t know this key' }).or(page.getByRole('alert').filter({ hasText: "OMDb doesn't know this key" })).waitFor({ timeout: 10_000 })
  if ((await api.get('/settings/metadata')).omdb_api_key_set) fail('the wrong key is saved')

  step('the good key: two titles, then the day’s limit; it says how far it got and when it goes on')
  await save('good-key')
  await card.getByText('Key saved').first().waitFor()
  await until('OMDb’s limit is reached', async () => (await api.get('/settings/metadata')).omdb_paused_until)
  await openCard()
  await card.getByText(new RegExp(`^2 of ${total} titles scored · Daily limit reached, resumes .* at `)).waitFor()
  await page.screenshot({ path: `${out}/scores-limit.png` })
  if ((await page.content()).includes('good-key')) fail('the key is on the page')

  step('the next day, every title is scored')
  left = 1000
  // Saving the key again goes on at once, as the next day does.
  await save('good-key')
  await until('every title is scored', async () => (await api.get('/settings/metadata')).omdb_scored === total)
  await waitIdle(api)
  await openCard()
  await card.getByText(`All ${total} titles scored.`).waitFor()

  step('Heat’s page shows the three, with their source')
  const heat = (await api.get(`/libraries/${library.id}/items?limit=50`)).items.find((i) => i.title === 'Heat')
  await page.goto(`${base}/title/s-${encodeURIComponent(key)}-${heat.id}`)
  await shown(page)
  const chips = page.getByRole('list', { name: 'Scores' }).getByRole('listitem')
  const shows = async (want) => {
    for (const [source, value] of Object.entries(want)) {
      const text = await chips.filter({ hasText: source }).innerText({ timeout: 10_000 }).catch(() => fail(`no ${source} score on Heat’s page`))
      if (!text.includes(value)) fail(`Heat’s ${source} score reads “${text}”, not ${value}`)
    }
  }
  await shows({ IMDb: '8.3', 'Rotten Tomatoes': '84%', Metacritic: '76' })
  await page.screenshot({ path: `${out}/scores-title.png` })

  const films = page.locator('main').getByRole('link').filter({ hasText: /Heat|Night Sky|Test Pattern/ })
  const order = async (want) => {
    const read = async () => (await films.allInnerTexts()).map((t) => Object.keys(scores).find((title) => t.includes(title)))
    await until('', async () => (await read()).join() === want.join(), 10_000).catch(async () => fail(`the library lists ${await read()}, not ${want}`))
  }
  const sortBy = async (name) => {
    await page.getByRole('combobox', { name: 'Sort by' }).click()
    await page.getByRole('option', { name, exact: true }).click()
  }
  step('the library sorted by Rotten Tomatoes, from the keyboard')
  await page.goto(`${base}/libraries/${encodeURIComponent(key)}/${library.id}`)
  await shown(page)
  await order(['Heat', 'Night Sky', 'Test Pattern'])
  await page.getByRole('combobox', { name: 'Sort by' }).focus()
  await page.keyboard.press('Enter')
  await page.getByRole('option', { name: 'Rotten Tomatoes' }).waitFor()
  const focused = () => page.evaluate(() => document.activeElement.textContent)
  for (let i = 0; i < 20 && (await focused()) !== 'Rotten Tomatoes'; i++) {
    const before = await focused()
    await page.keyboard.press('ArrowDown')
    await until('↓ moves to the next sort', async () => (await focused()) !== before, 5000)
  }
  await page.keyboard.press('Enter')
  await order(['Test Pattern', 'Heat', 'Night Sky'])
  await page.getByRole('button', { name: 'Descending' }).click()
  await order(['Night Sky', 'Heat', 'Test Pattern'])

  step('“Fresh only” leaves out what Rotten Tomatoes puts under 60%')
  await page.getByRole('button', { name: 'Fresh only' }).click()
  await order(['Heat', 'Test Pattern'])
  await page.screenshot({ path: `${out}/scores-fresh.png` })
  await page.getByRole('button', { name: 'Fresh only' }).click()
  await order(['Night Sky', 'Heat', 'Test Pattern'])

  for (const [source, want] of [['IMDb', ['Night Sky', 'Heat', 'Test Pattern']], ['Metacritic', ['Test Pattern', 'Heat', 'Night Sky']]]) {
    step(`“Sort by rating uses” ${source}: the Rating sort follows it`)
    await page.goto(`${base}/settings/appearance`)
    await page.getByRole('button', { name: /^Ratings/ }).click()
    await page.getByRole('combobox', { name: /Sort by rating uses/ }).click()
    await page.getByRole('option', { name: source, exact: true }).click()
    await page.goto(`${base}/libraries/${encodeURIComponent(key)}/${library.id}`)
    await shown(page)
    await sortBy(`Rating (${source})`)
    await order(want)
  }

  step('kept fresh: a title scored 90 days ago is asked again, and its page follows')
  scores.Heat = { imdb: '8.4', tomatoes: '88%', metacritic: '77/100' }
  sql(`UPDATE items SET omdb_checked_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-91 days') WHERE id = ${heat.id}`)
  asked.length = 0
  // The server looks every hour; any refresh makes it look now.
  await page.goto(server('/libraries'))
  await page.getByRole('button', { name: 'Options for Movies' }).click()
  await page.getByRole('menuitem', { name: 'Fill in missing info' }).click()
  await until('Heat is asked again', async () => asked.includes('Heat'))
  await waitIdle(api)
  if (asked.join() !== 'Heat') fail(`it asked for ${asked}, not only Heat`)
  await page.goto(`${base}/title/s-${encodeURIComponent(key)}-${heat.id}`)
  await shown(page)
  await shows({ IMDb: '8.4', 'Rotten Tomatoes': '88%', Metacritic: '77' })

  if (errors.length) fail(`page errors: ${errors.join(' | ')}`)
  step('done')
} catch (e) {
  await page?.screenshot({ path: `${out}/scores-failed.png` }).catch(() => {})
  throw e
} finally {
  await browser.close()
  omdb.close()
}
