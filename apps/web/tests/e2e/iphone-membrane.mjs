// The full player's cover moving with the bass in the iPhone app, in the iOS simulator: the app's
// own player (AVPlayer) taps the song's bass for it. With "React to the music" on, an original file
// moves the cover while the song plays on unhindered; a converted song (HLS, which a tap can't hear)
// plays as before, with no switch on its cover. “Audio spectrum” then hears an original file's tone as
// one peak, and has its calm wave for a converted song.
// Usage: BASE_URL=… IOS_APP=…/App.app node tests/e2e/iphone-membrane.mjs (run.mjs adds "Bench music")
//   IOS_RUNTIME  an iOS version installed in Xcode, e.g. 18.5 (default: the newest)
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { session } from './fixture.mjs'

const base = process.env.BASE_URL.replace('localhost', '127.0.0.1')
const id = 'computer.lithium.app'
const step = (s) => console.log('•', s)
const fail = (m) => {
  throw new Error(m)
}
const wait = (seconds) => new Promise((done) => setTimeout(done, seconds * 1000))
const simctl = (...args) => execFileSync('xcrun', ['simctl', ...args], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] }).trim()

const api = await session(process.env.BASE_URL)
const found = await api.get('/search?q=Bench%20Band')
const artist = (found.items ?? found).find((i) => i.title === 'Bench Band') ?? fail('the bench artist is missing')
const albums = await api.get(`/items/${artist.id}/children`)
const album = (albums.items ?? albums)[0] ?? fail('the bench album is missing')

// The page says ten times a second how its cover and song are, and when: reports can come in late, and not in order.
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
const script = (animation) => `(() => {
  localStorage.setItem('lithium-membrane', 'on')
  localStorage.setItem('lithium-cover-animation', '${animation}')
  // The spectrum's line: how high it gets (px), and how much of its way is over a fifth of that.
  const line = () => {
    const canvas = document.querySelector('canvas[data-spectrum]')
    if (!canvas?.width) return
    const { width, height } = canvas
    const { data } = canvas.getContext('2d').getImageData(0, 0, width, height)
    const tops = []
    for (let x = Math.round(width * 0.2); x < width; x += 6) for (let y = 0; y < height; y++) if (data[(y * width + x) * 4 + 3] > 200) { tops.push(y); break }
    // Its lowest there: the way it crosses the screen at.
    const flat = Math.max(...tops.filter((y) => y < height * 0.85))
    const most = flat - Math.min(...tops)
    return { most: most / (width / canvas.clientWidth), wide: tops.filter((y) => flat - y > most / 5).length / tops.length }
  }
  setInterval(() => {
    const audio = document.querySelector('audio')
    const cover = document.querySelector('[role="dialog"] .will-change-transform')
    const scale = Number(cover?.style.transform.match(/scale\\(([\\d.]+)\\)/)?.[1] ?? 1)
    fetch('http://127.0.0.1:${ear.address().port}/${round}', { method: 'POST', body: JSON.stringify({ at: Date.now(), player: !!document.querySelector('[role="dialog"]'), toggle: !!document.querySelector('[role="switch"][aria-label="React to the music"]'), cover: !!cover, scale, line: line(), paused: audio?.paused, time: audio?.currentTime }) }).catch(() => {})
  }, 100)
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

const runtimes = JSON.parse(simctl('list', 'runtimes', '-j')).runtimes.filter((r) => r.platform === 'iOS' && r.isAvailable)
const runtime = process.env.IOS_RUNTIME ? runtimes.find((r) => r.version === process.env.IOS_RUNTIME) : runtimes.at(-1)
if (!runtime) fail(`no such iOS simulator: ${runtimes.map((r) => r.version).join(', ') || 'none installed'}`)
const type = runtime.supportedDeviceTypes.filter((d) => d.productFamily === 'iPhone').at(-1)
const device = simctl('create', 'Lithium e2e', type.identifier, runtime.identifier)
step(`${type.name}, iOS ${runtime.version}`)

/** Plays the album from scratch with `sound`; returns 8 s of what the page said once its song played. */
async function play(what, sound, animation = 'covers') {
  await api.put('/me/equalizer', { enabled: false, preset: 'flat', bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], preamp: 0, ...sound })
  step(`${what}: the album plays, its full player open`)
  try {
    simctl('uninstall', device, id)
  } catch {
    // Not there yet.
  }
  simctl('install', device, process.env.IOS_APP)
  round++
  for (const [key, value] of [['lithiumTestServer', base], ['lithiumTestToken', api.token], ['lithiumTestScript', script(animation)]]) simctl('spawn', device, 'defaults', 'write', id, key, '-string', value)
  beats.length = 0
  simctl('launch', device, id)
  // Playing for 3 s on end: a second launch in the same simulator may start the song over once,
  // with the switch off as well (this harness, not the cover).
  const settled = () => {
    const recent = beats.filter((b) => b.at > Date.now() - 3000)
    return recent.length > 20 && recent.every((b) => b.player && b.paused === false && b.time > 0)
  }
  for (let i = 0; i < 90 && !settled(); i++) await wait(1)
  if (!(beats.at(-1)?.time > 2)) fail(`nothing plays: ${JSON.stringify(beats.at(-1) ?? 'the page never loaded')}`)
  if (!beats.at(-1).player) fail('the full player didn’t open')
  if (!settled()) fail(`the song never played on: ${JSON.stringify(beats.slice(-30).map((b) => [b.paused, b.time]))}`)
  const from = Date.now()
  await wait(8)
  const heard = beats.filter((b) => b.at > from)
  // The song keeps time: some 8 s on, never paused.
  if (heard.some((b) => b.paused)) fail(`${what}: the song paused: ${JSON.stringify(heard.filter((b, i) => i % 5 === 0).map((b) => [b.paused, b.time?.toFixed(1)]))}`)
  const played = heard.at(-1).time - heard[0].time
  if (played < 6.5) fail(`${what}: the song stalled (${played.toFixed(1)} s in 8 s)`)
  return heard
}

try {
  simctl('bootstatus', device, '-b')
  const original = await play('original files', { leveling: 'off' })
  if (!original.at(-1).toggle) fail('no switch on the cover of an original file')
  // The bench songs are steady tones: the membrane stays a little out and wobbles (a beat would make it pump).
  const scales = original.map((b) => b.scale)
  if (Math.max(...scales) <= 1.002 || Math.max(...scales) === Math.min(...scales)) fail(`the cover didn’t hear the song: ${scales.slice(-20).join(', ')}`)
  console.log(`  original files: the cover heard the song (${Math.min(...scales).toFixed(4)}–${Math.max(...scales).toFixed(4)})`)

  const converted = await play('converted songs', { enabled: true, preset: 'bass-boost' })
  if (converted.some((b) => b.toggle || b.cover)) fail('a converted song shows the switch (its bass can’t be heard)')
  console.log('  converted songs: played as before, no switch')

  const lines = (beats) => beats.map((b) => b.line).filter(Boolean).slice(5)
  const heard = lines(await play('original files, audio spectrum', { leveling: 'off' }, 'spectrum'))
  if (!heard.length || heard.some((l) => l.most < 60 || l.wide > 0.4)) fail(`the spectrum didn’t hear the song’s tone: ${JSON.stringify(heard.slice(-10))}`)
  console.log(`  original files: the spectrum heard the tone (${heard.at(-1).most.toFixed(0)} px high, over ${(heard.at(-1).wide * 100).toFixed(0)} % of the line)`)
  const calm = lines(await play('converted songs, audio spectrum', { enabled: true, preset: 'bass-boost' }, 'spectrum'))
  if (!calm.length || calm.some((l) => l.most < 5 || l.wide < 0.4)) fail(`a converted song has no calm wave: ${JSON.stringify(calm.slice(-10))}`)
  console.log('  converted songs: the spectrum waves calmly')
  console.log('✓ iphone-membrane')
} finally {
  ear.close()
  simctl('delete', device)
}
