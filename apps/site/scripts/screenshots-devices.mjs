// Captures the phone and tablet layouts for the site (an album with the music bar, and the
// full-screen player) from a demo server, without retaking the others. Music only: its covers come
// from MusicBrainz.
// 1. scripts/demo-media.sh <media-dir>
// 2. target/release/lithium-server --data-dir <scratch>/data --port 18900 --ui-dir apps/web/dist
// 3. BASE_URL=http://localhost:18900 MEDIA_DIR=<media-dir> node scripts/screenshots-devices.mjs
// Writes JPEGs to src/assets/screenshots/. Review every capture: only credited works may appear.
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'

const base = process.env.BASE_URL ?? 'http://localhost:18900'
const media = process.env.MEDIA_DIR
if (!media) throw new Error('MEDIA_DIR is required')
const out = new URL('../src/assets/screenshots/', import.meta.url).pathname
mkdirSync(out, { recursive: true })
// A warm cover: the player and the app take its colours.
const ALBUM = 'The Simple Life'
const user = { username: 'demo', display_name: 'Alex', password: 'a long demo password' }

const browser = await chromium.launch({ channel: 'chrome', headless: true })
// An iPhone's screen: 390 × 844 points at 3×.
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true })
const page = await context.newPage()
const step = (t) => console.log(`• ${t}`)
const api = (path, method = 'GET', body) =>
  page.evaluate(async ([path, method, body]) => {
    const r = await fetch(path, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined })
    return { status: r.status, body: await r.json().catch(() => null) }
  }, [path, method, body])

step('set up the owner and sign in')
await page.goto(base + '/')
await api('/api/v1/setup', 'POST', user) // 409 once the demo server is set up
await page.goto(base + '/login')
if (await page.getByLabel('Username').waitFor({ timeout: 5000 }).then(() => true, () => false)) {
  await page.getByLabel('Username').fill(user.username)
  await page.getByLabel('Password').fill(user.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL((u) => !u.pathname.startsWith('/login'))
}

step('the music library')
await api('/api/v1/settings/server', 'PUT', { name: 'Home' })
let libs = (await api('/api/v1/libraries')).body ?? []
if (!libs.some((l) => l.name === 'Music')) await api('/api/v1/libraries', 'POST', { name: 'Music', kind: 'music', folders: [`${media}/Music`] })
libs = (await api('/api/v1/libraries')).body
const music = libs.find((l) => l.name === 'Music').id

step('scan, and wait for the album with its titles and cover')
await api(`/api/v1/libraries/${music}/scan`, 'POST')
let album
for (let i = 0; i < 120; i++) {
  const songs = ((await api(`/api/v1/libraries/${music}/playable`)).body ?? []).filter((s) => s.album === ALBUM)
  const detail = songs[0] && (await api(`/api/v1/items/${songs[0].album_id}`)).body
  if (songs.length === 22 && songs.every((s) => !/^\d+$/.test(s.title)) && detail?.poster_url && detail?.colors) {
    album = detail
    break
  }
  if (i % 10 === 0) console.log(`  waiting (${songs.length} songs of ${ALBUM})`)
  // MusicBrainz turns away bursts (503): ask again for the album and its artist now and then.
  if (detail && i % 15 === 14) for (const id of [detail.parent_id, detail.id]) if (id) await api(`/api/v1/items/${id}/metadata/refresh`, 'POST')
  await page.waitForTimeout(2000)
}
if (!album) throw new Error(`${ALBUM} is not ready`)

step('play the album: on a phone, the full-screen player opens')
await page.goto(`${base}/music`)
await page.locator('main').getByRole('link', { name: /^Music/ }).first().click()
await page.locator('main').getByRole('link', { name: /Josh Woodward/ }).first().click()
await page.locator('main').getByRole('link', { name: /The Simple Life/ }).first().click()
await page.getByRole('heading', { name: ALBUM }).waitFor()
const albumUrl = page.url()
await page.getByRole('button', { name: /^Play / }).first().click()
const player = page.getByRole('dialog')
await player.waitFor({ timeout: 20000 })
// A moment into the song, so the timeline shows.
await page.waitForFunction(() => (document.querySelector('audio')?.duration ?? 0) > 60)
await page.evaluate(() => (document.querySelector('audio').currentTime = 83))
await page.waitForTimeout(3000)
await page.screenshot({ path: `${out}phone-player.jpg`, type: 'jpeg', quality: 85 })

step('the album under the music bar')
await page.keyboard.press('Escape')
await player.waitFor({ state: 'detached' })
await page.evaluate(() => scrollTo(0, 0))
await page.waitForTimeout(2500)
await page.screenshot({ path: `${out}phone-album.jpg`, type: 'jpeg', quality: 85 })

step('a tablet, upright: the album with the music bar')
const tablet = await browser.newContext({ viewport: { width: 820, height: 1180 }, deviceScaleFactor: 2, hasTouch: true })
const tab = await tablet.newPage()
await tab.goto(base + '/login')
await tab.getByLabel('Username').fill(user.username)
await tab.getByLabel('Password').fill(user.password)
await tab.getByRole('button', { name: 'Sign in' }).click()
await tab.waitForURL((u) => !u.pathname.startsWith('/login'))
await tab.goto(albumUrl)
await tab.getByRole('heading', { name: ALBUM }).waitFor()
await tab.getByRole('button', { name: /^Play / }).first().click()
// Older builds open the full player on every width: close it to see the bar.
await tab.getByRole('dialog').waitFor({ timeout: 5000 }).then(() => tab.keyboard.press('Escape'), () => {})
const bar = tab.getByRole('region', { name: /^Now playing/ })
await bar.waitFor({ timeout: 20000 })
await tab.waitForFunction(() => (document.querySelector('audio')?.duration ?? 0) > 60)
await tab.evaluate(() => (document.querySelector('audio').currentTime = 83))
await tab.waitForTimeout(3000)
await tab.screenshot({ path: `${out}tablet-album.jpg`, type: 'jpeg', quality: 85 })

step('a tablet, on its side: the full-screen player')
await tab.setViewportSize({ width: 1180, height: 820 })
await bar.locator('button[aria-describedby]').click()
await tab.getByRole('dialog').waitFor()
await tab.waitForTimeout(3000)
await tab.screenshot({ path: `${out}tablet-player.jpg`, type: 'jpeg', quality: 85 })

await browser.close()
console.log('done')
