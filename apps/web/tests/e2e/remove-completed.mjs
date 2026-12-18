// Downloads: "Remove completed" asks first, warns that the ones still seeding stop before their
// seed goal, and removes them all with their files in the downloads folder (libraries keep theirs). The downloads and the removal are stubbed.
// Usage: BASE_URL=http://localhost:18802 BROWSERS=chrome OUT_DIR=… node tests/e2e/remove-completed.mjs
// The server has an `alex` / "a long password" owner account.
import { mkdirSync } from 'node:fs'
import { chromium, webkit } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
const browsers = (process.env.BROWSERS ?? 'chrome').split(',')
mkdirSync(out, { recursive: true })

const download = (id, extra) => ({
  id, name: `Download ${id}`, info_hash: `${id}`.repeat(40).slice(0, 40), state: 'downloading', progress: 0.4, size: 4e9, downloaded: 1.6e9,
  download_speed: 1e6, upload_speed: 0, peers: 3, seeds: 2, ratio: 0, uploaded: 0, playable: false, episodes: [], added_at: '2026-12-05T10:00:00Z', ...extra,
})
const done = { progress: 1, downloaded: 4e9, completed_at: '2026-12-05T11:00:00Z' }

async function run(name) {
  const step = (text) => console.log(`• [${name}] ${text}`)
  const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  // WebKit reports the requests it cancels when a page is left.
  page.on('pageerror', (e) => /access control checks|Load failed/.test(e.message) || errors.push(e.message))
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)
  const key = (await (await fetch(`${base}/api/v1/health`)).json()).public_key

  let list = [download(1), download(2, { ...done, state: 'seeding', ratio: 0.3 }), download(3, { ...done, state: 'completed' })]
  let removals = 0
  await page.route(/\/api\/v1\/downloads$/, (route) =>
    route.fulfill({
      json: { downloads: list, engine_error: null, free_space: 1e12, speed_limited: false, low_disk: false, schedule: null, port: { port: 6881, state: 'open', score: 100, term: '' } },
    }),
  )
  await page.route(/\/api\/v1\/downloads\/remove-finished$/, (route) => {
    removals += 1
    list = list.filter((d) => !d.completed_at)
    route.fulfill({ json: { removed: 2 } })
  })

  step('the button asks first, and says the seeding one stops before its goal')
  await page.goto(`${base}/server/${encodeURIComponent(key)}/downloads`)
  await page.getByRole('button', { name: 'Remove completed' }).click()
  const dialog = page.getByRole('alertdialog', { name: 'Remove all 2 completed downloads?' })
  await dialog.getByText(/1 still shares: it stops now, even if the seed goal \(ratio or time\) isn’t reached yet/).waitFor()
  await dialog.getByText(/their files are deleted from the downloads folder\. What’s in your libraries stays\./).waitFor()
  await page.screenshot({ path: `${out}/remove-completed-${name}.png` })
  await dialog.getByRole('button', { name: 'Keep them' }).click()
  if (removals) throw new Error('Keep them removed downloads')

  step('confirmed: removed, and the button goes with them')
  await page.getByRole('button', { name: 'Remove completed' }).click()
  await dialog.getByRole('button', { name: 'Remove completed' }).click()
  await page.getByText('Removed 2 completed downloads and their files in the downloads folder. Your libraries keep theirs.').waitFor()
  await page.getByRole('button', { name: 'Remove completed' }).waitFor({ state: 'detached' })
  if (removals !== 1) throw new Error(`removed ${removals} times`)

  if (errors.length) throw new Error(`page errors: ${errors.join(' | ')}`)
  await browser.close()
}

for (const name of browsers) await run(name)
console.log('remove-completed: all passed')
