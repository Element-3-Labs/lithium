// The full-screen music player from one song to the next: Next slides the covers to the left and
// Previous to the right (20 px, with a fade), Repeat all's wrap and a song's end included; the blurred
// cover behind does the same by 100 px, never showing an edge, and the album's colours ease; the same
// cover stays still, one swiped in doesn't slide again, lyrics closed later replay nothing; skipping faster than songs and covers load keeps the
// player up and slides in no empty cover; and reduced motion changes all at once.
// Chrome only.
// Usage: BASE_URL=http://localhost:18802 OUT_DIR=… node tests/e2e/now-playing-transitions.mjs
// The server has an `alex` owner account and a Music library with an album of 3 songs or more.
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• ${text}`)
const check = (ok, what) => {
  if (!ok) throw new Error(what)
}

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, hasTouch: true })
const page = await context.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))

// Each song gets a cover and colours of its own (the fixture's album has one of each): song 4 shares song 3's.
const ART = [
  { poster: '/e2e-cover-0.svg', fill: '#c0392b', background: '#3a0d08', accent: '#ff8f80' },
  { poster: '/e2e-cover-1.svg', fill: '#2471a3', background: '#08233a', accent: '#80c8ff' },
  { poster: '/e2e-cover-2.svg', fill: '#1e8449', background: '#08301a', accent: '#80ffb0' },
]
/** How late the server answers (ms): the covers, and a song's details. */
const late = { covers: 0, details: 0 }
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
await page.route('**/e2e-cover-*.svg*', async (route) => {
  await sleep(late.covers)
  const { fill } = ART[Number(route.request().url().match(/cover-(\d)/)[1])]
  return route.fulfill({ contentType: 'image/svg+xml', headers: { 'cache-control': 'no-store' }, body: `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="640"><rect width="640" height="640" fill="${fill}"/><circle cx="200" cy="200" r="120" fill="#fff" opacity=".5"/></svg>` })
})
const artOf = new Map()
await page.route(/\/api\/v1\/items\/\d+$/, async (route) => {
  const art = artOf.get(Number(route.request().url().match(/(\d+)$/)[1]))
  if (!art || route.request().method() !== 'GET') return route.fallback()
  await sleep(late.details)
  const response = await route.fetch()
  return route.fulfill({ response, json: { ...(await response.json()), poster_url: art.poster, colors: { background: art.background, accent: art.accent, text: '#000000' } } })
})

await page.goto(`${base}/login`)
await page.getByLabel('Username').fill('alex')
await page.getByLabel('Password').fill('a long password')
await page.getByRole('button', { name: 'Sign in' }).click()
await page.waitForURL(`${base}/`)
await shown(page)

step('a queue of songs with different covers')
const songs = await page.evaluate(async () => {
  const get = (path) => fetch(`/api/v1${path}`).then((r) => r.json())
  const library = (await get('/libraries')).find((l) => l.kind === 'music')
  const { public_key: server } = await get('/health')
  return (await get(`/libraries/${library.id}/playable`)).map((item) => ({ server, item }))
})
check(songs.length >= 3, 'the library has fewer than 3 songs')
const items = [0, 1, 2, 3].map((n) => {
  const from = songs[Math.min(n, songs.length - 1)]
  const art = ART[Math.min(n, 2)]
  return { ...from, key: `e2e-${n}`, poster: art.poster, item: { ...from.item, poster_url: art.poster } }
})
items.forEach((entry, n) => artOf.set(entry.item.id, ART[Math.min(n, 2)]))
/** Starts the app again with `list` queued, in the full player, paused. */
async function open(list, extra = {}) {
  // Written once the page is gone, or it saves its own over it.
  await page.goto(`${base}/e2e-cover-0.svg`)
  await page.evaluate((state) => localStorage.setItem('lithium-queue', JSON.stringify(state)), { items: list, index: 0, repeat: 'off', ...extra })
  await page.goto(`${base}/`)
  await shown(page)
  await page.getByRole('region', { name: /^Now playing/ }).waitFor()
  await page.keyboard.press('n')
  await page.getByRole('dialog').waitFor()
  await page.waitForTimeout(700)
}
const player = page.getByRole('dialog')
const title = () => player.getByRole('heading').textContent()

/** What each frame shows from `act` until a second after it, and until the backgrounds are still (5 s at most, on a slow computer): the covers' place and opacity, the backdrops' (and how far past the window they reach), the ground's colour. */
async function watch(act) {
  // The change before is over.
  await page.waitForFunction(() => !document.querySelector('.cover-out, .cover-in, [data-backdrop="from"]'))
  await page.evaluate(() => {
    window.frames_ = []
    const player = document.querySelector('[role="dialog"]')
    window.acted_ = Infinity
    window.done_ = new Promise((done) => {
      const x = (el) => parseFloat(getComputedStyle(el).translate) || 0
      const look = () => {
        const dialog = document.querySelector('[role="dialog"]')
        const one = (selector) => {
          const el = dialog?.querySelector(selector)
          if (!el) return null
          const box = el.getBoundingClientRect()
          const img = el.matches('img') ? el : el.querySelector('img')
          return { drawn: !!img?.complete && img.naturalWidth > 0, x: x(el), way: getComputedStyle(el).getPropertyValue('--backdrop-way'), opacity: Number(getComputedStyle(el).opacity), past: Math.min(-box.left, -box.top, box.right - innerWidth, box.bottom - innerHeight) }
        }
        window.frames_.push({
          same: !!dialog && dialog === player,
          loading: !!document.querySelector('[role="region"][aria-busy="true"]'),
          leaving: one('.cover-out'),
          arriving: one('.cover-in'),
          behind: one('[data-backdrop="from"]'),
          backdrop: one('[data-backdrop=""]'),
          ground: dialog && getComputedStyle(dialog).backgroundColor,
        })
        const now = performance.now()
        const animations = document.getAnimations()
        // At half speed: a slow computer still draws a few frames of each.
        for (const a of animations) if (a.playbackRate === 1) a.playbackRate = 0.5
        const moving = animations.some((a) => /^(cover|backdrop)-/.test(a.animationName ?? ''))
        if (now < window.acted_ + 1200 || (moving && now < window.acted_ + 5000)) requestAnimationFrame(look)
        else done()
      }
      look()
    })
  })
  await act()
  await page.evaluate(() => ((window.acted_ = performance.now()), window.done_))
  return page.evaluate(() => window.frames_)
}
/** The covers went `way` (-1: to the left, 1: to the right), a little, fading; the backdrops cross-faded; the colours passed through others. */
function moved(frames, way, what) {
  const leaving = frames.flatMap((f) => f.leaving ?? [])
  const arriving = frames.flatMap((f) => f.arriving ?? [])
  const mid = (list) => list.filter((s) => s.opacity > 0.02 && s.opacity < 0.98)
  check(mid(leaving).length && mid(arriving).length, `${what}: the covers didn’t fade`)
  check(mid(leaving).every((s) => Math.sign(s.x) === way && Math.abs(s.x) <= 20), `${what}: the old cover left the wrong way (${JSON.stringify(mid(leaving))})`)
  check(mid(arriving).every((s) => Math.sign(s.x) === -way && Math.abs(s.x) <= 20), `${what}: the new cover came from the wrong side (${JSON.stringify(mid(arriving))})`)
  behindMoved(frames, way, what)
}
/** The blurred covers behind went `way` too, up to 100 px, cross-fading, and covered the window all along. */
function behindMoved(frames, way, what) {
  const half = (s) => s && s.opacity > 0.01 && s.opacity < 0.34
  check(frames.some((f) => half(f.behind) && half(f.backdrop)), `${what}: the backgrounds didn’t cross-fade`)
  const seen = (list) => list.filter((s) => s && s.opacity > 0.01)
  const leaving = seen(frames.map((f) => f.behind))
  const arriving = seen(frames.map((f) => f.backdrop))
  check(leaving.some((s) => s.x * way > 0 && s.way === `${way * 6.25}rem`) && leaving.every((s) => s.x * way >= 0 && Math.abs(s.x) <= 100), `${what}: the old background left the wrong way (${JSON.stringify(leaving)})`)
  check(arriving.some((s) => s.x * -way > 0 && s.way === `${-way * 6.25}rem`) && arriving.every((s) => s.x * -way >= 0 && Math.abs(s.x) <= 100), `${what}: the new background came from the wrong side (${JSON.stringify(arriving)})`)
  // 3 times the blur (64 px): nearer, its faded edge would show.
  check([...leaving, ...arriving].every((s) => s.past >= 191), `${what}: the background doesn’t cover the window`)
  check(new Set(frames.map((f) => f.ground)).size > 3, `${what}: the colours changed at once (${[...new Set(frames.map((f) => f.ground))]})`)
  const last = frames.at(-1)
  check(last.backdrop.opacity === 0.35 && !(last.behind?.opacity > 0), `${what}: the background didn’t settle`)
}
const press = (name) => () => player.getByRole('button', { name }).click()

step('Next: out to the left, in from the right, the background too; the colours ease')
await open(items)
check(!(await player.locator('.cover-in, .cover-out').count()), 'the covers move as the player opens')
let was = await title()
moved(await watch(press('Next track')), -1, 'Next')
check((await title()) !== was, 'Next didn’t play the next song')
await page.screenshot({ path: `${out}/now-playing-transitions.png` })

step('Previous: the opposite')
moved(await watch(press('Previous track')), 1, 'Previous')
check((await title()) === was, 'Previous didn’t play the song before')

step('skipping faster than songs and covers load: the player stays, and no empty cover slides in')
await open(items)
Object.assign(late, { covers: 300, details: 300 })
{
  const frames = await watch(async () => {
    await press('Next track')()
    await press('Next track')()
  })
  Object.assign(late, { covers: 0, details: 0 })
  check(frames.some((f) => f.loading), 'the song was not still loading: nothing tested')
  check(frames.every((f) => f.same), `the player went away or was drawn again (${frames.filter((f) => !f.same).length} of ${frames.length} frames)`)
  for (const part of ['arriving', 'backdrop']) {
    const empty = frames.filter((f) => f[part] && f[part].opacity > 0.01 && !f[part].drawn)
    check(!empty.length, `${part}: slid in without its picture (${empty.length} frames)`)
  }
  moved(frames, -1, 'Next twice')
}

step('Pause pressed while a song loads: it waits, paused')
await open(items)
await player.getByRole('button', { name: /^Play / }).click()
await page.waitForFunction(() => (document.querySelector('audio')?.currentTime ?? 0) > 0.2)
late.details = 1000
await press('Next track')()
await press('Next track')()
await page.locator('[role="region"][aria-busy="true"]').waitFor({ state: 'attached' })
await player.getByRole('button', { name: /^Pause / }).click()
await player.getByRole('button', { name: /^Play / }).waitFor({ timeout: 500 })
late.details = 0
await page.locator('[role="region"][aria-busy="true"]').waitFor({ state: 'detached' })
await page.waitForTimeout(1000)
check(await page.evaluate(() => [...document.querySelectorAll('audio')].every((a) => a.paused)), 'the song paused as it loaded plays all the same')
await open(items)

step('once over, nothing is left of the song before; closing the lyrics replays nothing')
await page.waitForFunction(() => !document.querySelector('.cover-out, .cover-in, [data-backdrop="from"]'))
await player.getByRole('button', { name: 'Lyrics' }).click()
await press('Next track')()
await page.waitForFunction((t) => document.querySelector('[role="dialog"] h2')?.textContent !== t, was)
await page.waitForFunction(() => document.querySelector('[data-backdrop=""]') && !document.querySelector('[data-backdrop="from"]'))
await player.getByRole('button', { name: 'Lyrics' }).click()
await player.locator('[data-drag="cover"]').waitFor()
check(!(await player.locator('.cover-in, .cover-out').count()), 'the covers move as the lyrics close')

step('a cover swiped in doesn’t slide again; the background still follows')
{
  const cdp = await context.newCDPSession(page)
  const box = await player.locator('[data-drag="cover"]').boundingBox()
  const y = box.y + box.height / 3
  const from = box.x + box.width * 0.8
  const touch = (type, x) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x == null ? [] : [{ x, y }] })
  const frames = await watch(async () => {
    await touch('touchStart', from)
    for (let i = 1; i <= 8; i++) await touch('touchMove', from - (box.width * 0.5 * i) / 8)
    await touch('touchEnd')
  })
  check(!frames.some((f) => f.leaving || f.arriving), 'the swiped cover slid again')
  behindMoved(frames, -1, 'a swipe')
}

step('the same cover on the next song stays still')
{
  was = await title()
  const frames = await watch(press('Next track'))
  check(!frames.some((f) => f.leaving || f.arriving || f.behind), 'the same cover moved')
}

step('Repeat all with two songs: Next wraps forward, Previous wraps back')
await open(items.slice(0, 2), { index: 1, repeat: 'all' })
moved(await watch(press('Next track')), -1, 'Next past the end')
moved(await watch(press('Previous track')), 1, 'Previous past the start')

step('on a phone the background covers the window too')
await page.setViewportSize({ width: 390, height: 844 })
moved(await watch(press('Next track')), -1, 'Next on a phone')
await page.setViewportSize({ width: 1280, height: 800 })

step('a song that ends: as Next')
{
  const frames = await watch(() => page.evaluate(() => {
    const audio = document.querySelector('audio')
    audio.currentTime = Math.max(0, audio.duration - 0.1)
    return audio.play()
  }))
  moved(frames, -1, 'the end of a song')
}

step('reduced motion: all at once')
await page.emulateMedia({ reducedMotion: 'reduce' })
await open(items)
{
  const frames = await watch(press('Next track'))
  const partly = (s, full) => s && s.opacity > 0.01 && s.opacity < full - 0.01
  check(!frames.some((f) => partly(f.leaving, 1) || partly(f.arriving, 1) || partly(f.behind, 0.35) || partly(f.backdrop, 0.35)), 'something fades under reduced motion')
  check(!frames.some((f) => f.arriving?.x || f.behind?.x || f.backdrop?.x), 'the cover or the background slides under reduced motion')
  check(new Set(frames.map((f) => f.ground)).size <= 2, 'the colours ease under reduced motion')
}

check(!errors.length, `page errors: ${errors.join('; ')}`)
await browser.close()
console.log('now-playing-transitions: ok')
