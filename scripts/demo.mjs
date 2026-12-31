// `forklift demo`: this checkout's server and web UI on a data folder of its own, with music made here
// (drums, a quiet part and a main one; covers of several colours), for a person to try a change.
// `--clean` removes that folder. It only listens on this computer's own ports, from FORKLIFT_PORT.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { cache, server, ui } from './build-cache.mjs'

const lane = process.env.FORKLIFT_LANE
const port = Number(process.env.FORKLIFT_PORT)
if (!lane || !/^[\w-]+$/.test(lane) || !port) throw new Error('started by `forklift demo`, which says where and on which port')
const home = join(cache, 'demos', lane)
if (process.argv.includes('--clean')) {
  rmSync(home, { recursive: true, force: true })
  process.exit(0)
}

const ff = (...args) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...args])
/** Each album: its cover's colour, how many beats a minute, and its bass and chord (Hz). */
const ALBUMS = [
  ['Blue Hour', '#1f6fd6', 112, 55, [220, 262, 330]],
  ['Magenta Mile', '#c22fd0', 124, 49, [196, 247, 294]],
  ['Red Line', '#c4161c', 138, 41, [165, 196, 247]],
  ['Green Light', '#12a150', 96, 46, [185, 220, 277]],
  ['No Colour', '#777777', 120, 52, [208, 247, 311]],
]
function songs(folder) {
  for (const [album, color, pace, bass, chord] of ALBUMS) {
    const dir = join(folder, 'Lithium Demo', album)
    mkdirSync(dir, { recursive: true })
    // Not plain: one sees which way up a cover is, and that it turns (Vinyl).
    ff('-f', 'lavfi', '-i', `color=${color}:s=640x640:d=1,drawbox=x=90:y=90:w=190:h=460:color=white@0.35:t=fill,drawbox=x=330:y=330:w=220:h=220:color=black@0.35:t=fill`, '-frames:v', '1', join(dir, 'cover.jpg'))
    const beat = 60 / pace
    const since = (at, every) => `mod(t-${(at * beat).toFixed(5)}+${(8 * beat).toFixed(5)},${(every * beat).toFixed(5)})`
    const kick = (T) => `0.6*sin(2*PI*(50*${T}+3*(1-exp(-${T}/0.02))))*exp(-12*${T})`
    const snare = (T) => `(0.22*sin(2*PI*190*${T})+0.28*(random(0)*2-1))*exp(-18*${T})`
    const hat = `0.07*(random(1)*2-1)*exp(-60*${since(0.5, 0.5)})`
    const low = `0.13*sin(2*PI*${bass}*t)*min(1,${since(0, 0.5)}/0.03)`
    const pad = chord.map((note) => `0.035*sin(2*PI*${note}*t)`).join('+')
    // Quiet, its main part, a break without drums, then the main part again.
    const main = 'if(between(t,20,60)+gt(t,72),1,0.35)'
    const sound = `(${kick(since(0, 2))}+${kick(since(2.5, 4))}+${snare(since(1, 2))}+${hat}+${low})*(1-between(t,60,72))*${main}+${pad}`
    ff('-f', 'lavfi', '-i', `aevalsrc='${sound}':s=44100:d=150`, '-metadata', 'artist=Lithium Demo', '-metadata', `album=${album}`, '-metadata', `title=${album}`, '-metadata', 'track=1', join(dir, `01 - ${album}.flac`))
  }
}

process.env.LITHIUM_BIN = await server()
const web = await ui()
const { session, setupOwner, startServer } = await import('../apps/web/tests/e2e/fixture.mjs')
const music = join(home, 'music')
const made = join(home, 'made')
if (!existsSync(made)) {
  rmSync(home, { recursive: true, force: true })
  songs(music)
  // Ready before anyone can open it: on another port meanwhile.
  const first = await startServer(join(home, 'data'), web, { log: process.stdout })
  try {
    await setupOwner(first.url)
    const api = await session(first.url)
    const { id } = await api.post('/libraries', { name: 'Music', kind: 'music', folders: [music] })
    for (let n = 0; (await api.get(`/libraries/${id}/playable`)).length < ALBUMS.length; n++) {
      if (n > 60) throw new Error('the songs were not found')
      await new Promise((done) => setTimeout(done, 1000))
    }
  } finally {
    await first.stop()
  }
  writeFileSync(made, '')
}
// Its output has to be read: a full pipe would stop it.
const running = await startServer(join(home, 'data'), web, { port, restart: true, log: process.stdout })
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => void running.stop().then(() => process.exit(0)))
console.log(`${running.url}: alex, "a long password"`)
