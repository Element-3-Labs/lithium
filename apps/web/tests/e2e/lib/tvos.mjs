// Drives the Apple TV app in the tvOS simulator through Appium (XCUITest driver) over its WebDriver
// HTTP API: no browser there, the app is native (react-native-tvos). Shared by appletv.mjs and appletv-parity.mjs.
import { execFileSync, spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { createServer } from 'node:net'

export const BUNDLE = 'computer.lithium.client'
export const step = (s) => console.log('•', s)
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

/** A fresh app in the simulator `udid` (default: the first Apple TV), driven by a new Appium; `close()` ends both. */
export async function launch({ udid = process.env.APPLETV_UDID, app, out }) {
  udid ??= Object.values(JSON.parse(execFileSync('xcrun', ['simctl', 'list', 'devices', 'available', '-j'], { encoding: 'utf8' })).devices)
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
    await wait(500)
  }

  async function wd(method, path, body) {
    const r = await fetch(`${base}${path}`, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) })
    const json = await r.json()
    if (!r.ok) throw Object.assign(new Error(`${method} ${path}: ${json.value?.message?.split('\n')[0]}`), { status: r.status })
    return json.value
  }

  let sid
  const d = {
    wd,
    async start() {
      ;({ sessionId: sid } = await wd('POST', '/session', {
        capabilities: {
          alwaysMatch: {
            platformName: 'tvOS',
            'appium:automationName': 'XCUITest',
            'appium:udid': udid,
            'appium:app': app,
            'appium:bundleId': BUNDLE,
            'appium:newCommandTimeout': 300,
            'appium:wdaLaunchTimeout': 240_000,
          },
        },
      }))
      step('app launched')
    },
    session: () => sid,
    /** The screen as a PNG buffer (3840×2160 on a 4K Apple TV simulator). */
    screenshot: async () => Buffer.from(await wd('GET', `/session/${sid}/screenshot`), 'base64'),
    async shot(name) {
      writeFileSync(`${out}/appletv-${name}.png`, await d.screenshot())
    },
    /** An element whose label is `text` (or contains it, with `partial`), waited for; `button`: a button, link or switch. */
    async find(text, { partial = false, button = false, ms = 20000 } = {}) {
      const value = (partial ? `label CONTAINS ${JSON.stringify(text)}` : `label == ${JSON.stringify(text)}`) + (button ? " AND type IN {'XCUIElementTypeButton', 'XCUIElementTypeLink', 'XCUIElementTypeSwitch'}" : '')
      const end = Date.now() + ms
      for (;;) {
        try {
          const el = await wd('POST', `/session/${sid}/element`, { using: '-ios predicate string', value })
          return el['element-6066-11e4-a52f-4a5bb3c4c4c4'] ?? el.ELEMENT
        } catch {
          if (Date.now() > end) {
            await d.shot('failure').catch(() => {})
            throw new Error(`not found: ${text}`)
          }
          await wait(400)
        }
      }
    },
    see: (text, opts) => d.find(text, opts).then(() => step(`sees “${text}”`)),
    rect: (el) => wd('GET', `/session/${sid}/element/${el}/rect`),
    isFocused: async (el) => String(await wd('GET', `/session/${sid}/element/${el}/attribute/focused`)) === 'true',
    /** The smallest focused element: the focus engine's current item. */
    async focusedRect() {
      const els = await wd('POST', `/session/${sid}/elements`, { using: '-ios predicate string', value: "focused == 1 AND type != 'XCUIElementTypeApplication' AND type != 'XCUIElementTypeWindow'" })
      const rects = await Promise.all(els.map((e) => d.rect(e['element-6066-11e4-a52f-4a5bb3c4c4c4'] ?? e.ELEMENT)))
      return rects.sort((a, b) => a.width * a.height - b.width * b.height)[0] ?? null
    },
    remote: (name) => wd('POST', `/session/${sid}/execute/sync`, { script: 'mobile: pressButton', args: [{ name }] }),
    /** Holds a remote button down for `seconds` (a real press, as a thumb on the clickpad's edge), then waits for the app to settle. */
    async holdRemote(name, seconds = 1.5) {
      await wd('POST', `/session/${sid}/execute/sync`, { script: 'mobile: pressButton', args: [{ name, durationSeconds: seconds }] })
      return wait(600)
    },
    /** Moves the remote's focus to the button or link labelled `text`, arrow by arrow, then selects it. */
    async press(text, opts) {
      await d.focus(text, opts)
      await d.remote('select')
      return wait(600)
    },
    /** Holds select on the button or link labelled `text` (its item menu). */
    async hold(text, opts) {
      await d.focus(text, opts)
      await wd('POST', `/session/${sid}/execute/sync`, { script: 'mobile: pressButton', args: [{ name: 'select', durationSeconds: 1.5 }] })
      return wait(800)
    },
    /** Moves the remote's focus to the button or link labelled `text`, arrow by arrow. */
    async focus(text, opts) {
      const el = await d.find(text, { ...opts, button: true })
      const moves = []
      const seen = new Set()
      for (let i = 0; i < 40; i++) {
        if (await d.isFocused(el)) return
        const [from, to] = [await d.focusedRect(), await d.rect(el)]
        if (!from) {
          // Between screens (a fade) nothing has the focus yet.
          await wait(500)
          continue
        }
        const dx = to.x + to.width / 2 - (from.x + from.width / 2)
        const dy = to.y + to.height / 2 - (from.y + from.height / 2)
        // Up and down first; back where it was already (no row in line with the target, as the sidebar's links): sideways.
        const at = `${Math.round(from.x)},${Math.round(from.y)}`
        const sideways = seen.has(at) && Math.abs(dx) > Math.max(from.width, to.width) / 2
        seen.add(at)
        const move = !sideways && Math.abs(dy) > Math.max(from.height, to.height) / 2 ? (dy > 0 ? 'down' : 'up') : dx > 0 ? 'right' : 'left'
        moves.push(`${move} from ${Math.round(from.x)},${Math.round(from.y)} ${Math.round(from.width)}x${Math.round(from.height)}`)
        await d.remote(move)
        await wait(300)
      }
      await d.shot('failure').catch(() => {})
      throw new Error(`could not move the focus to ${text} (at ${JSON.stringify(await d.rect(el))}): ${moves.slice(-6).join('; ')}`)
    },
    /**
     * Types into the `index`-th field of the screen as a remote does: focus goes up to the first field,
     * down to this one, select opens the keyboard; the text is typed and Return pressed (the keyboard's
     * Done), which closes it and submits the address and the password. The field must be empty: tvOS
     * offers no way to clear it from here, so the flows never type twice into one field.
     */
    async type(label, text, index = 0) {
      const el = await d.find(label)
      for (let i = 0; i < 4; i++) await d.remote('up')
      for (let i = 0; i < index; i++) await d.remote('down')
      await d.remote('select')
      await wait(800)
      await wd('POST', `/session/${sid}/element/${el}/value`, { text: text + '\n' })
      await wait(800)
      // A password keyboard ignores Return: its Done button, at the bottom, closes it.
      const done = await wd('POST', `/session/${sid}/elements`, { using: '-ios predicate string', value: "type == 'XCUIElementTypeButton' AND name == 'done' AND visible == 1" })
      if (done.length) {
        for (let i = 0; i < 6; i++) await d.remote('down')
        await d.remote('select')
        await wait(800)
      }
    },
    async gone(text, ms = 15000) {
      const end = Date.now() + ms
      while (Date.now() < end) {
        const found = await wd('POST', `/session/${sid}/elements`, { using: '-ios predicate string', value: `label == ${JSON.stringify(text)}` })
        if (!found.length) return
        await wait(400)
      }
      throw new Error(`still there: ${text}`)
    },
    /** Opens a `lithium://` link in the app, as the system would, saying Open to its “Open in …?” question. */
    async openUrl(url) {
      execFileSync('xcrun', ['simctl', 'openurl', udid, url])
      const asked = await d.find('Open', { button: true, ms: 4000 }).then(() => true, () => false)
      if (asked) {
        await d.remote('select')
        await wait(800)
      }
    },
    /** Connects to `server` (host:port) and signs in. */
    async signIn(server, user, password) {
      await d.see('Where is your Lithium server?')
      await d.type('Server address', server)
      await d.see('Sign in to Lithium')
      await d.type('Username', user)
      await d.type('Password', password, 1)
    },
    async close() {
      if (sid) await wd('DELETE', `/session/${sid}`).catch(() => {})
      appium.kill()
      // The WebDriverAgent build Appium started on this simulator outlives it.
      spawn('pkill', ['-f', `WebDriverAgentRunner_tvOS -destination id=${udid}`], { stdio: 'ignore' })
    },
  }
  return d
}

/** The API as `user`, signed in once (sign out with `api.close()`). */
export function apiAs(url, user, password) {
  let token
  async function api(path, init = {}) {
    if (!token) {
      const login = await fetch(`${url}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: user, password }) })
      if (!login.ok) throw new Error(`API sign-in: ${login.status}`)
      ;({ token } = await login.json())
    }
    const r = await fetch(`${url}/api/v1${path}`, { ...init, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' } })
    if (!r.ok) throw new Error(`${init.method ?? 'GET'} ${path}: ${r.status}`)
    return r.status === 204 ? null : r.json()
  }
  api.close = () => (token ? api('/auth/logout', { method: 'POST' }).catch(() => {}) : undefined)
  return api
}
