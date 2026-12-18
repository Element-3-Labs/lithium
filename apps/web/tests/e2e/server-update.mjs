// Server updates from About: Alex (the owner) checks for a server update, finds a newer release and
// updates the server, which swaps in the release's signed files and starts again by itself; Rita, not
// an admin, sees no server update. The release is a stand-in (run.mjs makes and signs it).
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

  step('Alex checks for server updates on About: a newer release is offered')
  const page = await signIn('alex')
  await page.goto(`${base}/about`)
  const updates = page.getByRole('group', { name: /updates$/ })
  await updates.getByRole('button', { name: 'Check for server updates' }).click()
  await updates.getByRole('status').filter({ hasText: `Lithium 99.0.0 is available for the server (${before.version} now).` }).waitFor()
  await page.screenshot({ path: `${out}/server-update-found.png` })

  step('Update server: the signed release is swapped in and the server starts again')
  await updates.getByRole('button', { name: 'Update server' }).click()
  await updates.getByRole('status').filter({ hasText: 'Installing 99.0.0' }).waitFor()
  // The "new" program is this build again: it comes back on the same version, and says so.
  await updates.getByRole('status').filter({ hasText: `The server started again on ${before.version}` }).waitFor({ timeout: 60_000 })
  const after = await (await fetch(`${base}/api/v1/health`)).json()
  if (after.boot === before.boot) throw new Error('the server did not start again')
  if (!readFileSync(join(dir, 'install', 'lithium-server'), 'utf8').includes('exec ')) throw new Error('the release program was not put in place')
  if (readFileSync(join(dir, 'install', '.update-old', 'lithium-server'), 'utf8') !== 'the old program') throw new Error('the old program was not kept aside')
  await page.screenshot({ path: `${out}/server-update-done.png` })

  step('Rita, not an admin, sees no server update')
  const rita = await signIn('rita')
  await rita.goto(`${base}/about`)
  await rita.getByRole('heading', { name: 'Your servers' }).waitFor()
  if (await rita.getByRole('button', { name: 'Check for server updates' }).count()) throw new Error('a non-admin can check for server updates')

  if (errors.length) throw new Error(`page errors: ${errors.join('; ')}`)
  console.log('server-update: ok')
} finally {
  await browser.close()
  releases.close()
}
