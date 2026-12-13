// Artwork far from the screen holds no picture: scrolled to the end of a library of 80 films (each with
// its own poster), the posters far above have let go of theirs, so the pictures on the page stay about
// what a few screens show; scrolled back to the start, the first posters show theirs again, and no
// tile moved. An iPhone's web view was killed at 1.5 GB after a long scroll, every poster still decoded.
// Chrome only (the decoded pixels aren't measured: the <img> on the page are what holds them).
// Usage: BASE_URL=http://localhost:18802 LIBRARY=Films OUT_DIR=… node tests/e2e/memory.mjs
// The server has an `alex` owner account and the LIBRARY library of 80 films with posters.
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const library = process.env.LIBRARY ?? 'Films'
const out = process.env.OUT_DIR ?? '.impeccable/review'
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• ${text}`)
const check = (ok, what) => {
  if (!ok) throw new Error(what)
}

const browser = await chromium.launch({ channel: 'chrome', headless: true })
// A phone: two posters a row.
const context = await browser.newContext({ viewport: { width: 414, height: 700 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true })
const page = await context.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))

await page.goto(`${base}/login`)
await page.getByLabel('Username').fill('alex')
await page.getByLabel('Password').fill('a long password')
await page.getByRole('button', { name: 'Sign in' }).click()
await page.waitForURL(`${base}/`)
await shown(page)

step(`the ${library} library opens with its first posters shown`)
const id = await page.evaluate(async (name) => (await (await fetch('/api/v1/libraries')).json()).find((l) => l.name === name).id, library)
await page.goto(`${base}/libraries/${(await page.locator('a[href^="/libraries/"]').first().getAttribute('href')).split('/')[2]}/${id}`)
const tiles = page.locator('a[href^="/title/"]')
await page.waitForFunction(() => document.querySelectorAll('a[href^="/title/"] img').length >= 4)
/** The tiles on the page, and those with their picture. */
const count = () => page.evaluate(() => ({ tiles: document.querySelectorAll('a[href^="/title/"]').length, pictures: document.querySelectorAll('a[href^="/title/"] img').length }))
const first = tiles.first()
const at = await first.boundingBox()

step('scrolled to the end, the posters far above hold no picture')
for (let i = 0; i < 40 && (await count()).tiles < 80; i++) {
  await page.evaluate(() => scrollBy(0, innerHeight))
  await page.waitForTimeout(150)
}
await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight))
await page.waitForTimeout(800)
const end = await count()
check(end.tiles === 80, `all 80 films are on the page (${end.tiles})`)
check(end.pictures > 0 && end.pictures <= 40, `only the posters near the screen hold a picture (${end.pictures} of ${end.tiles})`)
check((await first.locator('img').count()) === 0, 'the first poster, far above, let go of its picture')
await page.screenshot({ path: `${out}/memory-end.png` })

step('scrolled back to the start, the first posters show again, where they were')
await page.evaluate(() => scrollTo(0, 0))
await first.locator('img').waitFor()
const again = await first.boundingBox()
check(Math.abs(again.y - at.y) < 1 && Math.abs(again.height - at.height) < 1, `the first tile kept its place (${JSON.stringify(at)} → ${JSON.stringify(again)})`)
await page.screenshot({ path: `${out}/memory-start.png` })

check(!errors.length, `no page errors: ${errors.join('; ')}`)
await browser.close()
console.log('memory: passed')
