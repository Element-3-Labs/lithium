// Signing in a device with a code, and what's found on the home network.
// The 6-digit code: Sam's browser shows one, a TV types it with its remote (a wrong address and a wrong code
// first) and is signed in as Sam, once: one new session on Sam's account, none on Alex's, and the same code
// then opens nothing. Nearby: a new computer finds the server (Add, then its sign-in) and Alex's app, whose
// servers it asks for: both show the same 4 digits; declined, nothing is made; accepted, it's signed in as
// Alex. Last, guessing codes is stopped, the right code included.
// The desktop apps have Tauri's bridge stubbed: mDNS itself is tested in crates/lithium-server/tests/it/
// discovery.rs (the server's announcement), the app's listener, which this script stands in for, in
// apps/desktop/src-tauri/src/nearby.rs. A code past its 10 minutes: crates/lithium-server/src/api/links.rs.
// Usage: SERVER=localhost:18802 APP_URL=… OUT_DIR=… node tests/e2e/sign-in-code.mjs
// The golden fixture (owner `alex`, user `sam`), and APP_URL serving the web build on its own.
import { createServer } from 'node:http'
import { chromium } from 'playwright-core'
import { PASSWORD, freePort, session } from './fixture.mjs'
import { shown } from './lib/pages.mjs'

const host = process.env.SERVER ?? 'localhost:18802'
const server = `http://${host}`
const app = process.env.APP_URL ?? 'http://localhost:4173'
const out = process.env.OUT_DIR ?? '.'
const step = (text) => console.log(`• ${text}`)
const fail = (message) => {
  throw new Error(message)
}

const health = await (await fetch(`${server}/api/v1/health`)).json()
const api = { alex: await session(server), sam: await session(server, 'sam') }
const devices = async (who) => (await api[who].get('/me/devices')).map((d) => d.name)
/** What `act` adds to each account's devices. */
const added = async (act) => {
  const before = { alex: await devices('alex'), sam: await devices('sam') }
  await act()
  const now = { alex: await devices('alex'), sam: await devices('sam') }
  return Object.fromEntries(Object.keys(now).map((who) => [who, now[who].length - before[who].length]))
}
const same = (got, want, what) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) fail(`${what}: ${JSON.stringify(got)}, not ${JSON.stringify(want)}`)
}

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const errors = []
const pages = []
/** A page of its own device, `init` run before the app. */
async function device(name, init, arg) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  if (init) await context.addInitScript(init, arg)
  const page = await context.newPage()
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`))
  pages.push([name, page])
  return page
}
/** The sign-in a device keeps for the server, and whose it is. */
const signedInAs = async (page) => {
  const list = await page.evaluate(() => JSON.parse(localStorage.getItem('lithium-servers') ?? '[]'))
  same(list.length, 1, 'servers on the device')
  return (await (await fetch(`${server}/api/v1/me`, { headers: { authorization: `Bearer ${list[0].token}` } })).json()).username
}
const tvShell = () => (window.lithiumShell = { platform: 'tizen', tv: true })

/** Tauri's bridge: `nearby` is what the app finds around it, `entry` the server it's signed in to. */
const tauri = ({ name, nearby, entry }) => {
  if (entry && !localStorage.getItem('lithium-servers')) localStorage.setItem('lithium-servers', JSON.stringify([entry]))
  const callbacks = {}
  let next = 1
  window.__handlers = {}
  window.__nearby = nearby
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} }
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: 'main' }, currentWebview: { windowLabel: 'main', label: 'main' } },
    transformCallback: (callback) => {
      const id = next++
      callbacks[id] = callback
      return id
    },
    invoke: async (command, args) => {
      if (command === 'nearby_state') return { device: name, ...window.__nearby }
      if (command === 'nearby_set_offer') return window.__offer?.(args.servers)
      if (command === 'nearby_answer') return window.__answer(args)
      if (command === 'plugin:event|listen') {
        window.__handlers[args.event] = (payload) => callbacks[args.handler]({ event: args.event, id: 1, payload })
        return 1
      }
      return null
    },
  }
}

// Alex's app's listener (nearby.rs): its offer, and a request that waits for the answer given in the app.
let offer = []
let asked = 0
const waiting = new Map()
let alexApp
const listener = createServer(async (req, res) => {
  const answer = (status, body) => res.writeHead(status, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': 'Content-Type' }).end(JSON.stringify(body))
  if (req.method === 'OPTIONS') return answer(204, {})
  if (req.url === '/offer') return answer(200, { device: 'Alex’s Mac', servers: offer })
  let body = ''
  for await (const chunk of req) body += chunk
  const id = ++asked
  waiting.set(id, (bundle) => (bundle ? answer(200, bundle) : answer(403, { detail: 'declined' })))
  await alexApp.evaluate((request) => window.__handlers['nearby-request'](request), { id, ...JSON.parse(body) })
})
await new Promise((ok) => listener.listen(0, '127.0.0.1', ok))

try {
  step('Sam’s browser: Settings › Servers › Link a device shows a code')
  const sam = await device('Sam’s browser')
  await sam.goto(`${server}/login`)
  await sam.getByLabel('Username').fill('sam')
  await sam.getByLabel('Password').fill(PASSWORD)
  await sam.getByRole('button', { name: 'Sign in' }).click()
  await sam.waitForURL(`${server}/`)
  await shown(sam)
  const newCode = async () => {
    await sam.goto(`${server}/settings/servers`)
    await shown(sam)
    await sam.getByRole('button', { name: 'Link a device' }).click()
    const dialog = sam.getByRole('dialog', { name: 'Link a device' })
    await dialog.getByRole('button', { name: 'Show a code' }).click()
    const digits = (await dialog.getByLabel(/^Code /).textContent()).replace(/\s/g, '')
    if (!/^\d{6}$/.test(digits)) fail(`the code is “${digits}”`)
    await dialog.getByText(host, { exact: true }).waitFor()
    return digits
  }
  let code
  same(await added(async () => (code = await newCode())), { alex: 0, sam: 1 }, 'sessions made with the code')
  await sam.screenshot({ path: `${out}/sign-in-code.png` })
  const wrong = code === '000000' ? '000001' : '000000'

  step('a TV, with its remote only: a wrong address, then a wrong code, each said')
  const tv = await device('TV', tvShell)
  await tv.goto(`${app}/`)
  const another = tv.getByRole('button', { name: /^From another device/ })
  await another.waitFor()
  const isFocused = (target) => target.evaluate((el) => el === document.activeElement)
  for (let i = 0; i < 6 && !(await isFocused(another)); i++) await tv.keyboard.press('ArrowDown')
  if (!(await isFocused(another))) fail('the arrows never reach “From another device”')
  await tv.keyboard.press('Enter')
  const address = tv.getByLabel('Address shown on the other device')
  const field = tv.getByLabel('Code', { exact: true })
  const submit = tv.getByRole('button', { name: 'Add my servers' })
  await address.waitFor()
  for (let i = 0; i < 6 && !(await isFocused(address)); i++) await tv.keyboard.press('Tab')
  const type = async (where, code) => {
    for (const [input, text] of [[address, where], [field, code]]) {
      await input.focus()
      await tv.keyboard.press('ControlOrMeta+A')
      await tv.keyboard.type(text)
    }
    await tv.keyboard.press('Enter')
  }
  same(
    await added(async () => {
      await type(`localhost:${await freePort()}`, code)
      await tv.getByRole('alert').filter({ hasText: 'No Lithium server answers at that address.' }).waitFor()
      await type(host, wrong)
      await tv.getByRole('alert').filter({ hasText: 'That code doesn’t work. Codes work once, for 10 minutes.' }).waitFor()
    }),
    { alex: 0, sam: 0 },
    'sessions made by a wrong code',
  )

  step('the right code: the TV is signed in as Sam, with the one session the code had')
  same(
    await added(async () => {
      await type(host, `${code.slice(0, 3)} ${code.slice(3)}`)
      await submit.waitFor({ state: 'detached' })
      await tv.getByRole('link', { name: 'Home', exact: true }).first().waitFor()
    }),
    { alex: 0, sam: 0 },
    'sessions made by using the code',
  )
  same(await signedInAs(tv), 'sam', 'the TV’s account')
  const names = await devices('sam')
  if (!names.includes('Samsung TV') || names.includes('Linked device')) fail(`Sam’s devices: ${names.join(', ')}`)
  await tv.reload()
  await tv.getByRole('link', { name: 'Home', exact: true }).first().waitFor()

  step('the same code on a second TV: refused, and nothing is signed in')
  const second = await device('second TV', tvShell)
  await second.goto(`${app}/`)
  await second.getByRole('button', { name: /^From another device/ }).click()
  await second.getByLabel('Address shown on the other device').fill(host)
  await second.getByLabel('Code', { exact: true }).fill(code)
  same(
    await added(async () => {
      await second.getByRole('button', { name: 'Add my servers' }).click()
      await second.getByRole('alert').filter({ hasText: 'That code doesn’t work.' }).waitFor()
    }),
    { alex: 0, sam: 0 },
    'sessions made by a used code',
  )
  same(await second.evaluate(() => localStorage.getItem('lithium-servers') ?? '[]'), '[]', 'the second TV’s servers')

  step('a new computer finds the server on its network; one that just left says so; Add asks to sign in')
  const gone = { name: 'Attic', url: `http://127.0.0.1:${await freePort()}`, key: 'gone' }
  const found = { name: health.server_name, url: server, key: health.public_key }
  const laptop = await device('laptop', tauri, { name: 'New laptop', nearby: { apps: [], servers: [gone, found] } })
  await laptop.goto(`${app}/`)
  const nearby = laptop.getByRole('region', { name: 'Nearby' })
  const row = (text) => nearby.getByRole('listitem').filter({ hasText: text })
  await row(host).waitFor()
  await laptop.screenshot({ path: `${out}/nearby.png` })
  await row('Attic').getByRole('button', { name: 'Add' }).click()
  await laptop.getByRole('alert').filter({ hasText: 'No Lithium server answers at that address.' }).waitFor()
  await row(host).getByRole('button', { name: 'Add' }).focus()
  await laptop.keyboard.press('Enter')
  await laptop.getByText(`Use the account the owner of “${health.server_name}” made for you.`).waitFor()
  await laptop.getByLabel('Username').fill('sam')
  await laptop.getByLabel('Password').fill(PASSWORD)
  await laptop.keyboard.press('Enter')
  await laptop.getByRole('link', { name: 'Home', exact: true }).first().waitFor()
  same(await signedInAs(laptop), 'sam', 'the laptop’s account')
  await laptop.goto(`${app}/settings/servers`)
  await row('Attic').waitFor()
  if (await row(host).count()) fail('a server already here is offered again')

  step('another computer asks Alex’s app for its servers: the same 4 digits on both; declined, nothing is made')
  const mine = await session(server)
  alexApp = await device('Alex’s app', tauri, { name: 'Alex’s Mac', nearby: { apps: [], servers: [] }, entry: { key: health.public_key, url: server, name: health.server_name, token: mine.token, user: null } })
  await alexApp.exposeFunction('__offer', (servers) => void (offer = servers))
  await alexApp.exposeFunction('__answer', ({ id, bundle }) => {
    const reply = waiting.get(id)
    waiting.delete(id)
    reply?.(bundle)
    return !!reply
  })
  await alexApp.goto(`${app}/`)
  await shown(alexApp)
  await alexApp.waitForFunction(() => window.__handlers['nearby-request'])
  const desk = await device('desk', tauri, { name: 'Desk PC', nearby: { apps: [{ name: 'Alex’s Mac', url: `http://127.0.0.1:${listener.address().port}` }], servers: [] } })
  await desk.goto(`${app}/`)
  const ask = desk.getByRole('listitem').filter({ hasText: 'Alex’s Mac' }).filter({ hasText: health.server_name }).getByRole('button', { name: 'Get these servers' })
  const prompt = alexApp.getByRole('dialog', { name: 'Desk PC wants your servers' })
  const request = async () => {
    await ask.click()
    const digits = (await desk.getByRole('status').filter({ hasText: 'On Alex’s Mac, accept the request if it shows' }).textContent()).match(/\d{4}/)[0]
    await prompt.waitFor()
    same((await prompt.getByLabel(/^Code /).textContent()).trim(), digits, 'the code on Alex’s app')
  }
  same(
    await added(async () => {
      await request()
      await prompt.getByRole('button', { name: 'Decline' }).click()
      await desk.getByRole('alert').filter({ hasText: 'Alex’s Mac declined.' }).waitFor()
    }),
    { alex: 0, sam: 0 },
    'sessions made by a declined request',
  )

  step('asked again and accepted, from the keyboard: signed in as Alex, one session named after it')
  same(
    await added(async () => {
      await request()
      await prompt.getByRole('button', { name: 'Send my servers' }).and(alexApp.locator(':focus')).waitFor()
      await alexApp.keyboard.press('Enter')
      await desk.getByRole('link', { name: 'Home', exact: true }).first().waitFor()
    }),
    { alex: 1, sam: 0 },
    'sessions made by an accepted request',
  )
  same(await signedInAs(desk), 'alex', 'the desk computer’s account')

  step('guessing: after ten wrong codes, even the right one waits')
  const last = await newCode()
  const tooMany = second.getByRole('alert').filter({ hasText: 'Too many wrong codes. Wait a few minutes and try again.' })
  const guess = async (code) => {
    await second.getByLabel('Code', { exact: true }).fill(code)
    const answered = second.waitForResponse((r) => r.url().endsWith('/links/claim') && r.request().method() === 'POST')
    await second.getByRole('button', { name: 'Add my servers' }).click()
    return (await answered).status()
  }
  const bad = last === '000000' ? '000001' : '000000'
  let status
  for (let i = 0; i < 12 && (status = await guess(bad)) !== 429; i++);
  if (status !== 429) fail(`twelve wrong codes still answer ${status}`)
  await tooMany.waitFor()
  same(await guess(last), 429, 'the right code after too many wrong ones')
  await tooMany.waitFor()

  if (errors.length) fail(`page errors:\n${errors.join('\n')}`)
  step('done')
} catch (e) {
  for (const [name, page] of pages) await page.screenshot({ path: `${out}/failed-${name}.png` }).catch(() => {})
  throw e
} finally {
  await browser.close()
  listener.closeAllConnections()
  listener.close()
}
