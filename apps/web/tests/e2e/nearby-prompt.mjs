// The nearby prompt in the desktop app, with Tauri's bridge stubbed: an incoming request is shown,
// and "Send my servers" answers it with a fresh device sign-in on each server.
// Usage: SERVER=http://localhost:18802 USER_NAME=… USER_PASSWORD=… node tests/e2e/nearby-prompt.mjs
import { chromium } from 'playwright-core'

const server = process.env.SERVER ?? 'http://localhost:18802'
const login = await (await fetch(`${server}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: process.env.USER_NAME, password: process.env.USER_PASSWORD }) })).json()
const health = await (await fetch(`${server}/api/v1/health`)).json()

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const context = await browser.newContext()
await context.addInitScript(([entry]) => {
  localStorage.setItem('lithium-servers', JSON.stringify([entry]))
  const callbacks = {}
  let next = 1
  window.__answers = []
  window.__fire = {}
  // What the native side answers: `true` while the request still waits.
  window.__delivered = true
  window.__TAURI_INTERNALS__ = {
    // What Tauri gives every window (getCurrentWindow reads it).
    metadata: { currentWindow: { label: 'main' }, currentWebview: { windowLabel: 'main', label: 'main' } },
    transformCallback: (callback) => {
      const id = next++
      callbacks[id] = callback
      return id
    },
    invoke: async (command, args) => {
      if (command === 'nearby_state') return { device: 'Test Mac', apps: [], servers: [] }
      if (command === 'nearby_set_offer') return null
      if (command === 'nearby_answer') {
        window.__answers.push(args)
        return window.__delivered
      }
      if (command === 'plugin:event|listen') {
        window.__fire[args.event] = (payload) => callbacks[args.handler]({ event: args.event, id: 1, payload })
        return 1
      }
      return null
    },
  }
}, [{ key: health.public_key, url: server, name: health.server_name, token: login.token, user: null }])
const page = await context.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
// Outside services (ListenBrainz, TMDB…) may refuse or fail on CI: only the app's own errors count.
page.on('console', (m) => m.type() === 'error' && !/Access to fetch at 'https:\/\/|net::ERR_|Failed to load resource/.test(m.text()) && errors.push(m.text()))
await page.goto(`${process.env.APP_URL ?? 'http://localhost:4173'}/`)
const step = (name) => console.log(`• ${name}`)
await page.waitForFunction(() => window.__fire['nearby-request'] && window.__fire['nearby-expired'], null, { timeout: 15_000 })

step('a request shows, and "Send my servers" sends a fresh sign-in')
await page.evaluate(() => window.__fire['nearby-request']({ id: 7, device: 'Living room TV', code: '4821' }))
await page.getByRole('dialog', { name: 'Living room TV wants your servers' }).waitFor()
await page.getByRole('button', { name: 'Send my servers' }).click()
await page.waitForFunction(() => window.__answers.length === 1, null, { timeout: 15_000 })
const sent = (await page.evaluate(() => window.__answers))[0]
if (sent.id !== 7 || !sent.bundle?.servers?.[0]?.token) throw new Error('no bundle sent')
await page.getByRole('dialog').waitFor({ state: 'hidden' })

step('an expired request closes its prompt by itself')
await page.evaluate(() => window.__fire['nearby-request']({ id: 8, device: 'Kitchen TV', code: '1111' }))
await page.getByRole('dialog', { name: 'Kitchen TV wants your servers' }).waitFor()
await page.evaluate(() => window.__fire['nearby-expired'](8))
await page.getByRole('dialog').waitFor({ state: 'hidden', timeout: 5000 })

step('a late answer revokes the sign-in it made')
await page.evaluate(() => {
  window.__delivered = false
  window.__fire['nearby-request']({ id: 9, device: 'Bedroom TV', code: '2222' })
})
await page.getByRole('dialog', { name: 'Bedroom TV wants your servers' }).waitFor()
await page.getByRole('button', { name: 'Send my servers' }).click()
await page.getByText('Bedroom TV’s request expired').waitFor()
const late = (await page.evaluate(() => window.__answers))[1]
const token = late.bundle.servers[0].token
const status = (await fetch(`${server}/api/v1/me`, { headers: { authorization: `Bearer ${token}` } })).status
if (status !== 401) throw new Error(`late sign-in still works (${status})`)

if (errors.length) throw new Error(errors.join('\n'))
console.log('✓ nearby prompt works')
await browser.close()
