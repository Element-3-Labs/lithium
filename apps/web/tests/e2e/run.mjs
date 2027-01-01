// Runs the e2e scripts, each against its own fresh server (a copy of the golden fixture, or a blank
// one), with the variables it expects. Chrome only unless BROWSERS says otherwise.
// Usage: node tests/e2e/run.mjs [options] [script or word …]   (none: all of them; a word: the scripts with it in their name)
//   --affected[=ref] only the scripts this checkout's changes need (lib/areas.mjs), since it left
//                    main, or since `ref`. `pnpm test:related` is this.
//   --all            every script, with --affected too
//   --force          also those that passed already: on this very code, or with --affected, on code
//                    that differs only by files they aren't about (lib/passed.mjs; never looked at on GitHub)
//   --list           says which scripts, and why, without running them
//   --jobs=N         how many at once (default: 3; 1 with E2E_HOME). The timed ones (`alone`) run last, by themselves.
//   --shard=I/N      the Ith (from 0) of N parts of the scripts, about as long as each other
//   --retry          runs a failed script once more, to tell a broken one from an unsteady one: both count as failed
//   --report=FILE    writes the results there, as JSON
// The server and the web UI are built once for each source, for every worktree (scripts/build-cache.mjs):
//   LITHIUM_BIN  a server binary to use instead
//   E2E_UI       with E2E_UI_READY: a web build to use instead
//   E2E_HOME     where the media, golden data and runs go, for one script at a time. By default they're
//                in ~/Library/Caches/lithium-e2e/slot-1 to 3 (elsewhere than a Mac, the temp folder), shared by all worktrees: never more than 3 scripts at once.
//   BROWSERS     chrome (default) or chrome,webkit; player also takes firefox (Playwright's: npx playwright-core install firefox)
import { execFileSync, spawn } from 'node:child_process'
import { copyFileSync, createReadStream, createWriteStream, existsSync, linkSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer as createHttpServer } from 'node:http'
import { basename, extname, join, normalize } from 'node:path'
import { PASSWORD, benchMedia, benchMusic, bin, copyGolden, freePort, golden, home, repo, session, setupOwner, startServer, running, sweepMedia, tmdbKey, waitIdle } from './fixture.mjs'
import { runAll } from './lib/parallel.mjs'
import { withLock } from '../../../../scripts/build-cache.mjs'

const web = join(repo, 'apps/web')
const browsers = process.env.BROWSERS ?? 'chrome'
const one = browsers.split(',')[0]

/**
 * What each script needs. `servers`: how many, each `golden` (the fixture) or `blank`; `env(ctx)`:
 * its variables; `after(ctx)`: once its servers stopped; `serverEnv()`: the servers' own; `app`: a separate web origin (a static server of the build) as APP_URL;
 * `skip`: why it can't run here; `minutes`: how long it may take (default: 15); `alone`: it measures
 * time, so nothing else runs meanwhile.
 */
const golden1 = { servers: ['golden'] }
/** Where a script's own stand-in for an outside service answers: the server is given it at its start, the script listens there. */
const standIn = `http://127.0.0.1:${await freePort()}`
const benchServer = {
  alone: true,
  servers: ['golden'],
  // The bench films play for seconds: their progress counts without the real 2-minute threshold.
  serverEnv: () => ({ LITHIUM_RESUME_SECONDS: '0' }),
  before: async (c, { films = true } = {}) => {
    const media = films ? benchMedia() : benchMusic()
    const api = await session(c.urls[0])
    if (films) await api.post('/libraries', { name: 'Bench films', kind: 'movies', folders: [join(media, 'Films')] })
    await api.post('/libraries', { name: 'Bench music', kind: 'music', folders: [join(media, 'Music')] })
    await new Promise((r) => setTimeout(r, 2000))
    // The files scanned is enough: a lookup service that's down (MusicBrainz) can't hold the benchmark.
    await waitIdle(api, { metadata: false })
  },
}
/** Downloads for real: the fixture, and a second server that seeds (lib/torrents.mjs), each on its own torrent port. */
const torrentServers = {
  servers: ['golden', 'owner'],
  serverEnv: () => ({ LITHIUM_TORRENT_LOCAL: 'true' }),
  env: (c) => ({ SEEDER_URL: c.urls[1], FILMS: join(c.out, 'films') }),
  before: async (c) => {
    mkdirSync(join(c.out, 'films'), { recursive: true })
    for (const url of c.urls) await (await session(url)).put('/settings/downloads', { port: await freePort() })
  },
}
const appletvApp = process.env.APPLETV_APP ?? join(repo, 'apps/appletv/ios/build/dd/Build/Products/Release-appletvsimulator/Lithium.app')
const iosApp = process.env.IOS_APP ?? join(repo, 'apps/ios/build/Build/Products/Debug-iphonesimulator/App.app')
const hasAppium = () => {
  try {
    return execFileSync('appium', ['driver', 'list', '--installed', '--json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).includes('xcuitest')
  } catch {
    return false
  }
}
/**
 * server-update's release, under E2E_HOME: a "newer" server's archive (its program starts this
 * build again), signed with a key made here as CI signs with Lithium's; the install folder the
 * server replaces; and the variables pointing the server at them (the script serves the release).
 */
const updateDir = join(home, 'server-update')
function updateRelease() {
  const version = '99.0.0'
  const triple = execFileSync('rustc', ['-vV'], { encoding: 'utf8' }).match(/host: (\S+)/)[1]
  const name = `lithium-server-${version}-${triple}`
  rmSync(updateDir, { recursive: true, force: true })
  for (const d of [join('pack', name), 'install', join('release', `v${version}`)]) mkdirSync(join(updateDir, d), { recursive: true })
  writeFileSync(join(updateDir, 'install', 'lithium-server'), 'the old program')
  writeFileSync(join(updateDir, 'pack', name, 'lithium-server'), `#!/bin/sh\nexec "${bin}" "$@"\n`, { mode: 0o755 })
  const archive = join(updateDir, 'release', `v${version}`, `${name}.tar.gz`)
  execFileSync('tar', ['-czf', archive, '-C', join(updateDir, 'pack'), name])
  const signer = (...args) => execFileSync('pnpm', ['--filter', 'desktop', 'exec', 'tauri', 'signer', ...args], { cwd: repo, stdio: 'ignore' })
  signer('generate', '--ci', '-p', 'e2e', '-w', join(updateDir, 'key'))
  signer('sign', '-f', join(updateDir, 'key'), '-p', 'e2e', archive)
  writeFileSync(join(updateDir, 'latest.json'), JSON.stringify({ version }))
  return { LITHIUM_RELEASES_URL: standIn, LITHIUM_UPDATE_KEY: readFileSync(join(updateDir, 'key.pub'), 'utf8').trim(), LITHIUM_INSTALL_DIR: join(updateDir, 'install') }
}
const base = (ctx) => ({ BASE_URL: ctx.urls[0], LITHIUM_URL: ctx.urls[0], BROWSERS: browsers, BROWSER: one, OUT_DIR: ctx.out, DB: join(ctx.dirs[0], 'lithium.db') })
const SCRIPTS = {
  'server-update': {
    servers: ['golden'],
    serverEnv: updateRelease,
    env: (c) => ({ RELEASES_PORT: new URL(standIn).port, UPDATE_DIR: updateDir, FILM: `s-${c.key}-${c.film}` }),
    // Rita sees the films, and watches one while the server updates.
    before: async (c) => {
      const api = await session(c.urls[0])
      const rita = (await api.get('/users')).find((u) => u.username === 'rita')
      await api.put(`/users/${rita.id}/libraries`, { library_ids: (await api.get('/libraries')).map((l) => l.id) })
      const found = await api.get('/search?q=Night%20Sky')
      c.film = (found.items ?? found).find((i) => i.kind === 'movie').id
      c.key = (await (await fetch(`${c.urls[0]}/api/v1/health`)).json()).public_key
    },
    after: () => rmSync(updateDir, { recursive: true, force: true }),
  },
  'activity-log': { servers: ['golden'], env: (c) => ({ ITEM: String(c.fixture.movie) }) },
  agents: golden1,
  'mcp-sign-in': golden1,
  assistant: { servers: ['golden'], env: (c) => ({ ITEM: String(c.fixture.movie), ALBUM: String(c.fixture.album) }) },
  // Its own film stays as it's named: TMDB is out of reach.
  'recap-translate': { servers: ['golden'], serverEnv: () => ({ LITHIUM_TMDB_URL: 'http://127.0.0.1:9' }) },
  // Its server reads a stand-in TMDB, served by the script.
  'assistant-admin': { servers: ['golden'] },
  'assistant-answers': { servers: ['golden'], serverEnv: () => ({ LITHIUM_TMDB_URL: process.env.E2E_TMDB_URL }), env: () => ({ TMDB_URL: process.env.E2E_TMDB_URL }) },
  'ai-matches': golden1,
  android: { skip: 'needs an Android device or emulator' },
  // The simulator build: `pnpm --filter appletv prebuild`, then the xcodebuild in lithium-tv-apps.yml; and `appium driver install xcuitest`.
  appletv: {
    servers: ['golden'],
    skip: !existsSync(appletvApp) ? `needs the Apple TV simulator build at ${appletvApp}` : !hasAppium() ? 'needs Appium with the XCUITest driver' : undefined,
    // Its film is a minute long: it resumes from any second, as a long one would past 2 minutes.
    serverEnv: () => ({ LITHIUM_RESUME_SECONDS: '0' }),
    env: (c) => ({ SERVER: c.hosts[0], USER_NAME: 'alex', USER_PASSWORD: PASSWORD, OUT: c.out, APPLETV_APP: appletvApp }),
  },
  // Side by side: the web in TV mode and the Apple TV app (needs the same as appletv, and Chrome).
  'appletv-parity': {
    servers: ['golden'],
    app: true,
    skip: !existsSync(appletvApp) ? `needs the Apple TV simulator build at ${appletvApp}` : !hasAppium() ? 'needs Appium with the XCUITest driver' : undefined,
    // Its film is a minute long: it resumes from any second, as a long one would past 2 minutes.
    serverEnv: () => ({ LITHIUM_RESUME_SECONDS: '0' }),
    env: (c) => ({ SERVER: c.hosts[0], USER_NAME: 'alex', USER_PASSWORD: PASSWORD, OUT: c.out, APPLETV_APP: appletvApp }),
  },
  appmode: { servers: ['golden'], app: true, env: (c) => ({ SERVER: c.hosts[0], OUT: c.out, USER_NAME: 'alex', USER_PASSWORD: PASSWORD }) },
  'arr-import': { servers: ['golden'], env: (c) => ({ FOLDER: join(c.out, 'arr-folder') }), before: (c) => mkdirSync(join(c.out, 'arr-folder'), { recursive: true }) },
  backups: { servers: ['golden', 'blank-restart'], dav: true, env: (c) => ({ NEW_URL: c.urls[1], DAV_URL: c.dav }) },
  calendar: golden1,
  cast: { servers: ['golden'], env: (c) => ({ ITEM: String(c.fixture.movie) }) },
  // A stand-in Sonos (never a real one), named to the server at start; no SSDP on the real network.
  'cast-speaker': {
    servers: ['golden'],
    serverEnv: () => ({ LITHIUM_DLNA_RENDERERS: `${process.env.E2E_SPEAKER_URL}/xml/device_description.xml`, LITHIUM_DISCOVERY: 'false' }),
    env: () => ({ SPEAKER_URL: process.env.E2E_SPEAKER_URL }),
  },
  dictation: golden1,
  // Built without Lithium's TMDB key: Discover reads TMDB through the server.
  'discover-server-key': { servers: ['golden'], keylessUi: true },
  discover: golden1,
  'download-plan': golden1,
  'description-language': {
    servers: ['golden'],
    env: (c) => ({ MOVIE: String(c.heat) }),
    before: async (c) => {
      const api = await session(c.urls[0])
      const sam = (await api.get('/users')).find((u) => u.username === 'sam')
      await api.put(`/users/${sam.id}/libraries`, { library_ids: (await api.get('/libraries')).map((l) => l.id) })
      const found = await api.get('/search?q=Heat')
      c.heat = (found.items ?? found).find((i) => i.kind === 'movie' && i.title === 'Heat').id
    },
  },
  // Heat and the Discovery album; Sam (who sees no library in the golden data) gets them all.
  downloads: {
    servers: ['golden'],
    env: (c) => ({ MOVIE: String(c.heat), MOVIE_FILE: join(c.fixture.media, 'Movies/Heat (1995)/Heat (1995).mp4'), ALBUM: String(c.fixture.album) }),
    before: async (c) => {
      const api = await session(c.urls[0])
      const sam = (await api.get('/users')).find((u) => u.username === 'sam')
      await api.put(`/users/${sam.id}/libraries`, { library_ids: (await api.get('/libraries')).map((l) => l.id) })
      const found = await api.get('/search?q=Heat')
      c.heat = (found.items ?? found).find((i) => i.kind === 'movie' && i.title === 'Heat').id
    },
  },
  equalizer: { servers: ['golden'], env: () => ({ LIBRARY: 'Music' }) },
  'equalizer-iphone': benchServer,
  'iphone-music': { ...benchServer, app: true, env: (c) => ({ SERVER: c.hosts[0], USER_NAME: 'alex', USER_PASSWORD: PASSWORD }) },
  // The simulator build: `pnpm --filter ios build`.
  'iphone-background': { ...benchServer, before: (c) => benchServer.before(c, { films: false }), minutes: 20, skip: !existsSync(iosApp) ? `needs the iPhone simulator build at ${iosApp}` : undefined, env: () => ({ IOS_APP: iosApp }) },
  'iphone-membrane': { ...benchServer, skip: !existsSync(iosApp) ? `needs the iPhone simulator build at ${iosApp}` : undefined, env: () => ({ IOS_APP: iosApp }) },
  'iphone-video-read-ahead': { ...benchServer, skip: !existsSync(iosApp) ? `needs the iPhone simulator build at ${iosApp}` : undefined, env: () => ({ IOS_APP: iosApp }) },
  // A library of 80 films, each with its own poster.jpg (links to one fixture film and cover: no copies).
  memory: {
    servers: ['golden'],
    env: () => ({ LIBRARY: 'Films' }),
    before: async (c) => {
      const films = join(c.out, 'films')
      for (let n = 1; n <= 80; n++) {
        const dir = join(films, `Film ${n} (${1950 + n})`)
        mkdirSync(dir, { recursive: true })
        linkSync(join(c.fixture.media, 'Movies/Heat (1995)/Heat (1995).mp4'), join(dir, `Film ${n} (${1950 + n}).mp4`))
        linkSync(join(c.fixture.media, 'Music/Daft Punk/Discovery/cover.jpg'), join(dir, 'poster.jpg'))
      }
      const api = await session(c.urls[0])
      await api.post('/libraries', { name: 'Films', kind: 'movies', folders: [films] })
      await new Promise((r) => setTimeout(r, 2000))
      await waitIdle(api, { tmdb: false })
    },
  },
  feedback: golden1,
  // The usage count goes to the script's stand-in for lithium.stream, checked every 2 seconds; every other script's server has it off.
  'usage-count': { servers: ['golden'], serverEnv: () => ({ LITHIUM_USAGE: 'on', LITHIUM_USAGE_URL: `${standIn}/api/usage`, LITHIUM_USAGE_DELAY: '2' }), env: () => ({ USAGE_PORT: new URL(standIn).port }) },
  // A film with a trailer file beside it (links to the fixture's Heat: no copies), in its own library.
  trailer: {
    servers: ['golden'],
    before: async (c) => {
      const dir = join(c.out, 'films', 'Dusk (2001)')
      mkdirSync(dir, { recursive: true })
      for (const name of ['Dusk (2001).mp4', 'Dusk (2001)-trailer.mp4']) linkSync(join(c.fixture.media, 'Movies/Heat (1995)/Heat (1995).mp4'), join(dir, name))
      const api = await session(c.urls[0])
      await api.post('/libraries', { name: 'Films', kind: 'movies', folders: [join(c.out, 'films')] })
      await new Promise((r) => setTimeout(r, 2000))
      await waitIdle(api, { tmdb: false })
    },
  },
  // The Tizen build (apps/tizen/build, git-ignored), opened from file://.
  filemode: {
    servers: ['golden'],
    env: (c) => ({ SERVER: c.hosts[0], START_URL: `file://${join(repo, 'apps/tizen/build/index.html')}`, OUT: c.out, USER_NAME: 'alex', USER_PASSWORD: PASSWORD }),
    before: () => execFileSync('sh', [join(repo, 'apps/tizen/build.sh')], { stdio: 'ignore' }),
  },
  'first-launch': { servers: ['blank'], env: (c) => ({ MEDIA_DIR: c.fixture.media }) },
  genres: { servers: ['golden'], env: () => ({ LIBRARY: 'Music' }) },
  // An indexer, so Settings → Indexers offers its search (the script stubs what it finds).
  grab: { servers: ['golden'], before: async (c) => (await session(c.urls[0])).post('/indexers', { name: 'Test', kind: 'torznab', url: 'http://127.0.0.1:9/api' }) },
  'indexer-sharing': { servers: ['golden'], before: async (c) => (await session(c.urls[0])).post('/indexers', { name: 'Test', kind: 'torznab', url: 'http://127.0.0.1:9/api' }) },
  'indexer-media': { servers: ['golden'], before: async (c) => (await session(c.urls[0])).post('/indexers', { name: 'Test', kind: 'torznab', url: 'http://127.0.0.1:9/api' }) },
  'library-indexers': { servers: ['golden'], before: async (c) => (await session(c.urls[0])).post('/indexers', { name: 'Test', kind: 'torznab', url: 'http://127.0.0.1:9/api' }) },
  home: golden1,
  // Its server reads a stand-in TMDB, served by the script.
  'import-media': { servers: ['golden'], serverEnv: () => ({ LITHIUM_TMDB_URL: process.env.E2E_TMDB_URL }), env: (c) => ({ TMDB_URL: process.env.E2E_TMDB_URL, MEDIA: c.fixture.media }) },
  'indexer-catalog': golden1,
  'instant-music': { servers: ['golden'], env: () => ({ LIBRARY: 'Music' }) },
  history: { servers: ['golden'], env: (c) => ({ ITEM: String(c.fixture.movie) }) },
  collections: { servers: ['golden'], env: (c) => ({ ITEM: String(c.fixture.movie) }) },
  'edit-metadata': { servers: ['golden'], env: (c) => ({ ITEM: String(c.fixture.movie) }) },
  'optimized-versions': { servers: ['golden'], env: (c) => ({ ITEM: String(c.fixture.movie) }) },
  sonic: { servers: ['golden'], env: (c) => ({ ARTIST: String(c.fixture.artist) }) },
  // Sam and Rita watch every library.
  together: {
    servers: ['golden'],
    env: (c) => ({ ITEM: String(c.fixture.movie) }),
    before: async (c) => {
      const api = await session(c.urls[0])
      const libraries = (await api.get('/libraries')).map((l) => l.id)
      for (const user of (await api.get('/users')).filter((u) => ['sam', 'rita'].includes(u.username))) await api.put(`/users/${user.id}/libraries`, { library_ids: libraries })
    },
  },
  // Sam watches every library.
  'parental-controls': {
    servers: ['golden'],
    env: (c) => ({ ITEM: String(c.fixture.movie) }),
    before: async (c) => {
      const api = await session(c.urls[0])
      const sam = (await api.get('/users')).find((u) => u.username === 'sam')
      await api.put(`/users/${sam.id}/libraries`, { library_ids: (await api.get('/libraries')).map((l) => l.id) })
    },
  },
  'skip-intro': {
    servers: ['golden'],
    // Two episodes sharing an intro (seed 7) and credits (seed 8) in pink noise; the rest differs.
    before: async (c) => {
      const season = join(c.out, 'Noise Show/Season 01')
      mkdirSync(season, { recursive: true })
      // Lossless audio: an AAC encoder may store pure noise as "noise here", which no two episodes share.
      const episode = (name, parts) => {
        const total = parts.reduce((sum, [, seconds]) => sum + seconds, 0)
        const inputs = parts.flatMap(([seed, seconds]) => ['-f', 'lavfi', '-i', `anoisesrc=d=${seconds}:c=pink:seed=${seed}:a=0.5`])
        const audio = parts.map((_, n) => `[${n}:a]`).join('')
        execFileSync('ffmpeg', ['-v', 'error', '-y', ...inputs, '-f', 'lavfi', '-i', `testsrc=d=${total}:s=320x240:r=24`, '-filter_complex', `${audio}concat=n=${parts.length}:v=0:a=1[a]`, '-map', `${parts.length}:v`, '-map', '[a]', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'flac', '-shortest', '-movflags', '+faststart', join(season, name)])
      }
      episode('Noise Show - S01E01.mp4', [[11, 20], [7, 25], [12, 70], [8, 25]])
      episode('Noise Show - S01E02.mp4', [[21, 10], [7, 25], [22, 85], [8, 25]])
      const api = await session(c.urls[0])
      c.show = (await api.post('/libraries', { name: 'Noise', kind: 'shows', folders: [c.out] })).id
      await waitIdle(api, { tmdb: false })
    },
    env: (c) => ({ SHOW: String(c.show) }),
  },
  jobs: golden1,
  'settings-nav': golden1,
  // lithium.stream's /open page, from the built site.
  'share-links': { servers: ['golden'], before: () => execFileSync('npx', ['astro', 'build'], { cwd: join(repo, 'apps/site'), stdio: 'ignore' }) },
  // The Lithium Server app's window, built as the app ships it.
  'server-app-jobs': {
    servers: ['golden'],
    serverEnv: () => ({ LITHIUM_MANAGER_SECRET: 'e2e-launch' }),
    env: () => ({ MANAGER_SECRET: 'e2e-launch' }),
    before: () => execFileSync('npx', ['vite', 'build', '--mode', 'server-app'], { cwd: join(repo, 'apps/web'), stdio: 'ignore' }),
  },
  logs: { servers: ['golden'], env: (c) => ({ DATA_DIR: c.dirs[0] }) },
  languages: { servers: ['blank'] },
  'library-icons': { servers: ['golden'], env: () => ({ LIBRARY: 'Movies' }) },
  // Alex's server (golden) and Den, a friend's (blank) with Dusk and 60 more films, and their posters, in its "Films", and an album in its "Tunes". Sam sees Movies here.
  'linked-servers': {
    servers: ['golden', 'owner'],
    // Its films are seconds long: they resume from any second, as long ones would past 2 minutes.
    serverEnv: () => ({ LITHIUM_RESUME_SECONDS: '0' }),
    env: (c) => ({ HOME_URL: c.urls[0], FRIEND_URL: c.urls[1] }),
    // What it downloads lands in the media every script shares: gone again at the end.
    after: (c) => {
      for (const file of readdirSync(c.fixture.media, { recursive: true })) if (c.had && !c.had.has(file)) rmSync(join(c.fixture.media, file), { recursive: true, force: true })
    },
    before: async (c) => {
      c.had = new Set(readdirSync(c.fixture.media, { recursive: true }))
      // Enough films for the copy's progress to be seen.
      for (const name of ['Dusk (2001)', ...Array.from({ length: 60 }, (_, n) => `Zenith ${n + 1} (2001)`)]) {
        const dir = join(c.out, 'den-films', name)
        mkdirSync(dir, { recursive: true })
        linkSync(join(c.fixture.media, 'Movies/Heat (1995)/Heat (1995).mp4'), join(dir, `${name}.mp4`))
        // Den's own poster (no provider has it): Alex's server shows it, fetched from Den.
        linkSync(join(c.fixture.media, 'Music/Daft Punk/Discovery/cover.jpg'), join(dir, 'poster.jpg'))
      }
      const songs = join(c.out, 'den-tunes', 'Nova', 'First Light')
      mkdirSync(songs, { recursive: true })
      for (const [n, title] of ['Dawn', 'Noon', 'Night'].entries()) {
        execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `sine=frequency=${330 + n * 110}:duration=20`, '-metadata', 'artist=Nova', '-metadata', 'album=First Light', '-metadata', `title=${title}`, '-metadata', `track=${n + 1}`, join(songs, `0${n + 1} - ${title}.flac`)])
      }
      const den = await session(c.urls[1])
      await den.put('/settings/server', { name: 'Den' })
      await den.post('/libraries', { name: 'Tunes', kind: 'music', folders: [join(c.out, 'den-tunes')] })
      await den.post('/libraries', { name: 'Films', kind: 'movies', folders: [join(c.out, 'den-films')] })
      await new Promise((r) => setTimeout(r, 2000))
      await waitIdle(den, { tmdb: false })
      const home = await session(c.urls[0])
      const sam = (await home.get('/users')).find((u) => u.username === 'sam')
      const movies = (await home.get('/libraries')).find((l) => l.name === 'Movies')
      await home.put(`/users/${sam.id}/libraries`, { library_ids: [movies.id] })
    },
  },
  library: golden1,
  'select-many': golden1,
  matches: golden1,
  models: golden1,
  // Its episodes are seconds long: they resume from any second, as long ones would past 2 minutes.
  multiserver: { servers: ['golden', 'first-episode'], serverEnv: () => ({ LITHIUM_RESUME_SECONDS: '0' }), env: (c) => ({ A_URL: c.urls[0], B_URL: c.urls[1] }), before: async (c) => {
      // Named here: by default a server takes the machine's name.
      await (await session(c.urls[0])).put('/settings/server', { name: 'Den' })
      await (await session(c.urls[1])).put('/settings/server', { name: 'Claudy' })
    },
  },
  music: golden1,
  'music-apps': golden1,
  // Stand-in Jellyfin and Navidrome (never real ones), at the addresses the script enters.
  'music-imports': { servers: ['golden'], env: () => ({ JELLYFIN_URL: process.env.E2E_JELLYFIN_URL, NAVIDROME_URL: process.env.E2E_NAVIDROME_URL }) },
  // It starts its own servers; this one only holds a port.
  configuration: { servers: ['blank'], env: (c) => ({ UI_DIR: c.ui }) },
  'plex-sync': golden1,
  'plex-import': { servers: ['golden'], serverEnv: () => ({ LITHIUM_PLEX_TV: standIn }), env: () => ({ PLEX_PORT: new URL(standIn).port }) },
  'nearby-prompt': { servers: ['golden'], app: true, env: (c) => ({ SERVER: c.urls[0], USER_NAME: 'alex', USER_PASSWORD: PASSWORD }) },
  'local-network': { servers: ['golden'], app: true, env: (c) => ({ SERVER: c.hosts[0], OUT: c.out, USER_NAME: 'alex', USER_PASSWORD: PASSWORD }) },
  'desktop-updates': { servers: ['golden'], app: true, env: (c) => ({ SERVER: c.urls[0], USER_NAME: 'alex', USER_PASSWORD: PASSWORD }) },
  'discord-presence': { servers: ['golden'], app: true, env: (c) => ({ SERVER: c.urls[0], USER_NAME: 'alex', USER_PASSWORD: PASSWORD, LIBRARY: 'Music' }) },
  // The script stops its server, at the end.
  'tray-player': { servers: ['golden'], app: true, env: (c) => ({ SERVER: c.urls[0], SERVER_PID: String(c.pids[0]), USER_NAME: 'alex', USER_PASSWORD: PASSWORD, ALBUM: String(c.fixture.album) }) },
  'notification-channels': golden1,
  'server-channels': { servers: ['golden'], env: (c) => ({ FOLDER: join(c.out, 'fresh'), MEDIA: c.fixture.media }), before: (c) => mkdirSync(join(c.out, 'fresh'), { recursive: true }) },
  // Its server reaches nothing on the internet (a proxy that refuses): titles have only what their files say.
  // New titles are told after 2 quiet seconds instead of 10 minutes.
  'move-library': {
    servers: ['owner'],
    serverEnv: () => ({ HTTPS_PROXY: 'http://127.0.0.1:9' }),
    env: (c) => ({ FOLDER: join(c.out, 'media'), MEDIA: c.fixture.media }),
  },
  'new-titles': {
    servers: ['owner'],
    serverEnv: () => ({ HTTPS_PROXY: 'http://127.0.0.1:9', LITHIUM_NOTIFY_QUIET_SECS: '2' }),
    env: (c) => ({ FOLDER: join(c.out, 'media'), MEDIA: c.fixture.media }),
  },
  // Its shows and songs are made from the fixture's clip and ffmpeg, in an empty folder.
  'one-of-each': { servers: ['owner'], serverEnv: () => ({ HTTPS_PROXY: 'http://127.0.0.1:9' }), env: (c) => ({ FOLDER: join(c.out, 'media'), MEDIA: c.fixture.media }) },
  notifications: { servers: ['golden'], env: () => ({ LIBRARY: 'Music' }) },
  'now-playing': golden1,
  'now-playing-gestures': golden1,
  'now-playing-transitions': golden1,
  'no-cover-player': golden1,
  'queue-cover': golden1,
  'spectrum-player': golden1,
  'night-drive': golden1,
  'waves-player': golden1,
  'vinyl-player': golden1,
  'now-playing-membrane': { servers: ['golden'], env: () => ({ LIBRARY: 'Music' }) },
  offline: golden1,
  'one-at-a-time': { servers: ['golden'], env: () => ({ LIBRARY: 'Music' }) },
  // MusicBrainz and the Cover Art Archive are the script's own stand-in.
  'lossless-covers': { servers: ['golden'], serverEnv: () => ({ LITHIUM_MUSICBRAINZ_URL: standIn, LITHIUM_COVER_ART_URL: standIn }), env: () => ({ MUSICBRAINZ_PORT: new URL(standIn).port }) },
  matching: { servers: ['golden'], env: (c) => ({ MEDIA: c.fixture.media }) },
  // Its own films, copies made by the script: it moves files for real.
  organize: { servers: ['golden'], env: (c) => ({ MEDIA: c.fixture.media }) },
  overview: golden1,
  'own-artwork': { servers: ['golden'], env: (c) => ({ MEDIA: c.fixture.media }) },
  'palette-catalog': golden1,
  palette: { servers: ['golden'], env: () => ({ TITLE: 'Night Sky', ALBUM: 'Discovery' }) },
  'phone-apps': { servers: ['golden'], app: true, env: (c) => ({ SERVER: c.hosts[0], OUT: c.out, USER_NAME: 'alex', USER_PASSWORD: PASSWORD }) },
  car: { servers: ['golden'], app: true, env: (c) => ({ SERVER: c.hosts[0], OUT: c.out, USER_NAME: 'alex', USER_PASSWORD: PASSWORD }) },
  haptics: { servers: ['golden'], app: true, env: (c) => ({ SERVER: c.hosts[0], BASE_URL: c.urls[0], OUT: c.out, USER_NAME: 'alex', USER_PASSWORD: PASSWORD }) },
  'phone-settings': golden1,
  profiles: { servers: ['golden', 'owner'], env: (c) => ({ A_URL: c.urls[0], B_URL: c.urls[1] }) },
  'phone-shell': golden1,
  // The playback benchmark: a long film and an album, in their own libraries (lib/network.mjs).
  'playback-direct': benchServer,
  'playback-converted': benchServer,
  'playback-audio': benchServer,
  // Its film is 6 minutes long: it resumes from any second, as a long one would past 2 minutes.
  'playback-offline': { ...benchServer, serverEnv: () => ({ LITHIUM_RESUME_SECONDS: '0' }), app: true, env: (c) => ({ SERVER: c.hosts[0] }) },
  player: { servers: ['golden'], env: (c) => ({ MOVIE: String(c.fixture.movie) }) },
  'player-rotate': { servers: ['golden'] },
  'play-menu': { servers: ['golden'], env: (c) => ({ MOVIE: String(c.fixture.movie) }) },
  // MusicBrainz is the script's own stand-in, which the server asks for the page.
  'no-tracking': { servers: ['golden'], serverEnv: () => ({ LITHIUM_MUSICBRAINZ_URL: standIn }), env: () => ({ MUSICBRAINZ_PORT: new URL(standIn).port }) },
  'search-filters': { servers: ['golden'], serverEnv: () => ({ LITHIUM_MUSICBRAINZ_URL: standIn }), env: () => ({ MUSICBRAINZ_PORT: new URL(standIn).port }) },
  // MusicBrainz is the script's own stand-in (and routed in its browser).
  'artist-requests': { servers: ['golden'], serverEnv: () => ({ LITHIUM_MUSICBRAINZ_URL: standIn }), env: () => ({ MUSICBRAINZ_PORT: new URL(standIn).port }) },
  'wake-pause': { servers: ['golden'], env: (c) => ({ ITEM: String(c.fixture.movie) }) },
  'wanted-add': {
    servers: ['golden'],
    serverEnv: () => ({ LITHIUM_MUSICBRAINZ_URL: standIn }),
    env: (c) => ({ ARTIST: String(c.fixture.artist), MUSICBRAINZ_PORT: new URL(standIn).port }),
  },
  // Its server downloads from, and runs models with, the stand-in Hugging Face and llama-server.
  'local-models': {
    servers: ['golden'],
    serverEnv: () => ({ LITHIUM_HUGGING_FACE_URL: process.env.E2E_LOCAL_AI_URL, LITHIUM_LOCAL_AI_URL: process.env.E2E_LOCAL_AI_URL, LITHIUM_LOCAL_AI_KEY: 'e2e-local' }),
    env: () => ({ LOCAL_AI_URL: process.env.E2E_LOCAL_AI_URL }),
  },
  'subtitle-timing': golden1,
  playlists: golden1,
  // Two short videos, Clip 1 and Clip 2 (the fixture's Clips library has one).
  queue: {
    servers: ['golden'],
    env: (c) => ({ CLIPS: join(c.out, 'clips') }),
    before: (c) => {
      mkdirSync(join(c.out, 'clips'), { recursive: true })
      for (const n of [1, 2]) copyFileSync(join(c.fixture.media, 'Clips/Sunset clip.mp4'), join(c.out, 'clips', `Clip ${n}.mp4`))
    },
  },
  'minimized-video': {
    servers: ['golden'],
    env: (c) => ({ CLIPS: join(c.out, 'clips') }),
    before: (c) => {
      mkdirSync(join(c.out, 'clips'), { recursive: true })
      for (const n of [1, 2]) copyFileSync(join(c.fixture.media, 'Clips/Sunset clip.mp4'), join(c.out, 'clips', `Clip ${n}.mp4`))
    },
  },
  // Eight one-minute AVI videos (Xvid and MP3, as old files are: the server converts them), large
  // enough that a skipped one is still downloading.
  // Its segment requests are held unanswered by the script (a proxy that lost them).
  'playback-stuck': benchServer,
  'player-waits': benchServer,
  'subtitles-ahead': golden1,
  // The tvOS simulator build (see appletv); no Appium: signed in through the app's test defaults.
  'appletv-read-ahead': { ...benchServer, skip: !existsSync(appletvApp) ? `needs the Apple TV simulator build at ${appletvApp}` : undefined, env: () => ({ APPLETV_APP: appletvApp }) },
  'appletv-steady': { ...benchServer, skip: !existsSync(appletvApp) ? `needs the Apple TV simulator build at ${appletvApp}` : undefined, env: () => ({ APPLETV_APP: appletvApp }) },
  'home-address': { ...golden1, app: true, env: (c) => ({ SERVER: c.hosts[0] }) },
  'video-skip': {
    servers: ['golden'],
    env: (c) => ({ VIDEOS: join(c.out, 'videos') }),
    before: (c) => {
      mkdirSync(join(c.out, 'videos'), { recursive: true })
      const first = join(c.out, 'videos', 'Video 1.avi')
      execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=1280x720:d=60', '-f', 'lavfi', '-i', 'anoisesrc=d=60', '-c:v', 'mpeg4', '-b:v', '6M', '-c:a', 'libmp3lame', '-shortest', first])
      for (let n = 2; n <= 8; n++) copyFileSync(first, join(c.out, 'videos', `Video ${n}.avi`))
    },
  },
  remember: { servers: ['golden'], env: () => ({ LIBRARY: 'Music' }) },
  'release-to-library': torrentServers,
  'plex-rescan': torrentServers,
  remote: golden1,
  'remove-completed': golden1,
  'downloads-fix': golden1,
  'downloads-queue': golden1,
  'downloads-organize': golden1,
  'downloads-keys': golden1,
  requests: golden1,
  'server-down': golden1,
  // Its server sends plays to the stand-in listening services (never the real ones).
  scrobbling: {
    servers: ['golden'],
    serverEnv: () => {
      const fake = process.env.E2E_LISTENING_URL
      return { LITHIUM_LISTENBRAINZ_URL: fake, LITHIUM_LASTFM_URL: `${fake}/lastfm`, LITHIUM_LASTFM_AUTH_URL: `${fake}/lastfm-approve`, LITHIUM_LASTFM_KEY: 'e2e-key', LITHIUM_LASTFM_SECRET: 'e2e-secret' }
    },
  },
  // OMDb is the script's own stand-in, at the address the server was given.
  scores: { servers: ['golden'], serverEnv: () => ({ LITHIUM_OMDB_URL: standIn }), env: () => ({ OMDB_PORT: new URL(standIn).port }) },
  shares: { skip: 'needs an SMB share (SMB_URL, SMB_USER, SMB_PASSWORD)' },
  // Its server syncs with the stand-in Trakt (never the real one).
  'watch-history': {
    servers: ['golden'],
    serverEnv: () => ({ LITHIUM_TRAKT_URL: process.env.E2E_TRAKT_URL, LITHIUM_TRAKT_ID: 'e2e-id', LITHIUM_TRAKT_SECRET: 'e2e-secret' }),
    env: () => ({ TRAKT_URL: process.env.E2E_TRAKT_URL }),
  },
  sidebar: { servers: ['golden'], before: sidebarFixture },
  'sign-in-code': { servers: ['golden'], app: true, env: (c) => ({ SERVER: c.hosts[0] }) },
  signout: { servers: ['golden'], app: true, env: (c) => ({ SERVER: c.hosts[0] }) },
  'setup-skip': { servers: ['blank'] },
  splash: golden1,
  thumbhash: golden1,
  smoke: { servers: ['blank'], env: (c) => ({ MEDIA_DIR: c.fixture.media }) },
  // Its own torrent port: another Lithium on this machine may hold the default one.
  streaming: { servers: ['golden'], serverEnv: torrentServers.serverEnv, env: (c) => ({ TMDB_KEY: c.fixture.tmdbKey }), before: async (c) => (await session(c.urls[0])).put('/settings/downloads', { port: await freePort() }) },
  'torrent-drop': { servers: ['golden'] },
  // OpenSubtitles is the script's own stand-in; a film arrives from a real (local) download.
  subtitles: {
    ...torrentServers,
    serverEnv: () => ({ ...torrentServers.serverEnv(), LITHIUM_OPENSUBTITLES_URL: standIn }),
    env: (c) => ({ ...torrentServers.env(c), SUBTITLES_PORT: new URL(standIn).port }),
  },
  'torrent-client': torrentServers,
  'download-rules': torrentServers,
  // A minute of the checks' schedule lasts a second.
  'wanted-episodes': {
    ...torrentServers,
    serverEnv: () => ({ ...torrentServers.serverEnv(), LITHIUM_MONITOR_MINUTE_SECONDS: '1', LITHIUM_NOTIFY_QUIET_SECS: '10' }),
    env: (c) => ({ ...torrentServers.env(c), SERIES: join(c.out, 'films') }),
  },
  // B is stopped and started again by the script (its data folder and the UI to serve).
  'user-sync': { servers: ['golden', 'first-episode'], env: (c) => ({ A_URL: c.urls[0], B_URL: c.urls[1], B_DIR: c.dirs[1], UI_DIR: c.ui }), before: async (c) => {
      await (await session(c.urls[0])).put('/settings/server', { name: 'Den' })
      await (await session(c.urls[1])).put('/settings/server', { name: 'Claudy' })
    },
  },
  // Den (golden) and Claudy, with only the Discovery album, its covers and names from the files.
  'server-off': {
    servers: ['golden', 'owner'],
    env: (c) => ({ A_URL: c.urls[0], B_URL: c.urls[1], ALBUM_B: String(c.albumB) }),
    before: async (c) => {
      await (await session(c.urls[0])).put('/settings/server', { name: 'Den' })
      const b = await session(c.urls[1])
      await b.put('/settings/server', { name: 'Claudy' })
      await b.post('/libraries', { name: 'Songs', kind: 'music', folders: [join(c.fixture.media, 'Music/Daft Punk')] })
      for (let i = 0; i < 120 && !c.albumB; i++) {
        await new Promise((r) => setTimeout(r, 250))
        const [library] = await b.get('/libraries')
        c.albumB = (await b.get(`/libraries/${library.id}/playable`))[0]?.album_id
      }
    },
  },
  'stopped-session': { servers: ['golden'] },
  'volume-leveling': { servers: ['golden'], env: (c) => ({ ALBUM: String(c.fixture.album) }) },
  voice: golden1,
  whatsapp: golden1,
}

/** Sidebar: 8 libraries (Lib 1…Lib 8, in place of the golden ones) and 8 pinned playlists. */
async function sidebarFixture(c) {
  const api = await session(c.urls[0])
  for (const library of await api.get('/libraries')) await api.del(`/libraries/${library.id}`)
  for (let i = 1; i <= 8; i++) {
    const folder = join(c.out, `lib-${i}`)
    mkdirSync(folder, { recursive: true })
    await api.post('/libraries', { name: `Lib ${i}`, kind: 'movies', folders: [folder] })
    const playlist = await api.post('/playlists', { name: `Pinned ${i}` })
    await api.patch(`/playlists/${playlist.id}/me`, { pinned: true })
  }
}

/** A web origin of its own serving the build (as the TV and desktop shells do); other paths get the app. */
async function preview(ui) {
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' }
  const server = createHttpServer((req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^([/\\])+/, '')
    let file = join(ui, path)
    if (!file.startsWith(ui) || !existsSync(file) || statSync(file).isDirectory()) file = join(ui, 'index.html')
    res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' })
    createReadStream(file).pipe(res)
  })
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
  return { url: `http://127.0.0.1:${server.address().port}`, stop: () => server.close() }
}

async function dav(dir) {
  const port = await freePort()
  mkdirSync(join(dir, 'lithium'), { recursive: true })
  const child = spawn('rclone', ['serve', 'webdav', dir, '--addr', `127.0.0.1:${port}`], { stdio: 'ignore' })
  children.add(child)
  await new Promise((r) => setTimeout(r, 1500))
  return { url: `http://127.0.0.1:${port}/lithium`, stop: () => child.kill() }
}

async function runOne(name, ui, fixture) {
  // Not listed: the golden fixture and the usual variables.
  const spec = SCRIPTS[name] ?? golden1
  if (spec.skip) return { name, result: 'skipped', note: spec.skip }
  if (spec.keylessUi) ui = process.env.E2E_UI_NO_TMDB
  const out = join(home, 'runs', name)
  rmSync(out, { recursive: true, force: true })
  mkdirSync(out, { recursive: true })
  const log = createWriteStream(join(out, 'server.log'))
  const started = []
  const stops = []
  let ctx
  try {
    for (const [i, kind] of spec.servers.entries()) {
      const dir = join(out, `data-${i}`)
      if (kind === 'golden') copyGolden(fixture.data, dir)
      const server = await startServer(dir, ui, { log, restart: kind === 'blank-restart', env: { LITHIUM_USAGE: 'off', ...spec.serverEnv?.() } })
      stops.push(server.stop)
      if (kind === 'owner' || kind === 'first-episode') await setupOwner(server.url)
      if (kind === 'first-episode') {
        const api = await session(server.url)
        await api.post('/libraries', { name: 'TV Shows', kind: 'shows', folders: [join(fixture.media, 'first-episode')] })
        await new Promise((r) => setTimeout(r, 2000))
        await waitIdle(api)
      }
      started.push(server)
    }
    ctx = { urls: started.map((s) => s.url), hosts: started.map((s) => `localhost:${s.port}`), dirs: started.map((s) => s.dataDir), pids: started.map((s) => s.process.pid), out, fixture, ui }
    if (spec.app) {
      const app = await preview(ui)
      stops.push(app.stop)
      ctx.app = app.url
    }
    if (spec.dav) {
      const d = await dav(join(out, 'dav'))
      stops.push(d.stop)
      ctx.dav = d.url
    }
    await spec.before?.(ctx)
    const env = { ...process.env, ...base(ctx), ...(ctx.app ? { APP_URL: ctx.app } : {}), ...spec.env?.(ctx) }
    const started_at = Date.now()
    const code = await new Promise((ok) => {
      const child = spawn('node', [join('tests/e2e', `${name}.mjs`)], { cwd: web, env, stdio: ['ignore', 'pipe', 'pipe'] })
      children.add(child)
      const script = createWriteStream(join(out, 'script.log'))
      child.stdout.pipe(script)
      child.stderr.pipe(script)
      const timer = setTimeout(() => child.kill('SIGKILL'), (spec.minutes ?? 15) * 60_000)
      child.on('exit', (c) => {
        clearTimeout(timer)
        children.delete(child)
        ok(c)
      })
    })
    const seconds = Math.round((Date.now() - started_at) / 1000)
    return { name, result: code === 0 ? 'passed' : 'failed', seconds, note: `${seconds}s, logs in ${out}`, log: join(out, 'script.log') }
  } catch (e) {
    return { name, result: 'failed', note: `setup: ${e.message}` }
  } finally {
    for (const stop of stops.reverse()) await stop()
    if (ctx) spec.after?.(ctx)
    sweepMedia(fixture.media)
    log.end()
  }
}

// Started by a person: says what to run, and starts this file again for each script, in a slot of its own.
if (!process.env.E2E_SCRIPT) process.exit(await runAll(SCRIPTS, golden1))

// Told to stop, or the runner is gone: nothing started here stays behind.
const children = new Set()
const quit = () => {
  for (const child of children) child.kill('SIGKILL')
  for (const server of running) {
    server.stopped = true
    server.process.kill('SIGKILL')
  }
  process.exit(1)
}
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, quit)
process.on('disconnect', quit)

/**
 * A fake LRCLIB for every server started here (they inherit LITHIUM_LRCLIB_URL), never the real
 * one: it knows the fixture's "Aerodynamic" (synced), nothing else.
 */
async function fakeLrclib() {
  const server = createHttpServer((req, res) => {
    const url = new URL(req.url, 'http://x')
    const known = url.searchParams.get('track_name') === 'Aerodynamic'
    const record = { syncedLyrics: '[00:00.50]Downloaded first line\n[00:04.00]Downloaded second line', plainLyrics: null, instrumental: false }
    res.setHeader('content-type', 'application/json')
    // Like LRCLIB: `/get` is the exact match (404 without one), `/search` a list.
    if (url.pathname.endsWith('/get')) res.statusCode = known ? 200 : 404
    res.end(JSON.stringify(url.pathname.endsWith('/get') ? (known ? record : { code: 404 }) : []))
  })
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
  server.unref()
  process.env.LITHIUM_LRCLIB_URL = `http://127.0.0.1:${server.address().port}`
}
await fakeLrclib()
// Where the assistant-answers script serves its stand-in TMDB.
process.env.E2E_TMDB_URL = `http://127.0.0.1:${await freePort()}`
// No server started here downloads the sonic model: the sonic script seeds its songs' sounds instead
// (LITHIUM_SONIC_MODEL, a local model file, makes them really listen).
process.env.LITHIUM_SONIC_MODEL_URL ??= 'http://127.0.0.1:9/sonic.onnx'
/**
 * A fake station directory (Radio Browser's API) and a station streaming a tone, for every server
 * started here (LITHIUM_RADIO_BROWSER_URL) and the radio script (E2E_RADIO_URL): the directory knows
 * "E2E Jazz", streaming from `/live`.
 */
async function fakeRadio() {
  const tone = join(home, 'radio-tone.mp3')
  mkdirSync(home, { recursive: true })
  if (!existsSync(tone)) execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=600', '-b:a', '48k', tone])
  let base = ''
  const station = () => ({ stationuuid: 'e2e-jazz', name: 'E2E Jazz', url: `${base}/live`, url_resolved: `${base}/live`, homepage: '', favicon: '', tags: 'jazz,smooth jazz', country: 'France', codec: 'MP3', bitrate: 48 })
  const server = createHttpServer((req, res) => {
    const url = new URL(req.url, 'http://x')
    if (url.pathname === '/live') {
      res.setHeader('content-type', 'audio/mpeg')
      return createReadStream(tone).pipe(res)
    }
    res.setHeader('content-type', 'application/json')
    if (url.pathname === '/json/stations/search') return res.end(JSON.stringify(/jazz/i.test(url.searchParams.get('name') ?? '') ? [station()] : []))
    if (url.pathname === '/json/stations/byuuid') return res.end(JSON.stringify(url.searchParams.get('uuids') === 'e2e-jazz' ? [station()] : []))
    res.statusCode = 404
    res.end('[]')
  })
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
  server.unref()
  base = `http://127.0.0.1:${server.address().port}`
  process.env.LITHIUM_RADIO_BROWSER_URL = base
  process.env.E2E_RADIO_URL = base
}
await fakeRadio()
/**
 * Stand-in ListenBrainz and Last.fm for the scrobbling script (E2E_LISTENING_URL): they take the
 * token `e2e-token` (ListenBrainz `alex-lb`), approve Last.fm tokens at `/lastfm-approve` (`alex-fm`),
 * keep what they're sent (`/received`) and know a few past plays of the fixture's "Aerodynamic".
 */
async function fakeListening() {
  const received = { listens: [], lastfm: [] }
  let approved = false
  const answer = (res, status, body) => {
    res.statusCode = status
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify(body))
  }
  const lastfm = (params) => {
    received.lastfm.push(params)
    const track = (name, artist, uts) => ({ name, artist: { '#text': artist, name: artist }, date: { uts: String(uts) } })
    switch (params.method) {
      case 'auth.getToken':
        return { token: 'e2e-tok' }
      case 'auth.getSession':
        return approved ? { session: { name: 'alex-fm', key: 'e2e-session' } } : { error: 14, message: 'Unauthorized Token' }
      case 'user.getRecentTracks':
        return { recenttracks: { track: [track('Aerodynamic', 'Daft Punk', 1600000000)], '@attr': { totalPages: '1' } } }
      case 'user.getLovedTracks':
        return { lovedtracks: { track: [], '@attr': { totalPages: '1' } } }
      default:
        return {}
    }
  }
  const server = createHttpServer(async (req, res) => {
    const url = new URL(req.url, 'http://x')
    let body = ''
    for await (const chunk of req) body += chunk
    if (url.pathname === '/received') return answer(res, 200, received)
    if (url.pathname === '/lastfm-approve') {
      approved = url.searchParams.get('token') === 'e2e-tok'
      res.setHeader('content-type', 'text/html')
      return res.end('<h1>Lithium is approved</h1>')
    }
    if (url.pathname === '/lastfm') return answer(res, 200, lastfm(Object.fromEntries(req.method === 'POST' ? new URLSearchParams(body) : url.searchParams)))
    const token = req.headers.authorization === 'Token e2e-token'
    if (url.pathname === '/1/validate-token') return answer(res, token ? 200 : 401, token ? { valid: true, user_name: 'alex-lb' } : { valid: false })
    if (!token) return answer(res, 401, { error: 'Invalid token' })
    if (url.pathname === '/1/submit-listens') {
      received.listens.push(JSON.parse(body))
      return answer(res, 200, { status: 'ok' })
    }
    if (url.pathname === '/1/user/alex-lb/listens') {
      const listen = (at, artist, title) => ({ listened_at: at, track_metadata: { artist_name: artist, track_name: title } })
      const listens = url.searchParams.has('max_ts') ? [] : [listen(1700000200, 'Daft Punk', 'Aerodynamic'), listen(1700000100, 'Daft Punk', 'Aerodynamic'), listen(1700000000, 'Nobody', 'Elsewhere')]
      return answer(res, 200, { payload: { listens } })
    }
    answer(res, 404, { error: 'not found' })
  })
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
  server.unref()
  process.env.E2E_LISTENING_URL = `http://127.0.0.1:${server.address().port}`
}
await fakeListening()
/**
 * Stand-in Trakt for the watch-history script (E2E_TRAKT_URL): a device code `E2E1` that
 * `/approve` approves (user `alex-trakt`), Heat (1995) watched there, and what it's sent (`/received`).
 */
async function fakeTrakt() {
  const received = []
  let approved = false
  const server = createHttpServer(async (req, res) => {
    const url = new URL(req.url, 'http://x')
    let body = ''
    for await (const chunk of req) body += chunk
    const answer = (status, data) => {
      res.statusCode = status
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify(data))
    }
    if (url.pathname === '/received') return answer(200, received)
    if (url.pathname === '/approve') {
      approved = true
      res.setHeader('content-type', 'text/html')
      return res.end('<h1>Lithium is approved</h1>')
    }
    if (url.pathname === '/oauth/device/code') return answer(200, { device_code: 'e2e-device', user_code: 'E2E1', verification_url: `http://127.0.0.1:${server.address().port}/approve`, interval: 1, expires_in: 600 })
    if (url.pathname === '/oauth/device/token') return approved ? answer(200, { access_token: 'e2e-access', refresh_token: 'e2e-refresh', expires_in: 7776000, created_at: Math.floor(Date.now() / 1000) }) : answer(400, {})
    if (req.headers.authorization !== 'Bearer e2e-access') return answer(401, {})
    if (url.pathname === '/users/settings') return answer(200, { user: { username: 'alex-trakt' } })
    if (url.pathname === '/sync/watched/movies') return answer(200, [{ last_watched_at: '2024-01-02T10:00:00.000Z', movie: { title: 'Heat', year: 1995, ids: {} } }])
    if (url.pathname.startsWith('/sync/') && req.method === 'GET') return answer(200, [])
    if (url.pathname.startsWith('/sync/')) {
      received.push({ path: url.pathname, body: JSON.parse(body || '{}') })
      return answer(201, {})
    }
    answer(404, {})
  })
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
  server.unref()
  process.env.E2E_TRAKT_URL = `http://127.0.0.1:${server.address().port}`
}
await fakeTrakt()
/**
 * Stand-in Hugging Face and llama-server (router mode) for the local-models script
 * (E2E_LOCAL_AI_URL, key `e2e-local`): a small GGUF file to download, and a model that loads, passes
 * the checks and answers the assistant.
 */
async function fakeLocalAi() {
  let loaded = false
  const server = createHttpServer(async (req, res) => {
    const url = new URL(req.url, 'http://x')
    let body = ''
    for await (const chunk of req) body += chunk
    const answer = (status, data) => {
      res.statusCode = status
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify(data))
    }
    if (url.pathname === '/org/tiny-GGUF/resolve/main/Tiny-Model-Q4.gguf') {
      // Slow enough to see it come in.
      res.setHeader('content-length', String(4 + 4 * 1024 * 1024))
      res.write('GGUF')
      for (let i = 0; i < 8; i++) {
        await new Promise((ok) => setTimeout(ok, 150))
        res.write(Buffer.alloc(512 * 1024))
      }
      return res.end()
    }
    if (req.headers.authorization !== 'Bearer e2e-local') return answer(401, {})
    if (url.pathname === '/v1/models') return answer(200, { data: [{ id: 'Tiny-Model-Q4', status: { value: loaded ? 'loaded' : 'unloaded' } }] })
    if (url.pathname === '/models/load') {
      loaded = true
      return answer(200, { success: true })
    }
    if (url.pathname === '/v1/chat/completions') {
      const tools = (JSON.parse(body).tools ?? []).map((t) => t.function.name)
      const call = (name, args) => ({ role: 'assistant', content: null, tool_calls: [{ id: 'call_1', type: 'function', function: { name, arguments: JSON.stringify(args) } }] })
      const message = !tools.length
        ? { role: 'assistant', content: JSON.stringify({ ok: true }) }
        : tools.includes('ok')
          ? call('ok', {})
          : call('answer', { reply: 'Hello from the model on this server.', sections: [], actions: [] })
      return answer(200, { choices: [{ message, finish_reason: message.tool_calls ? 'tool_calls' : 'stop' }], usage: { prompt_tokens: 50, completion_tokens: 10 } })
    }
    answer(404, {})
  })
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
  server.unref()
  process.env.E2E_LOCAL_AI_URL = `http://127.0.0.1:${server.address().port}`
}
await fakeLocalAi()
/**
 * Stand-in Jellyfin (E2E_JELLYFIN_URL, API key `jf-e2e-key`, users alex and Kim) and Navidrome
 * (E2E_NAVIDROME_URL, `alex-nd` / `nd-secret`) for the music-imports script: alex's favorites,
 * plays, ratings and a playlist of the fixture's Discovery, and a track Lithium doesn't have.
 */
async function fakeMusicServers() {
  const { createHash } = await import('node:crypto')
  const answer = (res, status, body) => {
    res.statusCode = status
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify(body))
  }
  const listen = async (handler) => {
    const server = createHttpServer(handler)
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
    server.unref()
    return `http://127.0.0.1:${server.address().port}`
  }
  const jf = (name, artist, data) => ({ Id: `j-${name}`, Name: name, Album: artist === 'Daft Punk' ? 'Discovery' : 'Somewhere', AlbumArtist: artist, Artists: [artist], ProviderIds: {}, UserData: data })
  const songs = [
    jf('One More Time', 'Daft Punk', { IsFavorite: true, PlayCount: 4, Played: true, LastPlayedDate: '2026-01-02T10:00:00.0000000Z', Rating: 8 }),
    jf('Aerodynamic', 'Daft Punk', { IsFavorite: false, PlayCount: 1, Played: true, LastPlayedDate: '2026-01-03T10:00:00Z' }),
    jf('Nowhere', 'Nobody', { IsFavorite: true, PlayCount: 0 }),
  ]
  process.env.E2E_JELLYFIN_URL = await listen((req, res) => {
    const url = new URL(req.url, 'http://x')
    if (!(req.headers.authorization ?? '').includes('Token="jf-e2e-key"')) return answer(res, 401, {})
    if (url.pathname === '/System/Info') return answer(res, 200, { ServerName: 'Stand-in', Version: '10.10.3' })
    if (url.pathname === '/Users') return answer(res, 200, [{ Id: 'u-alex', Name: 'alex' }, { Id: 'u-kim', Name: 'Kim' }])
    if (url.pathname === '/Users/u-alex/Items') {
      const audio = url.searchParams.get('IncludeItemTypes') === 'Audio'
      return answer(res, 200, { Items: audio ? songs : [{ Id: 'pl1', Name: 'Road trip', MediaType: 'Audio' }] })
    }
    if (url.pathname === '/Playlists/pl1/Items') return answer(res, 200, { Items: [jf('Digital Love', 'Daft Punk', {}), songs[1]] })
    if (url.pathname.startsWith('/Users/')) return answer(res, 200, { Items: [] })
    answer(res, 404, {})
  })
  const nd = (title, extra = {}) => ({ id: `n-${title}`, title, album: 'Discovery', artist: 'Daft Punk', displayAlbumArtist: 'Daft Punk', ...extra })
  process.env.E2E_NAVIDROME_URL = await listen((req, res) => {
    const url = new URL(req.url, 'http://x')
    const q = url.searchParams
    const ok = (body) => answer(res, 200, { 'subsonic-response': { status: 'ok', version: '1.16.1', type: 'navidrome', serverVersion: '0.53.3', ...body } })
    const failed = (code) => answer(res, 200, { 'subsonic-response': { status: 'failed', version: '1.16.1', type: 'navidrome', serverVersion: '0.53.3', error: { code, message: 'Wrong username or password' } } })
    if (!q.get('u')) return failed(10)
    const token = createHash('md5').update(`nd-secret${q.get('s')}`).digest('hex')
    if (q.get('u') !== 'alex-nd' || q.get('t') !== token) return failed(40)
    switch (url.pathname.replace(/^\/rest\//, '').replace(/\.view$/, '')) {
      case 'ping':
        return ok({})
      case 'search3':
        return ok({ searchResult3: q.get('songOffset') === '0' ? { song: [nd('One More Time', { playCount: 2, played: '2026-02-01T10:00:00Z', userRating: 5 }), nd('Elsewhere', { artist: 'Nobody', displayAlbumArtist: 'Nobody', playCount: 3, played: '2026-02-01T10:00:00Z' })] } : {} })
      case 'getStarred2':
        return ok({ starred2: { song: [nd('Aerodynamic')] } })
      case 'getPlaylists':
        return ok({ playlists: { playlist: [{ id: 'n1', name: 'Night drive', owner: 'alex-nd' }] } })
      case 'getPlaylist':
        return ok({ playlist: { entry: [nd('One More Time'), nd('Digital Love')] } })
      default:
        return failed(0)
    }
  })
}
await fakeMusicServers()
/**
 * A stand-in Sonos (E2E_SPEAKER_URL) for the cast-speaker script, never a real one: a player in
 * the "Kitchen", grouped alone, that answers the server's UPnP calls. It plays what it's sent
 * (its position runs, short of the end), keeps what it was sent (`/received`), and `/end` plays
 * the current track to its end.
 */
async function fakeSpeaker() {
  const player = 'RINCON_E2E000000001400'
  const description = `<?xml version="1.0"?>
<root xmlns="urn:schemas-upnp-org:device-1-0"><device>
<deviceType>urn:schemas-upnp-org:device:ZonePlayer:1</deviceType><friendlyName>Sonos One</friendlyName><roomName>Kitchen</roomName><UDN>uuid:${player}</UDN>
<serviceList><service><serviceType>urn:schemas-upnp-org:service:ZoneGroupTopology:1</serviceType><controlURL>/zgt</controlURL></service></serviceList>
<deviceList><device><deviceType>urn:schemas-upnp-org:device:MediaRenderer:1</deviceType><UDN>uuid:${player}_MR</UDN><serviceList>
<service><serviceType>urn:schemas-upnp-org:service:RenderingControl:1</serviceType><controlURL>/rc</controlURL></service>
<service><serviceType>urn:schemas-upnp-org:service:ConnectionManager:1</serviceType><controlURL>/cm</controlURL></service>
<service><serviceType>urn:schemas-upnp-org:service:AVTransport:1</serviceType><controlURL>/av</controlURL></service>
</serviceList></device></deviceList></device></root>`
  const zones = `<ZoneGroupState><ZoneGroups><ZoneGroup Coordinator="${player}" ID="${player}:1"><ZoneGroupMember UUID="${player}" ZoneName="Kitchen"/></ZoneGroup></ZoneGroups></ZoneGroupState>`
  const escape = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  const unescape = (text) => text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
  const field = (body, name) => unescape(body.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`))?.[1] ?? '')
  const time = (s) => `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`
  const seconds = (t) => t.split(':').reduce((total, part) => total * 60 + Number(part), 0)
  const state = { transport: 'NO_MEDIA_PRESENT', at: 0, since: 0, duration: 0, volume: 30, sent: [], actions: [] }
  const position = () => Math.min(state.at + (state.transport === 'PLAYING' ? (Date.now() - state.since) / 1000 : 0), Math.max(0, state.duration - 2))
  const move = (transport) => {
    state.at = position()
    state.since = Date.now()
    state.transport = transport
  }
  const server = createHttpServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    const url = new URL(req.url, 'http://x')
    if (url.pathname === '/received') {
      res.setHeader('content-type', 'application/json')
      return res.end(JSON.stringify({ sent: state.sent, actions: state.actions, transport: state.transport }))
    }
    if (url.pathname === '/end') {
      // At the end, then stopped a poll later: the track played to its end.
      state.at = state.duration - 1
      state.since = Date.now()
      setTimeout(() => move('STOPPED'), 2500)
      return res.end('ok')
    }
    if (req.method === 'GET') {
      res.setHeader('content-type', 'text/xml')
      return res.end(description)
    }
    const action = (req.headers.soapaction ?? '').replace(/"/g, '').split('#')[1] ?? ''
    state.actions.push(action)
    let fields = ''
    if (action === 'SetAVTransportURI') {
      const metadata = field(body, 'CurrentURIMetaData')
      state.sent.push({ uri: field(body, 'CurrentURI'), metadata })
      state.duration = seconds(metadata.match(/duration="([^"]+)"/)?.[1] ?? '0')
      state.at = 0
      move('STOPPED')
    } else if (action === 'Play') move('PLAYING')
    else if (action === 'Pause') move('PAUSED_PLAYBACK')
    else if (action === 'Stop') move('STOPPED')
    else if (action === 'Seek') state.at = seconds(field(body, 'Target'))
    else if (action === 'SetVolume') state.volume = Number(field(body, 'DesiredVolume'))
    else if (action === 'GetPositionInfo') fields = `<RelTime>${time(position())}</RelTime><TrackDuration>${time(state.duration)}</TrackDuration>`
    else if (action === 'GetTransportInfo') fields = `<CurrentTransportState>${state.transport}</CurrentTransportState>`
    else if (action === 'GetVolume') fields = `<CurrentVolume>${state.volume}</CurrentVolume>`
    else if (action === 'GetProtocolInfo') fields = '<Source></Source><Sink>http-get:*:audio/flac:*,http-get:*:audio/mpeg:*,http-get:*:audio/mp4:*,http-get:*:audio/x-m4a:*</Sink>'
    else if (action === 'GetZoneGroupState') fields = `<ZoneGroupState>${escape(zones)}</ZoneGroupState>`
    res.setHeader('content-type', 'text/xml; charset="utf-8"')
    res.end(`<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><u:${action}Response xmlns:u="urn:schemas-upnp-org:service:AVTransport:1">${fields}</u:${action}Response></s:Body></s:Envelope>`)
  })
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
  server.unref()
  process.env.E2E_SPEAKER_URL = `http://127.0.0.1:${server.address().port}`
}
await fakeSpeaker()
// Never the real WhatsApp: every server started here links a stand-in number and sends nothing.
process.env.LITHIUM_FAKE_WHATSAPP = '1'
mkdirSync(home, { recursive: true })
let result
try {
  // One golden fixture made at a time: each asks MusicBrainz and TMDB for the same titles.
  const make = () => golden(process.env.E2E_UI, createWriteStream(join(home, 'golden.log')))
  const fixture = process.env.E2E_HOME_SLOT ? await withLock('golden', make) : await make()
  fixture.tmdbKey = tmdbKey()
  result = await runOne(process.env.E2E_SCRIPT, process.env.E2E_UI, fixture)
} catch (e) {
  result = { name: process.env.E2E_SCRIPT, result: 'failed', note: `setup: ${e.message}` }
}
process.off('disconnect', quit)
process.send(result, () => process.exit(0))
