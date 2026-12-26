// The Apple TV plays a converted film through its read-ahead cache: it loads the stream well past
// what AVPlayer asks for (minutes, not seconds), and when the server stops answering for a minute the
// film plays on from what the cache holds.
// The app runs in the tvOS simulator (no XCUITest here: signed in through its test defaults, driven by
// the server's app commands); a stand-in in front of the server forwards everything, and can hold the
// stream's segments.
// Usage (through the runner, with the bench films): BASE_URL OUT_DIR APPLETV_APP [APPLETV_UDID]
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { benchFilm, openApp, playsOnFromTheCache, standIn, step } from './lib/readAhead.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
mkdirSync(out, { recursive: true })
const simctl = (...args) => execFileSync('xcrun', ['simctl', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const BUNDLE = 'computer.lithium.client'

const { token, api, film, fileId } = await benchFilm(base)
const stand = await standIn(base)

const devices = Object.values(JSON.parse(simctl('list', 'devices', 'available', '-j')).devices).flat()
const device = process.env.APPLETV_UDID ?? (devices.find((d) => d.name === 'Lithium Apple TV') ?? devices.find((d) => /Apple TV/.test(d.name)))?.udid
if (!device) throw new Error('no tvOS simulator: create one in Xcode (Window → Devices and Simulators)')
const wasBooted = devices.find((d) => d.udid === device)?.state === 'Booted'

try {
  step('the Apple TV app, fresh, signed in to the server through the stand-in')
  if (!wasBooted) simctl('boot', device)
  simctl('bootstatus', device, '-b')
  try {
    simctl('terminate', device, BUNDLE)
  } catch {}
  try {
    simctl('uninstall', device, BUNDLE)
  } catch {}
  simctl('keychain', device, 'reset')
  simctl('install', device, process.env.APPLETV_APP)
  simctl('spawn', device, 'defaults', 'write', BUNDLE, 'lithiumTestServer', '-string', stand.url)
  simctl('spawn', device, 'defaults', 'write', BUNDLE, 'lithiumTestToken', '-string', token)
  simctl('launch', device, BUNDLE)
  const tv = await openApp(api, (a) => a.report?.platform === 'tv')

  step('it plays Long Run at 2 Mb/s: converted by the server, so through the cache')
  await api('POST', `/apps/${tv.id}/command`, { type: 'navigate', path: `/play/${fileId}?item=${film.id}&quality=2000000&title=${encodeURIComponent(film.title)}` })
  await playsOnFromTheCache({ api, app: tv, stand, shot: (name) => simctl('io', device, 'screenshot', `${out}/appletv-read-ahead-${name}.png`) })
  step('done')
} finally {
  try {
    simctl('terminate', device, BUNDLE)
  } catch {}
  // Shut down only if this script booted it; never deleted (Apple TV simulators are kept).
  if (!wasBooted) {
    try {
      simctl('shutdown', device)
    } catch {}
  }
  stand.close()
}
