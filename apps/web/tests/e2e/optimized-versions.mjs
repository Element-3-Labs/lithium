// Optimized versions: an admin asks for a film's version for phones from its "⋯", finds it on the
// server's Optimized versions page (the job decides this H.264 film already plays everywhere),
// keeps the Movies library optimized for TVs from the keyboard, and removes a version.
// Usage: BASE_URL=http://localhost:18880 ITEM=<a film's id> OUT_DIR=… node tests/e2e/optimized-versions.mjs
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

  step('"⋯" → Optimize for phones on a film')
  await page.goto(`${base}/title/s-${key}-${item}`)
  await shown(page)
  await page.getByRole('button', { name: 'More actions' }).click()
  await page.getByRole('menuitem', { name: 'Optimize for phones' }).click()
  await page.getByText('A version for phones will be made in the background.').waitFor()

  step('the server’s Optimized versions page lists it, and the job finds it already plays everywhere')
  await page.goto(`${base}/server/${key}/settings/optimized`)
  await shown(page)
  const versions = page.locator('li', { has: page.getByRole('link', { name: 'Night Sky' }) })
  await versions.getByText('For phones · Not needed: the file already plays everywhere').waitFor({ timeout: 30_000 })

  step('from the keyboard (TV), the page lands on the first library’s choice')
  const tv = await context.newPage()
  await tv.goto(`${base}/?tv=1`)
  await shown(tv)
  await tv.goto(`${base}/server/${key}/settings/optimized`)
  await tv.waitForFunction(() => document.activeElement?.getAttribute('aria-label')?.startsWith('Optimize '), null, { timeout: 10_000 })
  await tv.close()

  step('Movies kept optimized for TVs, from the keyboard')
  const movies = page.getByRole('combobox', { name: 'Optimize Movies' })
  await movies.focus()
  await movies.press('Enter')
  await page.getByRole('option', { name: 'For TVs' }).press('Enter')
  await page.getByText('For TVs · ', { exact: false }).first().waitFor({ timeout: 30_000 })
  await page.waitForTimeout(400)
  await page.screenshot({ path: `${out}/optimized-versions.png` })

  step('removing the phone version takes it off the list')
  await versions.filter({ hasText: 'For phones' }).getByRole('button', { name: /^Remove the version of Night Sky for phones/ }).click()
  await page.getByText('Removed the version of Night Sky').waitFor()
  await page.waitForFunction(() => ![...document.querySelectorAll('li')].some((li) => li.textContent?.includes('Night Sky') && li.textContent.includes('For phones')))

  if (errors.length) throw new Error(`page errors: ${errors.join(' | ')}`)
  console.log('✓ optimized versions')
} finally {
  await browser.close()
}
