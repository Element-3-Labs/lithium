// A server that stops answering: its tiles dim with a mark, its libraries show the icon, Home says so
// with the owner's message, its library page shows the empty state, and everything returns once it's back.
// Usage: BASE_URL=http://localhost:18802 OUT_DIR=… node tests/e2e/server-down.mjs (Chrome only: it cuts the network per page)
// The server has a "Movies" library with at least one title, and an `alex` / "a long password" owner account.
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
mkdirSync(out, { recursive: true })
const password = 'a long password'
const message = 'The NAS sleeps from 1 to 7 am.'
const step = (name) => console.log(`• ${name}`)

step('the owner writes a message for when the server is down')
const { token } = await (await fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'alex', password }) })).json()
const put = await fetch(`${base}/api/v1/settings/server`, { method: 'PUT', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ unavailable_message: message }) })
if (!put.ok) throw new Error(`saving the message answered ${put.status}`)

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))

// The events socket goes through here, so it can be cut like the API.
let down = false
const sockets = new Set()
await page.routeWebSocket(/\/api\/v1\/events/, (ws) => {
  if (down) return ws.close()
  ws.connectToServer()
  sockets.add(ws)
})
const cut = (route) => route.abort('connectionrefused')

try {
  step('sign in; Home lists the titles')
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)
  await page.locator('[data-media]').first().waitFor({ timeout: 20_000 })

  step('the server stops answering')
  down = true
  await page.route('**/api/v1/**', cut)
  for (const ws of sockets) await ws.close()
  const notice = page.getByRole('status').filter({ hasText: 'isn’t answering' })
  await notice.waitFor({ timeout: 15_000 })
  await notice.getByText(message).waitFor()
  await page.getByRole('img', { name: /isn’t answering/ }).first().waitFor()
  await page.locator('nav').getByText(/isn’t answering/).first().waitFor({ state: 'attached' })
  await page.screenshot({ path: `${out}/server-down-home.png` })

  step('its library page says so, with the message and Try again')
  await page.getByRole('link', { name: /^Movies/ }).first().click()
  await page.getByRole('heading', { name: /isn’t answering/ }).waitFor({ timeout: 15_000 })
  await page.getByText(message).first().waitFor()
  await page.waitForTimeout(600) // the page transition
  await page.screenshot({ path: `${out}/server-down-library.png` })

  step('it answers again: Try again brings the library back')
  down = false
  await page.unroute('**/api/v1/**', cut)
  // The app may come back on its own first, taking the button away: either way the library returns.
  await page.getByRole('button', { name: 'Try again' }).click({ timeout: 5_000 }).catch(() => {})
  await page.getByRole('heading', { name: 'Movies' }).waitFor({ timeout: 15_000 })
  await page.locator('[data-media]').first().waitFor({ timeout: 15_000 })
  if (await page.getByRole('img', { name: /isn’t answering/ }).count()) throw new Error('tiles still marked once the server is back')

  if (errors.length) throw new Error(`page errors:\n${errors.join('\n')}`)
  console.log('server-down: ok')
} finally {
  await fetch(`${base}/api/v1/settings/server`, { method: 'PUT', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ unavailable_message: '' }) })
  await browser.close()
}
