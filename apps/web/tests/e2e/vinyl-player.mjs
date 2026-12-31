// “Vinyl” in the full-screen player: the cover is the round label of a record, with its hole, which fills the screen behind the
// player. Both turn while the music plays, and stop when it's paused, or under reduced motion. It has no option. The
// song's sound slows down and gathers speed with them. The lyrics take the label's place. Music without a cover has the logo on its label. The words stay readable, on a computer, a phone and a TV.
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

/** A minute of an A (440 Hz), as a WAV file. */
const SONG = (() => {
  const rate = 8000
  const wav = Buffer.from(Array.from({ length: 44 + 60 * rate }, (_, i) => 128 + Math.round(60 * Math.sin((2 * Math.PI * 440 * i) / rate))))
  wav.write('RIFF')
  wav.writeUInt32LE(wav.length - 8, 4)
  wav.write('WAVEfmt ', 8)
  for (const [at, value, long] of [[16, 16, 1], [20, 1], [22, 1], [24, rate, 1], [28, rate, 1], [32, 1], [34, 8], [40, wav.length - 44, 1]]) wav[long ? 'writeUInt32LE' : 'writeUInt16LE'](value, at)
  wav.write('data', 36)
  return wav
})()

/** A page signed in, three songs waiting in the queue, “Vinyl” chosen (`chosen`) or not. */
async function start(options, { chosen = true, tv = false, before } = {}) {
  const context = await browser.newContext(options)
  if (before) await context.addInitScript(before)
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
  return { context, page, player, open, press, label, rests }
}

async function desktop() {
  const app = await start({ viewport: { width: 1280, height: 800 } }, { chosen: false })
  const { page, player } = app
  step('chosen with the keyboard alone: a round label with its hole on a record, the names and controls where they were')
  await app.open()
  const places = () => player.evaluate((el) => [...el.querySelectorAll('[data-np], h2, input[type="range"]')].filter((each) => !['animation', 'membrane'].includes(each.dataset.np)).map((each) => { const { x, y, width, height } = each.getBoundingClientRect(); return [x, y, width, height].map(Math.round) }))
  const before = await places()
  await player.locator('[data-np="animation"]').focus()
  await page.keyboard.press('Enter')
  await page.getByRole('menuitemradio', { name: 'Vinyl' }).focus()
  await page.keyboard.press('Enter')
  await player.locator('[data-vinyl]').waitFor()
  await page.waitForFunction(() => document.activeElement?.getAttribute('data-np') === 'animation')
  check(JSON.stringify(await places()) === JSON.stringify(before), 'something moved')
  await player.locator('.vinyl-label').first().screenshot({ path: join(out, 'vinyl-label.png') })
  check((await player.getByRole('switch').count()) === 0, 'it has an option')
  check((await player.locator('[data-backdrop]').count()) === 0, 'the blurred cover still shows')
  const round = await player.locator('[data-cover="now"] .vinyl-label').evaluate((el) => {
    const { width, height } = el.getBoundingClientRect()
    const hole = getComputedStyle(el, '::after')
    return { width, height, radius: parseFloat(getComputedStyle(el).borderRadius), hole: parseFloat(hole.width) / width, off: parseFloat(hole.top) - parseFloat(hole.left) }
  })
  check(Math.abs(round.width - round.height) < 1 && round.radius >= round.width / 2, `the label isn't round: ${JSON.stringify(round)}`)
  check(round.hole > 0.02 && round.hole < 0.06 && Math.abs(round.off) < 1, `no small hole in its middle: ${JSON.stringify(round)}`)

  step('paused, nothing runs; playing, the label and the wear of the grooves turn; paused again, it stops')
  check(!(await app.label()).runs, 'it turns while paused')
  await app.press(/^Play/)
  await page.waitForFunction(() => document.querySelector('audio')?.currentTime > 1.5)
  await page.waitForFunction(() => document.querySelector('[data-cover="now"] [data-label]').getAnimations()[0].playbackRate === 1)
  const one = await app.label()
  await page.waitForTimeout(1000)
  const two = await app.label()
  // By the page's own clock: it may be late.
  const pace = (two.place - one.place) / (two.now - one.now)
  check(one.runs && one.whole === 6000 && Math.abs(pace - 1) < 0.05 && one.angle !== two.angle, `it doesn't turn once every 6 s: ${JSON.stringify([one, two])}`)
  const turning = await player.evaluate((el) => el.getAnimations({ subtree: true }).filter((one) => one.playState === 'running' && one.effect.getTiming().duration === 6000).length)
  check(turning === 2, `${turning} things turn, not the label and the wear`)
  await page.screenshot({ path: join(out, 'vinyl.png') })

  step('the next song: its cover on the label; paused, all stops; the choice is kept after a reload')
  await app.press('Next track')
  await player.locator('[data-cover="now"] [data-label] img').waitFor()
  await app.press(/^Pause/)
  await app.rests()
  await page.screenshot({ path: join(out, 'vinyl-light-cover.png') })
  await app.open()
  await player.locator('[data-vinyl]').waitFor()

  step('the lyrics take the label’s place, and give it back')
  await app.press('Lyrics')
  await player.locator('[data-lyrics]').waitFor()
  check((await player.locator('[data-label]').count()) === 0, 'the label still shows')
  await app.press('Lyrics')
  await player.locator('[data-cover="now"] [data-label]').waitFor()

  step('no cover: the logo on the label')
  await app.press('Next track')
  await player.locator('[data-cover="now"] [data-label] img').waitFor()
  await app.press(/^Pause/)
  await app.rests()
  check((await player.locator('[data-no-cover]').count()) === 0, 'the caged logo shows')
  await page.screenshot({ path: join(out, 'vinyl-no-cover.png') })
  await app.context.close()
}

/** On each screen, the label is whole, and white words are readable over the record. */
async function screen(name, options, tv) {
  step(`${name}: the label is whole, and the words are readable`)
  const app = await start(options, { tv })
  const { page, player } = app
  await app.open()
  await app.press(/^Play/)
  await page.waitForTimeout(2500)
  await page.screenshot({ path: join(out, `vinyl-${name}.png`) })
  const { label, words } = await player.evaluate((el) => {
    const box = ({ x, y, width, height }) => ({ x, y, width, height })
    return { label: box(el.querySelector('.vinyl-label').getBoundingClientRect()), words: box(el.querySelector('h2').parentElement.parentElement.parentElement.getBoundingClientRect()) }
  })
  check(label.x >= 0 && label.y >= 0 && label.x + label.width <= options.viewport.width && label.y + label.height <= options.viewport.height, `the label is cut: ${JSON.stringify(label)}`)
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

/** What comes out of the speakers: its pitch (Hz; 0: silence). */
const record = () => {
  const connect = AudioNode.prototype.connect
  AudioNode.prototype.connect = function (to, ...rest) {
    if (to instanceof AudioDestinationNode && !window.speakers) {
      window.speakers = this.context.createAnalyser()
      window.speakers.fftSize = 2048
      connect.call(window.speakers, to)
    }
    return connect.call(this, to instanceof AudioDestinationNode ? window.speakers : to, ...rest)
  }
  window.pitch = () => {
    const heard = new Float32Array(2048)
    window.speakers?.getFloatTimeDomainData(heard)
    if (Math.max(...heard) < 0.01) return 0
    const ups = [...heard.keys()].filter((i) => i && heard[i - 1] < 0 && heard[i] >= 0)
    return ups.length < 2 ? 1 : ((ups.length - 1) * window.speakers.context.sampleRate) / (ups.at(-1) - ups[0])
  }
  window.listen = async (ms) => {
    const heard = []
    for (const from = performance.now(); performance.now() - from < ms; await new Promise((next) => setTimeout(next, 25))) heard.push(Math.round(window.pitch()))
    return heard
  }
}
async function sound() {
  step('paused, the song slows down to nothing with the record; played again, it gathers speed; the button answers at once')
  const app = await start({ viewport: { width: 1280, height: 800 } }, { before: record })
  const { page, player } = app
  await app.open()
  await app.press(/^Play/)
  await page.waitForFunction(() => document.querySelector('audio')?.currentTime > 1.5 && Math.abs(window.pitch() - 440) < 5)
  /** Presses the button, and listens; how long the button took to answer (ms). */
  const toggle = (answer, ms) => player.evaluate(async (el, [answer, ms]) => {
    const from = performance.now()
    el.querySelector('[data-np="play"]').click()
    const answered = (async () => {
      while (!el.querySelector('[data-np="play"]').getAttribute('aria-label').startsWith(answer)) await new Promise(requestAnimationFrame)
      return performance.now() - from
    })()
    const heard = await window.listen(ms)
    return { heard, answered: await answered, paused: document.querySelector('audio').paused }
  }, [answer, ms])
  const slower = (heard) => heard.filter((hz) => hz > 60 && hz < 400)
  const down = await toggle('Play', 1500)
  const said = JSON.stringify(down)
  check(down.answered < 200, `the button waits for the record: ${said}`)
  check(slower(down.heard).length > 8 && slower(down.heard).every((hz, i, all) => !i || hz <= all[i - 1] + 15), `the song doesn’t slow down: ${said}`)
  check(down.heard.slice(-6).every((hz) => hz === 0) && down.paused, `it doesn’t stop: ${said}`)
  const up = await toggle('Pause', 1800)
  // The pitch is told from the last 43 ms: the first two readings, 25 ms apart, have the silence before in them.
  const rising = slower(up.heard.slice(up.heard.findIndex((hz) => hz > 1) + 2))
  check(rising.length > 8 && rising.every((hz, i, all) => !i || hz >= all[i - 1] - 15), `the song doesn’t gather speed: ${JSON.stringify(up)}`)
  check(up.heard.slice(-6).every((hz) => Math.abs(hz - 440) < 10), `it isn’t at its speed again: ${JSON.stringify(up)}`)

  step('paused and played at once, it picks up; the next song begins at its own speed; another animation just pauses')
  await toggle('Play', 300)
  const again = await toggle('Pause', 1200)
  check(!again.paused && again.heard.every((hz) => hz > 60) && Math.abs(again.heard.at(-1) - 440) < 10, `it doesn’t pick up: ${JSON.stringify(again)}`)
  await app.press('Next track')
  await page.waitForFunction(() => document.querySelector('h2')?.textContent && document.querySelector('audio')?.currentTime > 0.2 && document.querySelector('audio').currentTime < 5)
  check((await page.evaluate(() => window.listen(500))).every((hz) => Math.abs(hz - 440) < 10), 'the next song doesn’t begin at its own speed')
  await player.locator('[data-np="animation"]').focus()
  await page.keyboard.press('Enter')
  await page.getByRole('menuitemradio', { name: 'Covers' }).click()
  await player.locator('[data-vinyl]').waitFor({ state: 'detached' })
  const plain = await toggle('Play', 600)
  check(slower(plain.heard).length <= 2 && plain.paused, `the covers slow it down too: ${JSON.stringify(plain)}`)
  await app.context.close()
}

async function still() {
  step('reduced motion: nothing turns while the song plays')
  const app = await start({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' })
  await app.open()
  await app.press(/^Play/)
  await app.page.waitForFunction(() => document.querySelector('audio')?.currentTime > 1.5)
  const { angle, runs } = await app.label()
  check(!runs && Math.abs(angle) < 0.01, `it turns: ${angle}°`)
  await app.context.close()
}

try {
  await Promise.all([
    desktop(),
    still(),
    sound(),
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
