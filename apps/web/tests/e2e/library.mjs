// Library sorting and filters (sort, order, Unwatched, Genre; the view survives a reload and Back) and infinite scroll.
// Usage: BASE_URL=http://localhost:18802 BROWSERS=chrome,webkit OUT_DIR=… node tests/e2e/library.mjs
// The server has "TV Shows" (Breaking Bad 2008, Severance 2022, The Bear 2022; A–Z ignores "The") and "Movies", and an `alex` owner account.
import { mkdirSync } from 'node:fs'
import { chromium, webkit } from 'playwright-core'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
const browsers = (process.env.BROWSERS ?? 'chrome,webkit').split(',')
mkdirSync(out, { recursive: true })

async function run(name) {
  const step = (text) => console.log(`• [${name}] ${text}`)
  const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const titles = () => page.locator('main a[href^="/title/"] p.font-medium').allTextContents()
  const waitFirst = (title) => page.waitForFunction((t) => document.querySelector('main a[href^="/title/"] p.font-medium')?.textContent === t, title)
  const choose = async (label, option) => {
    await page.getByRole('combobox', { name: label }).click()
    await page.getByRole('option', { name: option }).click()
  }

  step('sign in; start from a clean view')
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('lithium-library-view:')).forEach((k) => localStorage.removeItem(k)))

  step('TV Shows by release year: newest first, then flipped')
  await page.getByRole('link', { name: /^TV Shows/ }).first().click()
  await page.getByRole('combobox', { name: 'Sort by' }).waitFor()
  const tvShows = page.url()
  // A–Z ignores "The": The Bear, Breaking Bad, Severance.
  await waitFirst('The Bear')
  await choose('Sort by', 'Release year')
  await page.waitForURL(/sort=year/)
  // 2022 (The Bear, Severance: tie broken by title), then 2008.
  await page.waitForFunction(() => [...document.querySelectorAll('main a[href^="/title/"] p.font-medium')].map((p) => p.textContent).join() === 'The Bear,Severance,Breaking Bad')
  await page.getByRole('button', { name: 'Descending' }).click()
  await page.waitForURL(/order=asc/)
  await waitFirst('Breaking Bad')
  await page.screenshot({ path: `${out}/library-${name}.png` })

  step('a genre narrows the grid and shows in the count')
  const before = (await titles()).length
  const genre = page.getByRole('combobox', { name: 'Genre' })
  await genre.click()
  const options = page.getByRole('option')
  const pick = (await options.allTextContents()).find((o) => o !== 'All genres' && !o.endsWith(`(${before})`))
  if (!pick) throw new Error('no genre narrower than the library')
  await page.getByRole('option', { name: pick }).click()
  const genreName = pick.replace(/ \(\d+\)$/, '')
  await page.getByText(new RegExp(`found · ${genreName}`)).waitFor()
  // The count line follows the address at once; the grid follows when the narrowed list loads.
  await page.waitForFunction((n) => document.querySelectorAll('main a[href^="/title/"]').length < n, before)

  step('the view survives a reload and Back')
  await page.reload()
  await page.getByText(new RegExp(`found · ${genreName}`)).waitFor()
  await page.locator('main a[href^="/title/"]').first().click()
  await page.waitForURL(/\/title\//)
  await page.goBack()
  await page.getByText(new RegExp(`found · ${genreName}`)).waitFor()
  await choose('Genre', 'All genres')

  step('Unwatched hides a finished movie')
  const watched = await page.evaluate(async () => {
    const libraries = await (await fetch('/api/v1/libraries')).json()
    const movies = libraries.find((l) => l.name === 'Movies')
    const { items } = await (await fetch(`/api/v1/libraries/${movies.id}/items`)).json()
    await fetch(`/api/v1/items/${items[0].id}/watched`, { method: 'PUT' })
    return { library: movies.id, title: items[0].title, count: items.length }
  })
  await page.goto(`${base}${new URL(page.url()).pathname.replace(/\/\d+$/, `/${watched.library}`)}`)
  await page.getByRole('button', { name: 'Unwatched' }).click()
  await page.waitForURL(/unwatched=1/)
  await page.waitForFunction((t) => ![...document.querySelectorAll('main a[href^="/title/"] p.font-medium')].some((p) => p.textContent === t), watched.title)
  await page.getByRole('button', { name: 'Unwatched' }).click()
  await page.waitForFunction((t) => [...document.querySelectorAll('main a[href^="/title/"] p.font-medium')].some((p) => p.textContent === t), watched.title)

  step('infinite scroll: one title per page, the grid fills itself in the chosen order')
  await page.route(/\/api\/v1\/libraries\/\d+\/items/, (route) => {
    const url = new URL(route.request().url())
    url.searchParams.set('limit', '1')
    return route.continue({ url: url.toString() })
  })
  await page.goto(tvShows.split('?')[0] + '?sort=year&order=asc')
  await page.getByText('All 3 titles shown').waitFor()
  const order = await titles()
  if (order.join() !== 'Breaking Bad,The Bear,Severance') throw new Error(`pages out of order: ${order}`)
  await page.unroute(/\/api\/v1\/libraries\/\d+\/items/)

  if (errors.length) throw new Error(`page errors:\n${errors.join('\n')}`)
  console.log(`✓ [${name}] library test passed`)
  await browser.close()
}

for (const name of browsers) await run(name)
