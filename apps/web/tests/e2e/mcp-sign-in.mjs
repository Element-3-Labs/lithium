// Connect an agent with sign-in: an agent given only the server's address finds how to sign in
// (401 + metadata), registers, and opens the browser on /oauth/authorize. Signed out, the person
// signs in, then on "Connect … to Lithium" picks a profile, Everyday use and 30 days: the agent
// gets its code at its local redirect, exchanges it for a token that works on /mcp as the profile.
// Agents & API shows the setups and the connection (for the profile), and Revoke ends it. Cancel
// tells the agent access_denied.
// Usage: LITHIUM_URL=http://localhost:18817 BROWSER=chrome OUT_DIR=… node tests/e2e/mcp-sign-in.mjs
import { createHash, randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.LITHIUM_URL ?? 'http://localhost:18817'
const out = process.env.OUT_DIR ?? '.'
const step = (text) => console.log(`• [chrome] ${text}`)
const fail = (message) => {
  throw new Error(message)
}
const PROFILE = '5a5a5a5a-0000-4000-8000-0000000000e2'

await fetch(`${base}/api/v1/setup`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ username: 'alex', display_name: 'Alex', password: 'a long password' }),
})
const login = await (
  await fetch(`${base}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'alex', password: 'a long password' }),
  })
).json()
const put = await fetch(`${base}/api/v1/me/profiles/${PROFILE}`, {
  method: 'PUT',
  headers: { 'content-type': 'application/json', authorization: `Bearer ${login.token}` },
  body: JSON.stringify({ display_name: 'Robin', library_ids: [] }),
})
if (!put.ok) fail(`profile: ${put.status} ${await put.text()}`)

// The agent's side: a redirect catcher on this machine, as Claude Code and Codex run one.
const arrivals = []
const catcher = createServer((request, response) => {
  const url = new URL(request.url, 'http://127.0.0.1')
  // The browser also asks for /favicon.ico.
  if (url.pathname === '/callback') arrivals.push(url)
  response.end('You can close this window.')
})
await new Promise((resolve) => catcher.listen(0, '127.0.0.1', resolve))
const redirect = `http://127.0.0.1:${catcher.address().port}/callback`
const arrived = async () => {
  for (let i = 0; i < 100 && !arrivals.length; i++) await new Promise((r) => setTimeout(r, 100))
  return arrivals.shift() ?? fail('the browser never came back to the agent')
}

step('without a token, /mcp says where to sign in')
const unsigned = await fetch(`${base}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"jsonrpc":"2.0","id":1,"method":"ping"}' })
const header = unsigned.headers.get('www-authenticate') ?? ''
if (unsigned.status !== 401 || !header.includes('resource_metadata=')) fail(`no sign-in challenge: ${unsigned.status} ${header}`)
const resource = await (await fetch(header.match(/resource_metadata="([^"]+)"/)[1])).json()
const server = await (await fetch(`${resource.authorization_servers[0]}/.well-known/oauth-authorization-server`)).json()

step('the agent registers')
const registered = await (
  await fetch(server.registration_endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ client_name: 'E2E agent', redirect_uris: [redirect], token_endpoint_auth_method: 'none' }),
  })
).json()
const client = registered.client_id ?? fail(`registration: ${JSON.stringify(registered)}`)
const verifier = randomBytes(32).toString('base64url')
const challenge = createHash('sha256').update(verifier).digest('base64url')
const authorizeUrl = (state) =>
  `${server.authorization_endpoint}?${new URLSearchParams({ response_type: 'code', client_id: client, redirect_uri: redirect, code_challenge: challenge, code_challenge_method: 'S256', state, resource: resource.resource })}`

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] })
const page = await context.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))

step('the browser opens; signed out, the person signs in first')
await page.goto(authorizeUrl('first'))
await page.waitForURL(/\/login\?/)
await page.getByLabel('Username').fill('alex')
await page.getByLabel('Password').fill('a long password')
await page.getByRole('button', { name: 'Sign in' }).click()
await page.waitForURL(/\/connect-agent\?request=/)
await page.getByRole('heading', { name: 'Connect E2E agent to Lithium' }).waitFor()

step('they pick the profile, Everyday use and 30 days, then Connect')
// An admin acting as themselves may let it run the server; a profile may not.
await page.getByRole('radio', { name: /Run the server/ }).waitFor()
await page.getByRole('radio', { name: 'Robin' }).check()
if (await page.getByRole('radio', { name: /Run the server/ }).count()) fail('a profile is offered Run the server')
await page.getByRole('radio', { name: /Everyday use/ }).check()
await page.getByRole('combobox', { name: 'Stops working after' }).click()
await page.getByRole('option', { name: '30 days', exact: true }).click()
await page.screenshot({ path: `${out}/mcp-sign-in-connect.png`, fullPage: true })
await page.getByRole('button', { name: 'Connect', exact: true }).click()
const back = await arrived()
if (back.searchParams.get('state') !== 'first' || !back.searchParams.get('code')) fail(`redirect: ${back}`)

step('the agent exchanges the code, and its token works on /mcp as the profile')
const exchange = () =>
  fetch(server.token_endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code: back.searchParams.get('code'), redirect_uri: redirect, client_id: client, code_verifier: verifier }),
  })
const issued = await (await exchange()).json()
if (issued.token_type !== 'Bearer' || issued.expires_in !== 30 * 86400) fail(`token: ${JSON.stringify(issued)}`)
if ((await exchange()).status !== 400) fail('a code worked twice')
const mcp = (body) => fetch(`${base}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${issued.access_token}` }, body: JSON.stringify(body) })
const tools = await (await mcp({ jsonrpc: '2.0', id: 2, method: 'tools/list' })).json()
if (!tools.result?.tools?.length) fail(`tools/list: ${JSON.stringify(tools)}`)
const me = await (await fetch(`${base}/api/v1/me`, { headers: { authorization: `Bearer ${issued.access_token}` } })).json()
if (me.display_name !== 'Robin') fail(`acts as ${me.display_name}`)

step('Agents & API shows the setups and the connection, for the profile')
await page.goto(`${base}/settings/agents`)
await shown(page)
await page.getByText(`claude mcp add --transport http lithium ${base}/mcp`, { exact: true }).waitFor()
await page.getByRole('combobox', { name: 'Your agent' }).click()
await page.getByRole('option', { name: 'Codex', exact: true }).click()
await page.getByText(`codex mcp login lithium`).waitFor()
await page.getByRole('combobox', { name: 'Your agent' }).click()
await page.getByRole('option', { name: 'Claude Desktop & claude.ai', exact: true }).click()
// The test server is plain http: Claude's own servers couldn't reach it.
await page.getByText('This address isn’t one').waitFor()
const row = page.getByRole('listitem').filter({ hasText: 'E2E agent' })
await row.filter({ hasText: 'As Robin' }).filter({ hasText: 'Everyday use' }).waitFor()
await page.screenshot({ path: `${out}/mcp-sign-in-agents.png`, fullPage: true })

step('Revoke ends it: the agent is asked to sign in again')
await row.getByRole('button', { name: 'Revoke' }).click()
await row.waitFor({ state: 'detached' })
const revoked = await mcp({ jsonrpc: '2.0', id: 3, method: 'ping' })
if (revoked.status !== 401 || !revoked.headers.get('www-authenticate')) fail(`after revoke: ${revoked.status}`)

step('Cancel tells the agent the person said no')
await page.goto(authorizeUrl('second'))
await page.getByRole('heading', { name: 'Connect E2E agent to Lithium' }).waitFor()
await page.getByRole('button', { name: 'Cancel' }).click()
const refused = await arrived()
if (refused.searchParams.get('error') !== 'access_denied' || refused.searchParams.get('state') !== 'second') fail(`cancel: ${refused}`)

if (errors.length) fail(`page errors: ${errors.join(' | ')}`)
await browser.close()
catcher.close()
console.log('mcp-sign-in: ok')
