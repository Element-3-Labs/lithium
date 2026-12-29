// Home rows: Top watched with badges, Recently added (an album naming its artist), Continue watching (only what was really started, left once
// the credits roll; a show by its next episode), Home settings, activity sharing, and each row's own page (Show all).
// Usage: BASE_URL=http://localhost:18802 BROWSERS=chrome,webkit OUT_DIR=… node tests/e2e/home.mjs
// The server has "Breaking Bad" and movies, and an `alex` / "a long password" owner account.
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { chromium, webkit } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
const browsers = (process.env.BROWSERS ?? 'chrome,webkit').split(',')
mkdirSync(out, { recursive: true })

async function run(name) {
  const step = (text) => console.log(`• [${name}] ${text}`)
  const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const row = (title) => page.getByRole('region', { name: title, exact: true })

  step('sign in and watch an episode')
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)
  const played = await page.evaluate(async () => {
    const json = async (url, init) => (await fetch(url, init)).json()
    await json('/api/v1/me', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ share_activity: true }) })
    const found = await json('/api/v1/search?q=Breaking%20Bad')
    const show = (found.items ?? found).find((i) => i.title === 'Breaking Bad')
    const [season] = await json(`/api/v1/items/${show.id}/children`)
    const id = (await json(`/api/v1/items/${season.id}/children`))[0].id
    const r = await fetch(`/api/v1/items/${id}/progress`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ position: 2, duration: 20 }) })
    return r.ok
  })
  if (!played) throw new Error('progress not saved')
  await page.reload()

  step('Top watched shows the show with Alex’s badge')
  await row('Top watched').getByRole('img', { name: /^Watched by Alex/ }).first().waitFor()
  await row('Recently added').getByRole('link').first().waitFor()
  await page.screenshot({ path: `${out}/home-${name}.png` })

  step('wide windows keep 10rem posters; on a phone they are 8rem and a tile is cut by the edge')
  const poster = '[data-nav-row] > div:not(:has([data-shape=wide], [data-shape=square]))'
  const posterWidth = () => page.locator(poster).first().evaluate((e) => e.getBoundingClientRect().width)
  if ((await posterWidth()) !== 160) throw new Error(`desktop poster ${await posterWidth()}px wide`)
  await page.setViewportSize({ width: 414, height: 896 })
  await page.waitForFunction((s) => document.querySelector(s)?.getBoundingClientRect().width === 128, poster)
  const cut = await row('Recently added').locator('[data-nav-row] > div').evaluateAll((els) => els.some((e) => { const r = e.getBoundingClientRect(); return r.left < innerWidth && r.right > innerWidth }))
  if (!cut) throw new Error('no Recently added tile is cut by the right edge on a phone')
  await shown(page)
  await page.screenshot({ path: `${out}/home-phone-${name}.png`, fullPage: true })
  await page.setViewportSize({ width: 1440, height: 900 })

  step('arrow keys after a mouse click show the focus ring; a click hides it')
  const ring = () => page.evaluate(() => {
    const a = document.activeElement
    return getComputedStyle(a.querySelector(':scope > div') ?? a).outlineStyle
  })
  await page.mouse.click(1000, 30)
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  if ((await ring()) !== 'solid') throw new Error('no focus ring after arrow keys')
  // A mouse press ends keyboard mode: the dialog's first control takes focus without a ring.
  await page.getByRole('button', { name: 'Home settings' }).click()
  await page.getByRole('dialog', { name: 'Home settings' }).waitFor()
  if ((await ring()) === 'solid') throw new Error('focus ring after a mouse click')
  await page.keyboard.press('Escape')

  step('the first arrow after the mouse focuses the first media on screen, not the sidebar')
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Home' }).first().click()
  // Its rows load again: measured before, no tile is on screen yet.
  await page.locator('main [data-media]').first().waitFor()
  const firstOnScreen = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('main [data-media]')].findIndex((el) => {
        const r = el.getBoundingClientRect()
        return r.width > 0 && r.top < innerHeight && r.bottom > 0 && r.left < innerWidth && r.right > 0
      }),
    )
  const focusedMedia = () => page.evaluate(() => [...document.querySelectorAll('main [data-media]')].indexOf(document.activeElement))
  // Scrolled there, and the same tile first for a second: rows still loading move the others.
  let expected = -1
  for (let i = 0, same = 0; i < 50 && same < 5; i++) {
    await page.evaluate(() => scrollTo({ top: 400, behavior: 'instant' }))
    await page.waitForTimeout(200)
    const first = await firstOnScreen()
    same = first >= 0 && first === expected ? same + 1 : 0
    expected = first
  }
  if (expected < 0) throw new Error('no media on screen to focus')
  await page.keyboard.press('ArrowDown')
  if ((await focusedMedia()) !== expected) throw new Error(`Down focused media ${await focusedMedia()}, not the first on screen (${expected})`)
  // From there, Right goes to the row's next tile, and stays put at the row's end (never the buttons over it).
  const hasNext = await page.evaluate(() => {
    const row = document.activeElement?.closest('[data-nav-row]')
    const tiles = row ? [...row.querySelectorAll('[data-media]')] : []
    return tiles.indexOf(document.activeElement) < tiles.length - 1
  })
  await page.keyboard.press('ArrowRight')
  const moved = await focusedMedia()
  if (hasNext ? moved < 0 || moved === expected : moved !== expected) throw new Error(`Right went to media ${moved} from ${expected} (next tile in the row: ${hasNext})`)

  step('rows are single lines; Top watched has no progress bars; shelves link to their library')
  const line = await row('Recently added').evaluate((el) => {
    const tops = [...el.querySelectorAll('a[href^="/title/"]')].map((a) => Math.round(a.getBoundingClientRect().top))
    return new Set(tops).size
  })
  if (line !== 1) throw new Error(`Recently added spans ${line} lines`)
  // Posters, album covers and clip frames side by side: one height (the shapes differ in width).
  const shapes = await row('Recently added').evaluate((el) =>
    [...el.querySelectorAll('[data-shape]')].map((tile) => ({ shape: tile.getAttribute('data-shape'), height: tile.querySelector('a[data-media] > div').offsetHeight })),
  )
  if (new Set(shapes.map((s) => s.shape)).size < 2) throw new Error(`Recently added should mix shapes: ${JSON.stringify(shapes)}`)
  if (new Set(shapes.map((s) => s.height)).size !== 1) throw new Error(`Recently added artwork heights differ: ${JSON.stringify(shapes)}`)
  // An album names its artist under its title, with its year.
  const album = await row('Recently added').locator('[data-shape=square]').first().innerText()
  if (!/\n\S.* · \d{4}$/.test(album.trim())) throw new Error(`Recently added's album doesn't name its artist: ${album}`)
  // Every row alike (Coming this week's album covers among posters too).
  const uneven = await page.evaluate(() =>
    [...document.querySelectorAll('[data-nav-row]')]
      .map((row) => ({ row: row.closest('section')?.querySelector('h2')?.textContent, heights: [...new Set([...row.querySelectorAll('[data-shape] a > div:first-child, [data-shape] [data-media] > div:first-child')].map((d) => d.offsetHeight))] }))
      .filter((r) => r.heights.length > 1),
  )
  if (uneven.length) throw new Error(`rows with artwork of different heights: ${JSON.stringify(uneven)}`)
  if (await row('Top watched').getByRole('progressbar').count()) throw new Error('progress bar in Top watched')
  await row('Movies').getByRole('link', { name: /^Show all/ }).waitFor()

  step('Continue watching: a 10-second look leaves no trace, 2½ minutes do, and the credits end it')
  const film = await page.evaluate(async () => {
    const found = await (await fetch('/api/v1/search?q=Heat')).json()
    return (found.items ?? found).find((i) => i.title === 'Heat' && i.kind === 'movie').id
  })
  const report = (position) =>
    page.evaluate(
      async ([id, position]) => (await fetch(`/api/v1/items/${id}/progress`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ position, duration: 600 }) })).json(),
      [film, position],
    )
  const heat = row('Continue watching').getByRole('link', { name: /^Heat/ })
  if ((await report(10)).position !== 0) throw new Error('10 seconds kept a resume position')
  await page.reload()
  await row('Top watched').waitFor()
  if (await heat.count()) throw new Error('Heat is in Continue watching after 10 seconds')
  await report(150)
  await page.reload()
  await heat.first().waitFor()
  // Its credits start at 8:20 (as the markers job would find): stopping at 8:40 counts as watched.
  execFileSync('sqlite3', ['-cmd', '.timeout 5000', process.env.DB, `UPDATE media_files SET credits_start = 500 WHERE item_id = ${film}`])
  if (!(await report(520)).watched) throw new Error('stopping in the credits didn’t mark Heat watched')
  await page.reload()
  await row('Top watched').waitFor()
  if (await heat.count()) throw new Error('Heat stayed in Continue watching once watched')

  step('a show watched to the end of an episode: Continue watching lists it by its next episode, and it opens the show page')
  const first = await page.evaluate(async () => {
    const json = async (url) => (await fetch(url)).json()
    const found = await json('/api/v1/search?q=Breaking%20Bad')
    const show = (found.items ?? found).find((i) => i.title === 'Breaking Bad')
    const [season] = await json(`/api/v1/items/${show.id}/children`)
    return (await json(`/api/v1/items/${season.id}/children`))[0].id
  })
  const watchedFirst = await page.evaluate(
    async (id) => (await (await fetch(`/api/v1/items/${id}/progress`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ position: 19, duration: 20 }) })).json()).watched,
    first,
  )
  if (!watchedFirst) throw new Error('S01E01 wasn’t marked watched')
  await page.reload()
  const following = row('Continue watching').getByRole('link', { name: /^Breaking Bad/ }).first()
  await following.waitFor()
  const caption = await following.locator('xpath=ancestor::*[@data-media][1]').innerText().catch(() => following.innerText())
  if (!/Next: S01E02/.test(caption)) throw new Error(`Continue watching doesn’t say the next episode: ${caption}`)
  await row('New episodes for you').getByRole('link', { name: /^Breaking Bad/ }).first().waitFor()
  await following.click()
  await page.waitForURL((url) => url.pathname.startsWith('/title/'))
  await shown(page)
  await page.getByRole('heading', { level: 1, name: 'Breaking Bad' }).waitFor()
  await page.getByRole('button', { name: /^Play S1 · E2/ }).first().waitFor()
  // Back as it was for the steps after.
  await page.evaluate((id) => fetch(`/api/v1/items/${id}/watched`, { method: 'DELETE' }), first)
  await page.goto(`${base}/`)
  await row('Top watched').waitFor()

  step('Home settings (top right): Top watched off and 10 per row survive a reload')
  await page.getByRole('button', { name: 'Home settings' }).click()
  const dialog = page.getByRole('dialog', { name: 'Home settings' })
  await dialog.getByRole('radio', { name: '10' }).click()
  await dialog.getByRole('switch', { name: 'Top watched' }).click()
  await page.keyboard.press('Escape')
  await row('Top watched').waitFor({ state: 'detached' })
  await page.reload()
  await row('Recently added').waitFor()
  if (await row('Top watched').count()) throw new Error('Top watched came back after a reload')
  await page.getByRole('button', { name: 'Home settings' }).click()
  if ((await dialog.getByRole('radio', { name: '10' }).getAttribute('aria-checked')) !== 'true') throw new Error('titles per row not remembered')
  await dialog.getByRole('radio', { name: '20' }).click()
  await dialog.getByRole('switch', { name: 'Top watched' }).click()
  await page.keyboard.press('Escape')
  await row('Top watched').waitFor()

  step('Coming this week: Only my libraries on at first; switched off, everything coming, each tile marked with its day, kept after a reload')
  const coming = row('Coming this week')
  await coming.waitFor()
  const mine = coming.getByRole('button', { name: 'Only my libraries' })
  if ((await mine.getAttribute('aria-pressed')) !== 'true') throw new Error('Only my libraries should be on at first')
  await mine.click()
  await coming.locator('[data-shape] a').first().waitFor()
  const days = await coming.evaluate((el) => {
    const names = Array.from({ length: 7 }, (_, n) => new Date(2026, 11, 7 + n).toLocaleDateString(undefined, { weekday: 'short' }))
    const tiles = [...el.querySelectorAll('[data-shape]')]
    const marks = tiles.map((t) => t.querySelector('[data-day]')?.textContent)
    return { marks, bad: marks.filter((m) => !['Today', 'Tomorrow', ...names].includes(m)) }
  })
  if (!days.marks.length || days.bad.length) throw new Error(`tiles without a day mark: ${JSON.stringify(days)}`)
  await page.reload()
  await coming.locator('[data-shape] a').first().waitFor()
  if ((await mine.getAttribute('aria-pressed')) !== 'false') throw new Error('Only my libraries off was not remembered')
  await shown(page)
  await coming.scrollIntoViewIfNeeded()
  await coming.screenshot({ path: `${out}/home-coming-${name}.png` })
  await mine.click()
  if ((await mine.getAttribute('aria-pressed')) !== 'true') throw new Error('Only my libraries did not switch back on')

  step('sharing off removes the badge')
  await page.goto(`${base}/settings`)
  await page.getByRole('button', { name: /^Privacy/ }).click()
  const share = page.getByRole('switch', { name: 'Show what I watch to others' })
  await share.click()
  await page.waitForFunction(() => document.querySelector('[role=switch][aria-labelledby=sharing-heading]')?.getAttribute('aria-checked') === 'false')
  await page.goto(`${base}/`)
  await row('Top watched').waitFor()
  if (await row('Top watched').getByRole('img', { name: /Alex/ }).count()) throw new Error('badge still shown with sharing off')
  await page.goto(`${base}/settings`)
  await page.getByRole('button', { name: /^Privacy/ }).click()
  await share.click()

  step('each row’s Show all opens its own page with the whole list, and Back returns')
  for (const [title, path] of [['Recently added', 'recent'], ['Top watched', 'top'], ['Rediscover', 'rediscover']]) {
    await page.goto(`${base}/`)
    await row('Recently added').waitFor()
    if (await page.getByRole('button', { name: /^Show (all|less)$/ }).count()) throw new Error('a Home row still unfolds in place')
    const onHome = await row(title).locator('[data-media]').count()
    // Home links to the page once the row is full; a shorter row shows whole on Home.
    const all = row(title).getByRole('link', { name: 'Show all' })
    if (await all.count()) await all.click()
    else await page.goto(`${base}/home/${path}`)
    await page.waitForURL(`${base}/home/${path}`)
    await shown(page)
    await page.getByRole('heading', { level: 1, name: title }).waitFor()
    if (onHome) await page.locator('main [data-media]').nth(onHome - 1).waitFor()
    else await page.getByText(/right now|yet:/).waitFor()
  }
  await page.goBack()
  await row('Recently added').waitFor()
  await page.goto(`${base}/home/nothing`)
  await page.getByRole('heading', { name: 'This list doesn’t exist' }).waitFor()

  if (errors.length) throw new Error(`page errors:\n${errors.join('\n')}`)
  console.log(`✓ [${name}] home test passed`)
  await browser.close()
}

for (const name of browsers) await run(name)
