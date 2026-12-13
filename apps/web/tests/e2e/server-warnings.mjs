// Home's warnings banner: an owner whose public name isn't verified sees it on Home, and its line
// opens the server's Name and access settings; "Got it" hides it for good (until it changes); a
// user who isn't an admin sees no banner.
// Usage: BASE_URL=http://localhost:18802 BROWSER=chrome OUT_DIR=… node tests/e2e/server-warnings.mjs
// The server has an `alex` / "a long password" owner.
import { mkdirSync } from 'node:fs'
import { chromium, webkit } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
const name = process.env.BROWSER ?? 'chrome'
const step = (text) => console.log(`• [${name}] ${text}`)
mkdirSync(out, { recursive: true })

/** Signs in through the API and returns a JSON caller with that session. */
async function as(username, password) {
  const login = await fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password }) })
  if (!login.ok) throw new Error(`login ${username}: ${login.status}`)
  const { token } = await login.json()
  return async (method, path, body) => {
    const r = await fetch(`${base}/api/v1${path}`, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) })
    if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${await r.text()}`)
    return r.status === 204 ? null : r.json()
  }
}

const owner = await as('alex', 'a long password')
// A name nobody can have verified (.invalid never resolves).
await owner('PUT', '/settings/server', { public_name: 'media.example.invalid' })
await owner('POST', '/users', { username: 'robin', display_name: 'Robin', password: 'a long password', role: 'user' })
const { public_key: key } = await (await fetch(`${base}/api/v1/health`)).json()

const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
const errors = []
async function signIn(username) {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
  page.on('pageerror', (e) => /access control checks/.test(e.message) || errors.push(e.message))
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)
  return page
}

step('the owner sees what needs fixing on Home, the public name among it')
const page = await signIn('alex')
const banner = page.getByRole('region', { name: 'Needs fixing' })
const line = banner.getByRole('link', { name: /media\.example\.invalid/ })
await line.waitFor({ timeout: 15000 })
await page.screenshot({ path: `${out}/server-warnings-${name}.png` })

step('its line opens the server’s Name and access settings')
await line.click()
await page.waitForURL(`${base}/server/${encodeURIComponent(key)}/settings/server`)
await shown(page)
await page.getByText('media.example.invalid', { exact: false }).first().waitFor()

step('“Got it” hides the warning, and it stays hidden after a reload')
await page.goto(`${base}/`)
await line.waitFor({ timeout: 15000 })
await banner.getByRole('button', { name: /Got it: .*media\.example\.invalid/ }).click()
await line.waitFor({ state: 'detached' })
await page.reload()
await page.locator('main').waitFor()
await page.waitForTimeout(1500)
if (await line.count()) throw new Error('the acknowledged warning is back after a reload')

step('a user who isn’t an admin sees no banner')
const user = await signIn('robin')
await user.locator('main').waitFor()
await user.waitForTimeout(1500)
if (await user.getByRole('region', { name: 'Needs fixing' }).count()) throw new Error('a user sees the warnings banner')

await browser.close()
if (errors.length) throw new Error(`page errors: ${errors.join(' | ')}`)
console.log(`✓ [${name}] server warnings`)
