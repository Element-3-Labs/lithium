// A person's history: a film played from a device shows under Top viewers and Top devices on the
// Overview's Activity tab; the viewer's name opens their history (the title, when, the device,
// played as is), also reached from Users; the title links to its page. Keyboard for the first step.
// Usage: BASE_URL=http://localhost:18880 ITEM=<a film's id> OUT_DIR=… node tests/e2e/history.mjs
// The server's owner is `alex` ("a long password").
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18880'
const out = process.env.OUT_DIR ?? '.impeccable/review'
const item = process.env.ITEM
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• ${text}`)

step('alex plays a film from "Living room TV"')
const login = await fetch(`${base}/api/v1/auth/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ username: 'alex', password: 'a long password', device_name: 'Living room TV' }),
})
const { token } = await login.json()
const played = await fetch(`${base}/api/v1/items/${item}/progress`, { method: 'PUT', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ position: 300, duration: 6000 }) })
if (!played.ok) throw new Error(`no play: ${played.status}`)
const film = (await (await fetch(`${base}/api/v1/items/${item}`, { headers: { authorization: `Bearer ${token}` } })).json()).title

const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)
  const key = encodeURIComponent((await (await fetch(`${base}/api/v1/health`)).json()).public_key)

  step('Activity: the device under Top devices; the viewer’s name opens their history')
  await page.goto(`${base}/server/${key}?tab=activity`)
  await shown(page)
  await page.getByText('Living room TV').first().waitFor()
  const viewer = page.getByRole('link', { name: /^Alex/ }).last()
  await viewer.focus()
  await page.keyboard.press('Enter')
  await page.waitForURL(/\/people\/\d+$/)
  await page.getByRole('heading', { name: /history$/ }).waitFor()

  step('the play: the title, the device, played as is')
  const row = page.getByRole('list', { name: 'Plays' }).getByRole('listitem').filter({ hasText: film }).first()
  await row.waitFor()
  const text = await row.innerText()
  if (!/Living room TV/.test(text) || !/Played as is/.test(text)) throw new Error(`row: ${text}`)
  await page.screenshot({ path: `${out}/history.png` })

  step('the title links to its page')
  await row.getByRole('link', { name: film }).click()
  await page.waitForURL(/\/title\//)

  step('Users → History opens the same page')
  await page.goto(`${base}/server/${key}/users`)
  await shown(page)
  await page.getByRole('link', { name: /Alex’s history/ }).click()
  await page.getByRole('list', { name: 'Plays' }).getByText(film).first().waitFor()

  if (errors.length) throw new Error(`page errors: ${errors.join(' | ')}`)
  step('done')
} finally {
  await browser.close()
}
