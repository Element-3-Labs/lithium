// Real torrents on loopback: .torrent files made here, a tracker and a Torznab feed on one local port,
// and a second Lithium server (SEEDER_URL) whose own engine seeds them. The servers run with
// LITHIUM_TORRENT_LOCAL (see run.mjs): no DHT, no router port, so nothing leaves this machine.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { linkSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { basename, dirname, join } from 'node:path'
import { PASSWORD, session } from '../fixture.mjs'
import { shown } from './pages.mjs'

const sha1 = (bytes) => createHash('sha1').update(bytes).digest()
const bencode = (value) => {
  if (Number.isInteger(value)) return Buffer.from(`i${value}e`)
  if (Buffer.isBuffer(value) || typeof value === 'string') return Buffer.concat([Buffer.from(`${Buffer.byteLength(value)}:`), Buffer.from(value)])
  // Keys in order, as the format asks.
  return Buffer.concat([Buffer.from('d'), ...Object.keys(value).sort().flatMap((key) => [bencode(key), bencode(value[key])]), Buffer.from('e')])
}
const xml = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;')

/** A short film (moving noise, so it has real weight): about `kbps`, playable as is in Chrome. */
export function film(path, { seconds = 20, kbps = 1000, hue = 0 } = {}) {
  mkdirSync(dirname(path), { recursive: true })
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=s=640x360:r=24:d=${seconds},hue=h=${hue},noise=alls=20:allf=t`, '-f', 'lavfi', '-i', `sine=f=440:d=${seconds}`,
    '-c:v', 'libx264', '-preset', 'ultrafast', '-b:v', `${kbps}k`, '-maxrate', `${kbps}k`, '-bufsize', `${kbps}k`, '-g', '48', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', '-movflags', '+faststart', path])
  return path
}

/**
 * The tracker, the Torznab feed and the .torrent files. `releases` is what the feed lists (change it as the
 * script goes), `searches` every search it got; only torrents that were `seed`ed have a peer.
 */
export async function swarm() {
  const torrents = new Map()
  const peers = new Map()
  const state = { releases: [], searches: [] }
  const server = createServer((request, response) => {
    const url = new URL(request.url, 'http://swarm')
    if (url.pathname === '/announce') {
      // The hash is raw bytes: read before URL decodes it as UTF-8.
      const hash = Buffer.from(unescape(request.url.match(/info_hash=([^&]*)/)[1]), 'latin1').toString('hex')
      const port = peers.get(hash)
      // Not itself, when it's the seeder asking.
      const known = port && String(port) !== url.searchParams.get('port') ? Buffer.from([127, 0, 0, 1, port >> 8, port & 255]) : Buffer.alloc(0)
      return response.end(bencode({ interval: 5, peers: known }))
    }
    if (url.pathname.startsWith('/torrent/')) {
      const found = torrents.get(basename(url.pathname, '.torrent'))
      return response.writeHead(found ? 200 : 404).end(found?.bytes)
    }
    response.setHeader('content-type', 'application/xml')
    if (url.searchParams.get('t') === 'caps')
      return response.end('<caps><searching><search available="yes" supportedParams="q"/><movie-search available="yes" supportedParams="q,imdbid"/><tv-search available="yes" supportedParams="q,season,ep,tvdbid"/></searching></caps>')
    state.searches.push(url.searchParams)
    // Like a real one: an episode's search gives that episode.
    const [season, episode] = ['season', 'ep'].map((key) => url.searchParams.get(key))
    const listed = state.releases.filter((r) => !season || new RegExp(`S0?${season}${episode ? `E0?${episode}\\b` : '\\b(?!E)'}`).test(r.title))
    response.end(`<rss xmlns:torznab="http://torznab.com/schemas/2015/feed"><channel>${listed
      .map((r) => `<item><title>${xml(r.title)}</title><guid>${r.hash}-${xml(r.title)}</guid><link>${xml(r.link)}</link><size>${r.size}</size>
<torznab:attr name="seeders" value="${r.seeders}"/><torznab:attr name="infohash" value="${r.hash}"/></item>`)
      .join('')}</channel></rss>`)
  })
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
  const url = `http://127.0.0.1:${server.address().port}`
  return Object.assign(state, {
    url,
    feed: `${url}/api`,
    /** The servers' connections too: kept open by their announces, the script would never end. */
    close: () => (server.close(), server.closeAllConnections()),
    /** The torrent of one file. */
    torrent(path) {
      const content = readFileSync(path)
      const piece = 65_536
      const pieces = []
      for (let at = 0; at < content.length; at += piece) pieces.push(sha1(content.subarray(at, at + piece)))
      const info = { length: content.length, name: basename(path), 'piece length': piece, pieces: Buffer.concat(pieces) }
      const hash = sha1(bencode(info)).toString('hex')
      const made = {
        path, hash, name: info.name, size: content.length,
        bytes: bencode({ announce: `${url}/announce`, info }),
        link: `${url}/torrent/${hash}.torrent`,
        magnet: `magnet:?xt=urn:btih:${hash}&dn=${encodeURIComponent(info.name)}&tr=${encodeURIComponent(`${url}/announce`)}`,
      }
      torrents.set(hash, made)
      return made
    },
    /**
     * A feed entry for `torrent`, named after its file. It says 2 GB: the few MB these films weigh would be
     * refused as too small. Given another `title`, it stands for another torrent.
     */
    release: (torrent, { title, seeders = 5, size = 2e9 } = {}) => ({ title: title ?? torrent.name.replace(/\.\w+$/, ''), seeders, size, hash: title ? sha1(title).toString('hex') : torrent.hash, link: torrent.link }),
    /** From now on, the tracker says the seeder has this torrent. */
    announce: (torrent, port) => peers.set(torrent.hash, port),
  })
}

/** The second server, seeding for good what it's given. */
export async function seeder(url, tracker) {
  const api = await session(url)
  const { folder, port } = await api.put('/settings/downloads', { seed_ratio: 0, seed_minutes: 0, max_active: 0, min_free_gb: 0 })
  mkdirSync(folder, { recursive: true })
  return {
    api,
    /** At most this many KB/s for everyone (none: full speed). */
    limit: (kbps) => api.put('/settings/downloads', { speed_limited: !!kbps, upload_limit: kbps ?? 0, download_limit: 0 }),
    async seed(...torrents) {
      for (const torrent of torrents) {
        // The file is there already: the engine checks it, then seeds it.
        rmSync(join(folder, torrent.name), { force: true })
        linkSync(torrent.path, join(folder, torrent.name))
        await fetch(`${url}/api/v1/downloads/torrent`, { method: 'POST', headers: { authorization: `Bearer ${api.token}`, 'content-type': 'application/x-bittorrent' }, body: torrent.bytes }).then(async (r) => {
          if (!r.ok) throw new Error(`the seeder refused ${torrent.name}: ${await r.text()}`)
        })
        await until(`${torrent.name} is seeded`, async () => (await api.get('/downloads')).downloads.find((d) => d.info_hash === torrent.hash)?.state === 'seeding')
        tracker.announce(torrent, port)
      }
    },
  }
}

/** Waits for `check` to give something; `what` says what never came. */
export async function until(what, check, timeout = 30_000) {
  let last
  for (const end = Date.now() + timeout; Date.now() < end; await new Promise((r) => setTimeout(r, 200))) {
    last = await check()
    if (last) return last
  }
  throw new Error(`not within ${timeout / 1000} s: ${what}`)
}

/** Alex signed in on a page of `browser`; page errors go to `errors`. */
export async function signIn(browser, base, errors) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)
  return page
}

/**
 * Looks `title` up in a dialog that searches TMDB or TVmaze, and chooses `match`. Both are live, and drop a
 * connection now and then: the dialog says so, and Search is pressed again, as a person would.
 */
export async function lookUp(dialog, title, match) {
  await dialog.getByRole('textbox').fill(title)
  const found = dialog.getByRole('button', { name: match })
  for (let tries = 1; ; tries++) {
    await dialog.getByRole('button', { name: 'Search' }).click()
    await found.or(dialog.getByRole('alert')).first().waitFor()
    if (await found.count()) return found.first().click()
    if (tries === 5) throw new Error(`${title} can't be looked up: ${await dialog.getByRole('alert').innerText()}`)
  }
}

/** Waits for the player's video to play past `seconds`. */
export const playsPast = (page, seconds) =>
  page.waitForFunction((s) => {
    const video = document.querySelector('[role=dialog] video')
    return video && !video.paused && video.currentTime > s
  }, seconds, { timeout: 60_000 })
