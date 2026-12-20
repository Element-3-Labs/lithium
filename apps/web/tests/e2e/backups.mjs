// Backups: Server settings → Backups backs up now, verifies, downloads and deletes a backup; a new
// server's setup screen then restores the downloaded file and comes back as the first server.
// Usage: BASE_URL=http://localhost:18850 NEW_URL=http://localhost:18851 DAV_URL=http://127.0.0.1:18852/lithium BROWSERS=chrome OUT_DIR=… node tests/e2e/backups.mjs
// BASE_URL has an `alex` / "a long password" owner. NEW_URL is a server with no account yet, run so that
// it starts again on exit code 75 (as systemd's RestartForceExitStatus=75 or the apps do). DAV_URL
// is a WebDAV folder with user `me` / password `pw` (`rclone serve webdav DIR --user me --pass pw`).
import { mkdirSync, statSync } from 'node:fs'
import { chromium, webkit } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18850'
const fresh = process.env.NEW_URL ?? 'http://localhost:18851'
const dav = process.env.DAV_URL ?? 'http://127.0.0.1:18852/lithium'
const out = process.env.OUT_DIR ?? '.impeccable/review'
const browsers = (process.env.BROWSERS ?? 'chrome').split(',')
mkdirSync(out, { recursive: true })

async function run(name) {
  const step = (text) => console.log(`• [${name}] ${text}`)
  const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)
  const key = (await (await fetch(`${base}/api/v1/health`)).json()).public_key

  step('the page opens on “Back up now”, which makes a backup')
  await page.goto(`${base}/server/${encodeURIComponent(key)}/settings/backups`)
  const now = page.getByRole('button', { name: 'Back up now' })
  await now.waitFor()
  await now.click()
  await page.getByText('1 backup', { exact: true }).waitFor({ timeout: 60_000 })
  await page.getByText(/Last backup .*ago|Last backup just now/).first().waitFor()

  step('Verify says it is OK; Download saves the file')
  await page.getByRole('button', { name: 'Verify', exact: true }).click()
  await page.getByText('This backup is OK').waitFor()
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download', exact: true }).click()])
  const file = `${out}/backup-${name}.zip`
  await download.saveAs(file)
  if (!download.suggestedFilename().startsWith('lithium-backup-')) throw new Error(`downloaded ${download.suggestedFilename()}`)
  await page.screenshot({ path: `${out}/backups-${name}.png`, fullPage: true })

  step('Restore… shows what the backup holds, and Cancel leaves the server as it is')
  await page.getByRole('button', { name: 'Restore…' }).click()
  await page.getByRole('heading', { name: /^Restore .+\?$/ }).waitFor()
  await page.getByRole('button', { name: 'Replace this server and restart' }).waitFor()
  await page.getByRole('button', { name: 'Cancel' }).click()

  step('Delete asks first, then removes it')
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await page.getByRole('button', { name: 'Delete backup' }).click()
  await page.getByText('0 backups', { exact: true }).waitFor()

  step('Where: each kind has its fields; a WebDAV folder tests, saves and takes a backup')
  await page.getByRole('button', { name: /^Where/ }).click()
  const kind = page.getByRole('combobox', { name: 'Kind' })
  await kind.click()
  await page.getByRole('option', { name: 'S3-compatible storage' }).click()
  for (const label of ['Address', 'Bucket', 'Access key', 'Secret key']) await page.getByLabel(label, { exact: true }).waitFor()
  await kind.click()
  await page.getByRole('option', { name: 'SFTP' }).click()
  await page.getByText('Test it once').waitFor()
  await kind.click()
  await page.getByRole('option', { name: 'WebDAV' }).click()
  await page.getByLabel('Address', { exact: true }).fill(dav)
  await page.getByLabel(/^User/).fill('me')
  await page.getByLabel(/^Password/).first().fill('pw')
  await page.getByRole('button', { name: 'Test', exact: true }).click()
  await page.getByText('Lithium can save backups there').waitFor()
  await page.getByRole('button', { name: 'Save', exact: true }).first().click()
  await page.getByText('WebDAV on 127.0.0.1').waitFor()
  await page.getByRole('button', { name: 'Back up now' }).click()
  await page.getByText('1 backup', { exact: true }).waitFor({ timeout: 60_000 })
  await page.screenshot({ path: `${out}/backups-webdav-${name}.png`, fullPage: true })

  step('a new server’s setup restores the file, restarts, and is the first server')
  await page.goto(`${fresh}/setup`)
  await page.getByRole('button', { name: 'Restore from a backup' }).click()
  await page.getByLabel('Backup file').setInputFiles(file)
  // The upload shows how far it is ("Uploading backup.zip… 42 %"): slowed to about 3 s in Chrome, so it's seen.
  if (name !== 'webkit') {
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: Math.max(16_384, statSync(file).size / 3) })
  }
  await page.evaluate(() => {
    window.__percent = false
    new MutationObserver(() => (window.__percent ||= /Uploading .+… \d+ %/.test(document.body.innerText))).observe(document.body, { subtree: true, childList: true, characterData: true })
  })
  await page.getByRole('button', { name: 'Open' }).click()
  await page.getByRole('heading', { name: /^Restore .+\?$/ }).waitFor({ timeout: 60_000 })
  if (!(await page.evaluate(() => window.__percent))) throw new Error('the upload never showed its percent')
  await page.getByText('This server becomes').waitFor()
  await page.screenshot({ path: `${out}/backups-restore-${name}.png` })
  await page.getByRole('button', { name: 'Replace this server and restart' }).click()
  await page.getByText('Restarting…').waitFor()
  await page.waitForURL((url) => !url.pathname.startsWith('/setup'), { timeout: 90_000 })
  await shown(page)
  const restored = (await (await fetch(`${fresh}/api/v1/health`)).json()).public_key
  if (restored !== key) throw new Error('the restored server has another identity')
  // Sign-ins come along: the session made on the first server works on the restored one.
  const me = await page.evaluate(() => fetch('/api/v1/me').then((r) => r.json()))
  if (me.username !== 'alex') throw new Error(`signed in as ${JSON.stringify(me)}`)

  if (errors.length) throw new Error(`page errors: ${errors.join('; ')}`)
  await browser.close()
  step('ok')
}

for (const name of browsers) await run(name)
