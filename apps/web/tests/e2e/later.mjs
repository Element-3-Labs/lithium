// Favorites and Later: both are there from day one. From a title's page (mouse and keyboard) films and an
// episode go into Later and Favorites; a film played to its end from Later leaves it by itself (and stays in
// Favorites), one stopped half way stays, one marked watched leaves; with "Keep finished titles in Later" it
// stays. Without a network the button says it couldn't. Another person's lists are their own.
// Usage: BASE_URL=… OUT_DIR=… node tests/e2e/later.mjs
// The server is the golden fixture: `alex` and `rita`, the films Heat and Test Pattern (10 s), Night Sky (60 s)
// and the show Breaking Bad.
import { chromium } from 'playwright-core'
import { PASSWORD, session } from './fixture.mjs'
import { shown } from './lib/pages.mjs'
import { playsPast, signIn, until } from './lib/torrents.mjs'

const base = process.env.BASE_URL
const out = process.env.OUT_DIR ?? '.impeccable/review'
const step = (text) => console.log(`• ${text}`)
const fail = (message) => {
  throw new Error(message)
}
const same = (got, want, what) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) fail(`${what}: ${JSON.stringify(got)}, not ${JSON.stringify(want)}`)
}

const api = await session(base)
const key = (await (await fetch(`${base}/api/v1/health`)).json()).public_key
const find = async (title, kind) => {
  const found = await api.get(`/search?q=${encodeURIComponent(title)}`)
  return (found.items ?? found).find((i) => i.title === title && i.kind === kind) ?? fail(`no ${kind} “${title}”`)
}
const heat = await find('Heat', 'movie')
const pattern = await find('Test Pattern', 'movie')
const night = await find('Night Sky', 'movie')
const [season] = await api.get(`/items/${(await find('Breaking Bad', 'show')).id}/children`)
const [pilot] = await api.get(`/items/${season.id}/children`)
const address = (item) => `${base}/title/s-${encodeURIComponent(key)}-${item.id}`

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const errors = []
let page
try {
  page = await signIn(browser, base, errors)
  const sidebar = page.getByRole('group', { name: 'Playlists' })
  const rows = page.getByRole('list', { name: 'Playlist' }).getByRole('button', { name: /^(Play from here|Pause): / })
  /** Opens a list from the sidebar and checks what's in it, in order. */
  const lists = async (name, want) => {
    await sidebar.getByRole('link', { name: new RegExp(`^${name}`) }).click()
    await shown(page)
    await page.getByRole('heading', { level: 1, name }).waitFor()
    const read = () => rows.evaluateAll((all) => all.map((b) => b.getAttribute('aria-label').replace(/^.*?: /, '')))
    await until(`${name} lists ${want.join(', ') || 'nothing'}`, async () => JSON.stringify(await read()) === JSON.stringify(want), 10_000).catch(async (e) => fail(`${e.message}; it lists ${JSON.stringify(await read())}`))
  }
  const open = async (item) => {
    await page.goto(address(item))
    await shown(page)
    await page.getByRole('heading', { level: 1, name: item.title }).waitFor()
  }
  const button = (name) => page.getByRole('button', { name, exact: true })

  step('both lists are there from the first day, empty')
  await lists('Later', [])
  await lists('Favorites', [])

  step('Heat: saved for later and added to Favorites from its page')
  await open(heat)
  await button('Save for later').click()
  await button('In your Later').waitFor()
  await button('Add to Favorites').click()
  await button('In your Favorites').waitFor()

  step('Night Sky, Test Pattern and an episode, from the keyboard')
  for (const item of [night, pattern, pilot]) {
    await open(item)
    await button('Save for later').focus()
    await page.keyboard.press('Enter')
    await button('In your Later').waitFor()
  }
  await lists('Later', [heat.title, night.title, pattern.title, pilot.title])
  await page.screenshot({ path: `${out}/later.png` })
  await lists('Favorites', [heat.title])

  step('no network: the button says it couldn’t, and nothing changed')
  await open(night)
  await button('In your Later').waitFor()
  await page.context().setOffline(true)
  await button('In your Later').click()
  const said = await page.locator('[data-sonner-toast]').first().innerText({ timeout: 15_000 })
  if (!/reach|network|offline|connect/i.test(said)) fail(`it says “${said}”`)
  await page.screenshot({ path: `${out}/later-offline.png` })
  await page.context().setOffline(false)
  same((await api.get('/playlists/builtin/later')).entries.length, 4, 'titles in Later after the failed change')

  step('Night Sky stopped half way stays in Later')
  await page.reload()
  await shown(page)
  await lists('Later', [heat.title, night.title, pattern.title, pilot.title])
  await page.getByRole('button', { name: `Play from here: ${night.title}` }).click()
  await playsPast(page, 4)
  await page.keyboard.press('Escape')
  await page.locator('[role=dialog] video').waitFor({ state: 'detached' })
  // Seconds of it: played, not finished (too short a look to resume from).
  await until('Night Sky’s play is recorded', async () => !!(await api.get(`/items/${night.id}`)).last_played_at)
  await lists('Later', [heat.title, night.title, pattern.title, pilot.title])

  step('Heat, played to its end from Later, leaves it by itself, and is still a favorite')
  await page.getByRole('button', { name: `Play from here: ${heat.title}` }).click()
  await playsPast(page, 1)
  // Night Sky comes next: Escape while it loads (its details held back) closes the player too.
  const details = (url) => url.pathname === `/api/v1/items/${night.id}`
  let release
  const held = new Promise((done) => (release = done))
  await page.route(details, async (route) => {
    await held
    await route.continue()
  })
  const loading = page.getByRole('dialog', { name: `Loading ${night.title}` })
  await loading.waitFor({ timeout: 40_000 })
  await page.keyboard.press('Escape')
  await loading.waitFor({ state: 'detached' })
  release()
  await page.unroute(details, { behavior: 'wait' })
  await page.getByRole('dialog', { name: `Playing ${night.title}` }).waitFor({ timeout: 2000 }).then(() => fail('Night Sky plays after Escape'), () => {})
  await until('Heat is finished', async () => (await api.get(`/items/${heat.id}`)).watched)
  await lists('Later', [night.title, pattern.title, pilot.title])
  await lists('Favorites', [heat.title])

  step('Test Pattern, marked watched, leaves Later too: its button says so without a reload')
  await open(pattern)
  await button('In your Later').waitFor()
  await button('Mark watched').click()
  await button('Save for later').waitFor({ timeout: 10_000 })
  await lists('Later', [night.title, pilot.title])

  step('“Keep finished titles in Later”: the episode, marked watched, stays')
  await page.goto(`${base}/settings`)
  await page.getByRole('button', { name: /^Privacy/ }).click()
  await page.getByRole('switch', { name: 'Keep finished titles in Later' }).focus()
  await page.keyboard.press('Space')
  await page.getByRole('switch', { name: 'Keep finished titles in Later', checked: true }).waitFor()
  await until('the choice is kept', async () => (await api.get('/me')).keep_finished_in_later)
  await open(pilot)
  await button('Mark watched').click()
  await button('Mark unwatched').waitFor()
  await lists('Later', [night.title, pilot.title])

  step('Rita’s lists are her own')
  const rita = await session(base, 'rita', PASSWORD)
  same((await rita.get('/playlists/builtin/later')).entries, [], 'Rita’s Later')
  same((await rita.get('/playlists')).filter((p) => p.owner_name === 'Alex').map((p) => p.name), [], 'Alex’s lists Rita sees')

  if (errors.length) fail(`page errors: ${errors.join(' | ')}`)
  step('done')
} catch (e) {
  await page?.screenshot({ path: `${out}/later-failed.png` }).catch(() => {})
  throw e
} finally {
  await browser.close()
}
