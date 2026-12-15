// Editing a title's info by hand: from a film's "⋯", an admin changes its title, summary and tags;
// the page shows them, they stay through "Replace all info", the dialog marks them set by hand, and
// unlocking the summary gives it back to the providers. Keyboard only in the dialog.
// Usage: BASE_URL=http://localhost:18880 ITEM=<a film's id> OUT_DIR=… node tests/e2e/edit-metadata.mjs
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
  const titlePage = `${base}/title/s-${key}-${item}`
  const menu = async (name) => {
    await page.getByRole('button', { name: 'More actions' }).click()
    await page.getByRole('menuitem', { name }).click()
  }

  step('"⋯" → Edit info…: a new title, summary and tags, typed and saved from the keyboard')
  await page.goto(titlePage)
  await shown(page)
  await menu('Edit info…')
  const dialog = page.getByRole('dialog', { name: 'Edit info' })
  const title = dialog.getByLabel('Title', { exact: true })
  if (!(await title.evaluate((el) => el === document.activeElement))) throw new Error('the title field doesn’t have the focus')
  await title.fill('Night Sky (my cut)')
  await dialog.getByLabel('Summary').fill('Our favourite film for the long winter nights.')
  await dialog.getByLabel('Tags').fill('Winter, Family')
  await page.screenshot({ path: `${out}/edit-metadata.png` })
  await dialog.getByLabel('Tags').press('Enter')
  await dialog.waitFor({ state: 'hidden' })
  await page.getByRole('heading', { name: 'Night Sky (my cut)' }).waitFor()
  await page.getByText('Our favourite film for the long winter nights.').waitFor()

  step('"Replace all info" keeps them')
  await menu('Replace all info')
  await page.waitForTimeout(1500)
  await page.reload()
  await shown(page)
  await page.getByRole('heading', { name: 'Night Sky (my cut)' }).waitFor()

  step('the dialog marks them set by hand; unlocking the summary takes it back')
  await menu('Edit info…')
  await dialog.getByRole('button', { name: 'Unlock Title' }).waitFor()
  if ((await dialog.getByLabel('Tags').inputValue()) !== 'Winter, Family') throw new Error('tags not kept')
  await dialog.getByRole('button', { name: 'Unlock Summary' }).click()
  await page.getByText('Summary unlocked').waitFor()
  await dialog.getByRole('button', { name: 'Unlock Summary' }).waitFor({ state: 'detached' })
  await dialog.getByRole('button', { name: 'Unlock Title' }).waitFor()
  await page.keyboard.press('Escape')

  if (errors.length) throw new Error(`page errors: ${errors.join(' | ')}`)
  step('done')
} finally {
  await browser.close()
}
