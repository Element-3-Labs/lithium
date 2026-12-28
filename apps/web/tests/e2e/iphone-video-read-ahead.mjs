// The iPhone app plays a converted film through its read-ahead cache (the app's ReadAhead plugin, in
// front of the web view's own HLS player): it loads the stream minutes past the position, and when the
// server stops answering for a minute the film plays on from what the cache holds. Once it's converted,
// skips stay in the same stream.
// The app runs in a simulator made for the run (signed in through its test defaults, driven by the
// server's app commands); a stand-in in front of the server forwards everything, can hold the stream's
// segments, and makes the film's playback request ask for 2 Mb/s ("Play with…"), so the server converts it.
// Usage (through the runner, with the bench films): BASE_URL OUT_DIR IOS_APP [IOS_RUNTIME]
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { benchFilm, openApp, playsOnFromTheCache, sleep, standIn, step, watching } from './lib/readAhead.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
mkdirSync(out, { recursive: true })
const simctl = (...args) => execFileSync('xcrun', ['simctl', ...args], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const BUNDLE = 'computer.lithium.app'

const { token, api, film, key } = await benchFilm(base)
const stand = await standIn(base, { bitrate: 2_000_000 })

const runtimes = JSON.parse(simctl('list', 'runtimes', '-j')).runtimes.filter((r) => r.platform === 'iOS' && r.isAvailable)
const runtime = process.env.IOS_RUNTIME ? runtimes.find((r) => r.version === process.env.IOS_RUNTIME) : runtimes.at(-1)
if (!runtime) throw new Error(`no such iOS simulator: ${runtimes.map((r) => r.version).join(', ') || 'none installed'}`)
const type = runtime.supportedDeviceTypes.filter((d) => d.productFamily === 'iPhone').at(-1)
const device = simctl('create', 'Lithium e2e', type.identifier, runtime.identifier)

try {
  step(`the iPhone app (${type.name}, iOS ${runtime.version}), fresh, signed in to the server through the stand-in`)
  simctl('boot', device)
  simctl('bootstatus', device, '-b')
  simctl('install', device, process.env.IOS_APP)
  simctl('spawn', device, 'defaults', 'write', BUNDLE, 'lithiumTestServer', '-string', stand.url)
  simctl('spawn', device, 'defaults', 'write', BUNDLE, 'lithiumTestToken', '-string', token)
  simctl('launch', device, BUNDLE)
  const phone = await openApp(api, (a) => a.report)

  step('it plays Long Run at 2 Mb/s: converted by the server, so through the cache')
  // The title's page, then its Play (one of the actions the app lists for what's open).
  await api('POST', `/apps/${phone.id}/command`, { type: 'navigate', path: `/title/s-${key}-${film.id}` })
  let play
  for (let i = 0; !play; i++) {
    if (i > 30) throw new Error(`no Play on the title's page: ${JSON.stringify((await openApp(api, (a) => a.id === phone.id)).report?.actions?.map((a) => a.label))}`)
    await sleep(1000)
    play = (await openApp(api, (a) => a.id === phone.id)).report?.actions?.find((a) => /^(Play|Resume)\b/.test(a.label))
  }
  const reply = await api('POST', `/apps/${phone.id}/command`, { type: 'action', id: play.id })
  if (reply.ok === false) throw new Error(`Play: ${reply.message}`)
  await playsOnFromTheCache({ api, app: phone, stand, shot: (name) => simctl('io', device, 'screenshot', `${out}/iphone-video-read-ahead-${name}.png`) })
  step('once converted, skips stay in the same stream')
  const { position } = watching(api, phone)
  for (let i = 0; !(await (await fetch(`${base}/api/v1/playback/${stand.state.opened.at(-1)}/index.m3u8`)).text()).includes('#EXT-X-ENDLIST'); i++) {
    if (i > 90) throw new Error('the film was not converted')
    await sleep(1000)
  }
  // The player asks for its playlist again every few seconds until it has its end.
  await sleep(15_000)
  const opened = stand.state.opened.length
  for (const by of [40, -25]) {
    const target = Math.round(await position()) + by
    await api('POST', `/apps/${phone.id}/command`, { type: 'player', command: 'seek', position: target })
    await sleep(6000)
    const at = await position()
    console.log(`  asked for ${target} s, at ${Math.round(at)} s 6 s later`)
    if (at < target + 1 || at > target + 9) throw new Error(`asked for ${target} s, at ${at}`)
  }
  if (stand.state.opened.length !== opened) throw new Error('a skip opened a new stream')
  step('done')
} finally {
  stand.close()
  // Made for this run: gone with it.
  try {
    simctl('shutdown', device)
  } catch {}
  simctl('delete', device)
}
