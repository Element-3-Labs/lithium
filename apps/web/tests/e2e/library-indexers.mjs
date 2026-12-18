// Each library chooses its indexers: a folder library keeps to "Test" after a reload, the list
// notes an indexer not used for the library's type, and "All indexers" goes back to every one.
// Usage: BASE_URL=http://localhost:18802 OUT_DIR=… node tests/e2e/library-indexers.mjs
// The server has an `alex` / "a long password" owner, a folder library "Movies" and an indexer "Test".
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• ${text}`)
const check = (ok, message) => {
  if (!ok) throw new Error(message)
}

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
await page.goto(`${base}/login`)
await page.getByLabel('Username').fill('alex')
await page.getByLabel('Password').fill('a long password')
await page.getByRole('button', { name: 'Sign in' }).click()
await page.waitForURL(`${base}/`)
await shown(page)
const key = (await (await fetch(`${base}/api/v1/health`)).json()).public_key
const { token } = await (await fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'alex', password: 'a long password' }) })).json()
const get = async (path) => (await fetch(`${base}/api/v1${path}`, { headers: { authorization: `Bearer ${token}` } })).json()
const movies = async () => (await get('/libraries')).find((l) => l.name === 'Movies')
const test = (await get('/indexers')).find((i) => i.name === 'Test')

const edit = async () => {
  await page.goto(`${base}/server/${encodeURIComponent(key)}/libraries`)
  await shown(page)
  await page.getByRole('button', { name: 'Options for Movies' }).click()
  await page.getByRole('menuitem', { name: /^Edit/ }).click()
  return page.getByRole('dialog')
}
const save = async (dialog) => {
  await dialog.getByRole('button', { name: 'Save' }).click()
  await dialog.waitFor({ state: 'detached' })
}
const indexers = (dialog) => dialog.getByRole('group', { name: 'Indexers' })

step('every indexer at first')
let dialog = await edit()
check(await indexers(dialog).getByRole('radio', { name: /All indexers/ }).isChecked(), 'not all indexers at first')

step('only Test, chosen with the keyboard')
await indexers(dialog).getByRole('radio', { name: 'Only these' }).focus()
await page.keyboard.press('Space')
check(await indexers(dialog).getByRole('checkbox', { name: /Test/ }).isChecked(), 'Test not preselected')
await page.screenshot({ path: `${out}/library-indexers.png` })
await save(dialog)
check(JSON.stringify((await movies()).indexer_ids) === JSON.stringify([test.id]), `not saved: ${JSON.stringify((await movies()).indexer_ids)}`)

step('kept after a reload; an indexer used for music only is noted')
await fetch(`${base}/api/v1/indexers/${test.id}`, { method: 'PATCH', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ media: ['album'] }) })
dialog = await edit()
check(await indexers(dialog).getByRole('radio', { name: 'Only these' }).isChecked(), 'Only these not kept')
await indexers(dialog).getByText('(not used for movies)').waitFor({ timeout: 3000 })
await indexers(dialog).getByText('This library has no indexer to search').waitFor({ timeout: 3000 })

step('All indexers again')
await indexers(dialog).getByRole('radio', { name: /All indexers/ }).click()
await save(dialog)
check((await movies()).indexer_ids == null, 'not back to every indexer')

check(!errors.length, `page errors: ${errors.join('; ')}`)
await browser.close()
console.log('library-indexers: all passed')
