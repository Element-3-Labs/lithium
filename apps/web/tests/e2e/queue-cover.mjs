// “Queue”, chosen at the bottom left of the full-screen player's cover: the queue as a list in the
// cover's square, the playing song large. Kept after a reload; Next marks the next song and slides the
// list to it; a song pressed plays, those before it kept; the playing one pauses; the keyboard alone
// does it all; the lyrics take its place while open. A long queue opens at its playing song, a queue of
// one says nothing follows; it fits a phone and a TV. Then another app is controlled: its queue shows, a song pressed there shows
// a spinner until that app plays it.
// Usage: BASE_URL=http://localhost:18802 OUT_DIR=… node tests/e2e/queue-cover.mjs
// The server has an `alex` owner account and a Music library with 3 songs or more.
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• ${text}`)
const check = (ok, what) => {
  if (!ok) throw new Error(what)
}

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] })
const errors = []
async function signIn(options) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...options })
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/e2e-empty', (route) => route.fulfill({ contentType: 'text/html', body: '' }))
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)
  return page
}
/** Starts the app again with `items` queued, in the full player, paused at `index`. */
async function open(page, items, index = 0, repeat = 'off') {
  await page.goto(`${base}/e2e-empty`)
  await page.evaluate((state) => localStorage.setItem('lithium-queue', JSON.stringify(state)), { items, index, repeat })
  await page.goto(`${base}/`)
  await shown(page)
  await page.getByRole('region', { name: /^Now playing/ }).waitFor()
  await page.keyboard.press('n')
  await page.getByRole('dialog').waitFor()
  // In place: it slides in from the bottom.
  await page.getByRole('dialog').evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))
}
const parts = (page) => {
  const player = page.getByRole('dialog')
  const list = player.locator('[data-queue-cover]')
  return { player, list, now: list.locator('[data-now]'), pill: player.locator('[data-np="animation"]') }
}
/** Waits until the playing row is song `n` (from 0) of the list, one row above it in view, and the list is still. */
const settled = (page, n) =>
  page.waitForFunction((n) => {
    const list = document.querySelector('[data-queue-cover]')
    const row = list?.children[n]
    if (!row?.hasAttribute('data-now')) return false
    const top = row.getBoundingClientRect().top - list.getBoundingClientRect().top
    const end = list.scrollTop + list.clientHeight >= list.scrollHeight - 1
    return Math.abs(top - (row.previousElementSibling?.clientHeight ?? 0)) < 2 || (end && top > 0 && top + row.clientHeight <= list.clientHeight)
  }, n)
const pick = async (page, name) => {
  await parts(page).pill.click()
  await page.getByRole('menuitemradio', { name }).click()
}
const queueNow = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('lithium-queue')))

const page = await signIn()
const { player, list, now, pill } = parts(page)
const songs = await page.evaluate(async () => {
  const get = (path) => fetch(`/api/v1${path}`).then((r) => r.json())
  const library = (await get('/libraries')).find((l) => l.kind === 'music')
  const { public_key: server } = await get('/health')
  return (await get(`/libraries/${library.id}/playable`)).map((item) => ({ server, item }))
})
check(songs.length >= 3, 'the library has fewer than 3 songs')
/** `count` entries, the library's songs over and over, each named by its place. */
const queueOf = (count) => Array.from({ length: count }, (_, n) => ({ ...songs[n % songs.length], key: `e2e-${n}`, artist: 'Artist', album: 'Album', albumId: songs[n % songs.length].item.album_id, item: { ...songs[n % songs.length].item, title: `Song ${n + 1}` } }))
const ten = queueOf(10)

step('“Queue” at the cover’s bottom left: the list in the cover’s square, the playing song large, no option of another animation')
await open(page, ten)
const square = await player.locator('[data-cover="now"]').boundingBox()
await pick(page, 'Queue')
await settled(page, 0)
check((await list.locator('button').count()) === 10, 'the list hasn’t the queue’s 10 songs')
const box = await list.locator('..').boundingBox()
check(['x', 'y', 'width', 'height'].every((side) => Math.abs(box[side] - square[side]) < 1), `the list isn’t in the cover’s square: ${JSON.stringify([box, square])}`)
check((await now.boundingBox()).height > (await list.locator('li').nth(1).boundingBox()).height, 'the playing song isn’t larger')
check((await player.getByRole('switch', { name: 'React to the music' }).count()) === 0, '“React to the music” shows with the list')
const [listBox, pillBox] = [await list.boundingBox(), await pill.boundingBox()]
check(pillBox.y >= listBox.y + listBox.height, 'the choice covers a song')
await page.screenshot({ path: join(out, 'queue-cover.png') })

step('kept after a reload; Next marks the next song and slides the list to it')
await open(page, ten, 2)
await settled(page, 2)
await player.getByRole('button', { name: 'Next track' }).click()
await settled(page, 3)
await page.screenshot({ path: join(out, 'queue-cover-next.png') })

step('a song pressed plays, those before it kept; pressed again, it pauses')
await list.getByRole('button', { name: /^Play Song 6,/ }).click()
await settled(page, 5)
await list.getByRole('button', { name: /^Pause Song 6,/ }).waitFor()
await page.waitForFunction(() => JSON.parse(localStorage.getItem('lithium-queue')).index === 5)
check((await queueNow(page)).items.length === 10, 'songs left the queue')
await now.getByRole('button').click()
await now.getByRole('button', { name: /^Play Song 6,/ }).waitFor()
await player.getByRole('heading').first().waitFor()

step('scrolled away, the list stays there until the song changes')
await list.evaluate((el) => el.scrollTo({ top: 0, behavior: 'instant' }))
await player.getByRole('button', { name: /^Play/ }).and(player.locator('[data-np="play"]')).click()
await page.waitForTimeout(600)
check((await list.evaluate((el) => el.scrollTop)) === 0, 'the list moved while someone looked at it')

step('the keyboard alone: arrows reach the list and its songs, Enter plays')
await open(page, ten, 1)
await settled(page, 1)
await player.locator('[data-np="play"]').focus()
for (let i = 0; i < 6 && !(await page.evaluate(() => !!document.activeElement.closest('[data-queue-cover]'))); i++) await page.keyboard.press('ArrowLeft')
const at = () => page.evaluate(() => [...document.querySelector('[data-queue-cover]').children].indexOf(document.activeElement?.closest('li')))
const from = await at()
check(from >= 0, 'the arrows don’t reach the list')
await page.keyboard.press('ArrowDown')
check((await at()) === from + 1, `Down went from row ${from} to ${await at()}`)
const target = (await at()) === 1 ? (await page.keyboard.press('ArrowDown'), await at()) : await at()
await page.keyboard.press('Enter')
await settled(page, target)
check((await at()) === target, 'the song played lost the focus')
await page.screenshot({ path: join(out, 'queue-cover-focus.png') })


step('the lyrics take its place while open')
await player.getByRole('button', { name: 'Lyrics' }).click()
await player.locator('[data-lyrics]').waitFor()
check((await list.count()) === 0, 'the list shows with the lyrics')
await player.getByRole('button', { name: 'Lyrics' }).click()
await settled(page, target)

step('300 songs open at the playing one; a queue of one says nothing follows')
await open(page, queueOf(300), 249)
await settled(page, 249)
await open(page, queueOf(1))
await list.getByText('Nothing after this one.').waitFor()

step('under reduced motion the list is in place at once; on a phone, upright and sideways, all fits')
await page.emulateMedia({ reducedMotion: 'reduce' })
await open(page, ten, 2)
await settled(page, 2)
await player.getByRole('button', { name: 'Next track' }).click()
await now.getByRole('button', { name: /Song 4,/ }).waitFor()
check(await list.evaluate((el) => Math.abs(el.children[3].getBoundingClientRect().top - el.getBoundingClientRect().top - 64) < 2), 'the list slides under reduced motion')
for (const [name, viewport] of [['phone', { width: 390, height: 844 }], ['landscape', { width: 844, height: 390 }]]) {
  await page.setViewportSize(viewport)
  await page.waitForTimeout(300)
  await page.screenshot({ path: join(out, `queue-cover-${name}.png`) })
  check(await player.evaluate((el) => el.scrollWidth <= el.clientWidth), `the player is wider than the screen (${name})`)
}
await page.setViewportSize({ width: 1280, height: 800 })
await page.emulateMedia({ reducedMotion: 'no-preference' })

step('on a TV: the arrows bring the focus to a song, all of it in view')
await page.setViewportSize({ width: 1920, height: 1080 })
await page.evaluate(() => sessionStorage.setItem('lithium-tv', '1'))
await open(page, ten, 2)
await settled(page, 2)
await player.locator('[data-np="play"]').focus()
for (let i = 0; i < 6 && (await at()) < 0; i++) await page.keyboard.press('ArrowLeft')
await page.keyboard.press('ArrowDown')
check(await list.evaluate((el) => { const [box, row] = [el.getBoundingClientRect(), document.activeElement.getBoundingClientRect()]; return el.contains(document.activeElement) && row.top >= box.top - 1 && row.bottom <= box.bottom + 1 }), 'the focused song isn’t in view')
await page.screenshot({ path: join(out, 'queue-cover-tv.png') })
await page.evaluate(() => sessionStorage.removeItem('lithium-tv'))
await page.setViewportSize({ width: 1280, height: 800 })

step('another app controlled: its queue; a song pressed there shows a spinner until that app plays it')
await open(page, songs.slice(0, 3).map((song, n) => ({ ...song, key: `desk-${n}` })), 0, 'one')
// Repeated, the fixture's short song stays the playing one meanwhile.
await list.locator('button').nth(1).click()
await page.waitForFunction(() => document.querySelector('audio')?.paused === false)
const other = await signIn()
await other.evaluate(() => localStorage.setItem('lithium-cover-animation', 'queue'))
await other.reload()
await shown(other)
await other.getByRole('button', { name: /: profile, settings and servers$/ }).click()
await other.getByRole('menuitem', { name: /^Your other apps/ }).click({ timeout: 15_000 })
await other.getByRole('dialog', { name: 'Your other apps' }).getByRole('button', { name: /Playing · / }).click()
await other.getByRole('region', { name: /^Controlling / }).locator('[data-expand]').click()
const there = parts(other)
await there.list.locator('button').nth(2).waitFor({ timeout: 6000 }).catch(async (e) => { await other.screenshot({ path: join(out, 'dbg-other.png') }); await page.screenshot({ path: join(out, 'dbg-desk.png') }); console.log(await other.evaluate(() => [localStorage.getItem('lithium-cover-animation'), document.querySelector('[role=dialog]')?.innerText])); throw e })
let answer
const held = new Promise((resolve) => (answer = resolve))
await other.route(/\/api\/v1\/apps\/\d+\/command$/, async (route) => (await held, route.fallback()))
const third = there.list.locator('button').nth(2)
await third.click()
await there.list.locator('li').nth(2).locator('[aria-busy="true"] .animate-spin').waitFor()
answer()
await settled(other, 2)
await there.list.locator('li').nth(2).locator('[aria-busy="true"]').waitFor({ state: 'detached' })
await page.waitForFunction(() => JSON.parse(localStorage.getItem('lithium-queue')).index === 2)
check((await queueNow(page)).items.length === 3, 'songs left the other app’s queue')

step('a song’s menu leads to its album’s page; Escape there closes the menu only')
await open(page, ten, 1)
await settled(page, 1)
await now.getByRole('button').click({ button: 'right' })
await page.getByRole('menuitem', { name: 'Go to album' }).waitFor()
await page.keyboard.press('Escape')
await page.getByRole('menuitem', { name: 'Go to album' }).waitFor({ state: 'detached' })
check((await list.count()) === 1, 'Escape closed the player with the menu')
await now.getByRole('button').click({ button: 'right' })
await page.getByRole('menuitem', { name: 'Go to album' }).click()
await page.waitForURL(/\/title\/s-/)
await player.waitFor({ state: 'detached' })
await page.keyboard.press('n')
await list.waitFor()

step('back to “Covers”')
await pick(page, 'Covers')
await player.locator('[data-cover="now"]').waitFor()

check(!errors.length, `page errors: ${errors.join('; ')}`)
await browser.close()
console.log('✓ queue cover')
