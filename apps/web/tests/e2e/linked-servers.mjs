// Linked servers: Den's admin shares its "Films" with Alex's server, and Alex his "Movies" with Den's as he
// pastes the code. Alex shows Films in Movies; Sam, who has no account on Den, finds Den's film in Movies,
// plays it, and his progress stays home. Den's music joins a library of its own there, and plays song after song
// as one stream. Once Den allows it, Alex downloads that album and Den's film to his own server: both are named and
// filed there, and still play after the link ends. Den is told to place Alex's Movies, plays one, and ends the link.
// Usage: HOME_URL=… FRIEND_URL=… OUT_DIR=… node tests/e2e/linked-servers.mjs (run.mjs prepares both).
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const HOME = process.env.HOME_URL ?? 'http://localhost:18802'
const FRIEND = process.env.FRIEND_URL ?? 'http://localhost:18801'
const out = process.env.OUT_DIR ?? '.impeccable/review'
mkdirSync(out, { recursive: true })
const password = 'a long password'
const step = (name) => console.log(`• ${name}`)
const keyOf = async (url) => (await (await fetch(`${url}/api/v1/health`)).json()).public_key

const tokenOf = async (username) => {
  const login = await fetch(`${HOME}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password }) })
  return (await login.json()).token
}

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const errors = []
async function signIn(url, username) {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`${url}/login`)
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${url}/`)
  await shown(page)
  return page
}

try {
  step('Den’s admin makes a link code for its Films, two streams at once')
  const den = await signIn(FRIEND, 'alex')
  await den.goto(`${FRIEND}/server/${encodeURIComponent(await keyOf(FRIEND))}/settings/linked`)
  await den.getByRole('button', { name: 'Make a code' }).click()
  if (!(await den.getByRole('checkbox', { name: 'Films' }).isChecked())) throw new Error('Films is not offered checked')
  await den.getByRole('button', { name: 'Make a link code' }).click()
  const codeField = den.getByLabel('Send this code to the other server’s admin')
  await codeField.waitFor()
  const code = await codeField.inputValue()
  if (!code.startsWith('lithium://link/')) throw new Error(`not a link code: ${code}`)
  await den.screenshot({ path: `${out}/linked-code.png` })

  step('Alex pastes it on his server, shares his Movies in return, and shows Den’s Films in Movies')
  const alex = await signIn(HOME, 'alex')
  await alex.goto(`${HOME}/server/${encodeURIComponent(await keyOf(HOME))}/settings/linked`)
  await alex.getByLabel('Link code from the other server').fill(code)
  for (const box of await alex.getByRole('group', { name: 'Your libraries they see' }).getByRole('checkbox').all()) {
    if (await box.isChecked()) throw new Error('a library of Alex’s is shared before he picks it')
  }
  await alex.getByRole('checkbox', { name: 'Movies', exact: true }).check()
  await alex.screenshot({ path: `${out}/linked-paste.png` })
  await alex.getByRole('button', { name: 'Link', exact: true }).click()
  // Linking dials Den over the internet's discovery: allow it time.
  const place = alex.getByRole('combobox', { name: 'Where Films shows' })
  await place.waitFor({ timeout: 60_000 })
  await place.click()
  // The copy is held as soon as it runs, so its progress can be looked at.
  const admin = await tokenOf('alex')
  const jobs = async (path = '', method = 'GET') => {
    const answer = await fetch(`${HOME}/api/v1/activity${path}`, { method, headers: { authorization: `Bearer ${admin}` } })
    return method === 'GET' ? answer.json() : answer.ok
  }
  const holding = (async () => {
    for (let i = 0; i < 3000; i++) {
      const job = (await jobs()).jobs.find((j) => j.id.startsWith('linked:'))
      if (job && (await jobs(`/${encodeURIComponent(job.id)}/pause`, 'POST'))) return job
      await new Promise((r) => setTimeout(r, 10))
    }
    throw new Error('no job for the copy')
  })()
  await alex.getByRole('option', { name: 'In Movies' }).click()
  const job = await holding
  if (job.name !== 'Copying from Den') throw new Error(`the job is named ${job.name}`)
  await alex.getByText('61 titles here').waitFor({ timeout: 60_000 })

  step('the library’s tooltip counts the posters left, and from where')
  const row = alex.getByRole('navigation').getByRole('link', { name: /^Movies/ }).first()
  const spinner = row.locator('svg.animate-spin')
  await spinner.waitFor()
  await spinner.locator('..').hover()
  const tooltip = alex.getByRole('tooltip').getByText(/^Getting posters from Den: \d+ titles? left|^Getting posters from Den: \d+ titles? ·/)
  await tooltip.first().waitFor({ state: 'attached' })
  await alex.screenshot({ path: `${out}/linked-tooltip.png` })

  step('resumed from the Jobs page, a pill shows the job until every poster is in')
  await alex.goto(`${HOME}/server/${encodeURIComponent(await keyOf(HOME))}/jobs`)
  await alex.getByText('Copying from Den').first().waitFor()
  const pill = alex.getByRole('link', { name: /^Copying from Den.*: open Jobs$/ })
  const seen = pill.waitFor({ timeout: 30_000 })
  await alex.getByRole('button', { name: /^Resume/ }).first().click()
  await seen
  await alex.screenshot({ path: `${out}/linked-pill.png` })
  await pill.waitFor({ state: 'detached', timeout: 60_000 })
  // Nobody opened Movies: the posters came by themselves.
  const run = (await jobs()).finished.find((j) => j.id === job.id)
  if (run?.outcome !== 'done' || run.left !== 0 || run.done < 61) throw new Error(`the copy ended ${JSON.stringify(run)}`)
  await alex.goto(`${HOME}/server/${encodeURIComponent(await keyOf(HOME))}/settings/linked`)
  await alex.getByText('61 titles here').waitFor()
  await alex.screenshot({ path: `${out}/linked-placed.png` })

  step('Den sees the link, and nothing plays yet')
  await den.reload()
  await den.getByText('Nothing playing').waitFor()

  step('each server’s overview shows the link and its state; a name opens Linked servers')
  await alex.goto(`${HOME}/server/${encodeURIComponent(await keyOf(HOME))}`)
  const alexLinks = alex.getByRole('region', { name: 'Linked servers' })
  await alexLinks.getByText('61 titles here, from 1 library').waitFor()
  await alexLinks.getByText(/^Linked · checked /).waitFor()
  await alexLinks.getByText('Sees 1 library of yours · nothing playing').waitFor()
  await alexLinks.screenshot({ path: `${out}/linked-overview.png` })
  await alexLinks.getByRole('link').first().click()
  await alex.waitForURL(/\/settings\/linked$/)
  await den.goto(`${FRIEND}/server/${encodeURIComponent(await keyOf(FRIEND))}`)
  const denLinks = den.getByRole('region', { name: 'Linked servers' })
  await denLinks.getByText('Nothing of it shown here yet').waitFor()
  await denLinks.getByText('Sees 2 libraries of yours · nothing playing').waitFor()
  await den.goto(`${FRIEND}/server/${encodeURIComponent(await keyOf(FRIEND))}/settings/linked`)

  step('Sam finds Den’s film in Movies and plays it')
  const sam = await signIn(HOME, 'sam')
  const relayed = []
  sam.on('request', (r) => r.url().includes('/api/v1/linked-servers/') && relayed.push(r.url()))
  await sam.getByRole('link', { name: /^Movies/ }).first().click()
  await sam.getByText(/^\d+ items$/).waitFor()
  await sam.screenshot({ path: `${out}/linked-movies.png` })
  await sam.getByRole('link', { name: /Dusk/ }).filter({ visible: true }).first().click()

  step('Dusk shows Den’s own poster, fetched from Den, with no match on this server')
  const cover = sam.getByRole('main').getByRole('img', { name: 'Dusk' }).first()
  await cover.waitFor()
  await sam.waitForFunction((img) => img.complete && img.naturalWidth > 0, await cover.elementHandle(), { timeout: 30_000 })
  await sam.getByRole('main').getByRole('button', { name: /^Play\b/ }).first().click()
  await sam.locator('video').waitFor({ timeout: 30_000 })
  await sam.waitForFunction(() => (document.querySelector('video')?.currentTime ?? 0) > 3, null, { timeout: 60_000 })
  // Den has no direct address: the stream comes through Alex's server.
  if (!relayed.length) throw new Error('the stream did not come through the home server’s relay')
  await sam.screenshot({ path: `${out}/linked-playing.png` })

  step('Den shows one stream playing, and not who plays it')
  await den.reload()
  await den.getByText('1 playing now').waitFor({ timeout: 20_000 })
  if (await den.getByText('Sam').count()) throw new Error('Den sees who plays')
  await sam.keyboard.press('Escape')

  step('Sam’s progress is on his own server')
  const token = await tokenOf('sam')
  let continuing = []
  for (let i = 0; i < 20 && !continuing.some((t) => /Dusk/.test(t.title)); i++) {
    await new Promise((r) => setTimeout(r, 500))
    continuing = await (await fetch(`${HOME}/api/v1/me/continue`, { headers: { authorization: `Bearer ${token}` } })).json()
  }
  if (!continuing.some((t) => /Dusk/.test(t.title))) throw new Error('no progress for Dusk on the home server')

  step('the title says where it plays from')
  await sam.getByRole('button', { name: 'More ways to play' }).click()
  await sam.getByRole('menuitem', { name: /^Play from Den/ }).waitFor()
  await sam.keyboard.press('Escape')

  step('Den’s music shows in a library of its own on Alex’s server')
  await alex.goto(`${HOME}/server/${encodeURIComponent(await keyOf(HOME))}/settings/linked`)
  await alex.getByRole('combobox', { name: 'Where Tunes shows' }).click()
  await alex.getByRole('option', { name: 'In a new library' }).click()
  await alex.getByText('1 album here').waitFor({ timeout: 60_000 })
  await alex.screenshot({ path: `${out}/linked-music-placed.png` })
  await alex.getByRole('navigation').getByRole('link', { name: /^Tunes · Den/ }).first().click()
  await alex.waitForURL(/\/libraries\//)
  await shown(alex)
  await alex.getByRole('main').getByRole('link', { name: /Nova/ }).filter({ visible: true }).first().click()
  await alex.getByRole('main').getByRole('link', { name: /First Light/ }).filter({ visible: true }).first().click()
  await alex.waitForURL(/\/title\//)
  await alex.getByText('Noon').first().waitFor()
  await alex.screenshot({ path: `${out}/linked-album.png` })

  step('its songs play one after the other through Alex’s server, the next loaded ahead, as one stream')
  const relayedSongs = new Set()
  alex.on('request', (r) => r.url().includes('/api/v1/linked-servers/') && r.url().includes('/playback/') && relayedSongs.add(r.url()))
  await alex.getByRole('main').getByRole('button', { name: 'Play', exact: true }).first().click()
  const bar = alex.getByRole('region', { name: /Now playing/ })
  const sounding = () => alex.waitForFunction(() => [...document.querySelectorAll('audio')].some((a) => !a.paused && a.currentTime > 2), null, { timeout: 30_000 })
  await bar.getByText('Dawn').first().waitFor()
  await sounding()
  await bar.getByRole('button', { name: 'Next track' }).click()
  await bar.getByText('Noon').first().waitFor()
  await sounding()
  await alex.screenshot({ path: `${out}/linked-song.png` })
  if (relayedSongs.size < 2) throw new Error('the songs did not come through the home server’s relay')
  await den.reload()
  await den.getByText('1 playing now').waitFor({ timeout: 20_000 })
  await bar.getByRole('button', { name: /^Pause/ }).first().click()

  step('Den doesn’t let Alex download: no button')
  const homeName = (await (await fetch(`${HOME}/api/v1/health`)).json()).server_name
  const take = (page) => page.getByRole('main').getByRole('button', { name: `Download to ${homeName}`, exact: true })
  await alex.getByRole('main').getByRole('button', { name: 'Play', exact: true }).first().waitFor()
  if (await take(alex).count()) throw new Error('Alex can download before Den allows it')

  step('Den turns on “They can download files to their server”')
  await den.getByRole('button', { name: /^Change what .* sees$/ }).click()
  const allowed = den.getByRole('switch', { name: /They can download files to their server/ })
  if (await allowed.isChecked()) throw new Error('downloads are allowed by default')
  await allowed.click()
  await den.screenshot({ path: `${out}/linked-allow.png`, fullPage: true })
  await den.getByRole('button', { name: 'Save', exact: true }).first().click()
  await den.getByText(/can download files/).waitFor()

  step('Alex downloads the album from its page into his Music')
  const albumPage = alex.url()
  await alex.goto(`${HOME}/server/${encodeURIComponent(await keyOf(HOME))}/settings/linked`)
  await alex.getByRole('button', { name: 'Check now' }).click()
  await alex.getByRole('button', { name: 'Check now' }).and(alex.locator(':enabled')).waitFor({ timeout: 60_000 })
  await alex.goto(albumPage)
  await take(alex).click()
  const dialog = alex.getByRole('dialog', { name: `Download to ${homeName}` })
  await dialog.getByText(/^From Den · \d+ songs · /).waitFor()
  await dialog.getByText(/Goes to .*Nova\/First Light.*named like your other downloads/).waitFor()
  await alex.screenshot({ path: `${out}/linked-download-dialog.png` })
  await dialog.getByRole('button', { name: 'Download', exact: true }).click()
  await dialog.waitFor({ state: 'detached' })
  await take(alex).waitFor({ state: 'detached', timeout: 60_000 })

  step('and Den’s film; Downloads follows both, each linked to its title')
  const admins = { authorization: `Bearer ${admin}` }
  const found = await (await fetch(`${HOME}/api/v1/search?q=Dusk`, { headers: admins })).json()
  const dusk = found.find((t) => t.kind === 'movie' && /Dusk/.test(t.title)).id
  const duskPage = `${HOME}/title/s-${encodeURIComponent(await keyOf(HOME))}-${dusk}`
  await sam.goto(duskPage)
  await sam.getByRole('main').getByRole('button', { name: /^(Play|Resume)\b/ }).first().waitFor()
  if (await take(sam).count()) throw new Error('Sam, not an admin, can download')
  await alex.goto(duskPage)
  await take(alex).click()
  await dialog.getByText(/^From Den · 1 movie · /).waitFor()
  await dialog.getByRole('button', { name: 'Download', exact: true }).click()
  await alex.goto(`${HOME}/server/${encodeURIComponent(await keyOf(HOME))}/downloads`)
  const coming = alex.getByRole('region', { name: 'From linked servers' })
  await coming.getByText(/^From Den · In Music · /).waitFor({ timeout: 60_000 })
  await coming.getByText(/^From Den · In Movies · /).waitFor({ timeout: 60_000 })
  await shown(alex)
  await alex.screenshot({ path: `${out}/linked-downloads.png` })
  await coming.getByRole('button', { name: /^Remove from the list: First Light/ }).click()
  await coming.getByRole('link', { name: /First Light/ }).waitFor({ state: 'detached' })
  await coming.getByRole('link', { name: /Dusk/ }).click()
  await alex.waitForURL(/\/title\//)

  step('the files are on Alex’s server, under his own names')
  const filesOf = async (id) => (await (await fetch(`${HOME}/api/v1/items/${id}`, { headers: admins })).json()).files
  const own = (await filesOf(dusk)).find((f) => !f.server)
  if (own?.file_name !== 'Dusk (2001).mp4') throw new Error(`Dusk’s own file is ${own?.file_name}`)
  await alex.getByRole('main').getByRole('button', { name: /^(Play|Resume)\b/ }).first().waitFor()
  if (await take(alex).count()) throw new Error('the button stays once the film is here')

  step('Den sees what was downloaded')
  await den.reload()
  await den.getByText('(downloaded)').first().waitFor()

  step('Den’s Home says Alex’s library shows nowhere yet, and opens the page that places it')
  await den.goto(`${FRIEND}/`)
  await shown(den)
  const reminder = den.getByRole('region', { name: 'Needs fixing' }).getByRole('link', { name: / shares a library that doesn’t show here yet\.$/ })
  const alexName = (await reminder.textContent()).match(/(.+) shares a library/)[1].trim()
  await den.screenshot({ path: `${out}/linked-reminder.png` })
  await reminder.click()
  await den.waitForURL(/\/settings\/linked$/)
  const card = den.getByRole('listitem', { name: alexName, exact: true })
  await card.getByRole('combobox', { name: 'Where Movies shows' }).click()
  await den.getByRole('option', { name: 'In a new library' }).click()
  await card.getByText(/^\d+ titles? here$/).waitFor({ timeout: 60_000 })
  await den.screenshot({ path: `${out}/linked-both.png`, fullPage: true })
  await den.goto(`${FRIEND}/`)
  await shown(den)
  if (await den.getByText('show here yet').count()) throw new Error('the reminder stays once the library has a place')

  step('Den plays a film of Alex’s')
  await den.getByRole('link', { name: new RegExp(`^Movies · `) }).first().click()
  await den.getByText(/^\d+ items?$/).waitFor()
  await den.getByRole('link', { name: /Heat/ }).filter({ visible: true }).first().click()
  await den.getByRole('main').getByRole('button', { name: /^Play\b/ }).first().click()
  await den.locator('video').waitFor({ timeout: 30_000 })
  await den.waitForFunction(() => (document.querySelector('video')?.currentTime ?? 0) > 3, null, { timeout: 60_000 })
  await den.keyboard.press('Escape')

  step('with the keys only, Alex stops sharing and stays linked')
  await alex.goto(`${HOME}/server/${encodeURIComponent(await keyOf(HOME))}/settings/linked`)
  const denCard = alex.getByRole('listitem', { name: 'Den', exact: true })
  const change = denCard.getByRole('button', { name: 'Change what Den sees' })
  await denCard.getByRole('combobox').last().focus()
  for (let i = 0; i < 6 && !(await change.evaluate((el) => el === document.activeElement)); i++) await alex.keyboard.press('ArrowDown')
  if (!(await change.evaluate((el) => el === document.activeElement))) throw new Error('Down doesn’t reach Change')
  await alex.keyboard.press('Enter')
  await denCard.getByRole('checkbox', { name: 'Movies', exact: true }).uncheck()
  await denCard.getByRole('button', { name: 'Save' }).click()
  await denCard.getByText('Nothing: pick the libraries it sees.').waitFor()
  await den.goto(`${FRIEND}/server/${encodeURIComponent(await keyOf(FRIEND))}/settings/linked`)
  await card.getByRole('button', { name: 'Check now' }).click()
  await card.getByText('Nothing yet. Its admin picks the libraries.').waitFor({ timeout: 30_000 })
  await denCard.getByText('61 titles here').waitFor()

  step('Den unlinks: both ways end')
  // The app asks in its own dialog: the desktop app shows no browser boxes.
  den.on('dialog', (d) => void d.dismiss())
  await card.getByRole('button', { name: 'Unlink' }).click()
  const asked = den.getByRole('alertdialog', { name: /^Unlink / })
  await asked.getByRole('button', { name: 'Unlink', exact: true }).focus()
  await den.keyboard.press('Enter')
  await card.waitFor({ state: 'detached', timeout: 30_000 })
  await alex.reload()
  await denCard.getByText(/Its admin removed the link/).waitFor()
  await denCard.getByRole('button', { name: 'Remove from this list' }).click()
  await denCard.waitFor({ state: 'detached' })

  step('what Alex downloaded stays, and plays from his server')
  const kept = await filesOf(dusk)
  if (kept.length !== 1 || kept[0].server) throw new Error(`Dusk’s files after the link: ${JSON.stringify(kept)}`)
  await alex.goto(duskPage)
  await alex.getByRole('main').getByRole('button', { name: /^(Play|Resume)\b/ }).first().click()
  await alex.waitForFunction(() => (document.querySelector('video')?.currentTime ?? 0) > 1, null, { timeout: 60_000 })
  await alex.keyboard.press('Escape')
  const ask = async (path) => (await fetch(`${HOME}/api/v1${path}`, { headers: admins })).json()
  const artists = (await ask('/search?q=Nova')).filter((t) => t.kind === 'artist')
  const albums = artists.length === 1 ? await ask(`/items/${artists[0].id}/children`) : []
  if (albums.length !== 1 || albums[0].title !== 'First Light') throw new Error(`Nova here: ${JSON.stringify([artists.map((a) => a.title), albums.map((a) => a.title)])}`)

  if (errors.length) throw new Error(`page errors: ${errors.join('; ')}`)
  console.log('linked-servers: ok')
} finally {
  await browser.close()
}
