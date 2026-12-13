// Playlists: create one from a track's menu, keep it to music, share it with Rita (Can add); she
// can't add a movie but adds a track; Alex sees it new and who added it, sees a song's cover behind
// the page when he hovers it, reorders by drag, removes, plays it (its cover stays behind the page).
// Usage: BASE_URL=http://localhost:18802 BROWSERS=chrome,webkit OUT_DIR=… node tests/e2e/playlists.mjs
// The server has `alex` (owner) and `rita` (user) with the password below, a Music library with an
// album of 2+ tracks, and a Movies library.
import { mkdirSync } from 'node:fs'
import { chromium, webkit } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
const browsers = (process.env.BROWSERS ?? 'chrome,webkit').split(',')
const password = 'a long password'
mkdirSync(out, { recursive: true })

async function signIn(page, username) {
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)
}

/** Alex's API, through his signed-in page. */
const call = (page, method, path, data) => page.request.fetch(`${base}/api/v1${path}`, { method, data })

async function run(name) {
  const step = (text) => console.log(`• [${name}] ${text}`)
  const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
  const errors = []
  const alex = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  alex.on('pageerror', (e) => errors.push(e.message))
  await signIn(alex, 'alex')
  // A clean slate: earlier runs' playlists go, and Rita may see every library.
  for (const p of await (await call(alex, 'GET', '/playlists')).json()) if (p.role === 'owner' && p.kind !== 'favorites' && p.kind !== 'later') await call(alex, 'DELETE', `/playlists/${p.id}`)
  const favorites = await (await call(alex, 'GET', '/playlists/builtin/favorites')).json()
  if (favorites.entries.length) await call(alex, 'DELETE', `/playlists/${favorites.id}/items`, { entry_ids: favorites.entries.map((e) => e.entry_id) })
  const users = await (await call(alex, 'GET', '/users')).json()
  const rita = users.find((u) => u.username === 'rita')
  const libraries = await (await call(alex, 'GET', '/libraries')).json()
  await call(alex, 'PUT', `/users/${rita.id}/libraries`, { library_ids: libraries.map((l) => l.id) })
  const music = libraries.find((l) => l.kind === 'music')
  const songs = await (await call(alex, 'GET', `/libraries/${music.id}/playable`)).json()
  const album = songs[0].album_id

  step('Alex makes a playlist from a track’s menu')
  const albumPage = async (page) => {
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Music' }).first().click()
    await page.waitForURL(/\/libraries\//)
    await shown(page)
    await page.locator('main a[href^="/title/"]:not([inert] a)').first().click()
    await page.waitForURL(/\/title\//)
    await shown(page)
    await page.getByRole('heading', { level: 1 }).waitFor()
    // An artist's page opens on their albums: then open the first one. Wait for the tracks first, since
    // an album's page also links its artist.
    const tracks = await page.getByRole('heading', { name: 'Tracks' }).waitFor({ timeout: 5000 }).then(() => true, () => false)
    if (!tracks) await page.locator('main a[href^="/title/"]:not([inert] a)').first().click()
    await page.getByRole('heading', { name: 'Tracks' }).waitFor()
  }
  await albumPage(alex)
  await alex.getByRole('button', { name: new RegExp(`^(Play|Pause) ${songs[0].title}`) }).first().click({ button: 'right' })
  await alex.getByRole('menuitem', { name: 'Add to playlist…' }).click()
  await alex.getByLabel('New playlist name').fill('Road trip')
  await alex.getByRole('dialog').getByRole('button', { name: 'Create' }).click()
  await alex.getByRole('dialog').waitFor({ state: 'detached' })
  const sidebar = alex.getByRole('group', { name: 'Playlists' })
  await sidebar.getByRole('link', { name: /Road trip/ }).click()
  await alex.getByRole('heading', { name: 'Road trip' }).waitFor()
  await alex.getByText('1 item').waitFor()

  step('he keeps it to music and shares it with Rita, who can add')
  await alex.getByRole('button', { name: 'More actions' }).click()
  await alex.getByRole('menuitem', { name: 'Edit details…' }).click()
  for (const kind of ['Movies', 'Episodes', 'Video clips']) await alex.getByLabel(kind).uncheck()
  await alex.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await alex.getByText('Music only').waitFor()
  await alex.getByRole('button', { name: 'More actions' }).click()
  await alex.getByRole('menuitem', { name: 'Share…' }).click()
  const share = alex.getByRole('dialog')
  await share.getByLabel('Person').click()
  await alex.getByRole('option', { name: rita.display_name, exact: true }).click()
  await share.getByLabel('What they may do').click()
  await alex.getByRole('option', { name: 'Can add', exact: true }).click()
  await share.getByRole('button', { name: 'Share' }).click()
  await share.getByRole('list', { name: 'Shared with' }).getByText(rita.display_name, { exact: true }).waitFor()
  await alex.screenshot({ path: `${out}/playlists-${name}-share.png` })
  await alex.keyboard.press('Escape')

  step('Rita can’t add a movie to it, but adds a track')
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  await signIn(page, 'rita')
  await page.getByRole('group', { name: 'Playlists' }).getByRole('link', { name: /Road trip/ }).waitFor()
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Movies', exact: false }).first().click()
  await page.waitForURL(/\/libraries\//)
  await shown(page)
  const tile = page.locator('main a[href^="/title/"]:not([inert] a)').first()
  await tile.waitFor()
  await tile.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Add to playlist…' }).click()
  if (await page.getByRole('dialog').getByRole('button', { name: /Road trip/ }).count()) throw new Error('a music-only playlist was offered for a movie')
  await page.keyboard.press('Escape')
  await albumPage(page)
  await page.getByRole('button', { name: new RegExp(`^(Play|Pause) ${songs[1].title}`) }).first().click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Add to playlist…' }).click()
  await page.getByRole('dialog').getByRole('button', { name: /Road trip/ }).click()
  await page.getByRole('dialog').waitFor({ state: 'detached' })

  step('Alex sees it new, and who added it')
  await alex.goto(`${base}/playlists`)
  await sidebar.getByRole('link', { name: /Road trip/ }).getByLabel('1 new').waitFor({ timeout: 10000 })
  await sidebar.getByRole('link', { name: /Road trip/ }).click()
  await alex.getByText(`Added by ${rita.display_name}`, { exact: false }).first().waitFor()
  await alex.screenshot({ path: `${out}/playlists-${name}-page.png` })

  step('hovering a song shows its album’s cover behind the page')
  // FocusBackdrop's picture, once it has faded in.
  const behind = () => alex.evaluate(() => [...document.images].find((i) => i.className.includes('h-[70vh]') && i.className.includes('opacity-30'))?.getAttribute('src') ?? null)
  // The page cross-fades in: until the view transition ends, the pointer is over its snapshot, not the rows.
  await alex.waitForFunction(() => !document.getAnimations().some((a) => String(a.effect?.pseudoElement ?? '').startsWith('::view-transition')))
  const songRow = alex.getByRole('list', { name: 'Playlist' }).locator(':scope > li[data-row]').first()
  const box = await songRow.boundingBox()
  await alex.mouse.move(box.x + 300, box.y + box.height / 2, { steps: 5 })
  await alex.waitForFunction(() => [...document.images].some((i) => i.className.includes('h-[70vh]') && i.className.includes('opacity-30') && /poster/.test(i.getAttribute('src') ?? '')), null, { timeout: 5000 })
  await alex.screenshot({ path: `${out}/playlists-${name}-hover.png` })
  await alex.mouse.move(5, 5, { steps: 5 })
  await alex.waitForFunction(() => ![...document.images].some((i) => i.className.includes('h-[70vh]') && i.className.includes('opacity-30')), null, { timeout: 5000 })

  step('he drags the second item first, removes one, and plays it')
  const rows = alex.getByRole('list', { name: 'Playlist' }).locator(':scope > li[data-row]')
  const titles = () => rows.evaluateAll((els) => els.map((el) => el.querySelector('[data-act="play"]')?.getAttribute('aria-label')))
  const before = await titles()
  const second = await rows.nth(1).boundingBox()
  const first = await rows.nth(0).boundingBox()
  await alex.mouse.move(second.x + 200, second.y + second.height / 2)
  await alex.mouse.down()
  await alex.mouse.move(second.x + 200, first.y + 5, { steps: 12 })
  await alex.mouse.up()
  await alex.waitForFunction((expected) => [...document.querySelectorAll('[aria-label="Playlist"] > li[data-row] [data-act="play"]')].map((b) => b.getAttribute('aria-label'))[0] === expected, before[1])
  await alex.reload()
  // It stuck: after a reload, the moved item is still first.
  await alex.waitForFunction((expected) => document.querySelector('[aria-label="Playlist"] > li[data-row] [data-act="play"]')?.getAttribute('aria-label') === expected, before[1])
  await rows.first().getByRole('button', { name: /^Remove / }).click()
  await alex.getByText('1 item').waitFor()
  await alex.getByRole('button', { name: 'Play', exact: true }).click()
  await alex.getByRole('region', { name: /^Now playing/ }).waitFor()
  // As on an album: the row that plays is marked, and offers Pause.
  await rows.first().locator('[data-act="play"][aria-pressed="true"]').waitFor()
  await rows.first().getByRole('button', { name: /^Pause: / }).waitFor()
  // With nothing hovered, the cover of what plays stays behind the page.
  await alex.mouse.move(5, 5, { steps: 5 })
  await alex.waitForFunction(() => [...document.images].some((i) => i.className.includes('h-[70vh]') && i.className.includes('opacity-30') && /poster/.test(i.getAttribute('src') ?? '')), null, { timeout: 5000 })
  if (!(await behind())) throw new Error('no cover behind the page while a song plays')
  // Keys on a row: the focus ring goes round the whole row, handle and Remove included.
  await rows.first().locator('[data-act="play"]').focus()
  await alex.keyboard.press('Tab')
  await alex.keyboard.press('Shift+Tab')
  if ((await rows.first().evaluate((row) => getComputedStyle(row).outlineStyle)) !== 'solid') throw new Error('the focused row has no ring round it')
  await alex.screenshot({ path: `${out}/playlists-${name}-focus.png` })

  step('♥ on a movie puts it in Favorites, from the sidebar')
  await alex.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Movies' }).first().click()
  await alex.waitForURL(/\/libraries\//)
  await shown(alex)
  await alex.locator('main a[href^="/title/"]:not([inert] a)').first().click()
  await alex.waitForURL(/\/title\//)
  await shown(alex)
  await alex.getByRole('button', { name: 'Add to Favorites' }).waitFor()
  const movie = (await alex.getByRole('heading', { level: 1 }).textContent()).trim()
  await alex.getByRole('button', { name: 'Add to Favorites' }).click()
  await alex.getByRole('button', { name: 'In your Favorites', pressed: true }).waitFor()
  await sidebar.getByRole('link', { name: /Favorites/ }).click()
  await alex.getByRole('button', { name: `Play from here: ${movie}` }).waitFor()

  step('Show on Home makes it a row on Home')
  await sidebar.getByRole('link', { name: /Road trip/ }).click()
  await alex.getByRole('heading', { name: 'Road trip' }).waitFor()
  await alex.getByRole('button', { name: 'More actions' }).click()
  await alex.getByRole('menuitem', { name: 'Show on Home' }).click()
  await alex.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Home' }).click()
  await alex.getByRole('heading', { name: 'Road trip' }).waitFor()

  step('a smart playlist of unwatched movies fills itself, with its live count')
  await alex.goto(`${base}/playlists?new=1`)
  await alex.getByLabel('Playlist name').fill('Unwatched films')
  await alex.getByRole('button', { name: 'Smart: fills itself' }).click()
  await alex.getByText(/\d+ titles? match/).waitFor()
  await alex.getByRole('button', { name: 'Create' }).click()
  await alex.getByRole('heading', { name: 'Unwatched films' }).waitFor()
  await alex.getByRole('list', { name: 'Its rules' }).getByText('Not watched yet').waitFor()
  if (!(await alex.getByRole('list', { name: 'Playlist' }).locator('li[data-row]').count())) throw new Error('the smart playlist is empty')
  if (await alex.getByRole('list', { name: 'Playlist' }).getByRole('button', { name: /^Remove / }).count()) throw new Error('a smart playlist offers Remove')
  await alex.screenshot({ path: `${out}/playlists-${name}-smart.png` })

  if (errors.length) throw new Error(errors.join('\n'))
  await browser.close()
  console.log(`✓ [${name}] playlists`)
}

for (const name of browsers) await run(name)
