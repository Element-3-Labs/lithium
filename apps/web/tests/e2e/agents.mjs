// Agents: a token made in Settings → Agents & API drives the open app through the MCP endpoint
// (list_apps, app_navigate, app_command), the app shows that an agent is at work, and "Stop" turns
// agent control off for this device (the app stays listed, closed to agents). It adds songs to the queue of what
// the person plays, in words and by reference, without stopping the song; one that doesn't exist is said. The Everyday use
// level says Home Assistant needs it, and such a token's event connection follows the app live.
// Usage: LITHIUM_URL=http://localhost:18817 BROWSER=chrome|webkit OUT_DIR=… node tests/e2e/agents.mjs
// A fresh server: the script sets up an `alex` / "a long password" owner if there's none.
import { chromium, webkit } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.LITHIUM_URL ?? 'http://localhost:18817'
const name = process.env.BROWSER ?? 'chrome'
const out = process.env.OUT_DIR ?? '.'
const step = (text) => console.log(`• [${name}] ${text}`)
const fail = (message) => {
  throw new Error(message)
}

await fetch(`${base}/api/v1/setup`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ username: 'alex', display_name: 'Alex', password: 'a long password' }),
})

const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, permissions: name === 'chrome' ? ['clipboard-read', 'clipboard-write'] : [] })
const page = await context.newPage()
const errors = []
// WebKit reports requests cut short by leaving a page as errors.
const noise = /access control checks|Load failed/
page.on('pageerror', (e) => noise.test(e.message) || errors.push(e.message))
await page.goto(`${base}/login`)
await page.getByLabel('Username').fill('alex')
await page.getByLabel('Password').fill('a long password')
await page.getByRole('button', { name: 'Sign in' }).click()
await page.waitForURL(`${base}/`)
await shown(page)

step('make a token in Settings → Agents & API')
await page.goto(`${base}/settings/agents`)
await page.getByLabel('What it’s for').fill('E2E agent')
await page.getByRole('radio', { name: /Everyday use/ }).check()
await page.getByText('The one Home Assistant needs.').waitFor()
// A token that never stops is offered.
await page.getByRole('combobox', { name: 'Stops working after' }).click()
await page.getByRole('option', { name: 'Never', exact: true }).click()
await page.getByRole('button', { name: 'Make a token' }).click()
const token = await page.getByRole('textbox', { name: 'Token', exact: true }).inputValue()
if (!token.startsWith('lit_')) fail(`no token shown: ${token}`)
await page.getByText(/claude mcp add --transport http lithium .* --header/).waitFor()
await page.getByRole('listitem').filter({ hasText: 'E2E agent' }).filter({ hasText: 'never stops' }).waitFor()
await page.screenshot({ path: `${out}/agents-settings-${name}.png`, fullPage: true })

let id = 0
async function tool(toolName, args = {}) {
  const response = await fetch(`${base}/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method: 'tools/call', params: { name: toolName, arguments: args } }),
  })
  const { result } = await response.json()
  if (result.isError) fail(`${toolName}: ${result.content[0].text}`)
  return JSON.parse(result.content[0].text)
}

step('the agent finds the open app')
let apps = []
for (let i = 0; i < 50 && apps.length === 0; i++) {
  apps = await tool('list_apps')
  if (!apps.length) await page.waitForTimeout(100)
}
if (apps.length !== 1 || apps[0].report.page !== '/settings/agents') fail(`apps: ${JSON.stringify(apps)}`)
const app = apps[0].id

step('it opens a page in the app')
const opened = await tool('app_navigate', { app_id: app, path: '/search?q=sintel' })
if (!opened.ok || !opened.report.page.startsWith('/search')) fail(`navigate: ${JSON.stringify(opened)}`)
await page.waitForURL(`${base}/search?q=sintel`)
await shown(page)

step('the token’s event connection hears the app’s reports, as Home Assistant does')
const events = new WebSocket(`${base.replace(/^http/, 'ws')}/api/v1/events`, ['lithium', `bearer.${token}`])
const reports = []
events.addEventListener('message', (message) => {
  const event = JSON.parse(message.data)
  if (event.type === 'app.report' && event.data.id === app) reports.push(event.data.report)
})
await new Promise((resolve, reject) => {
  events.addEventListener('message', resolve, { once: true })
  events.addEventListener('error', () => reject(new Error('the event connection failed')), { once: true })
})
await tool('app_navigate', { app_id: app, path: '/search?q=followed' })
for (let i = 0; i < 50 && !reports.some((r) => r?.page.startsWith('/search?q=followed')); i++) await page.waitForTimeout(100)
if (!reports.some((r) => r?.page.startsWith('/search?q=followed'))) fail(`no app.report reached the token: ${JSON.stringify(reports)}`)
events.close()

step('the palette’s Go to and actions are its actions too, without sign out')
const listed = (await tool('list_apps')).find((a) => a.id === app).report.actions.map((a) => a.id)
if (!listed.includes('go:/settings') || !listed.some((a) => a.startsWith('do:'))) fail(`actions: ${listed.join(', ')}`)
if (listed.includes('do:sign-out')) fail('sign out is offered to agents')
const went = await tool('app_action', { app_id: app, action_id: 'go:/settings' })
if (!went.ok) fail(`go to: ${JSON.stringify(went)}`)
await page.waitForURL(`${base}/settings`)
await shown(page)

step('it gives a command in words, and the app says an agent is at work')
const paused = await tool('app_command', { app_id: app, text: 'pause' })
if (!paused.ok || !paused.message) fail(`say: ${JSON.stringify(paused)}`)
const chip = page.getByRole('status').filter({ hasText: 'An agent is using this app' })
await chip.waitFor()
if (!(await chip.textContent()).includes('E2E agent')) fail('the chip doesn’t name the token')
await page.screenshot({ path: `${out}/agents-chip-${name}.png` })

step('while an album plays, the agent adds songs to the queue, in words and by reference, and the music goes on')
const key = (await (await fetch(`${base}/api/v1/health`)).json()).public_key
const find = async (title, kind) => {
  const found = (await tool('api_call', { method: 'GET', path: '/search/everything', query: { q: title } })).items.find(({ item }) => item.title === title && item.kind === kind)
  return found ? `s-${key}-${found.item.id}` : fail(`no ${kind} ${title} in the library`)
}
await tool('app_navigate', { app_id: app, path: `/title/${await find('Discovery', 'album')}` })
await page.getByRole('heading', { level: 1, name: 'Discovery' }).waitFor()
await page.getByRole('main').getByRole('button', { name: /^Play\b/ }).first().click()
const bar = page.getByRole('region', { name: /^Now playing/ })
await page.getByRole('region', { name: 'Now playing: One More Time' }).waitFor()
const said = await tool('app_command', { app_id: app, text: 'queue Bliss' })
if (!said.ok || !said.message.includes('Bliss')) fail(`queue in words: ${JSON.stringify(said)}`)
const queueSongs = async (action, ...refs) => tool('api_call', { method: 'POST', path: `/apps/${app}/command`, body: { type: 'queue', action, refs } })
const added = await queueSongs('next', await find('New Born', 'track'))
if (!added.ok || !added.message.includes('New Born')) fail(`queue by reference: ${JSON.stringify(added)}`)

step('a song it doesn’t have, or a film, is refused, and the queue stays as it was')
const unknown = await tool('app_command', { app_id: app, text: 'queue Zzyzx Unheard' })
if (unknown.ok || !/zzyzx unheard/i.test(unknown.message)) fail(`an unknown song: ${unknown.ok} ${unknown.message}`)
await page.keyboard.press('Escape')
await page.getByRole('dialog').waitFor({ state: 'detached' })
const notMusic = await queueSongs('append', await find('Heat', 'movie'))
if (notMusic.ok || !notMusic.message) fail(`a film in the music queue: ${JSON.stringify(notMusic)}`)
await bar.getByRole('button', { name: /^Queue/ }).focus()
await page.keyboard.press('Enter')
const panel = page.getByRole('dialog', { name: 'Queue' })
await panel.waitFor()
const titles = await panel.locator('[data-act="play"]').evaluateAll((rows) => rows.map((r) => r.getAttribute('aria-label').replace(/^(Playing|Play from here): ([^,]+).*/, '$2')))
// Both are the person's additions: before the rest of the album, the one put next first.
if (titles.join() !== 'One More Time,New Born,Bliss,Aerodynamic,Digital Love,Harder') fail(`the queue: ${titles.join(', ')}`)
if (!(await page.evaluate(() => [...document.querySelectorAll('audio')].some((a) => !a.paused)))) fail('the music stopped')
await page.screenshot({ path: `${out}/agents-queue-${name}.png` })
await page.keyboard.press('Escape')
await panel.waitFor({ state: 'detached' })

// The app stays listed (its person's other apps see it), marked as closed to agents, and refuses them.
step('"Stop" turns agent control off: the app says so, and refuses agents')
await chip.getByRole('button', { name: 'Stop' }).click()
let listedApp
for (let i = 0; i < 50 && listedApp?.report.agents !== false; i++) {
  listedApp = (await tool('list_apps')).find((a) => a.id === app)
  if (listedApp?.report.agents !== false) await page.waitForTimeout(100)
}
if (listedApp?.report.agents !== false) fail(`the app still lets agents in after Stop: ${JSON.stringify(listedApp?.report.agents)}`)
const refused = await tool('app_navigate', { app_id: app, path: '/search?q=refused' })
if (refused.ok) fail(`an agent still drives the app after Stop: ${JSON.stringify(refused)}`)
if (page.url().includes('refused')) fail('the app followed an agent after Stop')
await page.goto(`${base}/settings/devices`)
await page.getByRole('button', { name: /^Agents/ }).click()
if (await page.getByRole('switch', { name: 'Let agents control this app' }).isChecked()) fail('the switch is still on')

if (errors.length) fail(`page errors: ${errors.join('\n')}`)
await browser.close()
step('done')
