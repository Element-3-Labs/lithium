// Music apps: Settings → Music apps shows the Subsonic and Jellyfin addresses and makes a music app
// password; a Subsonic client signs in with it (md5 token and salt), lists artists and streams a
// song; a Jellyfin client signs in with the same password, lists albums and streams a track; then
// "Turn off" shuts both out (Subsonic error 40, Jellyfin 401).
// Usage: LITHIUM_URL=http://localhost:18817 BROWSER=chrome OUT_DIR=… node tests/e2e/music-apps.mjs
// A fresh server: the script sets up an `alex` / "a long password" owner if there's none.
import { createHash, randomBytes } from 'node:crypto'
import { chromium, webkit } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.LITHIUM_URL ?? 'http://localhost:18817'
const name = process.env.BROWSER ?? 'chrome'
const out = process.env.OUT_DIR ?? '.'
const step = (text) => console.log(`• [${name}] ${text}`)
const fail = (message) => {
  throw new Error(message)
}

await fetch(`${base}/api/v1/setup`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ username: 'alex', display_name: 'Alex', password: 'a long password' }),
})

const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, permissions: name === 'chrome' ? ['clipboard-read', 'clipboard-write'] : [] })
const page = await context.newPage()
const errors = []
const noise = /access control checks|Load failed/
page.on('pageerror', (e) => noise.test(e.message) || errors.push(e.message))
await page.goto(`${base}/login`)
await page.getByLabel('Username').fill('alex')
await page.getByLabel('Password').fill('a long password')
await page.getByRole('button', { name: 'Sign in' }).click()
await page.waitForURL(`${base}/`)
await shown(page)

step('Settings → Music apps, from the settings sections')
await page.goto(`${base}/settings`)
await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Connections' }).click()
await page.getByRole('link', { name: 'Music apps' }).first().click()
await page.waitForURL(`${base}/settings/music-apps`)
await shown(page)
await page.getByText('Off', { exact: true }).waitFor()
for (const label of ['Subsonic server address', 'Jellyfin server address']) {
  const address = await page.getByRole('textbox', { name: label }).inputValue()
  if (address !== base) fail(`${label}: ${address}`)
}
await page.getByText('Works with Finamp, Manet, Feishin and Music Assistant').waitFor()
const username = await page.getByRole('textbox', { name: 'Username' }).inputValue()
if (username !== 'alex') fail(`username: ${username}`)

step('make a music app password: shown once, with Copy')
await page.getByRole('button', { name: 'Make a password' }).click()
const password = await page.getByRole('textbox', { name: 'Music app password' }).inputValue()
if (!/^[a-z2-9]{24}$/.test(password)) fail(`password: ${password}`)
await page.getByText('shown only this once').waitFor()
await page.getByRole('button', { name: 'Copy music app password' }).click()
if (name === 'chrome' && (await page.evaluate(() => navigator.clipboard.readText())) !== password) fail('Copy didn’t copy the password')
await page.screenshot({ path: `${out}/music-apps-${name}.png`, fullPage: true })

/** A Subsonic call as a client makes it: md5(password + salt), JSON. */
async function rest(method, params = {}, secret = password) {
  const salt = randomBytes(6).toString('hex')
  const token = createHash('md5').update(secret + salt).digest('hex')
  const query = new URLSearchParams({ u: username, t: token, s: salt, v: '1.16.1', c: 'e2e', f: 'json', ...params })
  const response = await fetch(`${base}/rest/${method}.view?${query}`)
  if (!response.ok) fail(`${method}: HTTP ${response.status}`)
  return response
}
const body = async (response) => (await response.json())['subsonic-response']

step('a Subsonic client signs in, lists artists and streams a song')
const ping = await body(await rest('ping'))
if (ping.status !== 'ok' || ping.version !== '1.16.1' || ping.openSubsonic !== true) fail(`ping: ${JSON.stringify(ping)}`)
const artists = await body(await rest('getArtists'))
const names = artists.artists.index.flatMap((i) => i.artist.map((a) => a.name))
if (!names.length) fail(`no artists: ${JSON.stringify(artists)}`)
const found = await body(await rest('search3', { query: '', songCount: '1', artistCount: '0', albumCount: '0' }))
const song = found.searchResult3.song[0]
if (!song?.id) fail(`no song: ${JSON.stringify(found)}`)
const stream = await rest('stream', { id: song.id })
const bytes = (await stream.arrayBuffer()).byteLength
if (!stream.headers.get('content-type')?.startsWith('audio/') || bytes === 0) fail(`stream: ${stream.headers.get('content-type')}, ${bytes} bytes`)

/** A Jellyfin call as an app makes it: its token in the MediaBrowser authorization header. */
const device = 'MediaBrowser Client="e2e", Device="Chrome", DeviceId="e2e-1", Version="1.0"'
async function jellyfin(path, { method = 'GET', body, token } = {}) {
  return fetch(`${base}${path}`, {
    method,
    headers: { authorization: token ? `${device}, Token="${token}"` : device, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
}

step('a Jellyfin client signs in with the same password, lists albums and streams a track')
const info = await (await jellyfin('/System/Info/Public')).json()
if (info.ProductName !== 'Jellyfin Server' || !info.Id) fail(`public info: ${JSON.stringify(info)}`)
const signIn = await jellyfin('/Users/AuthenticateByName', { method: 'POST', body: { Username: username, Pw: password } })
if (!signIn.ok) fail(`Jellyfin sign-in: HTTP ${signIn.status}`)
const session = await signIn.json()
const token = session.AccessToken
const userId = session.User?.Id
if (!token || !userId) fail(`Jellyfin sign-in: ${JSON.stringify(session)}`)
const views = await (await jellyfin(`/Users/${userId}/Views`, { token })).json()
const view = views.Items.find((v) => v.CollectionType === 'music')
if (!view) fail(`no music view: ${JSON.stringify(views)}`)
const albums = await (await jellyfin(`/Users/${userId}/Items?ParentId=${view.Id}&IncludeItemTypes=MusicAlbum&Recursive=true&SortBy=SortName`, { token })).json()
if (!albums.Items?.length || albums.TotalRecordCount < albums.Items.length) fail(`no albums: ${JSON.stringify(albums)}`)
const tracks = await (await jellyfin(`/Users/${userId}/Items?ParentId=${albums.Items[0].Id}&IncludeItemTypes=Audio`, { token })).json()
const track = tracks.Items?.[0]
if (track?.Type !== 'Audio') fail(`no track: ${JSON.stringify(tracks)}`)
const audio = await jellyfin(`/Audio/${track.Id}/universal?UserId=${userId}&Container=mp3,flac,m4a|aac,ogg,opus&api_key=${token}`)
const audioBytes = (await audio.arrayBuffer()).byteLength
if (!audio.ok || !audio.headers.get('content-type')?.startsWith('audio/') || audioBytes === 0) fail(`Jellyfin stream: HTTP ${audio.status}, ${audio.headers.get('content-type')}, ${audioBytes} bytes`)

step('the page says it was used')
await page.reload()
await page.getByText(/last used/).first().waitFor()
if (await page.getByRole('textbox', { name: 'Music app password' }).count()) fail('the password is shown again after a reload')

step('Turn off: the Subsonic client is refused with error 40, the Jellyfin one with 401')
await page.getByRole('button', { name: 'Turn off' }).click()
await page.getByText('Off', { exact: true }).waitFor()
const refused = await body(await rest('ping'))
if (refused.status !== 'failed' || refused.error?.code !== 40) fail(`after Turn off: ${JSON.stringify(refused)}`)
const signedOut = await jellyfin('/Users/Me', { token })
if (signedOut.status !== 401) fail(`Jellyfin token after Turn off: HTTP ${signedOut.status}`)
const noSignIn = await jellyfin('/Users/AuthenticateByName', { method: 'POST', body: { Username: username, Pw: password } })
if (noSignIn.status !== 401) fail(`Jellyfin sign-in after Turn off: HTTP ${noSignIn.status}`)
await page.getByRole('button', { name: 'Make a password' }).waitFor()

if (errors.length) fail(`page errors: ${errors.join('\n')}`)
await browser.close()
step('done')
