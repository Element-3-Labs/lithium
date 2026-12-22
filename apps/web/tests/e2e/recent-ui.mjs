// Recent UI changes: menus as a bottom sheet on phones (next to their button on tablets, plain menus
// with a mouse), taller menu rows on touch; a drawn cover for music without artwork; a Home playlist
// row's Play; a song picked on a phone opens the full-screen player (on a desktop, only the bar);
// song tiles tint the page with their album's colours; the setup card's steps are links; a settings
// card's "This device" pill on its status line on phones.
// Usage: BASE_URL=http://localhost:18802 DB=…/lithium.db BROWSERS=chrome,webkit OUT_DIR=… node tests/e2e/recent-ui.mjs
// The server has an `alex` owner account (setup not finished), the movie "Night Sky", and a Music
// library with Daft Punk's "Discovery" (songs, with a cover); ffmpeg is on the PATH.
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { chromium, webkit } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = resolve(process.env.OUT_DIR ?? '.impeccable/review')
const browsers = (process.env.BROWSERS ?? 'chrome').split(',')
mkdirSync(out, { recursive: true })
const sql = (statement) => execFileSync('sqlite3', ['-cmd', '.timeout 5000', process.env.DB, statement]).toString().trim()
const albumId = Number(sql(`SELECT id FROM items WHERE kind = 'album' AND title = 'Discovery'`))
const firstSong = Number(sql(`SELECT id FROM items WHERE parent_id = ${albumId} ORDER BY index_number LIMIT 1`))
const movieId = Number(sql(`SELECT id FROM items WHERE kind = 'movie' AND title = 'Night Sky'`))
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }
const TABLET = { viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true }
const DESKTOP = { viewport: { width: 1440, height: 900 } }

async function signIn(page) {
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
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
const titleUrl = async (page, id) => `${base}/title/s-${(await call(page, 'GET', '/health')).public_key}-${id}`
const artBg = (page) => page.evaluate(() => document.documentElement.style.getPropertyValue('--art-bg'))

/** Opens a title's ⋯ menu; returns the menu's and the button's boxes, and its first row's height. */
async function headerMenu(page) {
  const button = page.getByRole('button', { name: 'More actions' })
  // Measured first: an open menu hides the page from the accessibility tree.
  const at = await button.boundingBox()
  await button.click()
  const menu = page.getByRole('menu')
  await menu.waitFor()
  // The sheet slides in: measured once it has settled.
  await page.waitForTimeout(500)
  return { menu: await menu.boundingBox(), button: at, row: (await menu.getByRole('menuitem').first().boundingBox()).height }
}
const isSheet = (box, { width, height }) => Math.abs(box.x) < 2 && Math.abs(box.width - width) < 2 && Math.abs(box.y + box.height - height) < 2
const coarse = (page) => page.evaluate(() => matchMedia('(pointer: coarse)').matches)

async function run(name) {
  const step = (text) => console.log(`• [${name}] ${text}`)
  const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
  const errors = []
  const open = async (options) => {
    const page = await browser.newPage(options)
    // WebKit reports a cross-site request the page drops (Home's release calendar) as an error.
    page.on('pageerror', (e) => /access control checks/.test(e.message) || errors.push(e.message))
    await signIn(page)
    return page
  }
  const page = await open(DESKTOP)
  const movie = await titleUrl(page, movieId)

  step('the setup card lists each step as a link, with no next-step button')
  const setup = page.getByRole('region', { name: 'Setup' })
  await setup.waitFor()
  const steps = setup.getByRole('listitem')
  const links = setup.getByRole('link')
  // Every step but "create the owner" (done by now) is a link to where it's done.
  if ((await links.count()) < (await steps.count()) - 1) throw new Error(`${await steps.count()} steps but ${await links.count()} links`)
  const buttons = (await setup.getByRole('button').allInnerTexts()).length
  if (buttons !== 1 || !(await setup.getByRole('button', { name: 'Hide setup checklist' }).count())) throw new Error(`the setup card has ${buttons} buttons, not only Hide`)
  await page.screenshot({ path: `${out}/recent-ui-${name}-setup.png` })
  const to = await links.last().getAttribute('href')
  await links.last().click()
  await page.waitForURL((url) => url.pathname + url.search === to)
  await shown(page)
  await page.goto(`${base}/`)

  step('a playlist on Home: its row comes last, with Play beside Show all')
  const playlist = await call(page, 'POST', '/playlists', { name: 'Road trip' })
  await call(page, 'POST', `/playlists/${playlist.id}/items`, { item_ids: [albumId] })
  await call(page, 'PATCH', `/playlists/${playlist.id}/me`, { on_home: true })
  await page.reload()
  await shown(page)
  const row = page.getByRole('region', { name: 'Road trip', exact: true })
  const play = row.getByRole('button', { name: 'Play Road trip' })
  await play.waitFor()
  if (!(await play.locator('xpath=..').getByRole('link', { name: 'Show all' }).count())) throw new Error('Play isn’t beside Show all')
  // It comes last, below the libraries' rows and Rediscover.
  const homeRows = await page.locator('main section[aria-labelledby] h2').allTextContents()
  if (homeRows.at(-1) !== 'Road trip') throw new Error(`the playlist row isn’t last on Home: ${homeRows.join(', ')}`)

  step('a song’s colours are its album’s, and hovering or focusing its tile tints the page')
  const albumColors = (await call(page, 'GET', `/items/${albumId}`)).colors
  const songColors = (await call(page, 'GET', `/items/${firstSong}`)).colors
  if (!albumColors?.background || JSON.stringify(songColors) !== JSON.stringify(albumColors)) throw new Error(`the song’s colours ${JSON.stringify(songColors)} aren’t its album’s ${JSON.stringify(albumColors)}`)
  // The sidebar's empty middle: over no tile.
  await page.mouse.move(120, 650)
  await page.waitForTimeout(600)
  if ((await artBg(page)) === albumColors.background) throw new Error('the page is tinted before any song is hovered')
  const tile = row.locator('[data-media]').first()
  await tile.scrollIntoViewIfNeeded()
  // A pointer moving while the page scrolls doesn't feature tiles (useFeatureEvents): the scroll settles first.
  await page.waitForTimeout(300)
  const box = await tile.boundingBox()
  // In steps: the tile follows a real mouse move (with movement), not the page scrolling under it.
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 3, { steps: 5 })
  await page.mouse.move(box.x + box.width / 2 + 5, box.y + box.height / 3 + 5, { steps: 5 })
  await page.waitForFunction((bg) => document.documentElement.style.getPropertyValue('--art-bg') === bg, albumColors.background)
  await page.screenshot({ path: `${out}/recent-ui-${name}-tint.png` })
  await page.mouse.move(120, 650, { steps: 5 })
  await page.waitForFunction((bg) => document.documentElement.style.getPropertyValue('--art-bg') !== bg, albumColors.background)
  await tile.focus()
  await page.waitForFunction((bg) => document.documentElement.style.getPropertyValue('--art-bg') === bg, albumColors.background)
  await tile.blur()

  step('on a desktop, Play shows the music bar, not the full-screen player')
  await play.click()
  const bar = page.getByRole('region', { name: /^Now playing/ })
  await bar.getByText('One More Time').first().waitFor({ timeout: 20_000 })
  await page.waitForFunction(() => (document.querySelector('audio')?.currentTime ?? 0) > 0.3, null, { timeout: 20_000 })
  if (await page.getByRole('dialog').count()) throw new Error('playing a song on a desktop opened the full-screen player')
  // The player still opens from the bar.
  await bar.locator('button[aria-describedby]').click()
  await page.getByRole('dialog').waitFor()
  await page.keyboard.press('Escape')
  await page.getByRole('dialog').waitFor({ state: 'detached' })
  // A name under the title, focused from the keys: its whole ring shows, not clipped by the truncated line.
  const named = bar.locator('a[href*="/title/"]').last()
  await named.focus()
  const clipped = await named.evaluate((a) => {
    const ring = parseFloat(getComputedStyle(a).outlineWidth) + parseFloat(getComputedStyle(a).outlineOffset)
    const r = a.getBoundingClientRect()
    const line = a.parentElement.getBoundingClientRect()
    return ring > 0 && (r.top - ring < line.top || r.bottom + ring > line.bottom || r.left - ring < line.left)
  })
  if (clipped) throw new Error('the focus ring of a name under the song’s title is cut off')
  await page.screenshot({ path: `${out}/recent-ui-${name}-bar-focus.png` })
  await bar.getByRole('button', { name: 'Stop and close the player' }).click()
  await bar.waitFor({ state: 'detached' })

  step('music without any artwork gets a drawn cover')
  const folder = join(out, 'drawn-music')
  rmSync(folder, { recursive: true, force: true })
  mkdirSync(join(folder, 'Qzx Nobody Band/Unheard Basement Tapes'), { recursive: true })
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'sine=f=300:d=3', '-metadata', 'title=Hum', '-metadata', 'artist=Qzx Nobody Band', '-metadata', 'album_artist=Qzx Nobody Band', '-metadata', 'album=Unheard Basement Tapes', '-metadata', 'track=1', '-c:a', 'libmp3lame', '-q:a', '7', join(folder, 'Qzx Nobody Band/Unheard Basement Tapes/01 - Hum.mp3')])
  await call(page, 'POST', '/libraries', { name: 'Drawn', kind: 'music', folders: [folder] })
  let drawn
  for (let i = 0; i < 120 && !drawn; i++) {
    await page.waitForTimeout(1000)
    // This library only: the fixture's may still be reading slow outside services. A failed lookup (MusicBrainz busy) is done.
    const busy = (await call(page, 'GET', '/libraries')).some(({ name, stats: s }) => name === 'Drawn' && s && (s.metadata_fetching || s.metadata_refreshing || s.artwork_moving || s.images_generating || s.genres_reading))
    if (!busy) drawn = sql(`SELECT id || '|' || parent_id FROM items WHERE kind = 'album' AND title = 'Unheard Basement Tapes'`)
  }
  if (!drawn) throw new Error('the new album wasn’t scanned')
  const [drawnAlbum, drawnArtist] = drawn.split('|').map(Number)
  const poster = (await call(page, 'GET', `/items/${drawnAlbum}`)).poster_url
  if (!poster) throw new Error('the album without artwork has no poster URL')
  const type = await page.evaluate(async (url) => (await fetch(url)).headers.get('content-type'), poster)
  if (!type?.startsWith('image/svg+xml')) throw new Error(`the album’s poster is ${type}, not a drawn SVG`)
  await page.goto(await titleUrl(page, drawnArtist))
  const cover = page.locator('main [data-media] img').first()
  await cover.waitFor()
  await page.waitForFunction(() => {
    const img = document.querySelector('main [data-media] img')
    return img?.complete && img.naturalWidth > 0
  })
  await page.screenshot({ path: `${out}/recent-ui-${name}-drawn.png` })

  step('with a mouse, menus are plain menus under their button')
  await page.goto(movie)
  if (await coarse(page)) throw new Error('a mouse reads as a coarse pointer')
  const desk = await headerMenu(page)
  if (isSheet(desk.menu, DESKTOP.viewport) || desk.menu.width > 400) throw new Error(`the desktop menu is a sheet: ${JSON.stringify(desk.menu)}`)
  // Below its button, or above it when the window is too short for the whole menu below.
  const below = Math.abs(desk.menu.y - (desk.button.y + desk.button.height)) <= 30
  const above = Math.abs(desk.menu.y + desk.menu.height - desk.button.y) <= 30
  if (!below && !above) throw new Error(`the desktop menu isn’t against its button: ${JSON.stringify(desk)}`)
  if (desk.row >= 44) throw new Error(`desktop menu rows are ${desk.row} px tall`)
  await page.keyboard.press('Escape')

  step('settings cards on a desktop: the scope pill beside the title')
  const pill = async (p) => {
    await p.goto(`${base}/settings/playback`)
    const card = p.getByRole('button', { name: /^Media keys/ })
    await card.waitFor()
    const badge = card.getByText('This device', { exact: true }).filter({ visible: true })
    if ((await badge.count()) !== 1) throw new Error(`${await badge.count()} visible "This device" pills`)
    return { title: await card.locator('[id$="-name"]').boundingBox(), status: await card.locator('[aria-live="polite"]').boundingBox(), pill: await badge.boundingBox() }
  }
  const middle = (b) => b.y + b.height / 2
  const wide = await pill(page)
  if (Math.abs(middle(wide.pill) - middle(wide.title)) > 6) throw new Error('on a desktop the pill isn’t on the title line')

  const phone = await open(PHONE)
  step('on a phone, the pill sits on the status line')
  const narrow = await pill(phone)
  if (Math.abs(middle(narrow.pill) - middle(narrow.status)) > 6 || narrow.pill.y < narrow.title.y + narrow.title.height - 1)
    throw new Error(`the pill (${JSON.stringify(narrow.pill)}) isn’t on the status line (${JSON.stringify(narrow.status)})`)
  await phone.screenshot({ path: `${out}/recent-ui-${name}-phone-settings.png` })

  step('on a phone, a title’s ⋯ menu is a sheet along the bottom, with tall rows')
  if (!(await coarse(phone))) throw new Error('a phone’s touch screen isn’t a coarse pointer')
  await phone.goto(movie)
  const sheet = await headerMenu(phone)
  if (!isSheet(sheet.menu, PHONE.viewport)) throw new Error(`the phone menu isn’t a sheet: ${JSON.stringify(sheet.menu)}`)
  if (sheet.row < 44) throw new Error(`touch menu rows are ${sheet.row} px tall`)
  await phone.screenshot({ path: `${out}/recent-ui-${name}-phone-sheet.png` })
  await phone.keyboard.press('Escape')
  await phone.getByRole('menu').waitFor({ state: 'detached' })

  step('a long press on a tile opens its menu as a sheet too')
  await phone.goto(`${base}/`)
  const pressed = phone.locator('main [data-media]').first()
  await pressed.waitFor()
  await pressed.evaluate(async (el) => {
    const box = el.getBoundingClientRect()
    const at = (type) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: 'touch', isPrimary: true, clientX: box.x + 20, clientY: box.y + 20 }))
    at('pointerdown')
    await new Promise((r) => setTimeout(r, 800))
    at('pointerup')
  })
  const held = phone.getByRole('menu')
  await held.waitFor()
  await phone.waitForTimeout(500)
  if (!isSheet(await held.boundingBox(), PHONE.viewport)) throw new Error(`the long-press menu isn’t a sheet: ${JSON.stringify(await held.boundingBox())}`)
  await phone.keyboard.press('Escape')
  await held.waitFor({ state: 'detached' })

  step('on a phone, picking a song opens the full-screen player')
  await phone.goto(await titleUrl(phone, albumId))
  const rows = phone.getByRole('list').last().locator('button[aria-pressed]')
  const second = rows.nth(1)
  await second.waitFor()
  const song = (await second.getAttribute('aria-label')).replace(/^(Play|Pause) /, '')
  await second.click()
  const player = phone.getByRole('dialog')
  await player.waitFor({ timeout: 15_000 })
  await phone.waitForFunction((title) => document.querySelector('[role="dialog"] h2')?.textContent === title, song)
  await phone.screenshot({ path: `${out}/recent-ui-${name}-phone-player.png` })
  await phone.keyboard.press('Escape')
  await player.waitFor({ state: 'detached' })
  await phone.close()

  step('on a tablet, menus stay next to their button, with tall rows')
  const tablet = await open(TABLET)
  await tablet.goto(movie)
  const side = await headerMenu(tablet)
  if (isSheet(side.menu, TABLET.viewport) || side.menu.width > 400) throw new Error(`the tablet menu is a sheet: ${JSON.stringify(side.menu)}`)
  if (Math.abs(side.menu.y - (side.button.y + side.button.height)) > 30 && Math.abs(side.menu.y + side.menu.height - side.button.y) > 30) throw new Error('the tablet menu isn’t next to its button')
  if (side.row < 44) throw new Error(`tablet menu rows are ${side.row} px tall`)
  await tablet.screenshot({ path: `${out}/recent-ui-${name}-tablet-menu.png` })
  await tablet.close()

  if (errors.length) throw new Error(`page errors:\n${errors.join('\n')}`)
  await browser.close()
  console.log(`✓ [${name}] recent UI`)
}

for (const name of browsers) await run(name)
