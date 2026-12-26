// Title page actions on a movie and a show: Play and Resume, Mark watched / unwatched, Favorite and
// Later, the ⋯ menu (Add to playlist…, Fill in missing info, Replace all info, Fix match…, Change
// rating…), and the Monitored switch (admins, matched movies and shows only, never music, clips or
// phones). On a phone: a small cover beside the title, Play and the ⋯ on one line across the width,
// everything else (Keep offline and Play on… too) in that menu.
// Usage: BASE_URL=http://localhost:18802 DB=…/lithium.db BROWSERS=chrome,webkit OUT_DIR=… node tests/e2e/title-actions.mjs
// The server has the movie "Night Sky" (10 s or more, matched with TMDB), the show "Breaking Bad" (matched),
// the album "Discovery", the clip "Sunset clip", an `alex` owner and a `rita` user ("a long password").
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { chromium, webkit } from 'playwright-core'
import { resumeAt } from './lib/resume.mjs'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
const browsers = (process.env.BROWSERS ?? 'chrome').split(',')
mkdirSync(out, { recursive: true })
const sql = (statement) => execFileSync('sqlite3', ['-cmd', '.timeout 5000', process.env.DB, statement]).toString().trim()

async function signIn(page, username = 'alex') {
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)
  // WebKit reports Home's requests cut short by leaving it as page errors.
  await page.waitForLoadState('networkidle')
}

/** A call to the API with the page's session. */
const call = (page, method, path, body) =>
  page.evaluate(
    async ([method, path, body]) => {
      const r = await fetch(`/api/v1${path}`, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body && JSON.stringify(body) })
      if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${await r.text()}`)
      return r.status === 204 ? null : r.json().catch(() => null)
    },
    [method, path, body],
  )

/** The page's address of a title: `s-<server key>-<id>`. */
async function titleUrl(page, title, kind) {
  // The server's key (its public key): this page's own server isn't kept in localStorage.
  const key = (await call(page, 'GET', '/health')).public_key
  const id = sql(`SELECT id FROM items WHERE kind = '${kind}' AND title = '${title}'`)
  if (!id) throw new Error(`no ${kind} "${title}"`)
  return { id: Number(id), url: `${base}/title/s-${key}-${id}` }
}

/** The ⋯ menu's item labels. */
async function menuLabels(page) {
  await page.getByRole('button', { name: 'More actions' }).click()
  const menu = page.getByRole('menu')
  await menu.waitFor()
  return (await menu.getByRole('menuitem').allInnerTexts()).map((t) => t.trim())
}
const pick = async (page, label) => {
  await page.getByRole('button', { name: 'More actions' }).click()
  await page.getByRole('menuitem', { name: label, exact: true }).click()
}
const expectIn = (labels, wanted, where) => {
  for (const label of wanted) if (!labels.includes(label)) throw new Error(`${where}: no "${label}" in the ⋯ menu (${labels.join(', ')})`)
}

async function run(name) {
  const step = (text) => console.log(`• [${name}] ${text}`)
  const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
  const errors = []
  const open = async (options) => {
    const page = await browser.newPage(options)
    // WebKit reports a cross-site request the page drops (Home's release calendar) as an error.
    page.on('pageerror', (e) => /access control checks/.test(e.message) || errors.push(e.message))
    return page
  }
  const page = await open({ viewport: { width: 1440, height: 900 } })
  await signIn(page)
  const movie = await titleUrl(page, 'Night Sky', 'movie')
  const show = await titleUrl(page, 'Breaking Bad', 'show')
  const album = await titleUrl(page, 'Discovery', 'album')
  const clip = await titleUrl(page, 'Sunset clip', 'video')
  const heading = (title) => page.getByRole('heading', { level: 1, name: title })
  const button = (label) => page.getByRole('button', { name: label, exact: true })
  const monitored = page.getByRole('switch', { name: 'Monitored' })

  step('a long description shows two lines and “more”, which opens it and “less” closes it')
  sql(`UPDATE items SET overview = '${'A long night under a clear sky, told from the ground and from far above. '.repeat(12)}' WHERE id = ${movie.id}`)
  await page.goto(movie.url)
  await heading('Night Sky').waitFor()
  // The cover starts level with the title, at the top of the header (not at its bottom).
  const [poster, top] = await Promise.all([page.locator('header > div').first().boundingBox(), heading('Night Sky').boundingBox()])
  if (Math.abs(poster.y - top.y) > 8) throw new Error(`the cover starts at ${poster.y}, the title at ${top.y}`)
  const description = page.locator('p', { hasText: 'A long night under a clear sky' })
  const lines = () => description.evaluate((p) => Math.round(p.clientHeight / parseFloat(getComputedStyle(p).lineHeight)))
  await button('more').waitFor()
  if ((await lines()) !== 2) throw new Error(`the description shows ${await lines()} lines, not 2`)
  // “more” ends the second line, at the text's right edge (not on a line of its own).
  const [text, more] = await Promise.all([description.boundingBox(), button('more').boundingBox()])
  if (Math.abs(more.y + more.height - (text.y + text.height)) > 4 || Math.abs(more.x + more.width - (text.x + text.width)) > 4) throw new Error(`“more” isn't at the end of the second line: ${JSON.stringify({ text, more })}`)
  await description.locator('..').screenshot({ path: `${out}/title-actions-${name}-description.png` })
  await button('more').click()
  await button('less').waitFor()
  if ((await lines()) <= 2) throw new Error('“more” didn’t open the description')
  await button('less').click()
  await button('more').waitFor()
  step('on a phone, the long description shows whole, with no “more”')
  await page.setViewportSize({ width: 390, height: 844 })
  await button('more').waitFor({ state: 'detached' })
  if ((await lines()) <= 2) throw new Error('a phone clamps the description')
  await page.setViewportSize({ width: 1440, height: 900 })
  await button('more').waitFor()
  sql(`UPDATE items SET overview = 'A short night.' WHERE id = ${movie.id}`)
  await page.reload()
  await description.or(page.locator('p', { hasText: 'A short night.' })).first().waitFor()
  if (await button('more').count()) throw new Error('a short description has “more”')

  step('a movie: Mark watched, then unwatched')
  await page.goto(movie.url)
  await heading('Night Sky').waitFor()
  await button('Play').waitFor()
  await button('Mark watched').click()
  await button('Mark unwatched').waitFor()
  if (!(await call(page, 'GET', `/items/${movie.id}`)).watched) throw new Error('Mark watched didn’t save')
  await button('Mark unwatched').click()
  await button('Mark watched').waitFor()
  if ((await call(page, 'GET', `/items/${movie.id}`)).watched) throw new Error('Mark unwatched didn’t save')

  step('Favorite and Later toggle, and stay after a reload')
  for (const [off, on] of [['Add to Favorites', 'In your Favorites'], ['Save for later', 'In your Later']]) {
    if ((await button(off).getAttribute('aria-pressed')) !== 'false') throw new Error(`"${off}" starts pressed`)
    await button(off).click()
    await button(on).waitFor()
    if ((await button(on).getAttribute('aria-pressed')) !== 'true') throw new Error(`"${on}" isn’t pressed`)
  }
  await page.reload()
  await button('In your Favorites').waitFor()
  await button('In your Later').waitFor()
  await button('In your Favorites').click()
  await button('In your Later').click()
  await button('Add to Favorites').waitFor()
  await button('Save for later').waitFor()

  step('Monitored: shown to the owner on a matched movie, and it saves')
  await monitored.waitFor()
  const wasOn = (await monitored.getAttribute('aria-checked')) === 'true'
  await monitored.click()
  await page.waitForFunction((on) => document.querySelector('[role=switch][aria-labelledby^="monitored-"]')?.getAttribute('aria-checked') === String(on), !wasOn)
  if ((await call(page, 'GET', `/items/${movie.id}/monitoring`)).monitored === wasOn) throw new Error('Monitored didn’t save')
  await monitored.click()
  await page.waitForFunction((on) => document.querySelector('[role=switch][aria-labelledby^="monitored-"]')?.getAttribute('aria-checked') === String(on), wasOn)

  step('the ⋯ menu has the playlist and info actions')
  const labels = await menuLabels(page)
  expectIn(labels, ['Add to playlist…', 'Fill in missing info', 'Replace all info', 'Fix match…', 'Change rating…'], 'movie')
  // On a desktop, Favorites and Later are buttons, not menu items.
  if (labels.includes('Add to Favorites')) throw new Error('the desktop ⋯ menu repeats Favorites')
  await page.screenshot({ path: `${out}/title-actions-${name}-menu.png` })
  await page.keyboard.press('Escape')

  step('Add to playlist… creates a playlist with the movie')
  await pick(page, 'Add to playlist…')
  const adding = page.getByRole('dialog', { name: 'Add to playlist' })
  await adding.getByLabel('New playlist name').fill('Movie night')
  await adding.getByRole('button', { name: 'Create' }).click()
  await adding.waitFor({ state: 'detached' })
  const playlists = await call(page, 'GET', '/playlists')
  const created = (playlists.items ?? playlists).find((p) => p.name === 'Movie night')
  if (!created || created.item_count !== 1) throw new Error(`the playlist wasn’t made with the movie: ${JSON.stringify(created)}`)

  step('Fill in missing info and Replace all info ask the server')
  for (const [label, mode] of [['Fill in missing info', 'missing'], ['Replace all info', 'replace']]) {
    const asked = page.waitForResponse((r) => r.url().includes(`/items/${movie.id}/metadata/refresh`) && r.url().includes(`mode=${mode}`))
    await pick(page, label)
    const response = await asked
    if (!response.ok()) throw new Error(`${label}: ${response.status()}`)
  }

  step('Fix match… opens its dialog')
  await pick(page, 'Fix match…')
  const fix = page.getByRole('dialog', { name: /^Fix match/ })
  await fix.waitFor()
  await page.keyboard.press('Escape')
  await fix.waitFor({ state: 'detached' })

  step('Change rating… sets a rating shown beside the facts, and the provider’s comes back')
  await pick(page, 'Change rating…')
  const rating = page.getByRole('dialog', { name: 'Change rating' })
  await rating.getByLabel('Rating').fill('E2E-15')
  await rating.getByLabel(/^Ages/).fill('15')
  await rating.getByRole('button', { name: 'Save rating' }).click()
  await rating.waitFor({ state: 'detached' })
  await page.locator('main header').getByText('E2E-15', { exact: true }).waitFor()
  if ((await call(page, 'GET', `/items/${movie.id}`)).content_rating !== 'E2E-15') throw new Error('the rating didn’t save')
  await pick(page, 'Change rating…')
  await rating.getByRole('button', { name: 'Use the provider’s rating' }).click()
  await rating.waitFor({ state: 'detached' })
  await page.locator('main header').getByText('E2E-15', { exact: true }).waitFor({ state: 'detached' })

  step('a rating saved while the page reloads stays, though the older answer comes last')
  // One reload, asked for by an event of this script's own; the server's are kept back meanwhile.
  let quiet = true
  let tell
  await page.routeWebSocket(/\/api\/v1\/events/, (ws) => {
    const server = ws.connectToServer()
    server.onMessage((message) => (quiet && String(message).includes('"metadata.updated"') ? undefined : ws.send(message)))
    tell = (event) => ws.send(JSON.stringify(event))
  })
  const { library_id } = await call(page, 'GET', `/items/${movie.id}`)
  await page.reload()
  await button('More actions').waitFor()
  await page.waitForLoadState('networkidle')
  const itemUrl = new RegExp(`/api/v1/items/${movie.id}$`)
  let release
  const released = new Promise((resolve) => (release = resolve))
  let held
  const oldAnswer = new Promise((resolve) => (held = resolve))
  // A reload asks twice: which copy the page is for, then its details, which it shows. Those are held.
  let asks = 0
  await page.route(itemUrl, async (route) => {
    if (++asks === 1) return route.continue()
    const response = await route.fetch()
    held()
    await released
    await route.fulfill({ response })
  })
  tell({ type: 'metadata.updated', data: { library_id } })
  await Promise.race([oldAnswer, page.waitForTimeout(30000).then(() => Promise.reject(new Error('the page didn’t reload')))])
  await page.waitForTimeout(500)
  await pick(page, 'Change rating…')
  await rating.getByLabel('Rating').fill('E2E-16')
  await rating.getByLabel(/^Ages/).fill('16')
  await rating.getByRole('button', { name: 'Save rating' }).click()
  await rating.waitFor({ state: 'detached' })
  const answered = page.waitForResponse((r) => itemUrl.test(r.url()))
  release()
  await answered
  await page.waitForTimeout(1000)
  if (!(await page.locator('main header').getByText('E2E-16', { exact: true }).isVisible())) throw new Error('an older answer hid the new rating')
  await page.unroute(itemUrl)
  quiet = false
  await call(page, 'DELETE', `/items/${movie.id}/rating`)

  step('a movie in progress: Resume plays from there, From the start is in Play’s menu')
  resumeAt(movie.id, 5, 10)
  await page.reload()
  // The menu first: stopping the play below saves a few seconds, under the 2-minute bar, so the title starts over.
  await button('More ways to play').click()
  await page.getByRole('menuitem', { name: 'From the start' }).waitFor()
  await page.keyboard.press('Escape')
  // The player's progress saves, counted until they're answered: the next step writes its own state after them.
  let saving = 0
  const isSave = (r) => r.method() === 'PUT' && /\/items\/\d+\/progress$/.test(r.url())
  page.on('request', (r) => isSave(r) && saving++)
  for (const done of ['requestfinished', 'requestfailed']) page.on(done, (r) => isSave(r) && saving--)
  await button('Resume from 0:05').click()
  const player = page.getByRole('dialog', { name: /^Playing / })
  await player.waitFor()
  await page.waitForFunction(() => {
    const v = document.querySelector('video')
    return v && v.currentTime > 4.5
  }, null, { timeout: 30_000 })
  await page.keyboard.press('Escape')
  await player.waitFor({ state: 'detached' })
  await page.waitForTimeout(500)
  for (let i = 0; saving > 0; i++) {
    if (i > 150) throw new Error('the player’s progress saves never answered')
    await page.waitForTimeout(100)
  }

  step('a started movie’s tile menu: Mark unwatched forgets where it was')
  // Playing a few seconds of the 10-second film above left no resume: started again, as after a longer play.
  resumeAt(movie.id, 5, 10)
  await page.goto(`${base}/`)
  const continuing = page.getByRole('region', { name: 'Continue watching' })
  const tile = continuing.locator('a[data-media]', { hasText: 'Night Sky' })
  await tile.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Mark watched' }).waitFor()
  await page.getByRole('menuitem', { name: 'Mark unwatched' }).click()
  await page.waitForFunction(
    async (id) => {
      const r = await fetch(`/api/v1/items/${id}`, { credentials: 'include' })
      const item = r.ok && (await r.json())
      return item && item.position === 0 && !item.watched
    },
    movie.id,
    { timeout: 10_000 },
  )
  // It leaves Continue watching at once.
  await tile.waitFor({ state: 'detached' })

  step('a started clip’s tile menu has them too')
  resumeAt(clip.id, 3, 10)
  const key = (await call(page, 'GET', '/health')).public_key
  await page.goto(`${base}/libraries/${encodeURIComponent(key)}/${sql(`SELECT library_id FROM items WHERE id = ${clip.id}`)}`)
  const clipTile = page.locator('a[data-media]', { hasText: 'Sunset clip' }).first()
  await clipTile.getByRole('progressbar', { name: 'Watched so far' }).waitFor()
  // A clip's tile shows a frame of the video.
  await clipTile.locator('img').evaluate((img) => (img.complete && img.naturalWidth > 0) || new Promise((ok, fail) => { img.onload = ok; img.onerror = () => fail(new Error('the clip’s frame didn’t load')) }))
  await clipTile.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Mark watched' }).waitFor()
  await page.getByRole('menuitem', { name: 'Mark unwatched' }).click()
  await page.waitForFunction(
    async (id) => {
      const item = await (await fetch(`/api/v1/items/${id}`)).json()
      return item.position === 0 && !item.watched
    },
    clip.id,
    { timeout: 10_000 },
  )

  step('the tile shows it at once: no progress after Mark unwatched, the check after Mark watched')
  await clipTile.getByRole('progressbar', { name: 'Watched so far' }).waitFor({ state: 'detached' })
  await clipTile.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Mark watched' }).click()
  await clipTile.getByRole('img', { name: 'Watched' }).waitFor()
  await clipTile.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Mark unwatched' }).click()
  await clipTile.getByRole('img', { name: 'Watched' }).waitFor({ state: 'detached' })

  step('a show: Play its next episode, Mark all watched and back, Monitored, the ⋯ menu')
  await page.goto(show.url)
  await heading('Breaking Bad').waitFor()
  await page.getByRole('button', { name: /^(Play|Resume) S1 · E1/ }).waitFor()
  await button('Mark all watched').click()
  await button('Mark unwatched').waitFor()
  if (!(await call(page, 'GET', `/items/${show.id}`)).watched) throw new Error('Mark all watched didn’t save')
  await button('Mark unwatched').click()
  await button('Mark all watched').waitFor()
  // Favorites and Later hold movies, episodes, songs and videos, not whole shows.
  if (await button('Add to Favorites').count()) throw new Error('a show has Favorite')
  await monitored.waitFor()
  expectIn(await menuLabels(page), ['Add to playlist…', 'Fill in missing info', 'Replace all info', 'Fix match…', 'Change rating…'], 'show')
  await page.keyboard.press('Escape')
  await page.screenshot({ path: `${out}/title-actions-${name}-show.png` })

  step('no Monitored switch on music or clips')
  for (const [{ url }, title] of [[album, 'Discovery'], [clip, 'Sunset clip']]) {
    await page.goto(url)
    await heading(title).waitFor()
    await page.getByRole('button', { name: 'More actions' }).waitFor()
    await page.waitForLoadState('networkidle')
    if (await monitored.count()) throw new Error(`"${title}" shows Monitored`)
  }
  if (!(await page.getByRole('button', { name: /^Mark (un)?watched/ }).count())) throw new Error('a clip page lost Mark watched')

  step('another user: no Monitored switch, no info tools')
  const ritaId = sql(`SELECT id FROM users WHERE username = 'rita'`)
  const movies = sql(`SELECT id FROM libraries WHERE name = 'Movies'`)
  await call(page, 'PUT', `/users/${ritaId}/libraries`, { library_ids: [Number(movies)] })
  const rita = await open({ viewport: { width: 1440, height: 900 } })
  await signIn(rita, 'rita')
  await rita.goto(movie.url)
  await rita.getByRole('heading', { level: 1, name: 'Night Sky' }).waitFor()
  await rita.waitForLoadState('networkidle')
  if (await rita.getByRole('switch', { name: 'Monitored' }).count()) throw new Error('a user who isn’t an admin sees Monitored')
  const ritaLabels = await menuLabels(rita)
  if (ritaLabels.some((l) => ['Fix match…', 'Replace all info', 'Change rating…'].includes(l))) throw new Error(`a user who isn’t an admin has info tools: ${ritaLabels.join(', ')}`)
  await rita.close()

  step('a phone: a small cover beside the title, Resume and the ⋯ on one line across the width, the rest in its menu')
  const phone = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  await signIn(phone)
  resumeAt(movie.id, 5, 10)
  await phone.goto(movie.url)
  const title = phone.getByRole('heading', { level: 1, name: 'Night Sky' })
  await title.waitFor()
  const cover = await phone.locator('main header > div').first().boundingBox()
  const h1 = await title.boundingBox()
  if (cover.width > 130) throw new Error(`the phone cover is ${cover.width} px wide`)
  if (cover.x + cover.width > h1.x || h1.y + h1.height / 2 < cover.y || h1.y + h1.height / 2 > cover.y + cover.height)
    throw new Error(`the cover (${JSON.stringify(cover)}) isn’t beside the title (${JSON.stringify(h1)})`)
  const resume = phone.getByRole('button', { name: /^Resume from / })
  // Resume and its ▾ together make the row.
  const play = await resume.locator('xpath=..').boundingBox()
  if (play.y < cover.y + cover.height || play.y + play.height > 844) throw new Error('Resume isn’t in the button row under the title')
  // One line across the content's width: Resume, then the ⋯ at its right.
  const moreBox = await phone.getByRole('button', { name: 'More actions' }).boundingBox()
  if (play.width < 270 || moreBox.width > 64 || Math.abs(moreBox.y - play.y) > 1 || moreBox.x < play.x + play.width) throw new Error(`Resume (${JSON.stringify(play)}) and the ⋯ (${JSON.stringify(moreBox)}) don’t share a line across the width`)
  for (const label of ['Mark watched', 'Add to Favorites', 'Save for later', 'From the start', 'Keep offline', 'Play on…']) {
    if (await phone.getByRole('button', { name: label, exact: true }).count()) throw new Error(`"${label}" stays a button on a phone`)
  }
  if (await phone.getByRole('button', { name: /^Download/ }).count()) throw new Error('Download stays a button on a phone')
  if (await phone.getByRole('switch', { name: 'Monitored' }).count()) throw new Error('Monitored shows on a phone')
  const can = (await call(phone, 'GET', `/items/${movie.id}`)).can_download
  const phoneLabels = await menuLabels(phone)
  expectIn(phoneLabels, ['Mark watched', 'Add to Favorites', 'Save for later', 'Add to playlist…', ...(can ? ['Download', 'Keep offline'] : [])], 'phone')
  await phone.screenshot({ path: `${out}/title-actions-${name}-phone-menu.png` })
  await phone.keyboard.press('Escape')

  step('the phone menu’s Mark watched and Favorites work')
  await phone.getByRole('button', { name: 'More actions' }).click()
  await phone.getByRole('menuitem', { name: 'Add to Favorites' }).click()
  await phone.getByRole('menu').waitFor({ state: 'detached' })
  expectIn(await menuLabels(phone), ['Remove from Favorites'], 'phone after adding')
  await phone.getByRole('menuitem', { name: 'Remove from Favorites' }).click()
  await phone.getByRole('menu').waitFor({ state: 'detached' })
  await phone.getByRole('button', { name: 'More actions' }).click()
  await phone.getByRole('menuitem', { name: 'Mark watched' }).click()
  await phone.waitForFunction(async (id) => (await (await fetch(`/api/v1/items/${id}`)).json()).watched, movie.id)
  expectIn(await menuLabels(phone), ['Mark unwatched'], 'phone after marking')
  await phone.getByRole('menuitem', { name: 'Mark unwatched' }).click()
  await phone.getByRole('menu').waitFor({ state: 'detached' })
  await phone.screenshot({ path: `${out}/title-actions-${name}-phone.png` })

  // Marked unwatched above, the movie starts over: no From the start (that's checked on a computer).
  step('Play’s menu has Play on…, which opens the picker (or says there’s no other screen)')
  await phone.getByRole('button', { name: 'More ways to play' }).click()
  await phone.getByRole('menuitem', { name: 'Play on…' }).click()
  await phone.getByRole('dialog', { name: 'Play on…' }).or(phone.getByText('No other screen to play on right now.')).first().waitFor()
  await phone.keyboard.press('Escape')

  if (errors.length) throw new Error(`page errors:\n${errors.join('\n')}`)
  await browser.close()
  console.log(`✓ [${name}] title actions`)
}

for (const name of browsers) await run(name)
