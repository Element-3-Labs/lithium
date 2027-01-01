// Music on an iPhone with the app out of sight, in the iOS simulator: an album plays, another app
// comes in front, and for longer than iOS lets a silent app run the songs follow one another, iOS
// never suspends Lithium or its page, and Now Playing shows the song playing. Once with songs
// converted (the equalizer), once as their original files.
// The simulator only notes that it would suspend an app, so this reads iOS's own log: the sound alone
// would go on here while a real iPhone goes silent. It can't lock the screen or press its buttons
// (iphone-music.mjs walks what those do in the page).
// Usage: BASE_URL=… IOS_APP=…/App.app node tests/e2e/iphone-background.mjs (run.mjs adds "Bench music")
//   IOS_RUNTIME  an iOS version installed in Xcode, e.g. 18.5 (default: the newest)
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { session } from './fixture.mjs'

const base = process.env.BASE_URL.replace('localhost', '127.0.0.1')
const id = 'computer.lithium.app'
const began = Date.now()
const step = (s) => console.log(`• ${Math.round((Date.now() - began) / 1000)} s: ${s}`)
const fail = (m) => {
  throw new Error(m)
}
const wait = (seconds) => new Promise((done) => setTimeout(done, seconds * 1000))
/** A command the simulator doesn't answer in 5 minutes fails by name (not its values: one is the token), rather than hang. */
const simctl = (...args) => {
  try {
    return execFileSync('xcrun', ['simctl', ...args], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'], timeout: 300_000 }).trim()
  } catch (e) {
    throw e.code === 'ETIMEDOUT' ? new Error(`the simulator didn't answer "simctl ${args[0]}" in 5 minutes`) : e
  }
}

const api = await session(process.env.BASE_URL)
const found = await api.get('/search?q=Bench%20Band')
const artist = (found.items ?? found).find((i) => i.title === 'Bench Band') ?? fail('the bench artist is missing')
const albums = await api.get(`/items/${artist.id}/children`)
const album = (albums.items ?? albums)[0] ?? fail('the bench album is missing')

// The page says each second what it plays, and when: on a slow Mac its reports come in late, and not in order.
// Those from the round before can still come in once the next one starts: only this round's count.
const beats = []
let round = 0
const ear = createServer((request, response) => {
  let body = ''
  request.on('data', (d) => (body += d))
  request.on('end', () => {
    if (body && request.url === `/${round}`) beats.push(JSON.parse(body))
    beats.sort((a, b) => a.at - b.at)
    response.writeHead(200, { 'access-control-allow-origin': '*' }).end()
  })
}).listen(0, '127.0.0.1')
await new Promise((ready) => ear.once('listening', ready))
const script = () => `(() => {
  setInterval(() => {
    const audio = document.querySelector('audio')
    fetch('http://127.0.0.1:${ear.address().port}/${round}', { method: 'POST', body: JSON.stringify({ at: Date.now(), hidden: document.hidden, song: document.querySelector('[aria-label^="Now playing: "]')?.getAttribute('aria-label').slice(13), paused: audio?.paused, time: audio?.currentTime }) }).catch(() => {})
  }, 1000)
  const start = setInterval(() => {
    const key = JSON.parse(localStorage.getItem('lithium-servers') ?? '[]')[0]?.key
    if (!key) return
    if (!location.pathname.startsWith('/title/')) return void (location.href = '/title/s-' + key + '-${album.id}')
    const play = [...document.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent).trim() === 'Play')
    if (!play) return
    clearInterval(start)
    play.click()
  }, 1500)
})()`

// The newest plain iPhone ("iPhone 17"). Some versions of iOS come twice, once for the foldable alone, in an order that changes from one Mac to the next.
const number = (phone) => Number(phone.name.match(/^iPhone (\d+)$/)?.[1] ?? 0)
const newest = (r) => r.supportedDeviceTypes.filter(number).sort((a, b) => number(b) - number(a))[0]
const runtimes = JSON.parse(simctl('list', 'runtimes', '-j')).runtimes.filter((r) => r.platform === 'iOS' && r.isAvailable && newest(r))
runtimes.sort((a, b) => a.version.localeCompare(b.version, 'en', { numeric: true }))
const runtime = process.env.IOS_RUNTIME ? runtimes.find((r) => r.version === process.env.IOS_RUNTIME) : runtimes.at(-1)
if (!runtime) fail(`no such iOS simulator: ${runtimes.map((r) => r.version).join(', ') || 'none installed'}`)
const type = newest(runtime)
const device = simctl('create', 'Lithium e2e', type.identifier, runtime.identifier)
step(`${type.name}, iOS ${runtime.version}`)

async function play(what, sound, seconds) {
  await api.put('/me/equalizer', { enabled: false, preset: 'flat', bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], preamp: 0, ...sound })
  step(`${what}: the album plays`)
  // From scratch: signed in, the script run at the page's load.
  try {
    simctl('uninstall', device, id)
  } catch {
    // Not there yet.
  }
  simctl('install', device, process.env.IOS_APP)
  round++
  for (const [key, value] of [['lithiumTestServer', base], ['lithiumTestToken', api.token], ['lithiumTestScript', script()]]) simctl('spawn', device, 'defaults', 'write', id, key, '-string', value)
  beats.length = 0
  // Prints "computer.lithium.app: <pid>".
  const pid = simctl('launch', device, id).match(/: (\d+)$/)?.[1] ?? fail('the app has no process id')
  // GitHub's simulators can take minutes to show the app's page.
  for (let i = 0; i < 300 && !(beats.at(-1)?.time > 3); i++) await wait(1)
  if (!(beats.at(-1)?.time > 3)) fail(`nothing plays: ${JSON.stringify(beats.at(-1) ?? 'the page never loaded')}`)

  step(`${what}: another app in front for ${seconds} s`)
  const launched = Date.now()
  simctl('launch', device, 'com.apple.Preferences')
  // A slow simulator brings the other app forward seconds later: the time away counts from the page hidden.
  for (let i = 0; i < 60 && !beats.some((b) => b.at > launched && b.hidden); i++) await wait(1)
  const left = beats.find((b) => b.at > launched && b.hidden)?.at ?? fail(`the app never left the screen: ${JSON.stringify(beats.at(-1))}`)
  await wait(seconds)
  // A song that just started may not be in Now Playing yet.
  for (let i = 0; i < 30 && !(beats.at(-1).time > 10); i++) await wait(1)
  // The page's signs of life and iOS's log cover the same time: reading the log can take longer than a song on a slow Mac.
  const away = beats.filter((b) => b.at > left + 5000)
  const until = away.at(-1)?.at ?? Date.now()
  const date = (at) => new Date(at).toISOString().replace('T', ' ').replace(/\..*/, '+0000')
  const log = (predicate) => simctl('spawn', device, 'log', 'show', '--style', 'compact', '--info', '--start', date(launched - 3000), '--end', date(until), '--predicate', predicate)

  const states = [...log(`process == "runningboardd" AND eventMessage CONTAINS "${id}" AND eventMessage CONTAINS "Calculated state"`).matchAll(/^\S+ (\S+).*?Calculated state for (?:app|xpcservice)<([\w.]+).*?: (running-\w+)/gm)]
  if (!states.some(([, , name]) => name === id)) fail('iOS’s log says nothing about the app: this can’t tell whether it was suspended')
  const asleep = states.find(([, , name, state]) => state === 'running-suspended' && (name === id || name === 'com.apple.WebKit.WebContent'))
  if (asleep) fail(`iOS suspended ${asleep[2]} at ${asleep[1]} while music played`)

  // A page out of sight has its timers slowed to one every 2 s.
  if (away.length < seconds / 3) fail(`the page slept: ${away.length} signs of life in ${seconds} s`)
  const shownAgain = away.filter((b) => !b.hidden)
  if (shownAgain.length) fail(`the app came back on screen ${shownAgain.length} times, first at ${Math.round((shownAgain[0].at - left) / 1000)} s`)
  // Songs of 45 s, one after another, with no more than a breath between them.
  const songs = [...new Set(away.map((b) => b.song))]
  const expected = Math.floor(seconds / 45)
  if (songs.length <= expected) fail(`only ${songs.join(', ')} played in ${seconds} s`)
  for (const [i, beat] of away.entries()) {
    const before = away[i - 5]
    if (before && before.song === beat.song && beat.time - before.time < 1) fail(`${beat.song} stood still at ${beat.time} s`)
  }

  // iOS names the app there by its bundle id or (seen on iOS 26.5) by its display name: "App (<pid>)".
  const shown = [...log(`process == "mediaremoted" AND (eventMessage CONTAINS "${id}" OR eventMessage CONTAINS "(${pid})") AND eventMessage CONTAINS "setting nowPlayingItem from"`).matchAll(/to <item:<[^/]+\/([^/]+)\/.*?PlaybackRate: ([\d.]+)/g)].at(-1)
  if (!shown) fail('nothing in Now Playing')
  if (shown[1] !== away.at(-1).song || Number(shown[2]) !== 1) fail(`Now Playing shows ${shown[1]} at rate ${shown[2]}, ${away.at(-1).song} plays`)
  console.log(`  ${songs.join(', ')}; never suspended`)
}

try {
  simctl('bootstatus', device, '-b')
  // The test starts at once: a new simulator goes on preparing widgets, wallpapers, Siri… and GitHub's Macs (7 GB) only get slower with the wait.
  step('the simulator is ready')
  await play('converted songs', { enabled: true, preset: 'bass-boost' }, 110)
  await play('original files', { leveling: 'off' }, 60)
  console.log('✓ iphone-background')
} finally {
  ear.close()
  simctl('delete', device)
}
