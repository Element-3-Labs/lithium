// Home rows: Top watched with badges, Recently added, Customize home, and activity sharing.
// Usage: BASE_URL=http://localhost:18802 BROWSERS=chrome,webkit OUT_DIR=… node tests/e2e/home.mjs
// The server has "Breaking Bad" and movies, and an `alex` / "a long password" owner account.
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
  const row = (title) => page.getByRole('region', { name: title, exact: true })

  step('sign in and watch an episode')
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  const played = await page.evaluate(async () => {
    const json = async (url, init) => (await fetch(url, init)).json()
    await json('/api/v1/me', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ share_activity: true }) })
    const found = await json('/api/v1/search?q=Breaking%20Bad')
    const show = (found.items ?? found).find((i) => i.title === 'Breaking Bad')
    const [season] = await json(`/api/v1/items/${show.id}/children`)
    const id = (await json(`/api/v1/items/${season.id}/children`))[0].id
    const r = await fetch(`/api/v1/items/${id}/progress`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ position: 2, duration: 20 }) })
    return r.ok
  })
  if (!played) throw new Error('progress not saved')
  await page.reload()

  step('Top watched shows the show with Alex’s badge')
  await row('Top watched').getByRole('img', { name: /^Watched by Alex/ }).first().waitFor()
  await row('Recently added').getByRole('link').first().waitFor()
  await page.screenshot({ path: `${out}/home-${name}.png` })

  step('Customize home: Top watched off survives a reload')
  await page.getByRole('button', { name: 'Customize home' }).click()
  const dialog = page.getByRole('dialog', { name: 'Customize home' })
  await dialog.getByRole('switch', { name: 'Top watched' }).click()
  await page.keyboard.press('Escape')
  await row('Top watched').waitFor({ state: 'detached' })
  await page.reload()
  await row('Recently added').waitFor()
  if (await row('Top watched').count()) throw new Error('Top watched came back after a reload')
  await page.getByRole('button', { name: 'Customize home' }).click()
  await dialog.getByRole('switch', { name: 'Top watched' }).click()
  await page.keyboard.press('Escape')
  await row('Top watched').waitFor()

  step('sharing off removes the badge')
  await page.goto(`${base}/settings`)
  const share = page.getByRole('switch', { name: 'Show what I watch to others' })
  await share.click()
  await page.waitForFunction(() => document.querySelector('[role=switch][aria-labelledby=sharing-heading]')?.getAttribute('aria-checked') === 'false')
  await page.goto(`${base}/`)
  await row('Top watched').waitFor()
  if (await row('Top watched').getByRole('img', { name: /Alex/ }).count()) throw new Error('badge still shown with sharing off')
  await page.goto(`${base}/settings`)
  await share.click()

  if (errors.length) throw new Error(`page errors:\n${errors.join('\n')}`)
  console.log(`✓ [${name}] home test passed`)
  await browser.close()
}

for (const name of browsers) await run(name)
