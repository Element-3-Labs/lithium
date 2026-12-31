// “Vinyl” in the full-screen player: the cover is the round label of a record, with its hole, which fills the screen behind the
// player. Both turn while the music plays and stop when it's paused, or under reduced motion. The tonearm goes in as the
// song plays, swings to where one seeks and back for the next song, and is off the label and the words, on a computer, a phone and a
// TV; “Tonearm” takes it away, as the lyrics do while open. Music without a cover has the logo on its label. The words stay readable.
// (Where the arm is at each moment is core's vinyl.test.ts.)
// Usage: BASE_URL=http://localhost:18802 OUT_DIR=… node tests/e2e/vinyl-player.mjs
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
// The third song has no cover.
const COLORS = ['#80c8ff', '#ffffff']
const cover = (n) => `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="640"><rect width="640" height="640" fill="${n ? '#f4f1e8' : '#1d5f8f'}"/><path d="M0 640 320 80 640 640Z" fill="${n ? '#d8cfb6' : '#f2b441'}"/><circle cx="450" cy="190" r="70" fill="${n ? '#2b2b2b' : '#e8604c'}"/></svg>`

/** A quiet minute, as a WAV file: long enough for the arm to creep. */
const SONG = (() => {
  const rate = 8000
  const wav = Buffer.alloc(44 + 60 * rate, 128)
  wav.write('RIFF')
  wav.writeUInt32LE(wav.length - 8, 4)
  wav.write('WAVEfmt ', 8)
  for (const [at, value, long] of [[16, 16, 1], [20, 1], [22, 1], [24, rate, 1], [28, rate, 1], [32, 1], [34, 8], [40, wav.length - 44, 1]]) wav[long ? 'writeUInt32LE' : 'writeUInt16LE'](value, at)
  wav.write('data', 36)
  return wav
})()

/** A page signed in, three songs waiting in the queue, “Vinyl” chosen (`chosen`) or not. */
async function start(options, { chosen = true, tv = false } = {}) {
  const context = await browser.newContext(options)
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route(/\/e2e-cover-\d\.svg/, (route) => route.fulfill({ contentType: 'image/svg+xml', body: cover(Number(route.request().url().match(/(\d)\.svg/)[1])) }))
  await page.route(/\/api\/v1\/playback\/\w+\/file/, (route) => {
    const [, from, to] = route.request().headers().range?.match(/bytes=(\d+)-(\d*)/) ?? []
    const [first, last] = [Number(from ?? 0), Number(to || SONG.length - 1)]
    return route.fulfill({ status: from ? 206 : 200, headers: { 'Content-Type': 'audio/wav', 'Accept-Ranges': 'bytes', ...(from && { 'Content-Range': `bytes ${first}-${last}/${SONG.length}` }) }, body: SONG.subarray(first, last + 1) })
  })
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)
  const songs = await page.evaluate(async () => {
    const get = (path) => fetch(`/api/v1${path}`).then((r) => r.json())
    const library = (await get('/libraries')).find((l) => l.kind === 'music')
    const { public_key: server } = await get('/health')
    return (await get(`/libraries/${library.id}/playable`)).map((item) => ({ server, item }))
  })
  check(songs.length >= 3, 'the library has fewer than 3 songs')
  const looks = (n) => ({ poster_url: n < 2 ? `/e2e-cover-${n}.svg` : null, colors: n < 2 ? { background: '#08131a', accent: COLORS[n], text: '#000000' } : null })
  const items = [0, 1, 2].map((n) => ({ ...songs[n], key: `e2e-${n}`, poster: looks(n).poster_url, item: { ...songs[n].item, ...looks(n), duration_ms: 60_000 } }))
  await page.route(/\/api\/v1\/items\/\d+$/, async (route) => {
    const n = items.findIndex((entry) => entry.item.id === Number(route.request().url().match(/(\d+)$/)[1]))
    if (n < 0 || route.request().method() !== 'GET') return route.fallback()
    const response = await route.fetch()
    return route.fulfill({ response, json: { ...(await response.json()), ...looks(n) } })
  })
  // The app isn't running there: it would keep its own queue.
  await page.goto(`${base}/e2e-cover-0.svg`)
  await page.evaluate(([state, chosen, tv]) => {
    localStorage.setItem('lithium-queue', JSON.stringify(state))
    if (chosen) localStorage.setItem('lithium-cover-animation', 'vinyl')
    if (tv) sessionStorage.setItem('lithium-tv', '1')
  }, [{ items, index: 0, repeat: 'off' }, chosen, tv])
  const player = page.getByRole('dialog')
  const arm = player.locator('[data-arm]')
  const open = async () => {
    await page.goto(`${base}/`)
    await shown(page)
    await page.getByRole('region', { name: /^Now playing/ }).waitFor()
    await page.keyboard.press('n')
    await player.waitFor()
    // It has slid in.
    await page.waitForFunction(() => Math.abs(document.querySelector('[role="dialog"]').getBoundingClientRect().top) < 0.5)
  }
  const press = (name) => player.getByRole('button', { name }).first().click()
  /** How far round the label is (degrees), and whether anything of the record moves by itself. */
  const label = () => player.locator('[data-cover="now"] [data-label]').evaluate((el) => {
    const { a, b } = new DOMMatrix(getComputedStyle(el).transform)
    const turn = el.getAnimations()[0]
    return { angle: (Math.atan2(b, a) * 180) / Math.PI, place: turn.currentTime, speed: turn.playbackRate, whole: turn.effect.getTiming().duration, now: document.timeline.currentTime, runs: el.closest('[role="dialog"]').getAnimations({ subtree: true }).some((one) => one.playState === 'running' && one.effect.getTiming().iterations === Infinity) }
  })
  const rests = () => page.waitForFunction(() => !document.querySelector('[role="dialog"]').getAnimations({ subtree: true }).some((one) => one.playState === 'running'))
  const angle = async () => Number(await arm.getAttribute('data-angle'))
  /** Until the arm is down, `from` to `to` degrees. */
  const armAt = (from, to) => page.waitForFunction(([from, to]) => { const { arm, angle } = document.querySelector('[data-arm]').dataset; return arm === 'down' && Number(angle) >= from && Number(angle) <= to }, [from, to])
  return { context, page, player, arm, open, press, label, rests, angle, armAt }
}

async function desktop() {
  const app = await start({ viewport: { width: 1280, height: 800 } }, { chosen: false })
  const { page, player, arm } = app
  step('chosen with the keyboard alone: a round label with its hole on a record, the names and controls where they were')
  await app.open()
  const places = () => player.evaluate((el) => [...el.querySelectorAll('[data-np], h2, input[type="range"]')].filter((each) => !['animation', 'membrane', 'tonearm'].includes(each.dataset.np)).map((each) => { const { x, y, width, height } = each.getBoundingClientRect(); return [x, y, width, height].map(Math.round) }))
  const before = await places()
  await player.locator('[data-np="animation"]').focus()
  await page.keyboard.press('Enter')
  await page.getByRole('menuitemradio', { name: 'Vinyl' }).focus()
  await page.keyboard.press('Enter')
  await player.locator('[data-vinyl]').waitFor()
  await page.waitForFunction(() => document.activeElement?.getAttribute('data-np') === 'animation')
  check(JSON.stringify(await places()) === JSON.stringify(before), 'something moved')
  check((await player.locator('[data-backdrop]').count()) === 0, 'the blurred cover still shows')
  const round = await player.locator('[data-cover="now"] .vinyl-label').evaluate((el) => {
    const { width, height } = el.getBoundingClientRect()
    const hole = getComputedStyle(el, '::after')
    return { width, height, radius: parseFloat(getComputedStyle(el).borderRadius), hole: parseFloat(hole.width) / width, off: parseFloat(hole.top) - parseFloat(hole.left) }
  })
  check(Math.abs(round.width - round.height) < 1 && round.radius >= round.width / 2, `the label isn't round: ${JSON.stringify(round)}`)
  check(round.hole > 0.02 && round.hole < 0.05 && Math.abs(round.off) < 1, `no small hole in its middle: ${JSON.stringify(round)}`)

  step('paused, nothing runs; playing, it turns, and the arm creeps in; paused again, it stops')
  check(!(await app.label()).runs, 'it turns while paused')
  await app.press(/^Play/)
  await page.waitForFunction(() => document.querySelector('audio')?.currentTime > 1.5)
  await page.waitForFunction(() => document.querySelector('[data-cover="now"] [data-label]').getAnimations()[0].playbackRate === 1)
  const [one, first] = [await app.label(), await app.angle()]
  await page.waitForTimeout(1000)
  const [two, then] = [await app.label(), await app.angle()]
  // By the page's own clock: it may be late.
  const pace = (two.place - one.place) / (two.now - one.now)
  check(one.runs && one.whole === 6000 && Math.abs(pace - 1) < 0.05 && one.angle !== two.angle, `it doesn't turn once every 6 s: ${JSON.stringify([one, two])}`)
  check(then > first, `the arm went from ${first}° to ${then}°`)

  step('seeking near the end: the arm lifts, and comes down close to the label; the next song: it goes back')
  const outer = await app.angle()
  await player.getByRole('slider', { name: /seek|position/i }).first().evaluate((el) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, String(Number(el.max) * 0.85))
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await page.waitForFunction(() => document.querySelector('[data-arm]').dataset.arm === 'lifted')
  await app.armAt(outer + 6, 90)
  await page.screenshot({ path: join(out, 'vinyl.png') })
  await app.press('Next track')
  await app.armAt(-90, outer + 1)
  await page.screenshot({ path: join(out, 'vinyl-light-cover.png') })
  await app.press(/^Pause/)
  await app.rests()

  step('“Tonearm” off, with the keyboard: it goes, and is still off after a reload')
  const gone = (opacity) => page.waitForFunction((want) => getComputedStyle(document.querySelector('[data-arm]')).opacity === want, opacity)
  const toggle = player.getByRole('switch', { name: 'Tonearm' })
  check((await player.getByRole('switch').count()) === 1, 'it has other options')
  await toggle.focus()
  await page.keyboard.press('Space')
  await gone('0')
  await app.open()
  await arm.waitFor({ state: 'attached' })
  await gone('0')
  await toggle.focus()
  await page.keyboard.press('Space')
  await gone('1')

  step('the lyrics take the label’s place: the arm goes meanwhile')
  await app.press('Lyrics')
  await player.locator('[data-lyrics]').waitFor()
  await gone('0')
  await app.press('Lyrics')
  await gone('1')

  step('no cover: the logo on the label')
  await app.press('Next track')
  await player.locator('[data-cover="now"] [data-label] img').waitFor()
  await app.press(/^Pause/)
  await app.rests()
  check((await player.locator('[data-no-cover]').count()) === 0, 'the caged logo shows')
  await page.screenshot({ path: join(out, 'vinyl-no-cover.png') })
  await app.context.close()
}

/** On each screen, the arm is clear of the words and of the page's edges, and white words are readable. */
async function screen(name, options, tv) {
  step(`${name}: the arm is on the screen, off the words, which are readable`)
  const app = await start(options, { tv })
  const { page, player } = app
  await app.open()
  await app.press(/^Play/)
  await page.waitForTimeout(2500)
  await page.screenshot({ path: join(out, `vinyl-${name}.png`) })
  const at = await player.evaluate((el) => {
    const box = ({ x, y, width, height }) => ({ x, y, width, height })
    return { head: box(el.querySelector('.vinyl-arm-body path:last-of-type').getBoundingClientRect()), label: box(el.querySelector('.vinyl-label').getBoundingClientRect()), words: box(el.querySelector('h2').parentElement.parentElement.parentElement.getBoundingClientRect()) }
  })
  const { head, label, words } = at
  check(head.y >= 0 && head.x + head.width <= options.viewport.width, `the head is off the screen: ${JSON.stringify(at)}`)
  check(head.x > label.x + label.width / 2 && head.y + head.height < label.y + label.height / 2, `the head isn't at the label's top right: ${JSON.stringify(at)}`)
  const title = await player.locator('h2').boundingBox()
  check(head.y + head.height < title.y || head.x + head.width < title.x, `the head is on the title: ${JSON.stringify([head, title])}`)
  // The record alone, where the words are: squares of 6 px, about a letter's stroke.
  await page.addStyleTag({ content: '[data-vinyl] ~ *, [data-vinyl] ~ * * { visibility: hidden !important; transition: none !important }' })
  const clip = { x: words.x, y: Math.max(0, words.y), width: words.width, height: Math.min(words.height, options.viewport.height - words.y) }
  let worst = 21
  for (let i = 0; i < 6; i++) {
    const shot = await page.screenshot({ clip })
    worst = Math.min(worst, await page.evaluate(async ([data, width, height]) => {
      const pen = new OffscreenCanvas(Math.ceil(width / 6), Math.ceil(height / 6)).getContext('2d')
      pen.imageSmoothingQuality = 'high'
      pen.drawImage(await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob()), 0, 0, pen.canvas.width, pen.canvas.height)
      const { data: points } = pen.getImageData(0, 0, pen.canvas.width, pen.canvas.height)
      const line = (value) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4)
      let least = 21
      for (let at = 0; at < points.length; at += 4) least = Math.min(least, 1.05 / (0.2126 * line(points[at]) + 0.7152 * line(points[at + 1]) + 0.0722 * line(points[at + 2]) + 0.05))
      return least
    }, [shot.toString('base64'), clip.width, clip.height]))
    await page.waitForTimeout(500)
  }
  console.log(`  ${name}: white reads at ${worst.toFixed(1)}:1 or more`)
  check(worst >= 7, `the record is too bright behind the words: ${worst.toFixed(1)}:1`)
  await app.context.close()
}

async function still() {
  step('reduced motion: nothing turns while the song plays, and the arm goes straight to its place')
  const app = await start({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' })
  await app.open()
  await app.press(/^Play/)
  await app.page.waitForFunction(() => document.querySelector('audio')?.currentTime > 1.5)
  const { angle, runs } = await app.label()
  check(!runs && Math.abs(angle) < 0.01, `it turns: ${angle}°`)
  check((await app.arm.locator('.vinyl-arm-turn').evaluate((el) => getComputedStyle(el).transitionProperty)) === 'none', 'the arm swings')
  await app.context.close()
}

try {
  await Promise.all([
    desktop(),
    still(),
    screen('computer', { viewport: { width: 1920, height: 1000 } }),
    screen('phone', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }),
    screen('phone-sideways', { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true }),
    screen('tv', { viewport: { width: 1920, height: 1080 } }, true),
  ])
  check(!errors.length, `errors on the page: ${errors.join(' | ')}`)
  console.log('✔ the vinyl')
} finally {
  await browser.close()
}
