// Library sorting and filters (sort, order, Unwatched, Genre; the view survives a reload and Back) and infinite scroll.
// Usage: BASE_URL=http://localhost:18802 BROWSERS=chrome,webkit OUT_DIR=… node tests/e2e/library.mjs
// The server has "TV Shows" (Breaking Bad 2008, Severance 2022, The Bear 2022; A–Z ignores "The") and "Movies", and an `alex` owner account.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { chromium, webkit } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
const browsers = (process.env.BROWSERS ?? 'chrome,webkit').split(',')
mkdirSync(out, { recursive: true })

// 300 empty films, about 11 per letter, so a title sort spans three pages of 120. Names have
// no digits: "S027" or "E004" would read as season and episode numbers.
const bulkFolder = resolve(out, 'jump-library')
const word = (n) => 'abcdefghijklmnopqrstuvwxyz'[Math.floor(n / 26) % 26] + 'abcdefghijklmnopqrstuvwxyz'[n % 26]
for (let n = 0; n < 300; n++) {
  const name = `${'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[n % 26]}ilm ${word(n)} (2000)`
  mkdirSync(join(bulkFolder, name), { recursive: true })
  writeFileSync(join(bulkFolder, name, `${name}.mkv`), 'x')
}

async function run(name) {
  const step = (text) => console.log(`• [${name}] ${text}`)
  const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const titles = () => page.locator('main a[href^="/title/"]:not([inert] a) p.font-medium').allTextContents()
  const waitFirst = (title) => page.waitForFunction((t) => document.querySelector('main a[href^="/title/"]:not([inert] a) p.font-medium')?.textContent === t, title)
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
  await shown(page)
  await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('lithium-library-view:')).forEach((k) => localStorage.removeItem(k)))

  step('TV Shows by release year: newest first, then flipped')
  await page.getByRole('link', { name: /^TV Shows/ }).first().click()
  await page.getByRole('combobox', { name: 'Sort by' }).waitFor()
  const tvShows = page.url()
  // A–Z ignores "The": The Bear, Breaking Bad, Severance.
  await waitFirst('The Bear')
  await choose('Sort by', 'Release year')
  await page.waitForURL(/sort=year/)
  await shown(page)
  // 2022 (The Bear, Severance: tie broken by title), then 2008.
  await page.waitForFunction(() => [...document.querySelectorAll('main a[href^="/title/"]:not([inert] a) p.font-medium')].map((p) => p.textContent).join() === 'The Bear,Severance,Breaking Bad')
  await page.getByRole('button', { name: 'Descending' }).click()
  await page.waitForURL(/order=asc/)
  await shown(page)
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
  await page.waitForFunction((n) => document.querySelectorAll('main a[href^="/title/"]:not([inert] a)').length < n, before)

  step('the view survives a reload and Back')
  await page.reload()
  await page.getByText(new RegExp(`found · ${genreName}`)).waitFor()
  await page.locator('main a[href^="/title/"]:not([inert] a)').first().click()
  await page.waitForURL(/\/title\//)
  await shown(page)
  await page.goBack()
  await page.getByText(new RegExp(`found · ${genreName}`)).waitFor()
  await choose('Genre', 'All genres')

  step('a pinch on the grid makes its tiles bigger, remembered after a reload')
  const tile = () => page.evaluate(() => document.querySelector('main [style*="--tile"]:not([inert] *)')?.style.getPropertyValue('--tile'))
  const gridBox = await page.locator('main [style*="--tile"]').first().boundingBox()
  await page.mouse.move(gridBox.x + 100, gridBox.y + 100)
  await page.waitForTimeout(300)
  await page.keyboard.down('Control')
  await page.mouse.wheel(0, -60)
  await page.keyboard.up('Control')
  if ((await tile()) !== '1.25') throw new Error(`a pinch out set the tiles to ${await tile()}`)
  await page.reload()
  await page.locator('main [style*="--tile"]').first().waitFor()
  await shown(page)
  if ((await tile()) !== '1.25') throw new Error(`the tile size wasn't kept: ${await tile()}`)
  await page.waitForTimeout(300)
  await page.mouse.move(gridBox.x + 100, gridBox.y + 100)
  await page.keyboard.down('Control')
  await page.mouse.wheel(0, 60)
  await page.keyboard.up('Control')
  if ((await tile()) !== '1') throw new Error(`a pinch in set the tiles to ${await tile()}`)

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
  await shown(page)
  await page.waitForFunction((t) => ![...document.querySelectorAll('main a[href^="/title/"]:not([inert] a) p.font-medium')].some((p) => p.textContent === t), watched.title)
  await page.getByRole('button', { name: 'Unwatched' }).click()
  await page.waitForFunction((t) => [...document.querySelectorAll('main a[href^="/title/"]:not([inert] a) p.font-medium')].some((p) => p.textContent === t), watched.title)

  step('jump bar: decades for years (flipping reverses them), letters for titles')
  const bar = page.getByRole('navigation', { name: 'Jump to' })
  const barText = (text) => page.waitForFunction((t) => document.querySelector('nav[aria-label="Jump to"]')?.textContent === t, text)
  await page.goto(tvShows.split('?')[0] + '?sort=year&order=asc')
  await barText('2000s2020s')
  await page.getByRole('button', { name: 'Ascending' }).click()
  await barText('2020s2000s')
  await choose('Sort by', 'Title')
  await barText('#ABCDEFGHIJKLMNOPQRSTUVWXYZ')
  if (!(await bar.getByRole('button', { name: 'A: no titles' }).isDisabled())) throw new Error('empty letter is not dimmed')

  step('a big library: placeholders for unloaded pages; jumping to W loads its page and focuses it')
  const bulk = await page.evaluate(async (folder) => {
    const r = await fetch('/api/v1/libraries', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Jump test', kind: 'movies', folders: [folder] }) })
    return (await r.json()).id
  }, bulkFolder)
  try {
    // Wait for the scan from Node: waitForFunction doesn't await an async check.
    for (let tries = 0; ; tries++) {
      const total = await page.evaluate(async (id) => (await (await fetch(`/api/v1/libraries/${id}/items?limit=1`)).json()).total, bulk)
      if (total === 300) break
      if (tries > 100) throw new Error(`scan stuck at ${total}`)
      await page.waitForTimeout(300)
    }
    const offsets = []
    page.on('request', (r) => {
      const m = /\/libraries\/\d+\/items\?.*offset=(\d+)/.exec(r.url())
      if (m) offsets.push(Number(m[1]))
    })
    await page.goto(`${tvShows.split('/libraries/')[0]}/libraries/${tvShows.split('/libraries/')[1].split('/')[0]}/${bulk}`)
    // The whole list's length from the start, more than one page of 120.
    await page.waitForFunction(() => {
      const cells = document.querySelectorAll('[data-index]').length
      return cells > 120 && document.querySelector('h1 + p')?.textContent === `${cells} items`
    })
    const loaded = await page.locator('main a[href^="/title/"]:not([inert] a)').count()
    if (loaded >= 300) throw new Error('every page loaded up front')
    await bar.getByRole('button', { name: /^Jump to W,/ }).click()
    await page.waitForFunction(() => document.activeElement?.textContent?.startsWith('W'))
    if (!offsets.includes(240)) throw new Error(`W's page not requested: ${offsets}`)
    await page.waitForFunction(() => document.querySelector('nav[aria-label="Jump to"] [aria-current]')?.textContent === 'W')
    await page.screenshot({ path: `${out}/library-jump-${name}.png` })

    step('the library’s own sidebar link, clicked while scrolled, goes back to the top')
    if ((await page.evaluate(() => scrollY)) < 200) throw new Error('the jump didn’t scroll the page')
    await page.locator('a[aria-current="page"]', { hasText: 'Jump test' }).click()
    await page.waitForFunction(() => scrollY === 0, null, { timeout: 5000 })
  } finally {
    await page.evaluate((id) => fetch(`/api/v1/libraries/${id}`, { method: 'DELETE' }), bulk)
  }

  if (errors.length) throw new Error(`page errors:\n${errors.join('\n')}`)
  console.log(`✓ [${name}] library test passed`)
  await browser.close()
}

for (const name of browsers) await run(name)
