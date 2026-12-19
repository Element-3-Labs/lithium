// The built-in download client, with real torrents: a wrong file and a wrong link say so; a .torrent dropped
// on the app goes to the library chosen, with its progress, speed, peers, files and tracker; it plays before
// it's all there; a magnet pasted from the keyboard waits its turn, and goes first once moved up; the same
// torrent twice is refused. Shared once, a download stops and leaves the list, its film still in the library.
// The port says what it means; with a VPN interface that isn't there nothing downloads, with one that is it does.
// Usage: BASE_URL=… SEEDER_URL=… FILMS=<an empty folder> OUT_DIR=… node tests/e2e/torrent-client.mjs
// The servers are as in release-to-library.mjs: the golden fixture (owner `alex`, TMDB key) and a seeder.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { session } from './fixture.mjs'
import { shown } from './lib/pages.mjs'
import { film, playsPast, seeder, signIn, swarm, until } from './lib/torrents.mjs'

const base = process.env.BASE_URL
const films = process.env.FILMS
const out = process.env.OUT_DIR ?? '.impeccable/review'
const step = (text) => console.log(`• ${text}`)
const fail = (message) => {
  throw new Error(message)
}

const net = await swarm()
const make = (name, options) => net.torrent(film(join(out, 'made', `${name}.mp4`), options))
const heat = make('Heat.1995.720p.WEB-DL.x264-LITH', { seconds: 60, kbps: 1600 })
const clip = make('Holiday.Clip.x264-LITH', { seconds: 20, kbps: 1600, hue: 120 })
const late = make('Night.Walk.x264-LITH', { seconds: 4, hue: 200 })
const source = await seeder(process.env.SEEDER_URL, net)
await source.seed(heat, clip, late)
// Slow enough to look at (and to play ahead of), faster than the film plays.
await source.limit(400)

const api = await session(base)
await api.post('/libraries', { name: 'Films', kind: 'movies', folders: [films] })
await api.put('/settings/downloads', { max_active: 1 })
const { port } = await api.get('/settings/downloads')
const key = (await (await fetch(`${base}/api/v1/health`)).json()).public_key
const server = (path) => `${base}/server/${encodeURIComponent(key)}${path}`
const state = async (torrent) => (await api.get('/downloads')).downloads.find((d) => d.info_hash === torrent.hash)

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const errors = []
let page
try {
  page = await signIn(browser, base, errors)
  const main = page.getByRole('main')
  const row = (torrent) => main.getByRole('listitem').filter({ has: page.getByRole('progressbar', { name: `${torrent.name} progress` }) })
  const place = page.getByRole('dialog', { name: 'Add to a library' })
  const openDownloads = async () => {
    await page.goto(server('/downloads'))
    await shown(page)
  }
  /** Opens a card of the download settings, changes it, and saves. */
  const settings = async (card, change) => {
    await page.goto(server('/settings/downloads'))
    await shown(page)
    await page.locator('summary').filter({ hasText: card }).click()
    await change()
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await page.getByRole('button', { name: 'Saved', exact: true }).waitFor()
  }

  step('a file that isn’t a torrent, and a link that isn’t one: each says so')
  await openDownloads()
  await page.getByText('Nothing is downloading.').waitFor()
  await page.getByRole('button', { name: 'Add a torrent' }).click()
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Upload a .torrent file' }).click()
  await (await chooser).setFiles({ name: 'notes.torrent', mimeType: 'application/x-bittorrent', buffer: Buffer.from('only my notes') })
  await page.getByText(/^notes\.torrent: not a torrent file/i).waitFor()
  await page.getByRole('button', { name: 'Add a torrent' }).click()
  await page.getByLabel('Magnet link or .torrent URL').fill('not a link')
  await page.keyboard.press('Enter')
  await place.getByRole('button', { name: 'Download without adding' }).click()
  await page.getByText('give a magnet link or a .torrent URL').waitFor()
  await page.getByText('Nothing is downloading.').waitFor()

  step('a .torrent dropped on Home: Lithium knows it’s Heat; it goes to Films')
  await page.goto(`${base}/`)
  await shown(page)
  const dataTransfer = await page.evaluateHandle(([name, bytes]) => {
    const data = new DataTransfer()
    data.items.add(new File([Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0))], name, { type: 'application/x-bittorrent' }))
    return data
  }, [`${heat.name}.torrent`, heat.bytes.toString('base64')])
  await page.dispatchEvent('body', 'dragover', { dataTransfer })
  await page.dispatchEvent('body', 'drop', { dataTransfer })
  await page.waitForURL(/\/downloads$/)
  await place.getByText(/^Heat → /).waitFor({ timeout: 30_000 })
  await place.getByRole('combobox', { name: 'Library' }).click()
  await page.getByRole('option', { name: 'Films', exact: true }).click()
  await place.getByText('Heat → Films').waitFor()
  await place.getByRole('button', { name: 'Download', exact: true }).click()

  step('its row: how far, how fast, who from, and where it goes; its details list the file and the tracker')
  await row(heat).getByText(/^Downloading · [\d.]+ [KM]B of [\d.]+ MB$/).waitFor()
  await row(heat).getByText('1 peer · 1 seed').waitFor()
  await row(heat).getByTitle('Download speed').getByText(/[1-9][\d.]* [KM]B\/s/).waitFor()
  await row(heat).getByText('Films / Heat (1995)').waitFor()
  await row(heat).getByRole('button', { name: /^Details of/ }).click()
  const details = page.getByRole('dialog', { name: /^Details of/ })
  await details.getByText(heat.name, { exact: true }).waitFor()
  await details.getByText(`${net.url}/announce`, { exact: true }).waitFor()
  await details.getByText(heat.hash).first().waitFor()
  await page.screenshot({ path: `${out}/downloading.png` })
  await page.keyboard.press('Escape')

  step('it plays before its download is done')
  await row(heat).getByRole('button', { name: /^Play/ }).click()
  await playsPast(page, 3)
  const during = await state(heat)
  if (during.state !== 'downloading' || during.progress >= 1) fail(`it had finished downloading: ${during.state}, ${during.progress}`)
  await page.screenshot({ path: `${out}/playing-early.png` })
  // The controls come back as the mouse moves.
  await page.mouse.move(600, 400)
  await page.mouse.move(700, 300)
  await page.getByRole('button', { name: 'Close player' }).click()

  step('a magnet, from the keyboard alone, without a library: it waits, as one runs at a time')
  await page.getByRole('button', { name: 'Add a torrent' }).focus()
  await page.keyboard.press('Enter')
  await page.getByLabel('Magnet link or .torrent URL').waitFor()
  await page.keyboard.type(clip.magnet)
  await page.keyboard.press('Enter')
  await place.waitFor()
  const skip = place.getByRole('button', { name: 'Download without adding' })
  for (let n = 0; n < 40 && !(await skip.evaluate((b) => b === document.activeElement)); n++) await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await place.waitFor({ state: 'detached' })
  await row(clip).getByText(/^Waiting · 1st in line/).waitFor()

  step('moved up, it runs and the film waits')
  await row(clip).getByRole('button', { name: /^More for/ }).click()
  await page.getByRole('menuitem', { name: 'Move up' }).click()
  await row(heat).getByText(/^Waiting · 1st in line/).waitFor()
  await row(clip).getByText(/^Downloading/).waitFor()

  step('the same torrent again is refused')
  await page.getByRole('button', { name: 'Add a torrent' }).click()
  await page.getByLabel('Magnet link or .torrent URL').fill(clip.magnet)
  await page.keyboard.press('Enter')
  await skip.click()
  await page.getByText(/^this torrent is already in the downloads/i).waitFor()

  step('both finish: the film is in Films, the clip waits for a library')
  await source.limit(null)
  await row(clip).getByText('Not in a library yet').waitFor()
  await row(clip).getByText(/^Seeding/).waitFor({ timeout: 60_000 })
  await row(heat).getByText('Added to Films').waitFor({ timeout: 60_000 })
  const filed = join(films, 'Heat (1995)', 'Heat (1995) - WEB-DL 720p.mp4')
  if (!existsSync(filed)) fail(`the film isn't at ${filed}`)
  if (!readFileSync(filed).equals(readFileSync(heat.path))) fail('the film in the library differs from the one seeded')

  step('sharing: once it has given back its size, it stops; asked to, it then leaves the list')
  await settings('Sharing', async () => {
    await page.getByRole('radio', { name: 'Until shared once' }).click()
    await page.getByRole('switch', { name: /^Remove finished downloads/ }).click()
  })
  await openDownloads()
  await row(heat).getByTitle('Seed goal').waitFor()
  // The second server loses its copy, and gets it back from this one.
  const theirs = (await source.api.get('/downloads')).downloads.find((d) => d.info_hash === heat.hash)
  await source.api.del(`/downloads/${theirs.id}?delete_files=true`)
  net.announce(heat, port)
  await source.api.post('/downloads', { link: heat.magnet })
  await row(heat).waitFor({ state: 'detached', timeout: 90_000 })
  await until('the other server has the film', async () => (await source.api.get('/downloads')).downloads.find((d) => d.info_hash === heat.hash)?.state === 'seeding')
  if (!existsSync(filed)) fail('the film left the library with its download')
  await row(clip).getByText(/^Seeding/).waitFor()

  step('the port, in plain words')
  await page.getByRole('button', { name: new RegExp(`Port not opened · ${port}`) }).click()
  await page.getByText(`Port ${port} isn’t opened on your router.`).waitFor()
  await page.getByText(/Downloads still work, but only through peers/).waitFor()
  await page.screenshot({ path: `${out}/port.png` })
  await page.keyboard.press('Escape')

  step('bound to a VPN that isn’t there: nothing downloads, and the page says why')
  await settings('Connection', () => page.getByLabel('VPN network interface').fill('utun99'))
  await openDownloads()
  const down = page.getByRole('alert').filter({ hasText: 'the network interface utun99 is not available' })
  await down.waitFor()
  await page.getByRole('button', { name: 'Add a torrent' }).click()
  await page.getByLabel('Magnet link or .torrent URL').fill(late.magnet)
  await page.keyboard.press('Enter')
  await skip.click()
  await page.locator('[data-sonner-toast]').getByText(/utun99 is not available; downloads are stopped/).waitFor()
  if (await state(late)) fail('it was added without its VPN')
  await page.screenshot({ path: `${out}/no-vpn.png` })

  step('bound to an interface that is (the loopback): it downloads through it')
  await settings('Connection', () => page.getByLabel('VPN network interface').fill(process.platform === 'darwin' ? 'lo0' : 'lo'))
  await openDownloads()
  await row(clip).waitFor()
  if (await down.count()) fail('the page still says the interface is missing')
  await page.getByRole('button', { name: 'Add a torrent' }).click()
  await page.getByLabel('Magnet link or .torrent URL').fill(late.magnet)
  await page.keyboard.press('Enter')
  await skip.click()
  await row(late).getByText(/^Seeding/).waitFor({ timeout: 60_000 })

  if (errors.length) fail(`page errors: ${errors.join(' | ')}`)
  step('done')
} catch (e) {
  await page?.screenshot({ path: `${out}/failed.png`, fullPage: true })
  throw e
} finally {
  await browser.close()
  net.close()
}
