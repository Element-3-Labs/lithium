// Phones: Settings is a list of sections, each a page of its own; a server shows only its status,
// requests and downloads, other pages say to use a bigger screen; wider windows are unchanged.
// Usage: BASE_URL=http://localhost:18802 BROWSERS=chrome,webkit OUT_DIR=… node tests/e2e/phone-settings.mjs
// The server has an `alex` owner account.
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
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true })
  const errors = []
  page.on('pageerror', (e) => /access control checks/.test(e.message) || errors.push(e.message))
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)

  step('Settings lists its sections; each opens as a page, and Back returns to the list')
  await page.goto(`${base}/settings`)
  const list = page.getByRole('list', { name: 'Settings sections' })
  await list.getByRole('link', { name: 'Playback' }).click()
  await page.waitForURL(`${base}/settings/playback`)
  await shown(page)
  if (await page.getByRole('navigation', { name: 'Settings sections' }).count()) throw new Error('a section shows the list beside it on a phone')
  await page.getByRole('button', { name: 'Back' }).click()
  await page.waitForURL(`${base}/settings`)
  await shown(page)
  await list.getByRole('link', { name: 'Account' }).click()
  await page.waitForURL(`${base}/settings/account`)
  await shown(page)
  await page.getByRole('heading', { name: 'Your account' }).waitFor()
  await page.screenshot({ path: `${out}/phone-settings-${name}-account.png` })

  step('a server: status, requests and downloads; its settings ask for a bigger screen')
  await page.goto(`${base}/server`)
  await page.waitForURL(/\/server\/[^/?]+$/)
  await shown(page)
  const server = page.url()
  const sections = page.getByRole('navigation', { name: 'Server sections' })
  if ((await sections.getByRole('link').count()) !== 3) throw new Error('a phone should show 3 server sections')
  await page.goto(`${server}/settings/server`)
  await page.getByText('This page is made for a bigger screen.').waitFor()
  await page.screenshot({ path: `${out}/phone-settings-${name}-server.png` })

  step('a wider window shows the page itself')
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.getByRole('navigation', { name: 'Server sections' }).getByRole('group', { name: 'People' }).waitFor()
  if (errors.length) throw new Error(`page errors: ${errors.join('; ')}`)
  await browser.close()
}

for (const name of browsers) await run(name)
console.log('phone settings: ok')
