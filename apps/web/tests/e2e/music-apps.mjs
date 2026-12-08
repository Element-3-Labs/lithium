// Music apps: Settings → Music apps makes an app password, a Subsonic client signs in with it (md5
// token and salt), lists artists and streams a song, then "Turn off" shuts it out (error 40).
// Usage: LITHIUM_URL=http://localhost:18817 BROWSER=chrome OUT_DIR=… node tests/e2e/music-apps.mjs
// A fresh server: the script sets up an `alex` / "a long password" owner if there's none.
import { createHash, randomBytes } from 'node:crypto'
import { chromium, webkit } from 'playwright-core'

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

step('Settings → Music apps, from the settings sections')
await page.goto(`${base}/settings`)
await page.getByRole('link', { name: 'Music apps' }).first().click()
await page.waitForURL(`${base}/settings/music-apps`)
await page.getByText('Off', { exact: true }).waitFor()
const address = await page.getByRole('textbox', { name: 'Server address' }).inputValue()
if (address !== base) fail(`server address: ${address}`)
const username = await page.getByRole('textbox', { name: 'Username' }).inputValue()
if (username !== 'alex') fail(`username: ${username}`)

step('make a password: shown once, with Copy')
await page.getByRole('button', { name: 'Make a password' }).click()
const password = await page.getByRole('textbox', { name: 'Password' }).inputValue()
if (!/^[a-z2-9]{24}$/.test(password)) fail(`password: ${password}`)
await page.getByText('shown only this once').waitFor()
await page.getByRole('button', { name: 'Copy password' }).click()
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

step('the page says it was used')
await page.reload()
await page.getByText(/last used/).first().waitFor()
if (await page.getByRole('textbox', { name: 'Password' }).count()) fail('the password is shown again after a reload')

step('Turn off: the client is refused with error 40')
await page.getByRole('button', { name: 'Turn off' }).click()
await page.getByText('Off', { exact: true }).waitFor()
const refused = await body(await rest('ping'))
if (refused.status !== 'failed' || refused.error?.code !== 40) fail(`after Turn off: ${JSON.stringify(refused)}`)
await page.getByRole('button', { name: 'Make a password' }).waitFor()

if (errors.length) fail(`page errors: ${errors.join('\n')}`)
await browser.close()
step('done')
