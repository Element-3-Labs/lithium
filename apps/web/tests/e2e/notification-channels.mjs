// Notifications: Settings → Notifications adds a Webhook channel, its Test reaches it, a channel
// can turn one notification off for itself, and the main switch turns them all off. The page
// opens on the main switch.
// Usage: LITHIUM_URL=http://localhost:18818 BROWSERS=chrome OUT_DIR=… node tests/e2e/notification-channels.mjs
// A fresh server: the script sets up an `alex` / "a long password" owner if there's none.
import http from 'node:http'
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.LITHIUM_URL ?? 'http://localhost:18818'
const out = process.env.OUT_DIR ?? '.'
const step = (text) => console.log(`• [chrome] ${text}`)
const fail = (message) => {
  throw new Error(message)
}

// A stand-in for the webhook: keeps what it gets.
const got = []
const receiver = http.createServer((request, response) => {
  let body = ''
  request.on('data', (chunk) => (body += chunk))
  request.on('end', () => {
    got.push(JSON.parse(body || '{}'))
    response.end('ok')
  })
})
await new Promise((resolve) => receiver.listen(0, '127.0.0.1', resolve))
const hook = `http://127.0.0.1:${receiver.address().port}/hook`

await fetch(`${base}/api/v1/setup`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ username: 'alex', display_name: 'Alex', password: 'a long password' }),
})

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
await page.goto(`${base}/login`)
await page.getByLabel('Username').fill('alex')
await page.getByLabel('Password').fill('a long password')
await page.getByRole('button', { name: 'Sign in' }).click()
await page.waitForURL(`${base}/`)
await shown(page)

step('the page opens on the main switch')
await page.goto(`${base}/settings/notifications`)
const main = page.getByRole('switch', { name: 'Notifications', exact: true })
await main.waitFor()
if ((await main.getAttribute('data-arrival')) === null) fail('the main switch isn’t where keys land')
if (!(await main.isChecked())) fail('notifications start off')
await page.getByRole('switch', { name: 'Request available' }).waitFor()
await page.getByRole('switch', { name: 'Server problem' }).waitFor()

step('add a Webhook channel')
await page.getByRole('button', { name: 'Add a channel' }).click()
await page.getByRole('button', { name: 'Webhook' }).click()
await page.getByLabel('Name').fill('Home Assistant')
await page.getByLabel('URL', { exact: true }).fill(hook)
await page.getByRole('button', { name: 'Add', exact: true }).click()
const card = page.getByRole('listitem').filter({ hasText: 'Home Assistant' })
await card.waitFor()

step('Test reaches it')
await card.getByRole('button', { name: 'Test' }).click()
await page.getByText('Sent to Home Assistant').waitFor()
if (!got.some((m) => m.title === 'Test from Lithium')) fail(`the webhook got ${JSON.stringify(got)}`)

step('"New in libraries" off on this channel')
await card.getByRole('button', { name: 'Settings' }).click()
await card.getByRole('combobox', { name: 'New in libraries on Home Assistant' }).click()
await page.getByRole('option', { name: 'Off', exact: true }).click()
await card.getByText(/· 1 chosen here/).waitFor()
await page.screenshot({ path: `${out}/notifications-chrome.png`, fullPage: true })

step('New titles: specials on for me, and this channel chooses its own')
await page.getByRole('button', { name: /^New titles/ }).click()
const specials = page.getByRole('switch', { name: 'Specials', exact: true })
if (await specials.isChecked()) fail('specials start on')
await specials.click()
await page.getByText('Your choice', { exact: true }).waitFor()
const own = card.getByRole('combobox', { name: 'What counts as new on Home Assistant' })
await own.click()
await page.getByRole('option', { name: 'Choose' }).click()
await card.getByRole('switch', { name: 'Movies on Home Assistant' }).click()
await card.getByText(/· 2 chosen here/).waitFor()
await page.screenshot({ path: `${out}/notifications-new-titles-chrome.png`, fullPage: true })

step('the main switch off, kept after a reload')
await main.click()
await page.waitForTimeout(300)
await page.reload()
await main.waitFor()
if (await main.isChecked()) fail('the main switch came back on')
await page.getByText(/· 2 chosen here/).waitFor()
await page.getByRole('button', { name: /^New titles/ }).click()
if (!(await specials.isChecked())) fail('specials came back off')

step('every control is reachable with the keyboard')
await main.focus()
const reached = new Set()
for (let i = 0; i < 40; i++) {
  await page.keyboard.press('Tab')
  reached.add(await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent?.trim()))
}
for (const name of ['Add a channel', 'Test', 'Send to Home Assistant']) if (![...reached].some((r) => r?.startsWith(name))) fail(`Tab never reaches “${name}”: ${[...reached].join(' | ')}`)

if (errors.length) fail(`page errors: ${errors.join('\n')}`)
await browser.close()
receiver.close()
step('done')
