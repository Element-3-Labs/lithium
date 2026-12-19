// Search (a query by kind, the address keeps it, keys from the box to a result, nothing found, clearing) and people (from a title's cast and crew to their page, their credits back to titles, an unknown person).
// Usage: BASE_URL=http://localhost:18802 BROWSERS=chrome,webkit OUT_DIR=… node tests/e2e/search-people.mjs
// The server has Movies (Heat 1995, Night Sky), TV Shows (Breaking Bad, Severance), Music (Daft Punk), Clips (Sunset clip) matched with TMDB, and an `alex` / "a long password" owner account.
import { mkdirSync } from 'node:fs'
import { chromium, webkit } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
const browsers = (process.env.BROWSERS ?? 'chrome,webkit').split(',')
mkdirSync(out, { recursive: true })

async function run(name) {
  const step = (text) => console.log(`• [${name}] ${text}`)
  const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  // WebKit reports a cross-site request the page drops (the providers' search) as an error.
  page.on('pageerror', (e) => /access control checks/.test(e.message) || errors.push(e.message))
  const box = page.getByRole('searchbox', { name: 'Search every library' })
  const own = page.getByRole('region', { name: 'In your libraries' })
  const main = page.locator('main')
  const titleIs = (title) => page.waitForFunction((t) => document.title === `${t} · Lithium`, title)

  step('sign in')
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)

  step('Search opens with the box focused and a hint')
  await page.goto(`${base}/search`)
  await page.getByRole('heading', { name: 'Search', level: 1 }).waitFor()
  await page.getByText('Search your server, then titles you could add or stream.').waitFor()
  if (!(await box.evaluate((el) => el === document.activeElement))) throw new Error('the search box is not focused')

  // "In your libraries" has top-level titles; albums and songs have their own rows (search-filters.mjs).
  step('a query finds each kind in your libraries: a movie, a show, an artist, another video')
  for (const [query, title] of [
    ['Heat', 'Heat'],
    ['Breaking', 'Breaking Bad'],
    ['Daft Punk', 'Daft Punk'],
    ['Sunset', 'Sunset clip'],
  ]) {
    await box.fill(query)
    await page.waitForURL(`${base}/search?q=${encodeURIComponent(query).replace(/%20/g, '+')}`)
    await shown(page)
    await own.locator('a[data-media][href^="/title/"]', { hasText: title }).first().waitFor()
  }
  // The movie's tile names its year.
  await box.fill('Heat')
  await own.getByRole('link', { name: /Heat.*1995/ }).waitFor()
  if (await own.getByRole('link', { name: /Night Sky/ }).count()) throw new Error('"Heat" also found Night Sky')
  await page.screenshot({ path: `${out}/search-${name}.png` })

  step('the address keeps the query: a reload shows the same results')
  await page.goto(`${base}/search?q=Severance`)
  if ((await box.inputValue()) !== 'Severance') throw new Error(`the box reads "${await box.inputValue()}" after a reload`)
  await own.getByRole('link', { name: /Severance/ }).waitFor()

  step('keys: Down from the box lands on the filters, Down again on the first result, Enter opens it')
  await box.fill('Heat')
  await own.getByRole('link', { name: /Heat/ }).waitFor()
  await box.focus()
  await page.keyboard.press('ArrowDown')
  const filter = await page.evaluate(() => document.activeElement?.closest('[role="group"]')?.getAttribute('aria-label'))
  if (filter !== 'Kind') throw new Error(`Down from the box focused ${filter ?? 'something else'}, not the kinds`)
  await page.keyboard.press('ArrowDown')
  const focused = await page.evaluate(() => (document.activeElement?.hasAttribute('data-media') ? document.activeElement.textContent : null))
  if (!focused?.includes('Heat')) throw new Error(`Down from the box focused ${focused ?? 'no result'}`)
  await page.keyboard.press('Enter')
  await page.waitForURL(/\/title\//)
  await shown(page)
  await titleIs('Heat')
  await page.goBack()
  await page.waitForURL(/\/search\?q=Heat/)
  await shown(page)

  step('nothing found says so, and an empty box shows the hint again')
  await box.fill('zqxjvw nothing here')
  await page.getByText('Nothing matches “zqxjvw nothing here”.').waitFor({ timeout: 20000 })
  if (await own.count()) throw new Error('results shown for a query that matches nothing')
  await box.fill('')
  await page.getByText('Search your server, then titles you could add or stream.').waitFor()
  await page.waitForURL(`${base}/search`)
  await shown(page)

  step('a result opens its title, with its cast')
  await box.fill('Heat')
  await own.getByRole('link', { name: /Heat/ }).click()
  await titleIs('Heat')
  const cast = page.getByRole('region', { name: 'Cast & crew' })
  await cast.waitFor()

  step('an actor in the cast opens their page: name, count, their role, the title')
  await cast.getByRole('link', { name: /Al Pacino/ }).click()
  await page.waitForURL(/\/people\//)
  await shown(page)
  await titleIs('Al Pacino')
  await main.getByRole('heading', { name: 'Al Pacino', level: 1 }).waitFor()
  await main.getByText('In 1 title on this server').waitFor()
  const movies = page.getByRole('region', { name: 'Movies' })
  await movies.getByText('as Lt. Vincent Hanna').waitFor()
  if (await page.getByRole('region', { name: 'Shows' }).count()) throw new Error('a Shows section for a film actor')
  await page.screenshot({ path: `${out}/search-${name}-person.png` })
  const personUrl = page.url()

  step('their credit links back to the title')
  await movies.getByRole('link', { name: /Heat/ }).click()
  await titleIs('Heat')

  step('crew link too: the director, who also wrote it')
  await cast.getByRole('link', { name: 'Michael Mann' }).first().click()
  await main.getByRole('heading', { name: 'Michael Mann', level: 1 }).waitFor()
  await page.getByRole('region', { name: 'Movies' }).getByText('Director · Writer').waitFor()

  step('a show’s creator: their credit is under Shows')
  await page.goto(`${base}/search?q=Breaking`)
  await own.getByRole('link', { name: /Breaking Bad/ }).click()
  await titleIs('Breaking Bad')
  await cast.locator('dt', { hasText: 'Created by' }).waitFor()
  await cast.getByRole('link', { name: 'Vince Gilligan' }).click()
  await main.getByRole('heading', { name: 'Vince Gilligan', level: 1 }).waitFor()
  const shows = page.getByRole('region', { name: 'Shows' })
  await shows.getByRole('link', { name: /Breaking Bad/ }).waitFor()
  await shows.getByText('Creator').waitFor()

  step('someone not on this server: a clear message')
  await page.goto(personUrl.replace(/\/\d+$/, '/999999'))
  await page.getByRole('heading', { name: 'Nobody to show here' }).waitFor()

  if (errors.length) throw new Error(`page errors:\n${errors.join('\n')}`)
  console.log(`✓ [${name}] search and people test passed`)
  await browser.close()
}

for (const name of browsers) await run(name)
