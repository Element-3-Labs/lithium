// Server channels: an admin adds a Webhook channel of the server's own (Server → Settings →
// Notifications), tests it, and a scan posts "1 new in …" there; turned off, nothing more arrives.
// The old Email page leads here; someone who isn't an admin never sees the card.
// Usage: BASE_URL=http://localhost:18818 OUT_DIR=… FOLDER=<an empty folder> MEDIA=<the fixture media> node tests/e2e/server-channels.mjs
import { cpSync } from 'node:fs'
import http from 'node:http'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { PASSWORD, session } from './fixture.mjs'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18818'
const out = process.env.OUT_DIR ?? '.'
const folder = process.env.FOLDER
const media = process.env.MEDIA
const step = (text) => console.log(`• [chrome] ${text}`)
const fail = (message) => {
  throw new Error(message)
}
const until = async (what, check, timeout = 30_000) => {
  for (const end = Date.now() + timeout; Date.now() < end; await new Promise((r) => setTimeout(r, 250))) if (check()) return
  fail(`${what}: the receiver got ${JSON.stringify(got)}`)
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
const hook = `http://127.0.0.1:${receiver.address().port}/public`

const key = (await (await fetch(`${base}/api/v1/health`)).json()).public_key
const server = (path) => `${base}/server/${encodeURIComponent(key)}${path}`
const admin = await session(base)

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const signIn = async (username) => {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)
  return page
}
const errors = []
const page = await signIn('alex')

step('the old Email page leads to Notifications, with the mail server and the channels')
await page.goto(server('/settings/email'))
await page.waitForURL(/\/settings\/notifications$/)
await shown(page)
const channels = page.getByRole('region', { name: 'Channels', exact: true })
await channels.getByText('No channel yet: the server posts nowhere.').waitFor()
await page.getByRole('region', { name: 'Mail server', exact: true }).waitFor()

step('add a Webhook channel; Test reaches it')
await channels.getByRole('button', { name: 'Add a channel' }).click()
const dialog = page.getByRole('dialog')
if (await dialog.getByRole('button', { name: 'This device' }).count()) fail('a server channel can be "this device"')
await dialog.getByRole('button', { name: 'Webhook' }).click()
await dialog.getByLabel('Name').fill('Public channel')
await dialog.getByLabel('URL', { exact: true }).fill(hook)
await dialog.getByRole('button', { name: 'Add', exact: true }).click()
const card = channels.getByRole('listitem').filter({ hasText: 'Public channel' })
await card.getByText('Webhook · 3 notifications').waitFor()
await card.getByRole('button', { name: 'Test' }).click()
await page.getByText('Sent to Public channel').waitFor()
await until('the test', () => got.some((m) => m.title === 'Test from Lithium'))
const listed = await admin.get('/server/channels')
if (JSON.stringify(listed).includes(hook)) fail('the webhook address came back')

step('its notifications and libraries are its own')
await card.getByRole('button', { name: 'Settings' }).click()
if ((await card.getByRole('button', { name: 'Settings' }).getAttribute('aria-expanded')) !== 'true') fail('Settings did not open')
for (const name of ['New in libraries', 'New episode', 'Request available']) {
  if (!(await card.getByRole('switch', { name: `${name} on Public channel` }).isChecked())) fail(`${name} starts off`)
}
const failed = card.getByRole('switch', { name: 'Download failed on Public channel' })
if (await failed.isChecked()) fail('an admin notification starts on')
await failed.click()
await card.getByText('Webhook · 4 notifications').waitFor()
await failed.click()
await card.getByText('Webhook · 3 notifications').waitFor()
await card.getByRole('switch', { name: 'Every library on Public channel' }).waitFor()
// What counts as new is its own too: new seasons off, kept by the server.
await card.getByRole('switch', { name: 'New seasons on Public channel' }).click()
await until('new seasons off', async () => (await admin.get('/server/channels')).channels[0]?.filters?.announce?.seasons === false)
await until('its switch off', async () => !(await card.getByRole('switch', { name: 'New seasons on Public channel' }).isChecked()))
if (await card.getByRole('switch', { name: 'Specials on Public channel' }).isChecked()) fail('specials start on')
await page.screenshot({ path: `${out}/server-channels-chrome.png`, fullPage: true })

step('a new library posts "… is ready" to it, in one line')
cpSync(join(media, 'Movies/Heat (1995)'), join(folder, 'Heat (1995)'), { recursive: true })
const library = await admin.post('/libraries', { name: 'Fresh', kind: 'movies', folders: [folder] })
await until('the scan', () => got.some((m) => m.key === 'library.new' && m.title === 'Fresh is ready' && m.body === '1 title'))

step('turned off, nothing more arrives')
const before = got.length
await card.getByRole('switch', { name: 'Post to Public channel' }).click()
await card.getByRole('button', { name: 'Test' }).and(page.locator(':disabled')).waitFor()
cpSync(join(media, 'Movies/Test Pattern (2019)'), join(folder, 'Test Pattern (2019)'), { recursive: true })
await admin.post(`/libraries/${library.id}/scan`)
for (let i = 0; i < 80 && (await admin.get(`/libraries/${library.id}/items`)).total < 2; i++) await new Promise((r) => setTimeout(r, 250))
if ((await admin.get(`/libraries/${library.id}/items`)).total < 2) fail('the second scan found nothing')
await new Promise((r) => setTimeout(r, 2000))
if (got.length !== before) fail(`a turned-off channel got ${JSON.stringify(got.slice(before))}`)

step('someone who isn’t an admin doesn’t see it')
const sam = await signIn('sam')
await sam.goto(server('/settings/notifications'))
await sam.waitForLoadState('networkidle')
if (await sam.getByText('Public channel').count()) fail('Sam sees the server’s channels')
const forbidden = await fetch(`${base}/api/v1/server/channels`, { headers: { authorization: `Bearer ${(await session(base, 'sam')).token}` } })
if (forbidden.status !== 403) fail(`Sam lists the server's channels: ${forbidden.status}`)

if (errors.length) fail(`page errors: ${errors.join('\n')}`)
await browser.close()
receiver.close()
step('done')
