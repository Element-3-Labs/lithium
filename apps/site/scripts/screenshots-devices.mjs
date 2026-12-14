// Captures the device pages' screenshots (phone, tablet, and the desktop's tray and offline page)
// from a demo server, without retaking the others. No TMDB key needed: album covers come from
// MusicBrainz, and a few Blender open movies (CC BY) get their poster and a still from Wikimedia
// Commons as local artwork. The song's lyrics (CC BY 4.0) are read from Josh Woodward's site into a
// sidecar .lrc in MEDIA_DIR, never into this repo.
// 1. scripts/demo-media.sh <media-dir>
// 2. target/release/lithium-server --data-dir <scratch>/data --port 18900 --ui-dir apps/web/dist
// 3. BASE_URL=http://localhost:18900 MEDIA_DIR=<media-dir> node scripts/screenshots-devices.mjs
// Writes JPEGs to src/assets/screenshots/. Review every capture: only credited works may appear.
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright-core'

const base = process.env.BASE_URL ?? 'http://localhost:18900'
const media = process.env.MEDIA_DIR
if (!media) throw new Error('MEDIA_DIR is required')
const out = process.env.OUT_DIR ?? new URL('../src/assets/screenshots/', import.meta.url).pathname
mkdirSync(out, { recursive: true })
// A warm cover: the player and the app take its colours.
const ALBUM = 'The Simple Life'
const user = { username: 'demo', display_name: 'Alex', password: 'a long demo password' }

const browser = await chromium.launch({ channel: 'chrome', headless: true })
// An iPhone's screen: 390 × 844 points at 3×.
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true })
const page = await context.newPage()
await context.addInitScript(() => addEventListener('DOMContentLoaded', () => { document.getElementById('splash')?.remove(); document.head.append(Object.assign(document.createElement('style'), { textContent: '[aria-label$=": open Jobs"] { display: none !important }' })) })) // no splash, no job pills in captures
// Search also suggests titles from TVmaze, which aren't credited works: keep those out of the captures.
await context.route(/tvmaze\.com/, (r) => r.abort())
const step = (t) => console.log(`• ${t}`)
const api = (path, method = 'GET', body) =>
  page.evaluate(async ([path, method, body]) => {
    const r = await fetch(path, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined })
    return { status: r.status, body: await r.json().catch(() => null) }
  }, [path, method, body])

step('set up the owner and sign in')
await page.goto(base + '/')
await api('/api/v1/setup', 'POST', user) // 409 once the demo server is set up
await page.goto(base + '/login')
if (await page.getByLabel('Username').waitFor({ timeout: 5000 }).then(() => true, () => false)) {
  await page.getByLabel('Username').fill(user.username)
  await page.getByLabel('Password').fill(user.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL((u) => !u.pathname.startsWith('/login'))
}

const agent = 'lithium-site-screenshots/1.0'
const fetchTo = async (url, file) => {
  if (existsSync(file)) return
  // Wikimedia answers 429 to bursts: pause between files, and wait longer after each refusal.
  let r
  for (let tries = 0; tries < 6; tries++) {
    await new Promise((done) => setTimeout(done, 1500 + tries * 5000))
    r = await fetch(url, { headers: { 'user-agent': agent } })
    if (r.status !== 429) break
  }
  if (!r.ok) throw new Error(`${url}: ${r.status}`)
  writeFileSync(file, Buffer.from(await r.arrayBuffer()))
}

step('the device library: only titles with artwork (Blender open movies, CC BY, art from Wikimedia Commons)')
const commons = 'https://upload.wikimedia.org/wikipedia/commons/'
const lib = `${media}/Devices`
const films = [
  { title: 'Sintel', year: 2010, seconds: 888, poster: '8/8f/Sintel_poster.jpg', still: 'f/f2/Sintel-screenshot-3.jpg',
    plot: 'A lonely young woman sets out across a frozen land to find the baby dragon she raised and lost.' },
  { title: 'Tears of Steel', year: 2012, seconds: 734, poster: 'thumb/7/70/Tos-poster.png/960px-Tos-poster.png', still: 'thumb/0/06/Tears_of_Steel_frame_05_6a.jpg/1920px-Tears_of_Steel_frame_05_6a.jpg', watched: 0.65,
    plot: 'In a future Amsterdam, scientists try to save the world by replaying a painful breakup.' },
  { title: 'Elephants Dream', year: 2006, seconds: 654, poster: 'thumb/0/0c/ElephantsDreamPoster.jpg/960px-ElephantsDreamPoster.jpg', still: 'f/f3/Elephants_Dream_s3_both.jpg', watched: 1,
    plot: 'Two men wander a machine-like world that one of them believes he invented.' },
  { title: 'Cosmos Laundromat', year: 2015, seconds: 732, poster: 'c/c5/CosmosLaundromatPoster.jpg', still: '8/88/CosmosLaundromatYouTubeThumbnail.jpg', watched: 0.25,
    plot: 'On a desolate island, a suicidal sheep meets a salesman who offers him the gift of a lifetime.' },
  { title: 'Sprite Fright', year: 2021, seconds: 629, poster: 'thumb/e/e5/Sprite_Fright-movie_poster.jpg/1920px-Sprite_Fright-movie_poster.jpg', watched: 1,
    plot: 'Teenagers on a woodland outing meet the small mossy creatures who live there, and learn some manners.' },
]
for (const f of films) {
  const dir = `${lib}/Films/${f.title} (${f.year})`
  mkdirSync(dir, { recursive: true })
  await fetchTo(commons + f.poster, `${dir}/poster.jpg`)
  if (f.still) await fetchTo(commons + f.still, `${dir}/fanart.jpg`)
  writeFileSync(`${dir}/movie.nfo`, `<movie><title>${f.title}</title><year>${f.year}</year><plot>${f.plot}</plot><genre>Animation</genre><studio>Blender Foundation</studio></movie>`)
  const video = `${dir}/${f.title} (${f.year}).mkv`
  if (existsSync(video)) continue
  // The film's own still, held for its length: the player has a real picture to show.
  const picture = f.still ? ['-loop', '1', '-i', `${dir}/fanart.jpg`] : ['-f', 'lavfi', '-i', 'color=c=black:s=640x272:r=1']
  execFileSync('ffmpeg', ['-loglevel', 'error', ...picture, '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo', '-t', String(f.seconds),
    '-vf', 'scale=1280:-2,format=yuv420p', '-r', '1', '-c:v', 'libx264', '-tune', 'stillimage', '-c:a', 'aac', '-shortest', video])
}
// Albums with covers (MusicBrainz) and artists with photos (Wikimedia Commons): none drawn, none blank.
const artists = {
  'Josh Woodward': { photo: '2/20/Josh_Woodward_May_2007_Promo.jpg', albums: ['The Simple Life (2008)', 'Dirty Wings (2011)', 'Here Today (2004)'] },
  'Chris Zabriskie': { photo: 'd/d0/Chriszabriskie_2008.jpg', albums: ['Undercover Vampire Policeman (2012)', 'Reappear (2012)'] },
}
for (const [artist, { photo, albums }] of Object.entries(artists)) {
  mkdirSync(`${lib}/Music/${artist}`, { recursive: true })
  await fetchTo(commons + photo, `${lib}/Music/${artist}/artist.jpg`)
  for (const a of albums) cpSync(`${media}/Music/${artist}/${a}`, `${lib}/Music/${artist}/${a}`, { recursive: true, force: false })
}

step('the first song\'s lyrics, from joshwoodward.com (CC BY 4.0), as a synced sidecar')
const lrc = `${lib}/Music/Josh Woodward/The Simple Life (2008)/01.lrc`
if (!existsSync(lrc)) {
  const site = await browser.newPage({ userAgent: agent })
  await site.goto('https://www.joshwoodward.com/song/HeritagePlace', { waitUntil: 'domcontentloaded' })
  const text = await site.evaluate(() => [...document.querySelectorAll('h4')].find((h) => h.textContent.trim() === 'Lyrics')?.nextElementSibling?.innerText ?? '')
  await site.close()
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean)
  if (lines.length < 8) throw new Error('No lyrics found on joshwoodward.com')
  // Evenly through the song (the demo file is silence): close enough for a still.
  const stamp = (s) => `[${String(Math.floor(s / 60)).padStart(2, '0')}:${(s % 60).toFixed(2).padStart(5, '0')}]`
  writeFileSync(lrc, lines.map((l, i) => `${stamp(14 + i * 9)}${l}`).join('\n') + '\n')
}

step('the music library')
await api('/api/v1/settings/server', 'PUT', { name: 'Home', downloads: true })
let libs = (await api('/api/v1/libraries')).body ?? []
if (!libs.some((l) => l.name === 'Music')) await api('/api/v1/libraries', 'POST', { name: 'Music', kind: 'music', folders: [`${lib}/Music`] })
if (!libs.some((l) => l.name === 'Films')) await api('/api/v1/libraries', 'POST', { name: 'Films', kind: 'movies', folders: [`${lib}/Films`] })
libs = (await api('/api/v1/libraries')).body
const music = libs.find((l) => l.name === 'Music').id
// Offline downloads are a library's choice: the music allows them, for the desktop's offline page.
await api(`/api/v1/libraries/${music}`, 'PATCH', { allow_downloads: true })

step('scan, and wait for the album with its titles and cover')
for (const l of (await api('/api/v1/libraries')).body) await api(`/api/v1/libraries/${l.id}/scan`, 'POST')
let album
for (let i = 0; i < 120; i++) {
  const songs = ((await api(`/api/v1/libraries/${music}/playable`)).body ?? []).filter((s) => s.album === ALBUM)
  const detail = songs[0] && (await api(`/api/v1/items/${songs[0].album_id}`)).body
  if (songs.length === 22 && songs.every((s) => !/^\d+$/.test(s.title)) && detail?.poster_url && detail?.colors) {
    album = detail
    break
  }
  if (i % 10 === 0) console.log(`  waiting (${songs.length} songs of ${ALBUM})`)
  // MusicBrainz turns away bursts (503): ask again for the album and its artist now and then.
  if (detail && i % 15 === 14) for (const id of [detail.parent_id, detail.id]) if (id) await api(`/api/v1/items/${id}/metadata/refresh`, 'POST')
  await page.waitForTimeout(2000)
}
if (!album) throw new Error(`${ALBUM} is not ready`)

// No job chips in the captures: wait until matching, pictures and loudness are done (10 min at most).
for (let i = 0; i < 300 && ((await api('/api/v1/activity')).body?.jobs ?? []).length; i++) await page.waitForTimeout(2000)
// No warning banner in a capture that isn't about it: "Got it" on every server warning.
for (const w of (await api('/api/v1/server/warnings')).body ?? []) await api('/api/v1/server/warnings/ack', 'POST', { kind: w.kind, text: w.text })

step('every title with its artwork, then some history')
const allLibs = (await api('/api/v1/libraries')).body
for (let i = 0; i < 90; i++) {
  const items = (await Promise.all(allLibs.map(async (l) => (await api(`/api/v1/libraries/${l.id}/items`)).body))).flatMap((x) => x?.items ?? x ?? [])
  const bare = items.filter((it) => !it.poster_url)
  if (items.length && !bare.length) break
  if (i % 10 === 0) console.log(`  waiting for artwork: ${bare.map((it) => it.title).join(', ')}`)
  // MusicBrainz turns away bursts: ask again now and then.
  if (i % 15 === 14) for (const it of bare) await api(`/api/v1/items/${it.id}/metadata/refresh`, 'POST')
  await page.waitForTimeout(2000)
}
const filmItems = (await api(`/api/v1/libraries/${allLibs.find((l) => l.name === 'Films').id}/items`)).body
const playable = (await api(`/api/v1/libraries/${music}/playable`)).body ?? []
// A month of history, sent the way offline plays are (played_at, played_seconds): the overview's
// Activity charts it. Evenings, a few songs a day, a film now and then.
const day = (d, hour) => new Date(Date.now() - d * 86400000).toISOString().slice(0, 10) + `T${String(hour).padStart(2, '0')}:00:00Z`
const heard = (t, at) => {
  const length = Math.round(t.length ?? t.duration ?? 200)
  return api(`/api/v1/items/${t.id}/progress`, 'PUT', { position: length, duration: length, played_at: at, played_seconds: length })
}
const albums = [...new Set(playable.map((t) => t.album))]
for (let d = 29; d >= 1; d--) {
  const albumName = albums[(d * 7) % albums.length]
  const tracks = playable.filter((x) => x.album === albumName)
  for (let i = 0; i < 2 + ((d * 5) % 7); i++) if (tracks[i]) await heard(tracks[i], day(d, 18 + (i % 4)))
}
for (const [i, f] of films.entries()) {
  const it = (filmItems.items ?? filmItems).find((m) => m.title === f.title)
  if (!it) continue
  const seconds = Math.round(f.seconds * (f.watched || 0.5))
  await api(`/api/v1/items/${it.id}/progress`, 'PUT', { position: seconds, duration: f.seconds, played_at: day(3 + i * 4, 20), played_seconds: seconds })
  await api(`/api/v1/items/${it.id}/progress`, 'PUT', { position: Math.round(f.seconds * (f.watched ?? 0)), duration: f.seconds })
}
// A few songs of each album heard to the end today, for Top listened and Recently played.
for (const albumName of albums) {
  for (const t of playable.filter((x) => x.album === albumName).slice(0, albumName === ALBUM ? 6 : 3)) {
    const length = Math.round(t.length ?? t.duration ?? 200)
    await api(`/api/v1/items/${t.id}/progress`, 'PUT', { position: length, duration: length })
  }
}

step('play the album: on a phone, the full-screen player opens')
await page.goto(`${base}/music`)
await page.locator('main').getByRole('link', { name: /^Music/ }).first().click()
await page.locator('main').getByRole('link', { name: /Josh Woodward/ }).first().click()
await page.locator('main').getByRole('link', { name: /The Simple Life/ }).first().click()
await page.getByRole('heading', { name: ALBUM }).waitFor()
const albumUrl = page.url()
await page.getByRole('button', { name: /^Play / }).first().click()
const player = page.getByRole('dialog')
await player.waitFor({ timeout: 20000 })
// A moment into the song, so the timeline shows.
await page.waitForFunction(() => (document.querySelector('audio')?.duration ?? 0) > 60)
await page.evaluate(() => (document.querySelector('audio').currentTime = 83))
await page.waitForTimeout(3000)
await page.screenshot({ path: `${out}phone-player.jpg`, type: 'jpeg', quality: 85 })

step('the album under the music bar')
await page.keyboard.press('Escape')
await player.waitFor({ state: 'detached' })
await page.evaluate(() => scrollTo(0, 0))
await page.waitForTimeout(2500)
await page.screenshot({ path: `${out}phone-album.jpg`, type: 'jpeg', quality: 85 })

const shoot = async (p, name) => {
  await p.waitForTimeout(2500)
  await p.screenshot({ path: `${out}${name}.jpg`, type: 'jpeg', quality: 85 })
  step(`captured ${name}`)
}
// Into the song's seventh line, so the synced lyrics show one lit.
const intoLyrics = (p) => p.evaluate(() => (document.querySelector('audio').currentTime = 70))
const closeDialogs = async (p) => {
  for (let i = 0; i < 3 && (await p.getByRole('dialog').count()); i++) await p.keyboard.press('Escape'), await p.waitForTimeout(400)
}

step('a phone: the synced lyrics')
await page.getByRole('region', { name: /^Now playing/ }).locator('button[aria-describedby]').click()
await page.getByRole('dialog').waitFor()
await page.getByRole('button', { name: 'Lyrics' }).click()
await intoLyrics(page)
await shoot(page, 'phone-lyrics')
await closeDialogs(page)

step('a phone: Home and Search')
// Through the tab bar: a page load would stop the music.
await page.evaluate(() => document.querySelector('audio')?.play())
await page.getByRole('link', { name: 'Home', exact: true }).last().click()
await page.waitForLoadState('networkidle')
// The setup checklist is for a new owner: dismiss it, as anyone set up would have.
await page.getByRole('button', { name: /close|dismiss|hide/i }).first().click({ timeout: 3000 }).catch(() => {})
await page.evaluate(() => scrollTo(0, 0))
await shoot(page, 'phone-home')
await page.getByRole('link', { name: 'Search', exact: true }).last().click()
await page.waitForTimeout(800)
await page.keyboard.type('s')
await page.waitForLoadState('networkidle')
// No focus ring on the field: the shot is of the results.
await page.evaluate(() => document.activeElement?.blur())
await shoot(page, 'phone-search')

step('a tablet, upright: the album with the music bar')
const tablet = await browser.newContext({ viewport: { width: 820, height: 1180 }, deviceScaleFactor: 2, hasTouch: true })
const tab = await tablet.newPage()
await tablet.addInitScript(() => addEventListener('DOMContentLoaded', () => { document.getElementById('splash')?.remove(); document.head.append(Object.assign(document.createElement('style'), { textContent: '[aria-label$=": open Jobs"] { display: none !important }' })) })) // no splash, no job pills in captures
await tab.goto(base + '/login')
await tab.getByLabel('Username').fill(user.username)
await tab.getByLabel('Password').fill(user.password)
await tab.getByRole('button', { name: 'Sign in' }).click()
await tab.waitForURL((u) => !u.pathname.startsWith('/login'))
await tab.goto(albumUrl)
await tab.getByRole('heading', { name: ALBUM }).waitFor()
await tab.getByRole('button', { name: /^Play / }).first().click()
// Older builds open the full player on every width: close it to see the bar.
await tab.getByRole('dialog').waitFor({ timeout: 5000 }).then(() => tab.keyboard.press('Escape'), () => {})
const bar = tab.getByRole('region', { name: /^Now playing/ })
await bar.waitFor({ timeout: 20000 })
await tab.waitForFunction(() => (document.querySelector('audio')?.duration ?? 0) > 60)
await tab.evaluate(() => (document.querySelector('audio').currentTime = 83))
await tab.waitForTimeout(3000)
await tab.screenshot({ path: `${out}tablet-album.jpg`, type: 'jpeg', quality: 85 })

step('a tablet, on its side: the full-screen player')
await tab.setViewportSize({ width: 1180, height: 820 })
await bar.locator('button[aria-describedby]').click()
await tab.getByRole('dialog').waitFor()
await tab.waitForTimeout(3000)
await tab.screenshot({ path: `${out}tablet-player.jpg`, type: 'jpeg', quality: 85 })

step('a tablet, on its side: the synced lyrics')
await tab.getByRole('button', { name: 'Lyrics' }).click()
await intoLyrics(tab)
await shoot(tab, 'tablet-lyrics')
await closeDialogs(tab)

step('a tablet, on its side: a film playing')
await tab.goto(base + '/search?q=Sintel')
await tab.locator('main').getByRole('link', { name: /Sintel/ }).first().click()
await tab.getByRole('heading', { name: 'Sintel' }).waitFor()
// "Resume" once an earlier run left a resume point.
await tab.locator('main').getByRole('button', { name: /^(Play|Resume)/ }).first().click()
await tab.waitForFunction(() => (document.querySelector('video')?.readyState ?? 0) >= 2, null, { timeout: 30000 })
await tab.evaluate(() => (document.querySelector('video').currentTime = 312))
await tab.waitForTimeout(1500)
await tab.mouse.move(600, 400)
await tab.mouse.move(620, 420)
await shoot(tab, 'tablet-video')
await tab.keyboard.press('Escape')

step('a tablet, upright: the server overview')
await tab.setViewportSize({ width: 820, height: 1180 })
// /server lists the servers this person runs (or opens the only one).
await tab.goto(base + '/server')
await tab.waitForLoadState('networkidle')
const serverHref = await tab.evaluate(() => [...document.querySelectorAll('a[href^="/server/"]')].map((a) => a.getAttribute('href')).find((h) => /^\/server\/[^/]+\/?$/.test(h)))
if (serverHref && !/^\/server\/[^/]+/.test(new URL(tab.url()).pathname)) await tab.goto(base + serverHref)
await tab.waitForLoadState('networkidle')
// Its Activity: Status shows the capturing machine's own CPU, memory and disk, Collection its folder paths.
await tab.getByRole('link', { name: 'Activity', exact: true }).first().click()
await tab.waitForLoadState('networkidle')
// The page load paused the song: play on, as someone checking their server would be.
await tab.evaluate(() => document.querySelector('audio')?.play()).catch(() => {})
await tab.waitForTimeout(1500)
await shoot(tab, 'tablet-admin')

step('a computer: the album kept offline')
const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
const desk = await desktop.newPage()
await desktop.addInitScript(() => addEventListener('DOMContentLoaded', () => { document.getElementById('splash')?.remove(); document.head.append(Object.assign(document.createElement('style'), { textContent: '[aria-label$=": open Jobs"] { display: none !important }' })) })) // no splash, no job pills in captures
await desk.goto(base + '/login')
await desk.getByLabel('Username').fill(user.username)
await desk.getByLabel('Password').fill(user.password)
await desk.getByRole('button', { name: 'Sign in' }).click()
await desk.waitForURL((u) => !u.pathname.startsWith('/login'))
// Two of the artist's three albums kept: on the artist's page, their covers carry the on-device mark.
const keep = async () => {
  await desk.locator('main').getByRole('button', { name: 'Keep offline' }).click()
  // It may ask which quality to keep: take its default.
  await desk.getByRole('dialog').getByRole('button', { name: /Keep offline|Save/ }).click({ timeout: 3000 }).catch(() => {})
}
await desk.goto(albumUrl)
await desk.getByRole('heading', { name: ALBUM }).waitFor()
await keep()
await desk.waitForTimeout(1000)
// Through the library, as a person would: a built-in URL would name the server differently from its tiles.
await desk.getByRole('link', { name: 'Music', exact: true }).first().click()
await desk.locator('main').getByRole('link', { name: /Josh Woodward/ }).first().click()
await desk.locator('main').getByRole('link', { name: /Dirty Wings/ }).first().waitFor()
const artistUrl = desk.url()
await desk.locator('main').getByRole('link', { name: /Dirty Wings/ }).first().click()
await desk.getByRole('heading', { name: 'Dirty Wings' }).waitFor()
await keep()
await desk.locator('main').locator('button', { hasText: /^Offline$/ }).waitFor({ timeout: 180000 })
await desk.goto(artistUrl)
await desk.waitForLoadState('networkidle')
await desk.waitForTimeout(4000)
// Down to the albums: an artist of three leaves the rest of the page empty.
await desk.screenshot({ path: `${out}desktop-offline.jpg`, type: 'jpeg', quality: 85, clip: { x: 0, y: 0, width: 1440, height: 720 } })
step('captured desktop-offline')

step('a computer: the tray\'s mini player')
await desk.goto(albumUrl)
await desk.getByRole('heading', { name: ALBUM }).waitFor()
await desk.getByRole('button', { name: /^Play / }).first().click()
await desk.waitForFunction(() => (document.querySelector('audio')?.duration ?? 0) > 60)
await desk.evaluate(() => (document.querySelector('audio').currentTime = 83))
await desk.waitForTimeout(4000)
const songs = ((await api(`/api/v1/libraries/${music}/playable`)).body ?? []).filter((s) => s.album === ALBUM)
// What the main window would send for the song playing: its title, album and place in the song.
const here = {
  ref: `s-home-${songs[0].id}`, kind: 'music', title: songs[0].title, subtitle: `Josh Woodward · ${ALBUM}`, poster: album.poster_url,
  duration: 241, position: 83, paused: false, at: Date.now(), repeat: 'off', shuffled: false,
}
const state = {
  here, hereServer: null, apps: [], appsServer: null, colors: album.colors,
  queue: songs.slice(1, 12).map((s, i) => ({ key: `q${i}`, index: i + 1, title: s.title, line: `Josh Woodward · ${ALBUM}`, poster: album.poster_url, server: '', length: s.length ?? 0 })),
}
// The tray page talks to the desktop app through Tauri: a stand-in delivers the main window's state.
const tray = await desktop.newPage()
await tray.setViewportSize({ width: 420, height: 540 })
await tray.addInitScript(() => {
  const callbacks = {}
  window.__deliver = (event, payload) => Object.values(callbacks).forEach((c) => c.event === event && c.fn({ event, id: 1, payload }))
  let next = 1
  const fns = {}
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: 'tray' }, currentWebview: { windowLabel: 'tray', label: 'tray' } },
    transformCallback: (fn) => ((fns[next] = fn), next++),
    invoke: async (cmd, args) => {
      if (cmd === 'plugin:event|listen') callbacks[args.handler] = { event: args.event, fn: fns[args.handler] }
      return cmd === 'plugin:event|listen' ? args.handler : null
    },
  }
  document.addEventListener('DOMContentLoaded', () => (document.documentElement.style.background = '#14151a'))
})
await tray.goto(base + '/tray')
await tray.waitForTimeout(1500)
await tray.evaluate((s) => window.__deliver('tray-state', s), { ...state, here: { ...state.here, at: Date.now() } })
await tray.addStyleTag({ content: 'html.tray-window, html.tray-window body { background: #14151a !important; }' })
await shoot(tray, 'desktop-tray')

await browser.close()
console.log('done')
