// Usage count: the owner finds "Count this server in Lithium's usage numbers" on in the server's
// Server settings, opens "See what's sent" and reads the exact count (no identifier), sees the
// server send it with the browser they use counted, then turns it off and no count goes out after.
// The server checks every 2 seconds (LITHIUM_USAGE_DELAY) and sends to this script's stand-in for
// lithium.stream, which answers 503 so the server keeps trying each time (a sent count would wait
// for the next day, and "off" couldn't be told from "already sent").
// Usage: BASE_URL=… USAGE_PORT=<the port of the server's LITHIUM_USAGE_URL> OUT_DIR=… node tests/e2e/usage-count.mjs
import { mkdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• ${text}`)
const fail = (message) => {
  throw new Error(message)
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** Each count received: when, and what. */
const counts = []
const standIn = createServer((request, response) => {
  let body = ''
  request.on('data', (d) => (body += d))
  request.on('end', () => {
    if (request.method === 'POST' && request.url === '/api/usage') counts.push({ at: Date.now(), body: JSON.parse(body) })
    response.writeHead(503).end()
  })
})
await new Promise((ok) => standIn.listen(Number(process.env.USAGE_PORT), '127.0.0.1', ok))

const KINDS = ['tv', 'desktop', 'phone', 'tablet', 'browser', 'other', 'total']
const DAY_KEYS = ['version', 'os', 'install', 'first_this_week', 'first_this_month', ...KINDS.map((k) => `apps_${k}`)]
/** The agreed fields only: the day's, plus the month's on the first count of a month. */
function checkFields(count, what) {
  const expected = [...DAY_KEYS, ...(count.first_this_month ? KINDS.map((k) => `apps_month_${k}`) : [])].sort()
  const keys = Object.keys(count).sort()
  if (JSON.stringify(keys) !== JSON.stringify(expected)) fail(`${what}: fields ${keys.join(', ')}`)
  if (keys.some((k) => /id|name|key|address/.test(k))) fail(`${what} carries an identifier`)
}

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
await page.route(/^https?:\/\/(?!localhost[:/]|127\.0\.0\.1[:/])/, (route) => route.abort())
try {
  step('Signing in, in a browser')
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)
  const signedIn = Date.now()

  step('Server settings: the usage count is on')
  const key = (await (await fetch(`${base}/api/v1/health`)).json()).public_key
  await page.goto(`${base}/server/${encodeURIComponent(key)}/settings/server`)
  const region = page.getByRole('region', { name: 'Usage count', exact: true })
  await region.waitFor()
  const toggle = region.locator('button[aria-expanded]').first()
  if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click()
  const on = region.getByRole('switch')
  if ((await on.getAttribute('aria-checked')) !== 'true') fail('the usage count is not on by default')
  await region.getByText('Nothing identifies the server or the people who use it').waitFor()

  step('"See what\'s sent" shows the next count, with no identifier, by keyboard')
  await region.getByRole('button', { name: 'See what’s sent' }).focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'What’s sent' })
  await dialog.waitFor()
  const preview = JSON.parse(await dialog.getByLabel('The next usage count').innerText())
  checkFields(preview, 'the preview')
  if (preview.apps_browser < 1 || preview.apps_total < 1) fail(`the preview doesn't count this browser: ${JSON.stringify(preview)}`)
  if ((await dialog.innerText()).includes(key)) fail('the dialog shows the server key')
  await page.screenshot({ path: `${out}/usage-count-dialog.png` })
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })

  step('The server sends the count, with this browser counted')
  let sent
  for (let i = 0; i < 100 && !sent; i++) {
    sent = counts.find((c) => c.at > signedIn && c.body.apps_browser >= 1)
    if (!sent) await sleep(200)
  }
  if (!sent) fail(`no count with this browser reached the stand-in (${counts.length} received)`)
  checkFields(sent.body, 'the count sent')

  step('Turned off, no count goes out')
  await on.focus()
  await Promise.all([page.waitForResponse((r) => new URL(r.url()).pathname === '/api/v1/server/usage' && r.request().method() === 'PUT'), page.keyboard.press('Space')])
  if ((await on.getAttribute('aria-checked')) !== 'false') fail('the switch did not turn off')
  // A count already on its way when it was turned off may still land.
  await sleep(2500)
  const before = counts.length
  await sleep(7000)
  if (counts.length !== before) fail(`${counts.length - before} counts sent while off`)

  step('A reload keeps it off')
  await page.reload()
  await region.waitFor()
  if ((await region.locator('button[aria-expanded]').first().getAttribute('aria-expanded')) === 'false') await region.locator('button[aria-expanded]').first().click()
  if ((await region.getByRole('switch').getAttribute('aria-checked')) !== 'false') fail('off was not kept')
  if (errors.length) fail(`page errors: ${errors.join(' | ')}`)
  step('Done')
} finally {
  await browser.close()
  standIn.close()
}
