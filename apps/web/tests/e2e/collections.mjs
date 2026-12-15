// Collections: from a film's "⋯", an admin makes a list with the film in it; the film's page says
// "Part of" it, which opens the collection; the library shows it in its Collections row; a smart
// collection made from the library fills itself; keys land on the collection's first title; a title
// is taken out, and the collection deleted.
// Usage: BASE_URL=http://localhost:18880 ITEM=<a film's id> OUT_DIR=… node tests/e2e/collections.mjs
// The server's owner is `alex` ("a long password").
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18880'
const out = process.env.OUT_DIR ?? '.impeccable/review'
const item = process.env.ITEM
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• ${text}`)

const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)
  const key = encodeURIComponent((await (await fetch(`${base}/api/v1/health`)).json()).public_key)

  step('a film’s "⋯" → Add to collection… → New collection, with the film in it')
  await page.goto(`${base}/title/s-${key}-${item}`)
  await shown(page)
  const film = (await page.getByRole('heading', { level: 1 }).first().innerText()).trim()
  await page.getByRole('button', { name: 'More actions' }).click()
  await page.getByRole('menuitem', { name: 'Add to collection…' }).click()
  await page.getByRole('dialog', { name: 'Collections' }).getByRole('button', { name: 'New collection' }).click()
  await page.getByLabel('Collection name').fill('Night favourites')
  await page.getByLabel('Summary').fill('Films for late evenings.')
  await page.getByRole('button', { name: 'Create' }).click()
  const box = page.getByRole('dialog', { name: 'Collections' }).getByRole('checkbox', { name: 'Night favourites' })
  await box.waitFor()
  if ((await box.getAttribute('aria-checked')) !== 'true') throw new Error('the film isn’t in its new collection')
  await page.keyboard.press('Escape')

  step('the film’s page: "Part of Night favourites" opens the collection')
  await page.getByText('Part of').waitFor()
  await page.getByRole('link', { name: 'Night favourites' }).click()
  await page.waitForURL(/\/collections\/[^/]+\/\d+$/)
  const collectionUrl = page.url()
  await page.getByRole('heading', { name: 'Night favourites' }).waitFor()
  await page.getByText('Films for late evenings.').waitFor()
  await page.getByRole('link', { name: new RegExp(film) }).first().waitFor()
  await page.screenshot({ path: `${out}/collection.png` })

  step('keys land on its first title')
  const tv = await context.newPage()
  await tv.goto(`${base}/?tv=1`)
  await shown(tv)
  await tv.goto(collectionUrl)
  await tv.waitForFunction(() => document.activeElement?.closest('[data-arrival]'), null, { timeout: 10_000 })
  await tv.close()

  step('the library’s Collections row has it; its library makes a smart one that fills itself')
  await page.locator('header').getByRole('link').first().click()
  await page.waitForURL(/\/libraries\//)
  await shown(page)
  await page.getByRole('heading', { name: 'Collections' }).waitFor()
  await page.getByRole('link', { name: /Night favourites/ }).waitFor()
  await page.screenshot({ path: `${out}/collections-row.png` })
  await page.getByRole('button', { name: 'New collection' }).click()
  await page.getByLabel('Collection name').fill('Everything here')
  await page.getByRole('button', { name: 'Smart: fills itself' }).click()
  await page.getByRole('button', { name: 'Create' }).click()
  await page.waitForURL(/\/collections\/[^/]+\/\d+$/)
  await page.getByRole('heading', { name: 'Everything here' }).waitFor()
  await page.getByText('Fills itself from its rules.').waitFor()
  await page.getByRole('link', { name: new RegExp(film) }).first().waitFor()

  step('take the film out of the list, then delete it')
  await page.goto(collectionUrl)
  await shown(page)
  await page.getByRole('button', { name: `Take ${film} out` }).click()
  await page.getByText('Nothing here yet.').waitFor()
  await page.getByRole('button', { name: 'Delete' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click()
  await page.waitForURL(/\/libraries\//)
  await shown(page)
  await page.getByRole('link', { name: /Everything here/ }).waitFor()
  if (await page.getByRole('link', { name: /Night favourites/ }).count()) throw new Error('the deleted collection still shows')

  if (errors.length) throw new Error(`page errors: ${errors.join(' | ')}`)
  step('done')
} finally {
  await browser.close()
}
