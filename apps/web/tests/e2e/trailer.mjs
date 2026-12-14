// Watch trailer on a title page: a trailer file beside the film is not one of its files, and plays in
// the page's own player; a title with only TMDB's trailer opens the YouTube player.
// Usage: BASE_URL=http://localhost:18802 DB=…/lithium.db node tests/e2e/trailer.mjs
// The server has the film "Dusk" with "Dusk (2001)-trailer.mp4" beside it, and the movie "Night Sky".
import { execFileSync } from 'node:child_process'
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

/** Watch trailer is in the Play button's ▾ menu. */
async function watchTrailer(page) {
  await page.getByRole('button', { name: 'More ways to play' }).click()
  await page.getByRole('menuitem', { name: 'Watch trailer' }).click()
}

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const sql = (statement) => execFileSync('sqlite3', ['-cmd', '.timeout 5000', process.env.DB, statement]).toString().trim()
const step = (text) => console.log(`• ${text}`)

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const errors = []
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)
  const key = await page.evaluate(async () => (await (await fetch('/api/v1/health')).json()).public_key)
  const detail = (id) => page.evaluate(async (id) => (await fetch(`/api/v1/items/${id}`)).json(), id)

  step('a trailer file beside the film is not one of its files')
  // Its title comes from the file's own tags.
  const [dusk, duskTitle] = sql("SELECT id, title FROM items WHERE kind = 'movie' AND title LIKE '%Dusk%'").split('|')
  if (!dusk) throw new Error('no movie "Dusk"')
  const files = sql(`SELECT path FROM media_files WHERE item_id = ${dusk}`).split('\n').filter(Boolean)
  if (files.length !== 1 || /-trailer/.test(files[0])) throw new Error(`Dusk's files: ${files.join(', ')}`)
  const { trailer } = await detail(dusk)
  if (!trailer?.local) throw new Error(`Dusk's trailer: ${JSON.stringify(trailer)}`)

  step('Watch trailer plays the file')
  await page.goto(`${base}/title/s-${key}-${dusk}`)
  await shown(page)
  await watchTrailer(page)
  const dialog = page.getByRole('dialog', { name: `${duskTitle}: trailer` })
  await dialog.waitFor()
  await page.waitForFunction(() => {
    const v = document.querySelector('[role="dialog"] video')
    return v && v.currentTime > 0.5 && !v.paused
  }, null, { timeout: 60_000 })
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'detached' })

  step("a title with only TMDB's trailer opens the YouTube player")
  const night = sql("SELECT id FROM items WHERE kind = 'movie' AND title = 'Night Sky'")
  sql(`UPDATE items SET trailer_key = 'm4tr1x' WHERE id = ${night}`)
  if ((await detail(night)).trailer?.youtube !== 'm4tr1x') throw new Error("Night Sky's trailer isn't TMDB's")
  await page.goto(`${base}/title/s-${key}-${night}`)
  await shown(page)
  await watchTrailer(page)
  const youtube = page.getByRole('dialog', { name: 'Night Sky: trailer' })
  await youtube.waitFor()
  await youtube.getByRole('link', { name: /YouTube/ }).waitFor()
  if (await youtube.locator('video').count()) throw new Error('the YouTube trailer opened a file player')

  step('a title without a trailer has no Watch trailer')
  sql(`UPDATE items SET trailer_key = NULL WHERE id = ${night}`)
  await page.reload()
  await shown(page)
  await page.getByRole('button', { name: 'More ways to play' }).click()
  await page.getByRole('menuitem').first().waitFor()
  if (await page.getByRole('menuitem', { name: 'Watch trailer' }).count()) throw new Error('Watch trailer shows without a trailer')
  await page.keyboard.press('Escape')

  if (errors.length) throw new Error(`page errors: ${errors.join('; ')}`)
  console.log('trailer: ok')
} finally {
  await browser.close()
}
