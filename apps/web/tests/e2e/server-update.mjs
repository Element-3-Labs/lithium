// Server updates from About: Alex (the owner) checks for a server update, finds a newer release and
// updates the server while Rita watches a converted film: it waits for them, and says so. Told to
// update now, it swaps in the release's signed files and starts again by itself; Rita's film plays on,
// from the same stream. Rita, not an admin, sees no server update. The release is a stand-in (run.mjs
// makes and signs it).
// Usage: BASE_URL=http://localhost:18802 RELEASES_PORT=… UPDATE_DIR=… OUT_DIR=… node tests/e2e/server-update.mjs
import { createReadStream, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const dir = process.env.UPDATE_DIR
const out = process.env.OUT_DIR ?? '.impeccable/review'
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• ${text}`)

// Lithium's releases: the feed, then the archive and its signature.
const releases = createServer((req, res) => {
  const path = req.url === '/latest/download/latest.json' ? join(dir, 'latest.json') : join(dir, 'release', req.url.replace(/^\/download\//, ''))
  if (!existsSync(path) || path.includes('..')) return res.writeHead(404).end()
  res.writeHead(200)
  createReadStream(path).pipe(res)
}).listen(Number(process.env.RELEASES_PORT))

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const errors = []

async function signIn(username) {
  const page = await (await browser.newContext()).newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)
  return page
}

try {
  const before = await (await fetch(`${base}/api/v1/health`)).json()

  step('Rita watches Night Sky, converted by the server')
  const rita = await signIn('rita')
  const opened = []
  rita.on('response', async (r) => {
    if (r.request().method() === 'POST' && /\/files\/\d+\/playback$/.test(r.url())) opened.push((await r.json()).session_id)
  })
  // A device that can't open the file as it is: the server converts it, as for most films on a TV.
  await rita.route('**/api/v1/files/*/playback', (route) => {
    const body = route.request().postDataJSON()
    return route.continue({ postData: { ...body, capabilities: { ...body.capabilities, containers: [] } } })
  })
  await rita.goto(`${base}/title/${process.env.FILM}`)
  await rita.getByRole('main').getByRole('button', { name: 'More ways to play' }).click()
  await rita.getByRole('menuitem', { name: 'Play with…' }).click()
  const choices = rita.getByRole('dialog', { name: 'Play with…' })
  await choices.getByLabel('Quality').click()
  await rita.getByRole('option', { name: '2 Mb/s' }).click()
  await choices.getByRole('button', { name: 'Play' }).click()
  const time = () => rita.evaluate(() => document.querySelector('video')?.currentTime ?? 0)
  await rita.waitForFunction(() => document.querySelector('video')?.currentTime > 1, null, { timeout: 30_000 })
  // The whole film converted, as an episode is within a minute or so.
  for (let i = 0; ; i++) {
    if ((await (await fetch(`${base}/api/v1/playback/${opened[0]}/index.m3u8`)).text()).includes('#EXT-X-ENDLIST')) break
    if (i > 60) throw new Error('the film was not converted')
    await rita.waitForTimeout(500)
  }

  step('Alex checks for server updates on About: a newer release is offered')
  const page = await signIn('alex')
  await page.goto(`${base}/about`)
  const updates = page.getByRole('group', { name: /updates$/ })
  await updates.getByRole('button', { name: 'Check for server updates' }).click()
  await updates.getByRole('status').filter({ hasText: `Lithium 99.0.0 is available for the server (${before.version} now).` }).waitFor()
  await page.screenshot({ path: `${out}/server-update-found.png` })

  step('Update server: it waits for Rita, by name, and the film goes on')
  await updates.getByRole('button', { name: 'Update server' }).click()
  await updates.getByRole('status').filter({ hasText: 'Lithium 99.0.0 installs once nobody is watching: Rita is watching Night Sky' }).waitFor({ timeout: 30_000 })
  await updates.getByRole('link', { name: 'Night Sky' }).waitFor()
  await page.screenshot({ path: `${out}/server-update-waiting.png` })
  await page.waitForTimeout(5_000)
  if ((await (await fetch(`${base}/api/v1/health`)).json()).boot !== before.boot) throw new Error('the server started again while Rita watched')

  step('Update now: the signed release is swapped in and the server starts again')
  await updates.getByRole('button', { name: 'Update now' }).click()
  await updates.getByRole('status').filter({ hasText: 'Installing 99.0.0' }).waitFor()
  // The "new" program is this build again: it comes back on the same version, and says so.
  await updates.getByRole('status').filter({ hasText: `The server started again on ${before.version}` }).waitFor({ timeout: 60_000 })
  const after = await (await fetch(`${base}/api/v1/health`)).json()
  if (after.boot === before.boot) throw new Error('the server did not start again')
  if (!readFileSync(join(dir, 'install', 'lithium-server'), 'utf8').includes('exec ')) throw new Error('the release program was not put in place')
  if (readFileSync(join(dir, 'install', '.update-old', 'lithium-server'), 'utf8') !== 'the old program') throw new Error('the old program was not kept aside')
  await page.screenshot({ path: `${out}/server-update-done.png` })

  step('Rita’s film played on, from the same stream, which the server still has')
  const at = await time()
  await rita.waitForFunction((t) => document.querySelector('video')?.currentTime > t + 1, at, { timeout: 10_000 })
  if (opened.length !== 1) throw new Error(`the film was opened ${opened.length} times`)
  for (const name of ['index.m3u8', 'init.mp4']) {
    const answer = await fetch(`${base}/api/v1/playback/${opened[0]}/${name}`)
    if (!answer.ok) throw new Error(`${name} of Rita's stream: ${answer.status} after the restart`)
  }
  await rita.screenshot({ path: `${out}/server-update-film.png` })

  step('Rita, not an admin, sees no server update')
  await rita.goto(`${base}/about`)
  await rita.getByRole('heading', { name: 'Your servers' }).waitFor()
  if (await rita.getByRole('button', { name: 'Check for server updates' }).count()) throw new Error('a non-admin can check for server updates')

  if (errors.length) throw new Error(`page errors: ${errors.join('; ')}`)
  console.log('server-update: ok')
} finally {
  await browser.close()
  releases.close()
}
