// The Lithium Server app's window (its real build) on a real server, with a stand-in for the app itself
// only: its commands answer here, and its requests go to the server with the launch secret. The Jobs tab
// shows what runs, pauses and resumes it, and turns a job off and on; a stopped server offers Start.
// Usage: BASE_URL=http://localhost:18802 MANAGER_SECRET=… OUT_DIR=… node tests/e2e/server-app-jobs.mjs
import { mkdirSync, readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, webkit } from 'playwright-core'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const secret = process.env.MANAGER_SECRET
const out = process.env.OUT_DIR ?? '.impeccable/review'
const browsers = (process.env.BROWSERS ?? 'chrome,webkit').split(',')
const dist = fileURLToPath(new URL('../../dist-server-app', import.meta.url))
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' }
mkdirSync(out, { recursive: true })

const login = await fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'alex', password: 'a long password' }) })
const { token } = await login.json()
const admin = (path, init = {}) => fetch(`${base}/api/v1${path}`, { ...init, headers: { authorization: `Bearer ${token}` } })

async function open(browser, phase, errors, update = null) {
  // The app's window size (tauri.conf.json).
  const page = await browser.newPage({ viewport: { width: 560, height: 680 } })
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('http://window.test/**', (route) => {
    const file = join(dist, new URL(route.request().url()).pathname)
    try {
      return route.fulfill({ body: readFileSync(file), contentType: TYPES[extname(file)] ?? 'application/octet-stream' })
    } catch {
      return route.fulfill({ status: 404 })
    }
  })
  await page.exposeFunction('toServer', async ({ method, path, body }) => {
    const response = await fetch(`${base}/api/v1${path}`, {
      method,
      headers: { authorization: `Bearer ${secret}`, ...(body && { 'content-type': 'application/json' }) },
      body: body ? JSON.stringify(body) : undefined,
    })
    const data = await response.json().catch(() => null)
    return response.ok ? { data } : { failure: { status: response.status, message: data?.detail ?? `${response.status}` } }
  })
  await page.addInitScript(([phase, update]) => {
    const commands = {
      update_ready: () => update,
      // Never answers, as the app restarts once it's done.
      install_update: () => new Promise(() => {}),
      state: () => ({ phase, port: 8730, version: '0.8.0', needsSetup: false, addresses: [], error: null, suggestedPort: null, restartIn: null }),
      settings_get: () => ({ setUp: true, settings: {}, dataDir: '', defaultDataDir: '' }),
      server_api: async (args) => {
        const { data, failure } = await window.toServer(args)
        if (failure) throw failure
        return data
      },
    }
    window.__TAURI_INTERNALS__ = { invoke: async (command, args) => commands[command]?.(args) ?? null, transformCallback: () => 0 }
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} }
  }, [phase, update])
  await page.goto('http://window.test/server-app.html')
  await page.getByRole('tab', { name: 'Jobs' }).click()
  return page
}

async function run(name) {
  const step = (text) => console.log(`• [${name}] ${text}`)
  const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
  const errors = []

  step('a running job shows, and takes Pause and Resume')
  const library = (await (await admin('/libraries')).json()).find((l) => l.kind === 'shows')
  const refresh = await admin(`/libraries/${library.id}/metadata/refresh?mode=replace`, { method: 'POST' })
  if (!refresh.ok) throw new Error(`refresh: ${refresh.status}`)
  for (let i = 0; ; i++) {
    if ((await admin('/activity/matching/pause', { method: 'POST' })).ok) break
    if (i > 100) throw new Error('matching never showed as a job')
    await new Promise((r) => setTimeout(r, 50))
  }
  const page = await open(browser, 'running', errors)
  const job = page.getByRole('article', { name: 'Matching titles' })
  await job.getByText(/^Paused · /).waitFor()
  await page.screenshot({ path: `${out}/server-app-jobs-${name}.png` })
  const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  if (over > 0) throw new Error(`the window is ${over} px too narrow for the tab`)
  await job.getByRole('button', { name: 'Resume' }).click()
  await job.getByText(/^Paused/).waitFor({ state: 'detached', timeout: 30_000 })
  await page.getByRole('region', { name: 'Last 24 hours' }).getByText('Matching titles').first().waitFor({ timeout: 60_000 })

  step('a job turned off here is off on the server, and still off when the window opens again')
  await page.getByRole('switch', { name: 'Sonic analysis' }).click()
  await page.getByRole('switch', { name: 'Sonic analysis', checked: false }).waitFor()
  await page.screenshot({ path: `${out}/server-app-jobs-${name}-off.png`, fullPage: true })
  const on = async () => (await (await admin('/settings/jobs')).json()).find((j) => j.id === 'sonic').enabled
  if (await on()) throw new Error('the server still has it on')
  await page.close()
  const again = await open(browser, 'running', errors)
  const sonic = again.getByRole('switch', { name: 'Sonic analysis', checked: false })
  await sonic.waitFor()
  await sonic.click()
  await again.getByRole('switch', { name: 'Sonic analysis', checked: true }).waitFor()
  if (!(await on())) throw new Error('the server still has it off')

  step('a stopped server: the tab says to start it')
  const stopped = await open(browser, 'stopped', errors)
  await stopped.getByRole('tabpanel', { name: 'Jobs' }).getByRole('button', { name: 'Start' }).waitFor()

  step('Install and restart spins from the click until the app restarts')
  const updating = await open(browser, 'running', errors, '9.9.9')
  const install = updating.getByRole('button', { name: 'Install and restart' })
  await install.click()
  await updating.getByRole('button', { name: 'Install and restart', disabled: true }).locator('svg[class*="animate-spin"]').waitFor()

  if (errors.length) throw new Error(`page errors:\n${errors.join('\n')}`)
  await browser.close()
}

for (const name of browsers) await run(name)
console.log('✓ server app jobs test passed')
