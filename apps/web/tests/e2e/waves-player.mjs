// “Waves” in the full-screen player: a sea of dots which follows the music replaces the blurred cover behind it, and
// nothing else changes. Its colours are the album's and their complementary ones, and turn into the next song's. Paused, it comes
// to rest and nothing is drawn; under reduced motion it's a still picture. The words stay readable over it. Without 3D the blurred cover shows.
// “Hide the player”, at the screen's bottom right, leaves the sea alone.
// (How it follows the drums is core's waves.test.ts.)
// Usage: BASE_URL=http://localhost:18802 OUT_DIR=… node tests/e2e/waves-player.mjs
// The server has an `alex` owner account and a Music library with 2 songs or more.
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
const COLORS = ['#80c8ff', '#ff8a5c']

/** Twelve seconds of a bass drum and a snare over a quiet chord (the library's songs are single tones), as a WAV file. */
const SONG = (() => {
  const rate = 22050
  const wav = Buffer.alloc(44 + 12 * rate * 2)
  wav.write('RIFF')
  wav.writeUInt32LE(wav.length - 8, 4)
  wav.write('WAVEfmt ', 8)
  for (const [at, value, long] of [[16, 16, 1], [20, 1], [22, 1], [24, rate, 1], [28, rate * 2, 1], [32, 2], [34, 16], [40, wav.length - 44, 1]]) wav[long ? 'writeUInt32LE' : 'writeUInt16LE'](value, at)
  wav.write('data', 36)
  let seed = 1
  for (let i = 0; i < 12 * rate; i++) {
    const t = i / rate
    seed = (seed * 16807) % 2147483647
    const noise = (seed / 2147483647) * 2 - 1
    const kick = 0.6 * Math.sin(2 * Math.PI * 55 * (t % 0.5)) * Math.exp(-12 * (t % 0.5))
    const snare = 0.3 * noise * Math.exp(-18 * ((t + 0.25) % 1))
    const chord = [220, 277, 330].reduce((sum, note) => sum + Math.sin(2 * Math.PI * note * t), 0) * 0.04
    wav.writeInt16LE(Math.round(Math.max(-1, Math.min(1, kick + snare + chord)) * 30000), 44 + i * 2)
  }
  return wav
})()

/** A page signed in, two songs with covers of their own waiting in the queue. */
async function start(options, before) {
  const context = await browser.newContext(options)
  await context.addInitScript(() => {
    // Where the tests run, there may be no graphics card: what draws there passes for one.
    const real = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (kind, options) {
      return real.call(this, kind, options && { ...options, failIfMajorPerformanceCaveat: false })
    }
    // Grows with every picture of the sea: its sky and its shade are the only triangles.
    window.drawn = 0
    const draw = WebGL2RenderingContext.prototype.drawArrays
    WebGL2RenderingContext.prototype.drawArrays = function (mode, ...rest) {
      if (mode === this.TRIANGLES) window.drawn++
      return draw.call(this, mode, ...rest)
    }
  })
  if (before) await context.addInitScript(before)
  const page = await context.newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route(/\/e2e-cover-\d\.svg/, (route) => route.fulfill({ contentType: 'image/svg+xml', body: `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="640"><rect width="640" height="640" fill="${route.request().url().includes('-0') ? '#2471a3' : '#1e8449'}"/></svg>` }))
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
  check(songs.length >= 2, 'the library has fewer than 2 songs')
  const items = COLORS.map((_, n) => ({ ...songs[n], key: `e2e-${n}`, poster: `/e2e-cover-${n}.svg`, item: { ...songs[n].item, poster_url: `/e2e-cover-${n}.svg`, colors: { background: '#08131a', accent: COLORS[n], text: '#000000' } } }))
  await page.route(/\/api\/v1\/items\/\d+$/, async (route) => {
    const n = items.findIndex((entry) => entry.item.id === Number(route.request().url().match(/(\d+)$/)[1]))
    if (n < 0 || route.request().method() !== 'GET') return route.fallback()
    const response = await route.fetch()
    return route.fulfill({ response, json: { ...(await response.json()), poster_url: items[n].poster, colors: { background: '#08131a', accent: COLORS[n], text: '#000000' } } })
  })
  // The app isn't running there: it would keep its own queue.
  await page.goto(`${base}/e2e-cover-0.svg`)
  await page.evaluate((state) => localStorage.setItem('lithium-queue', JSON.stringify(state)), { items, index: 0, repeat: 'one' })
  const player = page.getByRole('dialog')
  const sea = player.locator('[data-waves]')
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
  /** Nothing is drawn any more, for half a second. */
  const rests = () =>
    page.waitForFunction(() => {
      const [count, since] = window.seen ?? []
      if (count !== window.drawn) window.seen = [window.drawn, performance.now()]
      else return performance.now() - since > 500
    }, null, { timeout: 25_000 })
  /** The sea alone, as it shows in `box` (px): its points' colours, averaged over squares of 6 px (about a letter's stroke). */
  const look = async (box) => {
    const hidden = await page.addStyleTag({ content: '[data-waves] ~ *, [data-waves] ~ * * { visibility: hidden !important; transition: none !important }' })
    const shot = await page.screenshot({ clip: box })
    await hidden.evaluate((el) => el.remove())
    return page.evaluate(async ([data, width, height]) => {
      const picture = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob())
      const pen = new OffscreenCanvas(Math.ceil(width / 6), Math.ceil(height / 6)).getContext('2d')
      pen.imageSmoothingQuality = 'high'
      pen.drawImage(picture, 0, 0, pen.canvas.width, pen.canvas.height)
      const { data: points } = pen.getImageData(0, 0, pen.canvas.width, pen.canvas.height)
      return Array.from({ length: points.length / 4 }, (_, i) => [...points.slice(i * 4, i * 4 + 3)])
    }, [shot.toString('base64'), box.width, box.height])
  }
  return { context, page, player, sea, open, press, rests, look }
}
/** The sum of the points' colours: what the picture is like as a whole. */
const sum = (points) => points.reduce((all, point) => all.map((value, i) => value + point[i]), [0, 0, 0])
/** White's contrast with a point. */
const contrast = (point) => {
  const [r, g, b] = point.map((value) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4))
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05)
}
const chosen = () => localStorage.setItem('lithium-cover-animation', 'waves')

async function desktop() {
  const app = await start({ viewport: { width: 1280, height: 800 } })
  const { page, player, sea } = app
  step('chosen with the keyboard alone: the sea replaces the blurred cover, nothing else changes, and focus stays on the choice')
  await app.open()
  check((await sea.count()) === 0, 'the sea shows before it was chosen')
  const places = () => player.evaluate((el) => [...el.querySelectorAll('[data-cover], [data-np]:not([data-np="hide"]), h2, input[type="range"]')].map((each) => { const { x, y, width, height } = each.getBoundingClientRect(); return each.dataset.np === 'animation' ? 0 : [x, y, width, height].map(Math.round) }))
  check((await player.locator('[data-np="hide"]').count()) === 0, 'the covers can be hidden')
  const before = await places()
  await player.locator('[data-np="animation"]').focus()
  await page.keyboard.press('Enter')
  await page.getByRole('menuitemradio', { name: 'Waves' }).focus()
  await page.keyboard.press('Enter')
  await sea.locator('canvas').waitFor()
  await page.waitForFunction(() => document.activeElement?.getAttribute('data-np') === 'animation')
  check((await player.locator('[data-backdrop=""]').count()) === 0, 'the blurred cover still shows')
  check(JSON.stringify(await places()) === JSON.stringify(before), `something moved: ${JSON.stringify([before, await places()])}`)

  step('paused: nothing is drawn; playing, it moves; paused again, it comes to rest')
  await app.rests()
  await app.press(/^Play/)
  await page.waitForFunction((was) => window.drawn > was + 20, await page.evaluate(() => window.drawn))
  await page.waitForTimeout(3000)
  await page.screenshot({ path: join(out, 'waves.png') })
  await app.press(/^Pause/)
  await app.rests()

  step('its colours: the album’s in front, its complementary one over the horizon; the next song’s, even paused')
  const front = { x: 0, y: 700, width: 1280, height: 100 }
  const sky = { x: 0, y: 300, width: 100, height: 60 }
  const [r, , b] = sum(await app.look(front))
  check(b > 1.5 * r, `not blue in front: ${[r, b]}`)
  const above = sum(await app.look(sky))
  check(above[0] > above[2], `not orange over the horizon: ${above}`)
  await app.press('Next track')
  await app.press(/^Pause/)
  await app.rests()
  const next = sum(await app.look(front))
  check(next[0] > 1.5 * next[2], `the next song's isn't orange in front: ${next}`)

  step('a reload: the choice is kept')
  await app.open()
  await sea.locator('canvas').waitFor()

  step('“Hide the player”, with the arrows alone: only the sea and the button are left, and no shade where the words were')
  await app.rests()
  const words = { x: 660, y: 300, width: 400, height: 200 }
  const bright = async () => sum(await app.look(words)).reduce((all, value) => all + value)
  const shaded = await bright()
  const hide = player.locator('[data-np="hide"]')
  // Looking at the sea hides the rest for a moment, and what had the focus loses it.
  await player.locator('[data-np="play"]').focus()
  const onHide = () => hide.evaluate((el) => el === document.activeElement)
  for (let i = 0; i < 6 && !(await onHide()); i++) await page.keyboard.press('ArrowDown')
  for (let i = 0; i < 12 && !(await onHide()); i++) await page.keyboard.press('ArrowRight')
  check(await onHide(), 'the arrows don’t reach the button')
  const at = await hide.boundingBox()
  check(at.x + at.width > 1280 - 40 && at.y + at.height > 800 - 40, `it isn't at the bottom right: ${JSON.stringify(at)}`)
  await page.keyboard.press('Enter')
  const left = () => player.evaluate((el) => [...el.querySelectorAll('[data-cover], [data-np], h2, input')].filter((each) => { const away = each.closest('[inert]'); return !away || getComputedStyle(away).opacity !== '0' }).map((each) => each.dataset.np ?? each.tagName))
  await page.waitForFunction(() => { const away = document.querySelector('[role="dialog"] [inert]'); return away && getComputedStyle(away).opacity === '0' })
  check(JSON.stringify(await left()) === '["hide"]', `these are left: ${await left()}`)
  check((await onHide()) && (await hide.getAttribute('aria-label')) === 'Show the player', 'the button lost the focus, or says the same')
  await app.rests()
  const clear = await bright()
  check(clear > 1.2 * shaded, `still dark where the words were: ${[shaded, clear]}`)
  await page.screenshot({ path: join(out, 'waves-alone.png') })

  step('the button goes too after a while without the mouse, and comes back as it moves')
  const seen = (opacity) => page.waitForFunction((want) => getComputedStyle(document.querySelector('[data-np="hide"]').parentElement).opacity === want, opacity, { timeout: 8000 })
  await seen('0')
  await page.mouse.move(300, 300)
  await page.mouse.move(340, 320)
  await seen('1')

  step('it comes back with the same button, and whenever the player is opened again')
  await hide.focus()
  const back = () => page.waitForFunction(() => { const cover = document.querySelector('[role="dialog"] [data-cover="now"]'); return cover && !cover.closest('[inert]') })
  await page.keyboard.press('Enter')
  await back()
  await page.keyboard.press('Enter')
  await player.locator('[inert] [data-np="play"]').waitFor({ state: 'attached' })
  await page.keyboard.press('Escape')
  await player.waitFor({ state: 'detached' })
  await page.keyboard.press('n')
  await player.waitFor()
  await back()
  await app.context.close()
}

/** White words stay readable over it, on a computer, a phone and a TV. */
async function words() {
  for (const [name, options, before] of [
    ['computer', { viewport: { width: 1440, height: 810 } }, chosen],
    ['phone', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }, chosen],
    ['tv', { viewport: { width: 1920, height: 1080 } }, () => (sessionStorage.setItem('lithium-tv', '1'), localStorage.setItem('lithium-cover-animation', 'waves'))],
  ]) {
    step(`${name}: the names and controls are readable over it`)
    const app = await start(options, before)
    await app.open()
    await app.sea.locator('canvas').waitFor()
    await app.press(/^Play/)
    await app.page.waitForTimeout(2500)
    const box = await app.player.getByRole('heading').first().evaluate((el) => {
      const { x, y, width, height } = el.parentElement.parentElement.parentElement.getBoundingClientRect()
      return { x, y, width, height: Math.min(height, innerHeight - y) }
    })
    const points = []
    for (let i = 0; i < 8; i++) {
      points.push(...(await app.look(box)))
      await app.page.waitForTimeout(170)
    }
    await app.page.screenshot({ path: join(out, `waves-${name}.png`) })
    const dim = points.filter((point) => contrast(point) < 4.5).length / points.length
    console.log(`  ${(100 * dim).toFixed(2)}% under 4.5:1`)
    if (name === 'phone') {
      const seen = (opacity) => app.page.waitForFunction((want) => getComputedStyle(document.querySelector('[data-np="hide"]').parentElement).opacity === want, opacity, { timeout: 8000 })
      await seen('0')
      const { x, y, width, height } = await app.player.locator('[data-np="hide"]').boundingBox()
      const label = () => app.player.locator('[data-np="hide"]').getAttribute('aria-label')
      await app.page.touchscreen.tap(x + width / 2, y + height / 2)
      await seen('1')
      check((await label()) === 'Hide the player', 'a tap on the button before it showed pressed it')
      await app.page.touchscreen.tap(x + width / 2, y + height / 2)
      check((await label()) === 'Show the player', 'a tap on it doesn’t hide the player')
    }
    check(dim < 0.005, `${(100 * dim).toFixed(2)}% of what's behind the words is too bright`)
    await app.context.close()
  }
}

async function still() {
  step('reduced motion: a still picture, while the song plays')
  const app = await start({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' }, chosen)
  await app.open()
  await app.sea.locator('canvas').waitFor()
  await app.press(/^Play/)
  await app.page.waitForFunction(() => document.querySelector('audio')?.currentTime > 1)
  await app.rests()
  check(sum(await app.look({ x: 0, y: 500, width: 1280, height: 300 })).some((value) => value > 0), 'nothing shows')
  await app.context.close()
}

async function without() {
  step('no 3D: the blurred cover shows, and the choice isn’t listed')
  const app = await start({ viewport: { width: 1280, height: 800 } }, () => {
    localStorage.setItem('lithium-cover-animation', 'waves')
    const real = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (kind, options) {
      return kind === 'webgl2' ? null : real.call(this, kind, options)
    }
  })
  await app.open()
  await app.player.locator('[data-backdrop=""]').waitFor()
  check((await app.sea.count()) === 0, 'the sea is there')
  await app.player.getByRole('button', { name: 'Animation: Covers' }).focus()
  await app.page.keyboard.press('Enter')
  await app.page.getByRole('menuitemradio', { name: 'Audio spectrum' }).waitFor()
  check((await app.page.getByRole('menuitemradio', { name: 'Waves' }).count()) === 0, 'Waves is listed')
  await app.context.close()
}

try {
  await Promise.all([desktop(), words(), still(), without()])
  check(!errors.length, `errors on the page: ${errors.join(' | ')}`)
  console.log('✔ the waves')
} finally {
  await browser.close()
}
