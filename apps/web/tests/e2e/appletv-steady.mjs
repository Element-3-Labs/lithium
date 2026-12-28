// What went wrong on a real evening, on the Apple TV: the server loses the stream under a film (it
// restarted), and the app is left and opened again. The film plays what the TV holds, goes on from a new
// stream with no gap to speak of; a skip in a stream the server finished converting stays in it; a
// pause opens that stream again, finished, where it was (Apple's player stops loading one it opened before); and
// after coming back to the app, Play plays, even when tvOS closed the read-ahead cache meanwhile. When
// tvOS deletes the cache's files under the film, it plays on in the same stream.
// The app runs in the tvOS simulator, driven by the server's app commands (see appletv-read-ahead.mjs).
// Usage (through the runner, with the bench films): BASE_URL OUT_DIR APPLETV_APP [APPLETV_UDID]
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import { benchFilm, openApp, sleep, standIn, step, watching } from './lib/readAhead.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
mkdirSync(out, { recursive: true })
const simctl = (...args) => execFileSync('xcrun', ['simctl', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const BUNDLE = 'computer.lithium.client'

/** What tvOS does to an app it suspends (a simulator doesn't): its sockets are shut down, the cache's among them. */
function closeCache() {
  const pid = simctl('spawn', device, 'launchctl', 'list').split('\n').find((l) => l.includes(BUNDLE))?.split('\t')[0]
  if (!Number(pid)) throw new Error('the app isn’t running')
  execFileSync('python3', ['-c', `import ctypes, sys; sys.exit(ctypes.CDLL(None).pid_shutdown_sockets(${Number(pid)}, 2))`])
}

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

  const { report, position } = watching(api, tv)
  const shot = (name) => simctl('io', device, 'screenshot', `${out}/appletv-steady-${name}.png`)
  /** The next position the player saves itself (every 10 s, only while its clock moves): what's really played. */
  const saves = async (what) => {
    const n = stand.state.saved.length
    for (let i = 0; stand.state.saved.length === n; i++) {
      if (i > 25) {
        shot('stuck')
        throw new Error(`${what}: the film doesn’t move, the app reports ${JSON.stringify((await report())?.playing)}`)
      }
      await sleep(1000)
    }
    return stand.state.saved.at(-1)
  }
  /** Seconds the film stopped between two saved positions. */
  const stopped = (from, to) => (to.at - from.at) / 1000 - (to.position - from.position)
  /** The film plays, without stopping, from one saved position to the next. */
  const plays = async (what) => {
    const from = await saves(what)
    const to = await saves(what)
    console.log(`  ${what}: from ${Math.round(from.position)} to ${Math.round(to.position)} s, stopped ${stopped(from, to).toFixed(1)} s`)
    if (stopped(from, to) > 2) {
      shot('stuck')
      throw new Error(`${what}: the film stopped for ${stopped(from, to).toFixed(1)} s`)
    }
    return to
  }

  step('Long Run plays, converted; the TV holds its first 60 s')
  stand.state.limit = 15
  await api('POST', `/apps/${tv.id}/command`, { type: 'navigate', path: `/play/${fileId}?item=${film.id}&quality=2000000&title=${encodeURIComponent(film.title)}` })
  for (let i = 0; (await position()) < 3; i++) {
    if (i > 60) {
      shot('not-started')
      throw new Error(`the film never started: ${JSON.stringify(await report())}`)
    }
    await sleep(1000)
  }

  step('the server loses the stream: the film plays what is held, then a new stream, without stopping')
  const before = await saves('before the loss')
  stand.state.gone.add(stand.state.opened[0])
  stand.state.limit = Infinity
  for (const forward of stand.state.held.splice(0)) void forward()
  const since = Date.now()
  for (let i = 0; stand.state.opened.length < 2; i++) {
    if (i > 80) throw new Error('no new stream was opened')
    await sleep(1000)
  }
  console.log(`  a new stream ${Math.round((Date.now() - since) / 1000)} s after the loss, at ${Math.round(await position())} s`)
  await saves('on the new stream')
  const waited = stopped(before, await saves('on the new stream'))
  console.log(`  the film stopped ${waited.toFixed(1)} s in all`)
  if (waited > 6) throw new Error(`the film stopped for ${waited.toFixed(1)} s`)
  if (stand.state.opened.length !== 2) throw new Error(`${stand.state.opened.length} streams opened`)

  step('once converted, a skip stays in the same stream')
  for (let i = 0; !(await (await fetch(`${base}/api/v1/playback/${stand.state.opened[1]}/index.m3u8`)).text()).includes('#EXT-X-ENDLIST'); i++) {
    if (i > 90) throw new Error('the film was not converted')
    await sleep(1000)
  }
  // The player asks for its playlist again every few seconds until it has its end.
  await sleep(10_000)
  const target = Math.round(await position()) + 40
  await api('POST', `/apps/${tv.id}/command`, { type: 'player', command: 'seek', position: target })
  await sleep(5000)
  if (Math.abs((await position()) - target - 5) > 6) throw new Error(`asked for ${target} s, at ${await position()}`)
  await plays('after the skip')
  if (stand.state.opened.length !== 2) throw new Error('the skip opened a new stream')
  shot('skipped')

  step('a pause: the finished stream is opened again where it was, and Play plays on')
  const lists = stand.state.playlists
  await api('POST', `/apps/${tv.id}/command`, { type: 'player', command: 'pause' })
  await sleep(2000)
  const paused = await position()
  for (let i = 0; stand.state.playlists === lists; i++) {
    if (i > 15) throw new Error('the stream was not opened again')
    await sleep(1000)
  }
  await sleep(3000)
  shot('paused')
  if (Math.abs((await position()) - paused) > 1) throw new Error(`paused at ${paused} s, now at ${await position()}`)
  await api('POST', `/apps/${tv.id}/command`, { type: 'player', command: 'play' })
  const resumed = await plays('after the pause')
  if (resumed.position < paused || resumed.position > paused + 40) throw new Error(`paused at ${paused} s, on at ${resumed.position}`)
  if (stand.state.opened.length !== 2) throw new Error('the pause opened a new session')

  step('the app is left for the TV’s settings, its cache closed as tvOS does, and opened again: Play plays on')
  const left = await position()
  simctl('launch', device, 'com.apple.TVSettings')
  await sleep(5000)
  closeCache()
  await sleep(15_000)
  simctl('launch', device, BUNDLE)
  await sleep(4000)
  if ((await report())?.playing?.paused !== false) await api('POST', `/apps/${tv.id}/command`, { type: 'player', command: 'play' })
  await sleep(4000)
  const back = await plays('after coming back')
  if (Math.abs(back.position - left) > 60) throw new Error(`left at ${left} s, back at ${back.position}`)
  const opened = stand.state.opened.length
  if (opened > 4) throw new Error(`${opened} streams opened`)
  shot('back')

  step('tvOS deletes the cache’s files: the film plays on, in the same stream')
  const caches = `${simctl('get_app_container', device, BUNDLE, 'data')}/Library/Caches/read-ahead`
  rmSync(caches, { recursive: true })
  const asked = stand.state.asked.length
  // A skip past what the player itself has loaded: it has to ask the cache.
  const past = Math.round(await position()) + 150
  await api('POST', `/apps/${tv.id}/command`, { type: 'player', command: 'seek', position: past })
  const on = await plays('after the files were deleted')
  if (on.position < past || on.position > past + 40) throw new Error(`asked for ${past} s, at ${on.position}`)
  if (stand.state.opened.length !== opened) throw new Error('a new stream was opened')
  if (stand.state.asked.length === asked) throw new Error('the player never needed a deleted file: nothing was checked')
  shot('deleted')

  step('the cache stops answering in the middle of the film: on again within seconds')
  closeCache()
  // The app's link to the server went with it: the skip is taken once it's back.
  const skip = () => api('POST', `/apps/${tv.id}/command`, { type: 'player', command: 'seek', position: 40 }).then(() => true, () => false)
  for (let i = 0; !(await skip()); i++) {
    if (i > 60) throw new Error('the app never came back to the server')
    await sleep(500)
  }
  const again = Date.now()
  const alive = await saves('without the cache')
  const lost = (alive.at - again) / 1000 - (alive.position - 40)
  console.log(`  playing again ${lost.toFixed(1)} s after the skip`)
  if (alive.position < 38 || alive.position > 80) throw new Error(`asked for 40 s, at ${alive.position}`)
  if (lost > 10) throw new Error(`the film took ${lost.toFixed(1)} s to play again`)
  await plays('after the cache came back')
  if (stand.state.opened.length > opened + 2) throw new Error(`${stand.state.opened.length - opened} streams opened`)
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
