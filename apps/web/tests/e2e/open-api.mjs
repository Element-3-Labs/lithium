// The API for a person's own scripts, as its docs page (apps/site/src/content/docs/api.md) says it works:
// - the OpenAPI document is served without a token, describes this server's version, and every reference in it resolves;
// - a token that only looks is made in Settings → Agents & API with the keyboard alone; the docs' own curl and WebSocket examples
//   run as written, and what endpoints answer is what the document describes, nothing more, nothing missing;
// - a playlist made in the app reaches the script live;
// - too little scope, an admin's endpoint, no token and a wrong one are refused as the docs' table says, and change nothing;
// - revoked in the app, the token stops at once, and its live connection closes within 30 seconds.
// The docs site itself (its pages, copying a command) is walked by apps/site/tests/e2e/api-docs.mjs.
// Usage: BASE_URL=http://localhost:18802 OUT_DIR=… node tests/e2e/open-api.mjs
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { repo, session } from './fixture.mjs'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• ${text}`)
const expect = (ok, message) => {
  if (!ok) throw new Error(message)
}
async function until(what, test, seconds = 10) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) if (await test()) return
  throw new Error(`${what} (waited ${seconds} s)`)
}

step('the OpenAPI document is served without a token, for this server’s version')
const served = await fetch(`${base}/api/v1/openapi.json`)
expect(served.ok && served.headers.get('content-type')?.includes('application/json'), `openapi.json: ${served.status} ${served.headers.get('content-type')}`)
const doc = await served.json()
const health = await (await fetch(`${base}/api/v1/health`)).json()
expect(doc.openapi.startsWith('3.1'), `OpenAPI ${doc.openapi}, the docs say 3.1`)
expect(doc.info.version === health.version, `the document is of ${doc.info.version}, the server ${health.version}`)
const resolve = (ref) => ref.slice(2).split('/').reduce((at, part) => at?.[part], doc)
JSON.stringify(doc, (name, value) => {
  if (name === '$ref') expect(resolve(value), `${value} leads nowhere`)
  return value
})
const operations = Object.entries(doc.paths).flatMap(([path, methods]) => Object.entries(methods).map(([method, o]) => ({ path, method, ...o })))
const ids = operations.map((o) => o.operationId)
expect(new Set(ids).size === ids.length, `operations share an id: ${ids.filter((id, i) => ids.indexOf(id) !== i)}`)
const unsaid = operations.filter((o) => !o['x-scope'] && !o['x-admin'] && !o.security?.some((s) => !Object.keys(s).length))
expect(!unsaid.length, `neither public nor a scope: ${unsaid.map((o) => `${o.method} ${o.path}`).join(', ')}`)

/** What in `value` the document's `schema` doesn't say: a field missing or unknown, another type. */
function differences(value, schema, at = '') {
  if (schema.$ref) return differences(value, resolve(schema.$ref), at)
  const choices = schema.oneOf ?? schema.anyOf
  if (choices) {
    const found = choices.map((s) => differences(value, s, at))
    return found.some((d) => !d.length) ? [] : found.reduce((a, b) => (b.length < a.length ? b : a))
  }
  if (schema.allOf) return []
  const type = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value
  const types = [schema.type ?? type].flat()
  if (!types.includes(type) && !(type === 'number' && types.includes('integer') && Number.isInteger(value))) return [`${at || 'the answer'} is ${type}, not ${types}`]
  if (schema.enum && !schema.enum.includes(value)) return [`${at} is ${value}, not one of ${schema.enum}`]
  if (type === 'array') return value.flatMap((v, i) => differences(v, schema.items ?? {}, `${at}[${i}]`))
  if (type !== 'object' || !schema.properties) return []
  return [
    ...(schema.required ?? []).filter((k) => !(k in value)).map((k) => `${at}.${k} is missing`),
    ...Object.entries(value).flatMap(([k, v]) => (schema.properties[k] ? differences(v, schema.properties[k], `${at}.${k}`) : schema.additionalProperties ? [] : [`${at}.${k} isn’t described`])),
  ]
}

// ---- The docs' examples, as written ----
const page_ = readFileSync(join(repo, 'apps/site/src/content/docs/api.md'), 'utf8')
const examples = [...page_.matchAll(/```(\w+)\n([\s\S]*?)```/g)].map(([, language, code]) => ({ language, code }))
const example = (language, part) => {
  const found = examples.find((e) => e.language === language && e.code.includes(part))
  expect(found, `the docs page has no ${language} example with “${part}”`)
  return found.code
}
const filled = (code, token) => code.replaceAll('{{server}}', base).replaceAll('{{ws}}', base.replace(/^http/, 'ws')).replaceAll('{{token}}', token)
const curl = (code, token) => JSON.parse(execFileSync('sh', ['-c', filled(code, token).replace('curl', 'curl -sS')]).toString())

const alex = await session(base)
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await (await browser.newContext({ viewport: { width: 1280, height: 860 } })).newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
let ws
try {
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)

  step('a token that only looks is made in Settings → Agents & API with the keyboard alone')
  await page.goto(`${base}/settings/agents`)
  await shown(page)
  await page.getByLabel('What it’s for').focus()
  await page.keyboard.type('My script')
  await page.keyboard.press('Tab')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Enter')
  await page.getByRole('radio', { name: /^Look only/ }).and(page.locator(':checked')).waitFor()
  const make = page.getByRole('button', { name: 'Make a token' })
  for (let i = 0; i < 4 && !(await make.evaluate((e) => e === document.activeElement)); i++) await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  const token = await page.getByRole('textbox', { name: 'Token', exact: true }).inputValue()
  expect(token.startsWith('lit_'), 'no token shown')

  step('the docs’ curl examples run as written, with the token filled in')
  const libraries = curl(example('sh', '/api/v1/libraries\n'), token)
  expect(libraries.map((l) => l.name).join() === (await alex.get('/libraries')).map((l) => l.name).join(), `libraries: ${JSON.stringify(libraries)}`)
  const paged = curl(example('sh', 'limit=50&offset=100'), token)
  expect(Array.isArray(paged.items) && paged.total > 0, `the page of items: ${JSON.stringify(paged).slice(0, 200)}`)
  const signedIn = curl(example('sh', '/auth/login').replace('"…"', '"a long password"'), token)
  expect(signedIn.token?.startsWith('lit_') && signedIn.user.username === 'alex', 'signing in as the docs say gave no token')

  const ask = (path, { method = 'GET', bearer = token, body } = {}) =>
    fetch(`${base}/api/v1${path}`, { method, headers: { ...(bearer && { authorization: `Bearer ${bearer}` }), ...(body && { 'content-type': 'application/json' }) }, body: body && JSON.stringify(body) })

  step('what the endpoints answer is what the document describes')
  const heat = (await alex.get('/search?q=Heat')).find((i) => i.kind === 'movie')
  const music = libraries.find((l) => l.kind === 'music')
  const asked = { '/health': {}, '/me': {}, '/libraries': {}, '/playlists': {}, '/home': {}, '/search': { q: 'Daft' }, '/requests': {}, [`/items/${heat.id}`]: {}, [`/libraries/${music.id}/items`]: { limit: 5 } }
  for (const [path, query] of Object.entries(asked)) {
    const template = `/api/v1${path.replace(/\/\d+/, '/{id}')}`
    const answer = await ask(`${path}?${new URLSearchParams(query)}`)
    expect(answer.status === 200, `GET ${path}: ${answer.status}`)
    const schema = doc.paths[template]?.get?.responses['200']?.content['application/json'].schema
    expect(schema, `GET ${template} isn’t described`)
    const wrong = differences(await answer.json(), schema)
    expect(!wrong.length, `GET ${path} isn’t as described: ${wrong.slice(0, 5).join('; ')}`)
  }

  step('live: the docs’ WebSocket example says hello, then hears a playlist made in the app')
  const events = []
  // The example's own lines, listening to every event.
  const open = new Function('WebSocket', 'token', `${filled(example('js', 'new WebSocket'), token).split('ws.onmessage')[0]}; return ws`)
  ws = open(WebSocket, token)
  let closed
  ws.addEventListener('close', (e) => (closed = e.code))
  ws.addEventListener('message', (m) => events.push(JSON.parse(m.data)))
  await until('no hello on the live connection', () => events.length)
  expect(events[0].type === 'hello' && events[0].data.version === health.version && events[0].data.server_id === health.server_id, `the first message: ${JSON.stringify(events[0])}`)
  expect(ws.protocol === 'lithium', `the server picked the protocol “${ws.protocol.split('.')[0]}”`)
  await page.goto(`${base}/playlists`)
  await shown(page)
  await page.getByRole('main').getByRole('button', { name: /^New playlist/ }).first().click()
  await page.getByRole('textbox', { name: 'Playlist name' }).fill('From the app')
  await page.keyboard.press('Enter')
  await until(`no playlist.changed reached the script, only ${events.map((e) => e.type)}`, () => events.some((e) => e.type === 'playlist.changed'))
  expect((await (await ask('/playlists')).json()).some((p) => p.name === 'From the app'), 'the playlist isn’t in what the script reads')
  expect(page_.includes('`playlist.changed`'), 'the docs don’t list playlist.changed')

  step('refused as the docs’ table says, and nothing changed')
  const refused = async (what, status, path, options) => {
    const answer = await ask(path, options)
    const problem = await answer.json()
    expect(answer.status === status && problem.status === status && answer.headers.get('content-type')?.startsWith('application/problem+json') && problem.title, `${what}: ${answer.status} ${JSON.stringify(problem)}, not ${status}`)
    return problem.detail ?? ''
  }
  const why = await refused('a Read token making a playlist', 403, '/playlists', { method: 'POST', body: { name: 'From the script' } })
  expect(/read scope/.test(why), `the refusal doesn’t name the scope: ${why}`)
  await refused('a Read token deleting a title', 403, `/items/${heat.id}`, { method: 'DELETE' })
  await refused('no token', 401, '/libraries', { bearer: '' })
  await refused('a wrong token', 401, '/libraries', { bearer: 'lit_wrong' })
  await refused('a title that isn’t there', 404, '/items/999999')
  const sam = await session(base, 'sam')
  const samsOwn = await sam.post('/me/tokens', { name: 'Sam’s script', scope: 'full', expires_days: 1 })
  await refused('someone who isn’t an admin, with every right they have, reading the users', 403, '/users', { bearer: samsOwn.secret })
  expect(!(await alex.get('/playlists')).some((p) => p.name === 'From the script'), 'the refused playlist was made')
  expect((await alex.get(`/items/${heat.id}`)).title === 'Heat', 'the refused deletion went through')

  step('revoked in the app: the next call is refused, and the live connection closes')
  await page.goto(`${base}/settings/agents`)
  await shown(page)
  const mine = page.getByRole('listitem').filter({ hasText: 'My script' })
  await mine.getByText(/last used/).waitFor()
  await page.screenshot({ path: `${out}/open-api-tokens.png` })
  await mine.getByRole('button', { name: 'Revoke' }).click()
  await mine.waitFor({ state: 'detached' })
  await refused('a revoked token', 401, '/libraries')
  await until('the revoked token still hears the server', () => closed, 40)
  expect(closed === 1008, `closed with ${closed}, the docs say 1008`)

  expect(!errors.length, `page errors: ${errors.join('\n')}`)
  console.log('✓ open-api')
} catch (e) {
  await page.screenshot({ path: `${out}/failed.png` }).catch(() => {})
  throw e
} finally {
  ws?.close()
  await browser.close()
}
