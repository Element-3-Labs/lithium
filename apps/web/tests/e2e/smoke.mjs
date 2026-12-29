// End-to-end smoke test against a running lithium-server with a blank data directory and this UI build.
// Usage: LITHIUM_URL=http://localhost:18800 MEDIA_DIR=/folder/holding/{TV Shows,Music,Movies} OUT_DIR=.impeccable/review node tests/e2e/smoke.mjs
// Uses the locally installed Google Chrome (no browser download).
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.LITHIUM_URL ?? 'http://localhost:18800'
const media = process.env.MEDIA_DIR
const out = process.env.OUT_DIR ?? '.impeccable/review'
if (!media) throw new Error('MEDIA_DIR is required')
mkdirSync(out, { recursive: true })
/** The server's key: its administration lives under `/server/<key>/…`. */
const serverKey = (await (await fetch(`${base}/api/v1/health`)).json()).public_key
const admin = (path) => `${base}/server/${encodeURIComponent(serverKey)}${path}`

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
const page = await context.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
// Not an outside service's bad answer (ListenBrainz now and then leaves out the header a browser needs).
const outside = /^Access to fetch at 'https:\/\/api\.listenbrainz\.org\//
page.on('console', (m) => m.type() === 'error' && !m.text().startsWith('Failed to load resource') && !outside.test(m.text()) && errors.push(m.text()))
page.on('response', (r) => r.status() === 404 && errors.push(`404 ${new URL(r.url()).pathname}`))
const step = (name) => console.log(`• ${name}`)

/** Fails on markup leaking into visible text (e.g. `.js">`). */
async function assertNoStrayMarkup(where) {
  const leaked = await page.evaluate(() => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    while (walker.nextNode()) {
      const node = walker.currentNode
      if (/["']>|<\/?[a-z]+[ >]/i.test(node.textContent) && node.parentElement?.checkVisibility()) {
        return `${JSON.stringify(node.textContent.slice(0, 80))} in <${node.parentElement.tagName.toLowerCase()} ${[...node.parentElement.attributes].map((a) => a.name).join(' ')}>`
      }
    }
    return null
  })
  if (leaked) throw new Error(`stray markup visible on ${where}: ${leaked}`)
}

/** Navigates the folder browser from wherever it is to `path`, then chooses it. */
async function pickFolder(scope, path) {
  const current = scope.locator('[data-folder-path]')
  const go = async (click) => {
    const before = await current.getAttribute('data-folder-path')
    await click()
    await page.waitForFunction(
      ([el, prev]) => el.getAttribute('data-folder-path') !== prev,
      [await current.elementHandle(), before],
    )
  }
  await current.waitFor()
  while (await scope.getByRole('button', { name: 'Up one folder' }).count()) {
    await go(() => scope.getByRole('button', { name: 'Up one folder' }).click())
  }
  const segments = path.split('/').filter(Boolean)
  for (const segment of segments.slice(0, -1)) {
    await go(() => scope.getByRole('button', { name: segment, exact: true }).click())
  }
  // Choose the last folder straight from the list, without opening it.
  await scope.getByRole('button', { name: `Choose ${segments.at(-1)}`, exact: true }).click()
}

step('blank server opens the setup wizard')
await page.goto(base)
await page.waitForURL('**/setup')
await shown(page)
await page.getByLabel('Your name').fill('Alex')
await page.getByLabel('Username').fill('alex')
await page.getByLabel('Password').fill('a long password')
await page.screenshot({ path: `${out}/setup-account.png` })
await page.getByRole('button', { name: 'Continue' }).click()

step('first library: TV shows from the folder browser')
await page.getByRole('heading', { name: 'Add your first library' }).waitFor()
await page.getByRole('button', { name: 'TV shows' }).click()
await pickFolder(page, `${media}/TV Shows`)
await page.screenshot({ path: `${out}/setup-library.png` })
await page.getByRole('button', { name: 'Add and continue' }).click()

step('skip the TMDB key')
await page.getByRole('heading', { name: 'Posters, info and subtitles' }).waitFor()
await page.getByRole('button', { name: 'Skip for now' }).click()
// The profiles and Plex steps: skipped here (first-launch.mjs covers them).
await page.getByRole('heading', { name: 'Who watches here?' }).waitFor()
await page.getByRole('button', { name: 'Skip for now' }).click()
await page.getByRole('heading', { name: 'Bring what your other apps know' }).waitFor()
await page.getByRole('button', { name: 'Skip for now' }).click()
await page.getByRole('link', { name: 'My libraries' }).click()
await page.waitForURL('**/libraries')
await shown(page)

step('add music and movies libraries from the dialog')
for (const [kind, folder] of [['Music', 'Music'], ['Movies', 'Movies']]) {
  await page.getByRole('button', { name: 'Add library' }).first().click()
  const dialog = page.getByRole('dialog')
  await dialog.locator('button[aria-pressed]', { hasText: kind }).click()
  if (kind === 'Music') {
    // The dialog must never scroll sideways, even in the narrowest window that has it (phones, under
    // 768px, don't show the server's libraries page).
    await page.setViewportSize({ width: 768, height: 900 })
    await page.waitForTimeout(300)
    const overflow = await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)
    await page.screenshot({ path: `${out}/dialog-narrow.png` })
    await page.setViewportSize({ width: 1440, height: 900 })
    if (overflow > 1) throw new Error(`Add library dialog overflows horizontally by ${overflow}px`)
  }
  await pickFolder(dialog, `${media}/${folder}`)
  await dialog.getByRole('button', { name: 'Add library' }).click()
  await dialog.waitFor({ state: 'hidden' })
}

step('scans finish and artwork arrives (TVmaze, MusicBrainz)')
await page.getByRole('heading', { name: 'TV Shows' }).waitFor()
await page.waitForFunction(() => document.querySelectorAll('article img').length >= 3, null, { timeout: 60_000 })
await page.waitForTimeout(1500)
await page.screenshot({ path: `${out}/desktop.png` })

step('phone layout')
await page.setViewportSize({ width: 390, height: 844 })
// Full-page capture stitched the sticky layout into repeats; size the viewport to the page instead.
const fullHeight = await page.evaluate(() => document.documentElement.scrollHeight)
await page.setViewportSize({ width: 390, height: fullHeight })
await page.waitForTimeout(300)
await page.screenshot({ path: `${out}/mobile.png` })
await assertNoStrayMarkup('libraries (phone)')
await page.setViewportSize({ width: 1440, height: 900 })

step('browse TV shows and open a show (artwork-adaptive page)')
await page.getByRole('link', { name: 'Browse TV Shows' }).click()
await page.waitForURL(/\/libraries\//)
await shown(page)
await page.getByRole('link', { name: /Breaking Bad/ }).first().click()
await page.waitForURL(/\/title\//)
await shown(page)
await page.getByRole('heading', { name: 'Breaking Bad', level: 1 }).waitFor()
// The palette comes with the artwork's colours: on a busy machine, a moment after the page.
const artTint = () => getComputedStyle(document.documentElement).getPropertyValue('--art-bg').trim()
await page.waitForFunction(() => !['', '#141518'].includes(getComputedStyle(document.documentElement).getPropertyValue('--art-bg').trim()), null, { timeout: 10000 }).catch(() => {})
const tint = await page.evaluate(artTint)
if (!tint || tint === '#141518') throw new Error(`show page did not take the artwork palette (got ${tint || 'nothing'})`)
await page.waitForFunction(() => {
  const img = document.querySelector('header img')
  return img && img.complete && img.naturalWidth > 0
}, null, { timeout: 15_000 })
await assertNoStrayMarkup('show page')
await page.screenshot({ path: `${out}/item-show.png` })

step('cast & crew: show page and a person page')
await page.getByRole('heading', { name: 'Cast & crew' }).waitFor({ timeout: 45_000 })
await page.getByRole('heading', { name: 'Cast & crew' }).scrollIntoViewIfNeeded()
await page.waitForTimeout(800)
await page.screenshot({ path: `${out}/item-cast.png` })
const firstActor = page.locator('#cast ~ ul a').first()
const actorName = (await firstActor.locator('span span').first().textContent()).trim()
await firstActor.click()
await page.getByRole('heading', { name: actorName, level: 1 }).waitFor()
await page.getByRole('link', { name: /Breaking Bad/ }).first().waitFor()
await page.screenshot({ path: `${out}/person.png` })
await page.goBack()
await page.getByRole('heading', { name: 'Breaking Bad', level: 1 }).waitFor()

step('season → episode → play: 8 seconds are a play, too short a look for Continue watching')
await page.getByRole('link', { name: /Season 1/ }).first().click()
await page.getByRole('heading', { name: 'Episodes' }).waitFor()
await page.screenshot({ path: `${out}/item-season.png` })
await page.getByRole('button', { name: /^Play / }).first().click()
const video = page.locator('video')
await video.waitFor()
await page.waitForFunction(() => {
  const v = document.querySelector('video')
  return v && v.readyState >= 2
}, null, { timeout: 20_000 })
await page.evaluate(() => {
  const v = document.querySelector('video')
  v.currentTime = 8
  v.pause()
})
await page.waitForTimeout(800)
await page.screenshot({ path: `${out}/player.png` })
await page.getByRole('button', { name: 'Close player' }).click()
const plays = () => Number(execFileSync('sqlite3', ['-cmd', '.timeout 5000', process.env.DB, 'SELECT count(*) FROM plays']).toString())
for (let i = 0; i < 20 && !plays(); i++) await page.waitForTimeout(250)
if (!plays()) throw new Error('the play was not saved')
const continueList = await page.evaluate(async () => (await fetch('/api/v1/me/continue')).json())
if (continueList.length) throw new Error(`8 seconds put ${continueList.map((i) => i.title).join(', ')} in Continue watching`)

// shortcut: the fixture's Night Sky is an MP4 (AAC, an English subtitle not marked forced), so the subtitle is
// picked by hand; an MKV with Dolby Digital 5.1 and a forced track in fixture.mjs would test both again.
step('a movie plays with sound, seeks and shows subtitles')
await page.getByRole('button', { name: /profile, settings and servers/ }).click()
await page.locator('[role=menu] a[href^="/server/"]').first().click()
await page.waitForURL(/\/server\/[^/]+$/)
await shown(page)
await page.goto(`${page.url()}/libraries`)
await page.getByRole('link', { name: 'Browse Movies' }).click()
await page.getByRole('link', { name: /Night Sky/ }).first().click()
// Not "Playlists" in the sidebar.
await page.getByRole('button', { name: /^Play( |$)/ }).first().click()
await page.waitForFunction(() => {
  const v = document.querySelector('video')
  return v && !v.paused && v.currentTime > 1.5
}, null, { timeout: 45_000 })
const audio = await page.evaluate(() => document.querySelector('video').webkitAudioDecodedByteCount)
if (!(audio > 0)) throw new Error('no audio decoded from the movie')
await page.mouse.move(700, 450)
await page.getByRole('button', { name: 'Settings', exact: true }).click()
const playerSettings = page.getByRole('dialog', { name: 'Settings' })
await playerSettings.getByRole('radiogroup', { name: 'Subtitles' }).getByRole('radio').filter({ hasNotText: 'Off' }).first().click()
await page.keyboard.press('Escape')
await playerSettings.waitFor({ state: 'detached' })
await page.waitForFunction(() => [...document.querySelector('video').textTracks].some((t) => t.mode === 'showing' && t.cues?.length), null, { timeout: 15_000 }).catch(() => {
  throw new Error('the subtitles did not load')
})
await page.mouse.move(700, 450)
await page.screenshot({ path: `${out}/player-remux.png` })
// Seek far beyond what is converted: the server restarts the stream there.
await page.evaluate(() => {
  const range = document.querySelector('input[aria-label="Position"]')
  range.value = '45'
  range.dispatchEvent(new Event('change'))
})
await page.waitForFunction(() => {
  const text = document.querySelector('input[aria-label="Position"]')?.getAttribute('aria-valuetext') ?? ''
  const [m, sec] = text.split(' of ')[0].split(':').map(Number)
  return m * 60 + sec >= 46
}, null, { timeout: 30_000 })
await page.getByRole('button', { name: 'Close player' }).click()

// Under a minute of the film: too short a look for Continue watching (home.mjs walks that row).
step('home shows what was added')
await page.goto(`${base}/`)
await page.getByRole('heading', { name: 'Recently added' }).waitFor()
await page.screenshot({ path: `${out}/home.png` })

step('add a person')
await page.goto(admin('/users'))
await page.getByRole('button', { name: 'Add a person' }).click()
const dialog = page.getByRole('dialog')
await dialog.getByLabel('Name', { exact: true }).fill('Sam')
await dialog.getByLabel('Username').fill('sam')
await dialog.getByLabel('Password').fill('another password')
await dialog.getByRole('button', { name: 'Add person' }).click()
await page.getByText('signs in as sam').waitFor()
await page.screenshot({ path: `${out}/users.png` })
await page.getByRole('button', { name: 'Add a person' }).focus()
await page.keyboard.press('Shift+Tab')
await page.keyboard.press('Tab')
const outline = await page.evaluate(() => getComputedStyle(document.activeElement).outlineWidth)
if (outline !== '3px') throw new Error(`keyboard focus on a button should draw the 3 px ring (got ${outline})`)

step('invite someone with one library')
await page.goto(admin('/users'))
await page.getByRole('button', { name: 'Invite someone' }).click()
const inviteDialog = page.getByRole('dialog')
await inviteDialog.getByLabel(/Who is it for/).fill('Robin')
for (const name of ['Music', 'Movies']) await inviteDialog.getByRole('checkbox', { name }).uncheck()
await page.screenshot({ path: `${out}/invite-dialog.png` })
await inviteDialog.getByRole('button', { name: 'Create link' }).click()
const link = await inviteDialog.getByLabel('Invite link').inputValue()
if (await inviteDialog.getByText('their own Lithium server').count()) throw new Error('the friend-server link is back')
if (!/\/join\/inv_/.test(link)) throw new Error(`unexpected invite link ${link}`)
await inviteDialog.getByRole('button', { name: 'Done' }).click()
await page.getByRole('heading', { name: 'Waiting to join' }).waitFor()
await page.screenshot({ path: `${out}/users-invites.png` })

const guest = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
const join = await guest.newPage()
join.on('pageerror', (e) => errors.push(`join: ${e.message}`))
await join.goto(link)
await join.getByRole('heading', { name: /^Join / }).waitFor()
await join.screenshot({ path: `${out}/join.png` })
await join.getByLabel('Your name').fill('Robin')
await join.getByLabel('Username').fill('robin')
await join.getByLabel('Password').fill('robin password')
await join.getByRole('button', { name: 'Create account' }).click()
await join.waitForURL(`${base}/`)
await shown(join)
const granted = await join.evaluate(async () => (await (await fetch('/api/v1/libraries')).json()).map((l) => l.name))
if (granted.join() !== 'TV Shows') throw new Error(`invited account sees ${granted.join() || 'nothing'}, expected only TV Shows`)
await join.goto(link)
await join.getByRole('heading', { name: 'This invite was already used' }).waitFor()
await guest.close()

step('profile photo and PIN, then switch profile on a shared screen')
// A 2x2 PNG, enough to exercise upload, crop and display.
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGM4EaABRAwQCgAljgUBqTNxyAAAAABJRU5ErkJggg==', 'base64')
await page.goto(`${base}/settings`)
await page.getByRole('button', { name: /^Profile/ }).click()
await page.locator('input[type="file"]').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: png })
await page.waitForFunction(() => document.querySelector('nav img[src*="/avatar?v="]')?.complete)
await page.screenshot({ path: `${out}/settings-account.png`, fullPage: true })
await page.goto(`${base}/settings/languages`)
await page.getByLabel('Audio').click()
await page.getByRole('option', { name: 'French' }).click()
const saved = page.waitForResponse((r) => r.url().endsWith('/api/v1/me') && r.request().method() === 'PATCH')
await page.getByRole('button', { name: 'Save languages' }).click()
if (!(await saved).ok()) throw new Error('saving language preferences failed')
await page.waitForTimeout(400)
await page.screenshot({ path: `${out}/settings-languages.png`, fullPage: true })
await page.goto(admin('/users'))
await page.getByRole('listitem').filter({ hasText: 'signs in as sam' }).getByRole('button', { name: 'Edit' }).click()
const editDialog = page.getByRole('dialog')
await editDialog.getByLabel(/PIN for shared screens/).fill('2468')
await editDialog.getByRole('button', { name: 'Save' }).click()
await page.getByText('has a PIN').waitFor()
await page.goto(`${base}/settings/profiles`)
await page.getByRole('button', { name: 'Add a profile' }).click()
await page.getByLabel('Name').fill('Kid')
await page.getByLabel('PIN', { exact: false }).first().fill('2468')
await page.getByRole('button', { name: 'Add', exact: true }).click()
await page.getByText('PIN ·').waitFor()

const tv = await browser.newContext({ viewport: { width: 1920, height: 1080 }, reducedMotion: 'reduce' })
const shared = await tv.newPage()
shared.on('pageerror', (e) => errors.push(`tv: ${e.message}`))
await shared.goto(`${base}/login?tv=1`)
await shared.getByLabel('Username').fill('alex')
await shared.getByLabel('Password').fill('a long password')
await shared.getByRole('button', { name: 'Sign in' }).click()
await shared.getByRole('button', { name: /profile, settings and servers/ }).click()
await shared.getByRole('menuitem', { name: 'Switch profile' }).click()
await shared.getByRole('heading', { name: 'Who’s watching?' }).waitFor()
await shared.getByRole('button', { name: 'Kid' }).click()
await shared.keyboard.type('1111')
await shared.keyboard.press('Enter')
await shared.getByText('That PIN isn’t right.').waitFor()
await shared.keyboard.type('2468')
await shared.screenshot({ path: `${out}/profiles-pin.png` })
await shared.keyboard.press('Enter')
await shared.waitForURL(`${base}/`)
await shown(shared)
const switched = await shared.evaluate(async () => (await (await fetch('/api/v1/me')).json()).display_name)
if (switched !== 'Kid') throw new Error(`profile switch landed on ${switched}`)
await tv.close()

step('refresh info for a library')
await page.goto(admin('/libraries'))
await page.getByRole('button', { name: 'Options for TV Shows' }).click()
const refreshed = page.waitForResponse((r) => r.url().includes('/metadata/refresh') && r.request().method() === 'POST')
await page.getByRole('menuitem', { name: 'Replace all info' }).click()
if ((await refreshed).status() !== 202) throw new Error('library refresh was not accepted')
await page.getByText(/Refreshing info for/).waitFor()
await page.screenshot({ path: `${out}/library-refresh.png` })

step('who can see a library lists the people')
await page.goto(admin('/libraries'))
await page.getByRole('button', { name: 'Options for Movies' }).click()
await page.getByRole('menuitem', { name: 'Who can see it' }).click()
await page.getByRole('dialog').getByText('Sam').waitFor()
await page.keyboard.press('Escape')

step('artwork storage: next to the media, then back to the server')
const { existsSync } = await import('node:fs')
const showPoster = `${media}/TV Shows/Breaking Bad (2008)/poster.jpg`
const moveArtwork = async (choice, confirm) => {
  await page.goto(admin('/libraries'))
  await page.getByRole('button', { name: 'Options for TV Shows' }).click()
  await page.getByRole('menuitem', { name: 'Edit name and folders' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByText(choice).click()
  await dialog.getByRole('button', { name: 'Save' }).click()
  if (confirm) {
    await dialog.getByText('Lithium will add files to these folders.').waitFor()
    await page.screenshot({ path: `${out}/artwork-confirm.png` })
    await dialog.getByRole('button', { name: 'Yes, add files' }).click()
  }
  await dialog.waitFor({ state: 'hidden' })
}
await moveArtwork('Save next to your media files', true)
for (let i = 0; i < 100 && !existsSync(showPoster); i++) await page.waitForTimeout(200)
if (!existsSync(showPoster)) throw new Error('poster.jpg was not written next to the show')
await moveArtwork('Keep on this server', false)
for (let i = 0; i < 100 && existsSync(showPoster); i++) await page.waitForTimeout(200)
if (existsSync(showPoster)) throw new Error('the poster Lithium wrote was not removed')

step('library download options need a yes to remove older versions')
const editTvShows = async () => {
  await page.goto(admin('/libraries'))
  await page.getByRole('button', { name: 'Options for TV Shows' }).click()
  await page.getByRole('menuitem', { name: 'Edit name and folders' }).click()
  return page.getByRole('dialog')
}
{
  // New libraries remove older versions already: turning it off needs no yes, turning it back on does.
  const dialog = await editTvShows()
  await dialog.getByRole('checkbox', { name: /Remove the older version after an upgrade/ }).uncheck()
  await dialog.getByRole('button', { name: 'Save' }).click()
  await dialog.waitFor({ state: 'hidden' })
}
{
  const dialog = await editTvShows()
  await dialog.getByRole('checkbox', { name: /Remove the older version after an upgrade/ }).check()
  await dialog.getByRole('button', { name: 'Save' }).click()
  await dialog.getByText('Lithium will remove older versions it downloaded.').waitFor()
  await page.screenshot({ path: `${out}/library-downloads-confirm.png` })
  await dialog.getByRole('button', { name: 'Yes, remove older versions' }).click()
  await dialog.waitFor({ state: 'hidden' })
}

step('an account with an age limit sees only rated movies')
const movieId = await page.evaluate(async () => {
  const libraries = await (await fetch('/api/v1/libraries')).json()
  const movies = libraries.find((l) => l.kind === 'movies')
  const page = await (await fetch(`/api/v1/libraries/${movies.id}/items`)).json()
  const nightSky = page.items.find((i) => i.title.includes('Night Sky'))
  const rated = await fetch(`/api/v1/items/${nightSky.id}/rating`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content_rating: 'PG' }) })
  if (!rated.ok) throw new Error(`rating failed: ${rated.status}`)
  return nightSky.id
})
await page.goto(`${base}/title/s-${serverKey}-${movieId}`)
await page.getByText('PG', { exact: true }).waitFor()
await page.screenshot({ path: `${out}/item-rating.png` })
await page.goto(admin('/users'))
await page.getByRole('listitem').filter({ hasText: 'signs in as sam' }).getByRole('button', { name: 'Edit' }).click()
await page.getByRole('dialog').getByText('Kids (up to 12)').click()
await page.screenshot({ path: `${out}/user-kids.png` })
await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
await page.getByText(/· up to 12/).waitFor()
const kidContext = await browser.newContext()
const kidPage = await kidContext.newPage()
await kidPage.goto(`${base}/login`)
await kidPage.getByLabel('Username').fill('sam')
await kidPage.getByLabel('Password').fill('another password')
await kidPage.getByRole('button', { name: 'Sign in' }).click()
await kidPage.waitForURL(`${base}/`)
await shown(kidPage)
const kidMovies = await kidPage.evaluate(async () => {
  const libraries = await (await fetch('/api/v1/libraries')).json()
  const movies = libraries.find((l) => l.kind === 'movies')
  return (await (await fetch(`/api/v1/libraries/${movies.id}/items`)).json()).items.map((i) => i.title)
})
if (kidMovies.length !== 1 || !kidMovies[0].includes('Night Sky')) throw new Error(`kid sees ${kidMovies.join(', ')}`)
await kidContext.close()

step('indexers settings')
await page.goto(admin('/settings/indexers'))
await page.getByText('No indexers yet.').waitFor()
await page.getByRole('button', { name: 'Add a feed' }).click()
await page.getByLabel('Feed URL').waitFor()
await page.screenshot({ path: `${out}/settings-indexers.png` })

step('quality profiles')
await page.goto(admin('/settings/quality'))
await page.getByText('Any HD', { exact: true }).waitFor()
await page.getByRole('button', { name: 'New profile' }).click()
await page.getByLabel('Name').fill('Kids 720p')
await page.getByRole('button', { name: 'Save profile' }).click()
await page.getByText('Kids 720p', { exact: true }).waitFor()
await page.screenshot({ path: `${out}/settings-quality.png` })

step('downloads')
await page.goto(admin('/downloads'))
await page.getByText('Nothing is downloading.', { exact: false }).waitFor()
await page.getByRole('button', { name: 'Add a torrent' }).click()
await page.getByLabel('Magnet link or .torrent URL').fill('not a link')
await page.getByRole('button', { name: 'Add', exact: true }).click()
await page.getByRole('button', { name: 'Download without adding' }).click()
await page.locator('[data-sonner-toast]').first().waitFor()
await page.screenshot({ path: `${out}/downloads.png` })
await page.goto(admin('/settings/downloads'))
// The settings are in groups that open on a click.
await page.locator('summary', { hasText: 'Folders' }).click()
await page.getByLabel('Save downloads to').waitFor()
await page.screenshot({ path: `${out}/settings-downloads.png` })

step('subtitle settings')
await page.goto(admin('/settings/subtitles'))
// Without a key its card opens by itself, once the settings have loaded.
await page.getByText('No key yet').waitFor()
await page.getByLabel('OpenSubtitles API key').waitFor()
await page.getByRole('button', { name: /^Get automatically/ }).click()
await page.locator('label', { hasText: 'French' }).click()
await page.getByRole('button', { name: 'Save languages' }).click()
await page.getByText('This needs the API key above.').waitFor()
await page.screenshot({ path: `${out}/settings-subtitles.png` })

step('wanted')
await page.goto(admin('/wanted'))
await page.getByText('No movies wanted yet.', { exact: false }).waitFor()
await page.getByRole('link', { name: 'Shows', exact: true }).click()
await page.getByText('No shows wanted yet.', { exact: false }).waitFor()
await page.getByRole('button', { name: 'Add a show' }).first().click()
await page.getByLabel('show title').waitFor()
await page.screenshot({ path: `${out}/wanted-add.png` })
await page.keyboard.press('Escape')

step('server settings: public name instructions')
await page.goto(admin('/settings/server'))
await page.getByRole('button', { name: /^Remote access/ }).click()
await page.getByLabel('Public name').fill('lithium-e2e.invalid')
await page.locator('form').filter({ has: page.getByLabel('Public name') }).getByRole('button', { name: 'Save' }).click()
await page.getByText('_lithium.lithium-e2e.invalid').waitFor()
await page.getByText('Reach this server from anywhere').waitFor()
await page.screenshot({ path: `${out}/settings-server.png` })

step('browser surfaces: the caret is themed and scrollbars are hidden')
await page.goto(admin('/libraries'))
await page.getByRole('button', { name: 'Add library' }).first().click()
const addDialog = page.getByRole('dialog')
await addDialog.getByLabel('Name').fill('Movies selected text')
await addDialog.getByLabel('Name').selectText()
await page.waitForTimeout(400)
const surfaces = await page.evaluate(() => ({
  scrollbar: getComputedStyle(document.documentElement).scrollbarWidth,
  caret: getComputedStyle(document.documentElement).caretColor,
}))
if (surfaces.scrollbar !== 'none') throw new Error(`scrollbars show (scrollbar-width: ${surfaces.scrollbar})`)
if (!surfaces.caret || surfaces.caret === 'auto') throw new Error('caret-color is not themed')
await page.screenshot({ path: `${out}/surfaces.png` })
await page.keyboard.press('Escape')

step('TV mode: 10-foot scale and D-pad focus')
await page.setViewportSize({ width: 1920, height: 1080 })
await page.goto(`${base}/libraries/${serverKey}/1?tv=1`)
await page.getByRole('heading', { name: 'TV Shows', level: 1 }).waitFor()
await page.keyboard.press('ArrowRight')
await page.locator('main a[href^="/title/"]:not([inert] a)').first().focus()
await page.keyboard.press('ArrowRight')
const focused = await page.evaluate(() => document.activeElement?.getAttribute('href'))
if (!focused?.startsWith('/title/')) throw new Error(`D-pad focus left the grid (${focused})`)
await page.waitForTimeout(700)
await page.screenshot({ path: `${out}/user-1920.png` })

await browser.close()
if (errors.length) {
  console.error('Browser errors:\n' + errors.join('\n'))
  process.exit(1)
}
console.log('✓ smoke test passed')
