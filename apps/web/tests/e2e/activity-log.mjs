// Server → People → Activity log: a failed and a good sign-in, a play, and a user added then deleted,
// listed newest first by day; filtered by kind and by person; the title played links to its page.
// Usage: BASE_URL=http://localhost:18880 ITEM=<a film's id> OUT_DIR=… node tests/e2e/activity-log.mjs
// The server's owner is `alex` ("a long password").
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18880'
const out = process.env.OUT_DIR ?? '.impeccable/review'
const item = process.env.ITEM
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• ${text}`)
const post = (path, body, token, method = 'POST') =>
  fetch(`${base}/api/v1${path}`, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body && JSON.stringify(body) })

step('a wrong password, a sign-in, a play, and a user added then deleted')
if ((await post('/auth/login', { username: 'alex', password: 'not it' })).status !== 401) throw new Error('the wrong password was accepted')
const { token } = await (await post('/auth/login', { username: 'alex', password: 'a long password' })).json()
if (!(await post(`/items/${item}/progress`, { position: 120, duration: 600 }, token, 'PUT')).ok) throw new Error('no play recorded')
const added = await post('/users', { username: 'quinn-e2e', display_name: 'Quinn', password: 'a long password', role: 'user' }, token)
if (!added.ok) throw new Error(`user not added: ${added.status}`)
const { id } = await added.json()
if (!(await post(`/users/${id}`, undefined, token, 'DELETE')).ok) throw new Error('user not deleted')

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
  const key = (await (await fetch(`${base}/api/v1/health`)).json()).public_key

  step('Settings → People lists Activity log, which opens on today')
  await page.goto(`${base}/server/${encodeURIComponent(key)}`)
  await shown(page)
  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  await page.getByRole('navigation', { name: 'Settings groups' }).getByRole('link', { name: 'People' }).click()
  await page.getByRole('navigation', { name: 'People settings' }).getByRole('link', { name: 'Activity log' }).click()
  await page.getByRole('heading', { name: 'Activity log' }).waitFor()
  const lines = page.locator('main li')
  await lines.first().waitFor()
  const texts = (await lines.allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim())
  const at = (re) => texts.findIndex((t) => re.test(t))
  const order = [/alex deleted user quinn-e2e$/, /alex added a user$/, /alex signed in on Unnamed device$/, /alex failed to sign in$/].map(at)
  if (order.some((i) => i < 0) || order.some((i, n) => n > 0 && i < order[n - 1])) throw new Error(`not listed newest first: ${texts.slice(0, 12).join(' | ')}`)
  // A play is dated when it began: before its report.
  if (at(/alex played Night Sky$/) < 0) throw new Error(`no play: ${texts.slice(0, 12).join(' | ')}`)
  await page.screenshot({ path: `${out}/activity-log.png` })

  step('Plays keeps only plays, and the title links to its page')
  await page.getByRole('combobox', { name: 'What' }).click()
  await page.getByRole('option', { name: 'Plays' }).click()
  await page.waitForFunction(() => [...document.querySelectorAll('main li')].every((li) => / played /.test(li.textContent)))
  const title = lines.first().getByRole('link')
  const name = await title.innerText()
  await title.click()
  await page.waitForURL(/\/title\//)
  await page.getByRole('heading', { name, exact: true }).first().waitFor()
  await page.goBack()
  await page.getByRole('heading', { name: 'Activity log' }).waitFor()

  step('Sign-ins for one person: alex’s, the failure included')
  await page.getByRole('combobox', { name: 'What' }).click()
  await page.getByRole('option', { name: 'Sign-ins' }).click()
  await page.getByRole('combobox', { name: 'Who' }).click()
  await page.getByRole('option', { name: /alex/i }).first().click()
  await page.getByText('failed to sign in').first().waitFor()
  const signIns = (await lines.allInnerTexts()).map((t) => t.replace(/\s+/g, ' '))
  if (!signIns.every((t) => /alex (signed in on|failed to sign in)/.test(t))) throw new Error(`other lines: ${signIns.join(' | ')}`)

  step('in TV mode, the page starts on its first filter')
  const tv = await context.newPage()
  await tv.goto(`${base}/?tv=1`)
  await shown(tv)
  await tv.goto(`${base}/server/${encodeURIComponent(key)}/activity-log`)
  await tv.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'What', null, { timeout: 10_000 })

  if (errors.length) throw new Error(`page errors: ${errors.join(' | ')}`)
  step('done')
} finally {
  await browser.close()
}
