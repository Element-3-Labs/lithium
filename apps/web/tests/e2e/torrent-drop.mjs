// Dropping .torrent files: a file dragged in from outside shows the overlay and opens Downloads;
// a poster or link dragged inside the app does nothing (no overlay, no "Drop a .torrent file, videos or music").
// Usage: BASE_URL=http://localhost:18802 node tests/e2e/torrent-drop.mjs (an admin `alex` / "a long password")
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const step = (text) => console.log(`• [chrome] ${text}`)
const overlay = 'Drop media to import it, or .torrent files to download them'

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
await page.goto(`${base}/login`)
await page.getByLabel('Username').fill('alex')
await page.getByLabel('Password').fill('a long password')
await page.getByRole('button', { name: 'Sign in' }).click()
await page.waitForURL(`${base}/`)
await shown(page)
await page.locator('[data-media] img').first().waitFor()

step('a poster dragged inside the app: the drag is refused, no overlay')
const refused = await page.evaluate(() => {
  const img = document.querySelector('[data-media] img')
  const e = new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: new DataTransfer() })
  img.dispatchEvent(e)
  return e.defaultPrevented
})
if (!refused) throw new Error('dragging a poster was allowed')
// Real mouse drag of a poster onto the page.
const poster = page.locator('[data-media] img').first()
const box = await poster.boundingBox()
await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
await page.mouse.down()
await page.mouse.move(700, 500, { steps: 10 })
await page.mouse.up()
if (await page.getByText(overlay).isVisible()) throw new Error('the torrent overlay showed for a poster')
if (await page.getByText('Drop a .torrent file, videos or music.').isVisible()) throw new Error('a poster drop asked for a .torrent file')

step('a .torrent file dragged in from outside: the overlay shows, the drop opens Downloads')
const dataTransfer = await page.evaluateHandle(() => {
  const dt = new DataTransfer()
  dt.items.add(new File(['d4:infod4:name4:testee'], 'test.torrent', { type: 'application/x-bittorrent' }))
  return dt
})
await page.dispatchEvent('body', 'dragover', { dataTransfer })
await page.getByText(overlay).waitFor()
await page.dispatchEvent('body', 'drop', { dataTransfer })
await page.waitForURL(/\/server\/[^/]+\/downloads/)
await shown(page)
await page.getByText(overlay).waitFor({ state: 'hidden' })

console.log('✓ only files from outside the app count as torrent drops')
await browser.close()
