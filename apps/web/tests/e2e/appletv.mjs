// Drives the Apple TV app in the tvOS simulator through Appium (XCUITest driver) over its WebDriver
// HTTP API: no browser here, the app is native (react-native-tvos).
// Env: SERVER (host:port), USER_NAME, USER_PASSWORD, OUT, LITHIUM_URL, APPLETV_APP (the simulator
// .app), APPLETV_UDID (a tvOS simulator; default: the first available Apple TV).
import { execFileSync, spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { createServer } from 'node:net'

const { SERVER, USER_NAME, USER_PASSWORD, OUT, LITHIUM_URL, APPLETV_APP } = process.env
const BUNDLE = 'computer.lithium.client'
const step = (s) => console.log('•', s)

const udid =
  process.env.APPLETV_UDID ??
  Object.values(JSON.parse(execFileSync('xcrun', ['simctl', 'list', 'devices', 'available', '-j'], { encoding: 'utf8' })).devices)
    .flat()
    .find((d) => /Apple TV/.test(d.name))?.udid
if (!udid) throw new Error('no tvOS simulator: create one in Xcode (Window → Devices and Simulators)')

// A clean start: the keychain outlives the app, so the saved server and token go with it.
execFileSync('xcrun', ['simctl', 'bootstatus', udid, '-b'], { stdio: 'ignore' })
execFileSync('xcrun', ['simctl', 'uninstall', udid, BUNDLE], { stdio: 'ignore' })
execFileSync('xcrun', ['simctl', 'keychain', udid, 'reset'], { stdio: 'ignore' })

const port = await new Promise((ok) => {
  const s = createServer().listen(0, () => {
    const p = s.address().port
    s.close(() => ok(p))
  })
})
const appium = spawn('appium', ['--port', String(port), '--log-level', 'warn'], { stdio: ['ignore', 'inherit', 'inherit'] })
const base = `http://127.0.0.1:${port}`
for (let i = 0; ; i++) {
  if (await fetch(`${base}/status`).then((r) => r.ok, () => false)) break
  if (i > 60) throw new Error('appium did not start')
  await new Promise((r) => setTimeout(r, 500))
}

async function wd(method, path, body) {
  const r = await fetch(`${base}${path}`, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) })
  const json = await r.json()
  if (!r.ok) throw Object.assign(new Error(`${method} ${path}: ${json.value?.message?.split('\n')[0]}`), { status: r.status })
  return json.value
}

let sid
async function shot(name) {
  writeFileSync(`${OUT}/appletv-${name}.png`, Buffer.from(await wd('GET', `/session/${sid}/screenshot`), 'base64'))
}

// The API as the same person, to pick titles and check what the app saved (one session, signed out at the end).
let token
async function api(path, init = {}) {
  if (!token) {
    const login = await fetch(`${LITHIUM_URL}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: USER_NAME, password: USER_PASSWORD }) })
    if (!login.ok) throw new Error(`API sign-in: ${login.status}`)
    ;({ token } = await login.json())
  }
  const r = await fetch(`${LITHIUM_URL}/api/v1${path}`, { ...init, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' } })
  if (!r.ok) throw new Error(`${init.method ?? 'GET'} ${path}: ${r.status}`)
  return r.status === 204 ? null : r.json()
}

// Works on any server (the test fixture, or a real one): the first movie and show of home's shelves.
const libraries = await api('/libraries')
const first = async (kind) => {
  for (const library of libraries.filter((l) => l.kind === kind)) {
    const [item] = (await api(`/libraries/${library.id}/items?limit=1`)).items
    if (item) return { ...item, shelf: library.name }
  }
  throw new Error(`no ${kind} on this server`)
}
const movie = await first('movies')
const show = await first('shows')
const [season] = await api(`/items/${show.id}/children`)
// Playing changes the movie's place: put it back afterwards, on a real server too.
const before = await api(`/items/${movie.id}`)
console.log(`• on ${SERVER}: movie “${movie.title}”, show “${show.title}” (${season.title})`)

/** An element whose label is `text` (or contains it, with `partial`), waited for. */
async function find(text, { partial = false, button = false, ms = 20000 } = {}) {
  const value = (partial ? `label CONTAINS ${JSON.stringify(text)}` : `label == ${JSON.stringify(text)}`) + (button ? " AND type == 'XCUIElementTypeButton'" : '')
  const end = Date.now() + ms
  for (;;) {
    try {
      const el = await wd('POST', `/session/${sid}/element`, { using: '-ios predicate string', value })
      return el['element-6066-11e4-a52f-4a5bb3c4c4c4'] ?? el.ELEMENT
    } catch (e) {
      if (Date.now() > end) {
        await shot('failure').catch(() => {})
        throw new Error(`not found: ${text}`)
      }
      await new Promise((r) => setTimeout(r, 400))
    }
  }
}
const see = (text, opts) => find(text, opts).then(() => step(`sees “${text}”`))
const rect = (el) => wd('GET', `/session/${sid}/element/${el}/rect`)
const isFocused = async (el) => String(await wd('GET', `/session/${sid}/element/${el}/attribute/focused`)) === 'true'
/** The smallest focused element: the focus engine's current item. */
async function focusedRect() {
  const els = await wd('POST', `/session/${sid}/elements`, { using: '-ios predicate string', value: "focused == 1 AND type != 'XCUIElementTypeApplication' AND type != 'XCUIElementTypeWindow'" })
  const rects = await Promise.all(els.map((e) => rect(e['element-6066-11e4-a52f-4a5bb3c4c4c4'] ?? e.ELEMENT)))
  return rects.sort((a, b) => a.width * a.height - b.width * b.height)[0] ?? null
}
/** Moves the remote's focus to the button labelled `text`, arrow by arrow, then selects it. */
async function press(text, opts) {
  const el = await find(text, { ...opts, button: true })
  const moves = []
  for (let i = 0; i < 40; i++) {
    if (await isFocused(el)) {
      await remote('select')
      return new Promise((r) => setTimeout(r, 600))
    }
    const [from, to] = [await focusedRect(), await rect(el)]
    if (!from) {
      // Between screens (a fade) nothing has the focus yet.
      await new Promise((r) => setTimeout(r, 500))
      continue
    }
    const dx = to.x + to.width / 2 - (from.x + from.width / 2)
    const dy = to.y + to.height / 2 - (from.y + from.height / 2)
    const move = Math.abs(dy) > Math.max(from.height, to.height) / 2 ? (dy > 0 ? 'down' : 'up') : dx > 0 ? 'right' : 'left'
    moves.push(`${move} from ${Math.round(from.x)},${Math.round(from.y)} ${Math.round(from.width)}x${Math.round(from.height)}`)
    await remote(move)
    await new Promise((r) => setTimeout(r, 300))
  }
  await shot('failure').catch(() => {})
  throw new Error(`could not move the focus to ${text} (at ${JSON.stringify(await rect(el))}): ${moves.slice(-6).join('; ')}`)
}
const remote = (name) => wd('POST', `/session/${sid}/execute/sync`, { script: 'mobile: pressButton', args: [{ name }] })
/**
 * Types into the `index`-th field of the screen as a remote does: focus goes up to the first field,
 * down to this one, select opens the keyboard; the text is typed and Return pressed (the keyboard's
 * Done), which closes it and submits the address and the password. The field must be empty: tvOS
 * offers no way to clear it from here, so the flows below never type twice into one field.
 */
async function type(label, text, index = 0) {
  const el = await find(label)
  for (let i = 0; i < 4; i++) await remote('up')
  for (let i = 0; i < index; i++) await remote('down')
  await remote('select')
  await new Promise((r) => setTimeout(r, 800))
  await wd('POST', `/session/${sid}/element/${el}/value`, { text: text + '\n' })
  await new Promise((r) => setTimeout(r, 800))
  // A password keyboard ignores Return: its Done button, at the bottom, closes it.
  const done = await wd('POST', `/session/${sid}/elements`, { using: '-ios predicate string', value: "type == 'XCUIElementTypeButton' AND name == 'done' AND visible == 1" })
  if (done.length) {
    for (let i = 0; i < 6; i++) await remote('down')
    await remote('select')
    await new Promise((r) => setTimeout(r, 800))
  }
}
const gone = async (text, ms = 15000) => {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const found = await wd('POST', `/session/${sid}/elements`, { using: '-ios predicate string', value: `label == ${JSON.stringify(text)}` })
    if (!found.length) return
    await new Promise((r) => setTimeout(r, 400))
  }
  throw new Error(`still there: ${text}`)
}

async function restore() {
  const path = `/items/${movie.id}`
  await api(`${path}/progress`, { method: 'PUT', body: JSON.stringify({ position: before.position, duration: before.duration ?? 1 }) })
  const now = await api(path)
  if (before.watched !== now.watched) await api(`${path}/watched`, { method: before.watched ? 'PUT' : 'DELETE' })
}

let failed = false
try {
  ;({ sessionId: sid } = await wd('POST', '/session', {
    capabilities: {
      alwaysMatch: {
        platformName: 'tvOS',
        'appium:automationName': 'XCUITest',
        'appium:udid': udid,
        'appium:app': APPLETV_APP,
        'appium:bundleId': BUNDLE,
        'appium:newCommandTimeout': 300,
        'appium:wdaLaunchTimeout': 240_000,
      },
    },
  }))
  step('app launched')

  await see('Where is your Lithium server?')
  await type('Server address', SERVER)
  await see('Sign in to Lithium')
  await type('Username', USER_NAME)
  await type('Password', USER_PASSWORD, 1)

  await see('Switch profile')
  for (const shelf of new Set([movie.shelf, show.shelf])) await see(shelf)
  await shot('home')

  // A movie: play, leave, and the place is kept.
  await press(movie.title)
  await see('Play')
  await shot('movie')
  await press('Play')
  await see('Back')
  await new Promise((r) => setTimeout(r, 8000))
  await shot('player')
  await remote('menu')
  await see('Resume from', { partial: true })
  const detail = await api(`/items/${movie.id}`)
  if (!(detail.position > before.position)) throw new Error(`progress not saved: ${detail.position}`)
  step(`progress saved at ${detail.position}s`)
  await remote('menu')
  await see('Continue watching')

  // A show: seasons, then episodes.
  await see('Switch profile')
  await press(show.title)
  await see('Seasons')
  await press(season.title)
  await see('Episodes')
  await shot('season')
  await remote('menu')
  await remote('menu')

  // Profiles.
  await press('Switch profile')
  await see('Who’s watching?')
  await shot('profiles')
  await remote('menu')
  await see('Switch profile')

  // The session survives a relaunch.
  await wd('POST', `/session/${sid}/appium/device/terminate_app`, { bundleId: BUNDLE })
  await wd('POST', `/session/${sid}/appium/device/activate_app`, { bundleId: BUNDLE })
  await see('Switch profile', { ms: 30000 })
  step('still signed in after a relaunch')

  await press('Sign out')
  await see('Sign in to Lithium')
  await gone('Switch profile')

  // Mistakes: a wrong password, then a server that isn't there.
  await type('Username', USER_NAME)
  await type('Password', 'not the password', 1)
  await see('That username and password don’t match.')
  await shot('sign-in-error')
  await press('Another server')
  await see('Where is your Lithium server?')
  await type('Server address', '127.0.0.1:9')
  await see('No Lithium server answers', { partial: true })
  await shot('connect-error')
  console.log('✓ Apple TV app works')
} catch (e) {
  failed = true
  console.error('✗', e.message)
  if (sid) await shot('failure').catch(() => {})
} finally {
  if (sid) await wd('DELETE', `/session/${sid}`).catch(() => {})
  await restore().catch((e) => console.error('✗ could not restore the movie’s progress:', e.message))
  if (token) await api('/auth/logout', { method: 'POST' }).catch(() => {})
  appium.kill()
}
process.exit(failed ? 1 : 0)
