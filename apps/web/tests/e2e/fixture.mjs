// The e2e fixture: generated media (movies, shows, music with tags, covers and lyrics, clips) and a
// "golden" server data folder built from it once (accounts, libraries, matched metadata). Each script
// then runs on its own copy (see run.mjs). Everything lives under E2E_HOME.
import { execFileSync, spawn } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..')
export const home = process.env.E2E_HOME ?? join(tmpdir(), 'lithium-e2e')
export const bin = process.env.LITHIUM_BIN ?? join(repo, 'target/release/lithium-server')
const ffmpegFull = '/opt/homebrew/opt/ffmpeg-full/bin/ffmpeg'
export const serverFfmpeg = process.env.LITHIUM_FFMPEG ?? (existsSync(ffmpegFull) ? ffmpegFull : undefined)
export const PASSWORD = 'a long password'
/** Bump when the media or the golden setup changes: both are made again. */
const VERSION = 2
/** Golden data folders kept, one per last migration: branches with different ones take turns. */
const GOLDENS = 3

/** The TMDB key: TMDB_KEY, else the web build's VITE_TMDB_KEY in apps/web/.env.local (never printed). */
export function tmdbKey() {
  if (process.env.TMDB_KEY) return process.env.TMDB_KEY
  const file = join(repo, 'apps/web/.env.local')
  return existsSync(file) ? readFileSync(file, 'utf8').match(/^VITE_TMDB_KEY=(.+)$/m)?.[1]?.trim() : undefined
}

const ff = (...args) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...args])

export function video(path, seconds, { subtitles = false, hue = 0 } = {}) {
  mkdirSync(dirname(path), { recursive: true })
  const input = ['-f', 'lavfi', '-i', `testsrc2=s=640x360:d=${seconds},hue=h=${hue}`, '-f', 'lavfi', '-i', `sine=f=440:d=${seconds}`]
  if (!subtitles) return ff(...input, '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', '-shortest', path)
  // Not -shortest: the subtitles end at 10 s and would cut the video there.
  const srt = path.replace(/\.mp4$/, '.tmp.srt')
  writeFileSync(srt, '1\n00:00:01,000 --> 00:00:05,000\nHello from the test\n\n2\n00:00:06,000 --> 00:00:10,000\nA second line\n')
  ff(...input, '-i', srt, '-map', '0', '-map', '1', '-map', '2', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', '-c:s', 'mov_text', '-metadata:s:s:0', 'language=eng', '-t', String(seconds), path)
  rmSync(srt)
}

function song(path, { title, artist, album, track, genre, seconds = 12, tone = 330 }) {
  mkdirSync(dirname(path), { recursive: true })
  ff('-f', 'lavfi', '-i', `sine=f=${tone}:d=${seconds}`, '-metadata', `title=${title}`, '-metadata', `artist=${artist}`, '-metadata', `album_artist=${artist}`, '-metadata', `album=${album}`, '-metadata', `track=${track}`, '-metadata', `genre=${genre}`, '-c:a', 'libmp3lame', '-q:a', '7', path)
}

function cover(path, color) {
  ff('-f', 'lavfi', '-i', `color=c=${color}:s=500x500`, '-frames:v', '1', path)
}

/** The media tree: `Movies`, `TV Shows`, `Music`, `Clips`, and an empty `Empty` folder. */
export function makeMedia(dir) {
  const tv = join(dir, 'TV Shows')
  for (const n of [1, 2, 3]) video(join(tv, 'Breaking Bad (2008)/Season 01', `Breaking Bad - S01E0${n}.mp4`), 20, { hue: n * 40 })
  // A second server's copy of the show, with its first episode only (multiserver).
  mkdirSync(join(dir, 'first-episode/Breaking Bad (2008)/Season 01'), { recursive: true })
  cpSync(join(tv, 'Breaking Bad (2008)/Season 01/Breaking Bad - S01E01.mp4'), join(dir, 'first-episode/Breaking Bad (2008)/Season 01/Breaking Bad - S01E01.mp4'))
  video(join(tv, 'Severance (2022)/Season 01/Severance - S01E01.mp4'), 10)
  video(join(tv, 'The Bear (2022)/Season 01/The Bear - S01E01.mp4'), 10)
  const movies = join(dir, 'Movies')
  video(join(movies, 'Night Sky (2022)/Night Sky (2022).mp4'), 60, { subtitles: true })
  video(join(movies, 'Test Pattern (2019)/Test Pattern (2019).mp4'), 10, { hue: 120 })
  video(join(movies, 'Heat (1995)/Heat (1995).mp4'), 10, { hue: 200 })
  const music = join(dir, 'Music')
  const discovery = join(music, 'Daft Punk/Discovery')
  ;['One More Time', 'Aerodynamic', 'Digital Love', 'Harder, Better, Faster, Stronger'].forEach((title, i) =>
    song(join(discovery, `0${i + 1} - ${title.replace(/,/g, '')}.mp3`), { title, artist: 'Daft Punk', album: 'Discovery', track: i + 1, genre: 'House', tone: 300 + i * 40 }),
  )
  writeFileSync(join(discovery, '01 - One More Time.lrc'), '[00:00.50]One more time\n[00:03.00]We\'re gonna celebrate\n[00:06.00]Oh yeah, all right\n[00:09.00]Don\'t stop the dancing\n')
  cover(join(discovery, 'cover.jpg'), '0x2a3f8f')
  const origin = join(music, 'Muse/Origin of Symmetry')
  ;['New Born', 'Bliss'].forEach((title, i) =>
    song(join(origin, `0${i + 1} - ${title}.mp3`), { title, artist: 'Muse', album: 'Origin of Symmetry', track: i + 1, genre: 'Rock', tone: 500 + i * 60 }),
  )
  cover(join(origin, 'cover.jpg'), '0x8f2a2a')
  video(join(dir, 'Clips/Sunset clip.mp4'), 10, { hue: 300 })
  mkdirSync(join(dir, 'Empty'), { recursive: true })
}

/** The playback benchmark's media, made once (kept in E2E_HOME/bench-media-1): `benchMusic`'s album, and a 6-minute 1080p film at about 8 Mb/s (moving noise, so it doesn't compress away). */
export function benchMedia() {
  const dir = benchMusic()
  if (existsSync(join(dir, 'done'))) return dir
  rmSync(join(dir, 'Films'), { recursive: true, force: true })
  const film = join(dir, 'Films/Long Run (2020)/Long Run (2020).mp4')
  mkdirSync(dirname(film), { recursive: true })
  ff('-f', 'lavfi', '-i', 'testsrc2=s=1920x1080:r=24:d=360,noise=alls=12:allf=t', '-f', 'lavfi', '-i', 'sine=f=440:d=360',
    '-c:v', 'libx264', '-preset', 'veryfast', '-b:v', '8M', '-maxrate', '9M', '-bufsize', '16M', '-g', '48', '-sc_threshold', '0', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', '-shortest', film)
  writeFileSync(join(dir, 'done'), '')
  return dir
}

/** The benchmark's album alone, four 45 s songs at 320 kb/s: the film takes GitHub's Macs 3 minutes to make. */
export function benchMusic() {
  const dir = join(home, 'bench-media-1')
  if (existsSync(join(dir, 'music-done'))) return dir
  rmSync(join(dir, 'Music'), { recursive: true, force: true })
  const album = join(dir, 'Music/Bench Band/Long Play')
  mkdirSync(album, { recursive: true })
  for (const n of [1, 2, 3, 4])
    ff('-f', 'lavfi', '-i', `sine=f=${200 + n * 60}:d=45`, '-metadata', `title=Track ${n}`, '-metadata', 'artist=Bench Band', '-metadata', 'album_artist=Bench Band',
      '-metadata', 'album=Long Play', '-metadata', `track=${n}`, '-c:a', 'libmp3lame', '-b:a', '320k', join(album, `0${n} - Track ${n}.mp3`))
  // The full player shows a logo without.
  ff('-f', 'lavfi', '-i', 'color=c=0x2471a3:s=600x600', '-frames:v', '1', join(album, 'cover.jpg'))
  writeFileSync(join(dir, 'music-done'), '')
  return dir
}

export async function freePort() {
  return new Promise((ok) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address()
      s.close(() => ok(port))
    })
  })
}

/** The servers running now: run.mjs stops them if it's told to stop itself. */
export const running = new Set()

/** Starts a server on `dataDir`; resolves once it answers. `restart`: started again on exit code 75. */
export async function startServer(dataDir, uiDir, { port, log, restart = false, tries = 3, env } = {}) {
  // A port picked here can be taken before the server binds it: then another one is tried.
  const picked = port == null
  port ??= await freePort()
  mkdirSync(dataDir, { recursive: true })
  const args = ['--data-dir', dataDir, '--port', String(port), '--ui-dir', uiDir, ...(serverFfmpeg ? ['--ffmpeg', serverFfmpeg] : [])]
  const server = { url: `http://localhost:${port}`, port, dataDir, process: null, stopped: false }
  const launch = () => {
    server.process = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...env } })
    if (log) {
      server.process.stdout.on('data', (d) => log.write(d))
      server.process.stderr.on('data', (d) => log.write(d))
    }
    server.process.on('exit', (code) => restart && code === 75 && !server.stopped && launch())
  }
  launch()
  running.add(server)
  server.stop = () =>
    new Promise((ok) => {
      server.stopped = true
      running.delete(server)
      if (server.process.exitCode !== null) return ok()
      server.process.on('exit', ok)
      server.process.kill('SIGTERM')
      setTimeout(() => server.process.kill('SIGKILL'), 5000)
    })
  const until = Date.now() + 30_000
  while (Date.now() < until) {
    try {
      if ((await fetch(`${server.url}/api/v1/health`)).ok) return server
    } catch {}
    if (server.process.exitCode !== null && picked && tries > 1) return startServer(dataDir, uiDir, { log, restart, tries: tries - 1 })
    await new Promise((r) => setTimeout(r, 200))
  }
  await server.stop()
  throw new Error(`server on ${port} didn't start`)
}

/** A signed-in API session (a bearer token) on `url`. */
export async function session(url, username = 'alex', password = PASSWORD) {
  const login = await fetch(`${url}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password }) })
  if (!login.ok) throw new Error(`login ${username}: ${login.status}`)
  const { token } = await login.json()
  const call = async (method, path, body) => {
    const r = await fetch(`${url}/api/v1${path}`, { method, headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body && JSON.stringify(body) })
    if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${await r.text()}`)
    return r.status === 204 ? null : r.json().catch(() => null)
  }
  return { token, get: (p) => call('GET', p), post: (p, b) => call('POST', p, b), put: (p, b) => call('PUT', p, b), patch: (p, b) => call('PATCH', p, b), del: (p) => call('DELETE', p) }
}

/** Creates the `alex` owner on a blank server. */
export async function setupOwner(url) {
  const r = await fetch(`${url}/api/v1/setup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'alex', display_name: 'Alex', password: PASSWORD }) })
  if (!r.ok) throw new Error(`setup: ${r.status} ${await r.text()}`)
}

/** Waits until no library has metadata, artwork, pictures or genres still to do. Without a TMDB
 * key the server leaves movies waiting for one, so a movie library's pending matches don't count. */
/** Until the libraries are done; `tmdb: false` skips movie details, `metadata: false` every online lookup (scans and files only). */
export async function waitIdle(api, { timeout = 600_000, tmdb = true, metadata = true } = {}) {
  const until = Date.now() + timeout
  let nudge = Date.now() + 30_000
  while (Date.now() < until) {
    const libraries = await api.get('/libraries')
    const busy = libraries.some(({ kind, stats: s }) => s && ((metadata && (tmdb || kind !== 'movies') && (s.metadata_pending || s.metadata_fetching)) || s.metadata_refreshing || s.artwork_moving || s.images_generating || s.genres_reading))
    if (!busy) return
    // A provider that kept answering "busy" (MusicBrainz, often): the server tries again in an hour, this now.
    if (metadata && Date.now() > nudge) {
      nudge = Date.now() + 30_000
      for (const { id, stats } of libraries) if (stats?.metadata_pending && !stats.metadata_fetching) await api.post(`/libraries/${id}/metadata/refresh?mode=missing`)
    }
    await new Promise((r) => setTimeout(r, 1000))
  }
  throw new Error('libraries still busy')
}

/**
 * Builds (once per VERSION, and again after a new migration) the media and the golden data folder;
 * returns where they are and the ids scripts need. A golden data folder older than the migrations would
 * migrate in each copy, and a migration that queues work (details, a rescan) makes the server busy mid-script.
 */
export async function golden(uiDir, log) {
  const media = join(home, `media-v${VERSION}`)
  const migration = readdirSync(join(repo, 'crates/lithium-server/migrations')).sort().at(-1)
  const key = tmdbKey()
  const data = join(home, `golden-v${VERSION}-${migration.replace(/\W+/g, '-')}${key ? '' : '-no-tmdb'}`)
  const meta = join(data, 'e2e.json')
  if (existsSync(meta)) {
    utimesSync(meta, new Date(), new Date())
    return { media, data, ...JSON.parse(readFileSync(meta, 'utf8')) }
  }
  const used = (dir) => statSync(join(home, dir, 'e2e.json'), { throwIfNoEntry: false })?.mtimeMs ?? 0
  const others = readdirSync(home).filter((dir) => dir.startsWith('golden-v')).sort((a, b) => used(b) - used(a))
  for (const old of others.slice(GOLDENS - 1)) rmSync(join(home, old), { recursive: true, force: true })
  if (!existsSync(join(media, '.done'))) {
    rmSync(media, { recursive: true, force: true })
    makeMedia(media)
    writeFileSync(join(media, '.done'), '')
  }
  sweepMedia(media)
  rmSync(data, { recursive: true, force: true })
  const server = await startServer(data, uiDir, { log })
  try {
    await setupOwner(server.url)
    const api = await session(server.url)
    if (key) await api.put('/settings/metadata', { tmdb_api_key: key })
    for (const [username, display_name] of [['rita', 'Rita'], ['sam', 'Sam']]) await api.post('/users', { username, display_name, password: PASSWORD })
    for (const [name, kind, folder] of [['Movies', 'movies', 'Movies'], ['TV Shows', 'shows', 'TV Shows'], ['Music', 'music', 'Music'], ['Clips', 'other', 'Clips']]) {
      await api.post('/libraries', { name, kind, folders: [join(media, folder)] })
    }
    await new Promise((r) => setTimeout(r, 3000))
    await waitIdle(api, { tmdb: !!key })
    const search = async (q) => {
      const found = await api.get(`/search?q=${encodeURIComponent(q)}`)
      return found.items ?? found
    }
    const movie = (await search('Night Sky')).find((i) => i.kind === 'movie')
    const artist = (await search('Daft Punk')).find((i) => i.kind === 'artist')
    const album = artist && (await api.get(`/items/${artist.id}/children`)).find((i) => i.title === 'Discovery')
    const ids = { movie: movie?.id, album: album?.id, artist: artist?.id, tmdb: !!key }
    writeFileSync(meta, JSON.stringify({ ...ids, migration }))
    return { media, data, ...ids }
  } finally {
    await server.stop()
  }
}

/** Removes the NFOs a script's "Fix match" left next to the shared media: the next library would believe them. */
export function sweepMedia(media) {
  for (const file of readdirSync(media, { recursive: true })) if (file.endsWith('.nfo')) rmSync(join(media, file), { force: true })
}

/** A fresh copy of the golden data folder for one script. */
export function copyGolden(data, to) {
  rmSync(to, { recursive: true, force: true })
  cpSync(data, to, { recursive: true })
  rmSync(join(to, 'e2e.json'), { force: true })
}
