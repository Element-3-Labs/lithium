// A server turned off for a while: with its song in the player, Claudy is turned off (from the keyboard).
// Its libraries, its song and its admin link leave the app, and the app sends it nothing at all: a relay in
// front of it records every byte, while Home, search, Discover, the settings, an issue report and a watch
// party code are used. Turned on, everything is back with the same sign-in. A server that was down when it
// was turned off isn't asked for again either. The last server in use can't be turned off.
// Usage: A_URL=http://localhost:18802 B_URL=http://localhost:18801 OUT_DIR=… node tests/e2e/server-off.mjs
// A is the golden fixture ("Den"), B has Daft Punk's Discovery in "Songs" ("Claudy"); `alex` owns both.
import { connect, createServer } from 'node:net'
import { chromium } from 'playwright-core'
import { PASSWORD, session } from './fixture.mjs'
import { shown } from './lib/pages.mjs'

const A = process.env.A_URL ?? 'http://localhost:18802'
const B = process.env.B_URL ?? 'http://localhost:18801'
const out = process.env.OUT_DIR ?? '.'
const step = (text) => console.log(`• ${text}`)
const fail = (message) => {
  throw new Error(message)
}
const until = async (what, check, timeout = 15_000) => {
  let last
  for (const end = Date.now() + timeout; Date.now() < end; await new Promise((r) => setTimeout(r, 150))) if ((last = await check()) === true) return
  fail(`${what}: ${JSON.stringify(last)}`)
}

// The relay: the app knows Claudy at its address only. It keeps what arrives, web sockets included.
const heard = []
const open = new Set()
const relay = createServer((from) => {
  // A browser opens spare connections ahead of time: only what's sent on one counts.
  const to = connect(Number(new URL(B).port), '127.0.0.1')
  open.add(from)
  from.on('data', (bytes) => heard.push(bytes.toString('latin1').split('\r\n')[0].slice(0, 120)))
  from.on('close', () => open.delete(from) && to.destroy())
  from.on('error', () => {})
  to.on('error', () => from.destroy())
  to.on('close', () => from.destroy())
  from.pipe(to).pipe(from)
})
const listen = (port) => new Promise((ok) => relay.listen(port, '127.0.0.1', ok))
await listen(0)
const port = relay.address().port
const down = () => {
  const closed = new Promise((ok) => relay.close(ok))
  open.forEach((socket) => socket.destroy())
  return closed
}

const b = await session(B)
const a = await session(A)
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
try {
  step('signed in to both servers; a song of Claudy plays')
  await page.goto(`${A}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${A}/`)
  await shown(page)
  await page.goto(`${A}/connect`)
  await page.getByLabel('Server address').fill(`127.0.0.1:${port}`)
  await page.getByRole('button', { name: 'Connect' }).click()
  await page.getByText('Use the account the owner of “Claudy” made for you.').waitFor()
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${A}/`)
  await shown(page)
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('lithium-servers')).find((s) => s.name === 'Claudy'))
  const { key, token } = await stored()
  if (!token) fail('no sign-in kept for Claudy')
  await page.goto(`${A}/title/s-${encodeURIComponent(key)}-${process.env.ALBUM_B}`)
  await shown(page)
  await page.getByRole('button', { name: 'Play', exact: true }).first().click()
  const playing = () => page.evaluate(() => [...document.querySelectorAll('audio')].some((el) => !el.paused && el.currentTime > 0.5))
  await until('the song doesn’t play', playing)

  const devices = async () => (await b.get('/me/devices')).length
  const before = await devices()
  const settings = async () => {
    await page.goto(`${A}/settings/servers`)
    await shown(page)
  }
  const toggle = page.getByRole('switch', { name: 'Use Claudy' })
  /** Nothing reaches Claudy while `act` runs, nor for `ms` after it. */
  const silent = async (what, act, ms = 1500) => {
    heard.length = 0
    await act()
    await page.waitForTimeout(ms)
    if (heard.length) fail(`${what}: a turned-off server was sent ${heard.length} messages: ${[...new Set(heard)].slice(0, 12).join(' | ')}`)
  }

  step('turned off from the keyboard: its song stops, its libraries leave, and the last server in use stays on')
  await page.getByRole('button', { name: /profile, settings and servers/ }).click()
  await page.getByRole('menuitem', { name: 'Claudy' }).waitFor()
  await page.getByRole('menuitem', { name: 'Settings' }).click()
  await page.waitForURL(/\/settings/)
  await shown(page)
  await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Connections' }).click()
  await page.getByRole('link', { name: /^Servers/ }).first().click()
  await page.waitForURL(/\/settings\/servers$/)
  await shown(page)
  await toggle.focus()
  await page.keyboard.press('Space')
  await page.getByText('Turned off: nothing from it shows until you turn it on').waitFor()
  await until('its song plays on', async () => !(await playing()))
  await page.getByRole('region', { name: /Now playing/ }).waitFor({ state: 'detached' })
  if (!(await page.getByRole('switch', { name: 'Use Den' }).isDisabled())) fail('the last server in use can be turned off')
  await page.getByRole('link', { name: /Songs/ }).first().waitFor({ state: 'detached' })
  // What was under way ends (its events socket closes).
  await page.waitForTimeout(1000)
  await page.screenshot({ path: `${out}/server-off.png` })

  step('nothing is sent to it: on the pages, after a restart of the app')
  await silent('Home, opened again', async () => {
    await page.goto(`${A}/`)
    await shown(page)
    await page.waitForLoadState('networkidle')
  })
  await silent('search', async () => {
    await page.goto(`${A}/search?q=Discovery`)
    await page.getByText('Discovery').first().waitFor()
  })
  for (const path of ['/discover', '/calendar', '/requests', '/playlists', '/music', '/about', '/settings/playback', '/settings/profiles', '/settings/devices', '/settings/servers'])
    await silent(path, async () => {
      await page.goto(`${A}${path}`)
      await shown(page)
      await page.waitForLoadState('networkidle')
    })

  step('nor by an issue report, or a watch party code no server knows; its admin link is gone')
  await silent('the profile menu and an issue report', async () => {
    await page.getByRole('button', { name: /profile, settings and servers/ }).click()
    await page.getByRole('menuitem', { name: 'Den' }).waitFor()
    if (await page.getByRole('menuitem', { name: 'Claudy' }).count()) fail('a turned-off server is still in “Servers you manage”')
    await page.getByRole('menuitem', { name: 'Declare an issue' }).click()
    await page.getByRole('dialog', { name: 'Declare an issue' }).waitFor()
    await page.waitForLoadState('networkidle')
    await page.keyboard.press('Escape')
    await page.getByRole('dialog').waitFor({ state: 'detached' })
  })

  await silent('a watch party code no server knows', async () => {
    await page.getByRole('button', { name: /profile, settings and servers/ }).click()
    await page.getByRole('menuitem', { name: 'Join a group' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('textbox').fill('ZZZZZZ')
    await page.keyboard.press('Enter')
    await dialog.getByRole('alert').waitFor()
    await page.keyboard.press('Escape')
  })

  step('turned on: its library is back, with the same sign-in')
  await settings()
  await toggle.click()
  await page.getByText('Signed in as').nth(1).waitFor()
  await page.getByRole('link', { name: /Songs/ }).first().waitFor()
  if ((await stored()).token !== token) fail('it was signed in again')
  if ((await devices()) !== before) fail(`${await devices()} devices on Claudy, not ${before}`)

  step('down, then turned off: once it’s back on the network, it isn’t asked for either')
  await down()
  await page.reload()
  await page.getByText(/Claudy isn’t answering/).first().waitFor({ timeout: 30_000 })
  await toggle.click()
  await page.getByText('Turned off: nothing from it shows until you turn it on').waitFor()
  await listen(port)
  // The app asks a server out of reach again every 10 s.
  await silent('a server that was down', async () => {}, 12_000)
  await toggle.click()
  await page.getByRole('link', { name: /Songs/ }).first().waitFor({ timeout: 20_000 })
  if ((await stored()).token !== token) fail('it was signed in again')

  if ((await a.get('/me')).username !== 'alex') fail('Den lost its sign-in')
  if (errors.length) fail(`page errors:\n${errors.join('\n')}`)
  step('done')
} catch (e) {
  await page.screenshot({ path: `${out}/server-off-failed.png` }).catch(() => {})
  throw e
} finally {
  await browser.close()
  await down()
}
