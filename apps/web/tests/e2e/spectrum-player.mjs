// “Audio spectrum” in the full-screen player: the seekbar sits in the very middle of the screen and its
// line goes on to the left edge, where it bends with the music, in the song's colour; on an upright phone it
// crosses the screen above first. Only the seekbar answers to anything. Paused, or under reduced motion, it's flat and
// still. At another song the handle goes to the bar's start, and the line with it, in this player and in the music bar. Without a sound to hear, it waves slowly. “Glow”, on unless turned off, makes it crackle. Both choices are kept on the device.
// Usage: BASE_URL=http://localhost:18802 OUT_DIR=… node tests/e2e/spectrum-player.mjs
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
const COLORS = ['#80c8ff', '#7ee08a']

/** Twelve seconds of chords and drums (the library's songs are single tones), as a WAV file. */
const SONG = (() => {
  const rate = 22050
  const wav = Buffer.alloc(44 + 12 * rate * 2)
  wav.write('RIFF')
  wav.writeUInt32LE(wav.length - 8, 4)
  wav.write('WAVEfmt ', 8)
  for (const [at, value, long] of [[16, 16, 1], [20, 1], [22, 1], [24, rate, 1], [28, rate * 2, 1], [32, 2], [34, 16], [40, wav.length - 44, 1]]) wav[long ? 'writeUInt32LE' : 'writeUInt16LE'](value, at)
  wav.write('data', 36)
  const chords = [[110, 165, 220, 277, 440, 880], [87, 131, 175, 220, 349, 1047], [98, 147, 196, 247, 392, 1175]]
  let seed = 1
  for (let i = 0; i < 12 * rate; i++) {
    const t = i / rate
    const beat = t % 0.5
    seed = (seed * 16807) % 2147483647
    const noise = (seed / 2147483647) * 2 - 1
    const kick = Math.sin(2 * Math.PI * 55 * beat) * Math.exp(-beat * 12)
    const hat = noise * Math.exp(-(t % 0.25) * 30) * 0.25
    const chord = chords[Math.floor(t / 2) % 3].reduce((sum, note, n) => sum + (Math.sin(2 * Math.PI * note * t) + 0.4 * Math.sin(6 * Math.PI * note * t)) * (0.5 + 0.5 * Math.sin(t * (2 + n))) * 0.8 ** n, 0) / 6
    wav.writeInt16LE(Math.round(Math.max(-1, Math.min(1, 0.45 * kick + hat + 0.6 * chord)) * 30000), 44 + i * 2)
  }
  return wav
})()

/** A page signed in, two songs with covers of their own waiting in the queue. */
async function start(options, before) {
  const context = await browser.newContext(options)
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
  const canvas = player.locator('canvas[data-spectrum]')
  const open = async () => {
    await page.goto(`${base}/`)
    await shown(page)
    await page.getByRole('region', { name: /^Now playing/ }).waitFor()
    await page.keyboard.press('n')
    await player.waitFor()
    // It has slid in.
    await page.waitForFunction(() => Math.abs(document.querySelector('[role="dialog"]').getBoundingClientRect().top) < 0.5)
  }
  /** The line as it's drawn: every few pixels on the way to the seekbar, how far its top is over the bar's middle (px; null: nothing there), and its colour near the bar. */
  const line = () =>
    canvas.evaluate((el) => {
      const [box, bar] = [el.getBoundingClientRect(), el.parentElement.getBoundingClientRect()]
      const sharp = el.width / box.width
      const { data, width, height } = el.getContext('2d').getImageData(0, 0, el.width, el.height)
      const column = (x) => {
        for (let y = 0; y < height; y++) if (data[(y * width + Math.round(x * sharp)) * 4 + 3] > 200) return bar.top + bar.height / 2 - (box.top + y / sharp)
        return null
      }
      const join = bar.left - box.left
      const at = (Math.round((bar.top + bar.height / 2 - box.top) * sharp) * width + Math.round((join + 3) * sharp)) * 4
      return { at: performance.now(), left: box.left, tops: Array.from({ length: 100 }, (_, i) => column(1 + (join * i) / 100)), color: `rgb(${data[at]}, ${data[at + 1]}, ${data[at + 2]})` }
    })
  /** How far the seekbar's middle is from the screen's (px), with the page at its top: opening a panel scrolls to it. */
  const offMiddle = () =>
    player.getByRole('slider', { name: 'Position' }).evaluate((el) => {
      const box = el.getBoundingClientRect()
      return Math.abs(box.top + el.closest('[role="dialog"]').scrollTop + box.height / 2 - innerHeight / 2)
    })
  const press = (name) => player.getByRole('button', { name }).first().click()
  const flat = () => page.waitForFunction(() => window.spectrumFlat?.())
  await page.addInitScript(() => {
    // Flat: the same picture two frames in a row, a while apart.
    let before
    window.spectrumFlat = () => {
      const now = document.querySelector('canvas[data-spectrum]')?.toDataURL()
      const same = !!now && now === before
      before = now
      return same
    }
  })
  return { context, page, player, canvas, open, line, offMiddle, press, flat }
}
const highest = ({ tops }) => Math.max(...tops.map((top) => top ?? 0))
/** The highest the line gets, looked at for `seconds`, until it's over `enough`. */
async function reach(app, enough, seconds = 8) {
  let most = 0
  for (const end = Date.now() + seconds * 1000; Date.now() < end && most <= enough; ) {
    most = Math.max(most, highest(await app.line()))
    await app.page.waitForTimeout(60)
  }
  return most
}

async function desktop() {
  const app = await start({ viewport: { width: 1280, height: 800 } })
  const { page, player, canvas } = app
  step('chosen with the keyboard alone: the cover goes, the seekbar comes to the middle, and focus stays on the choice')
  await app.open()
  check((await canvas.count()) === 0, 'the spectrum shows before it was chosen')
  const menu = player.locator('[data-np="animation"]')
  await menu.focus()
  await page.keyboard.press('Enter')
  const choice = page.getByRole('menuitemradio', { name: 'Audio spectrum' })
  await choice.waitFor()
  // The menu puts the focus on the one chosen, once open.
  await page.waitForFunction(() => document.activeElement?.getAttribute('role') === 'menuitemradio')
  const focused = () => page.evaluate(() => document.activeElement.textContent)
  for (let at = await focused(); at !== 'Audio spectrum'; at = await focused()) {
    await page.keyboard.press('ArrowDown')
    // It moves a moment after the key.
    await page.waitForFunction((was) => document.activeElement.textContent !== was, at)
  }
  await page.keyboard.press('Enter')
  await canvas.waitFor()
  await page.waitForFunction(() => document.activeElement?.getAttribute('data-np') === 'animation')
  check((await player.locator('[data-cover]').count()) === 0, 'a cover still shows')
  check((await player.locator('[data-backdrop=""]').count()) === 1, 'the blurred cover behind is gone')
  check((await player.getByRole('switch', { name: 'React to the music' }).count()) === 0, 'the covers’ own option shows')

  step('Glow is on from the start; turned off, a plain line')
  const glow = player.getByRole('switch', { name: 'Glow' })
  await player.locator('canvas[data-spectrum="glow"]').waitFor()
  check((await glow.getAttribute('aria-checked')) === 'true', 'Glow starts off')
  await glow.focus()
  await page.keyboard.press('Space')
  await player.locator('canvas[data-spectrum]:not([data-spectrum="glow"])').waitFor()

  step('paused: a flat line, from the screen’s left edge to the bar, in the song’s colour')
  await app.flat()
  check((await app.offMiddle()) <= 2, `the seekbar is ${await app.offMiddle()} px from the middle`)
  const rest = await app.line()
  check(Math.abs(rest.left) < 1 && rest.tops.every((top) => top !== null && Math.abs(top) <= 3), `not a flat line from the edge: ${JSON.stringify(rest)}`)
  check(rest.color === 'rgb(128, 200, 255)', `the line is ${rest.color}`)

  step('playing: it bends with the music, and stays flat where it meets the bar; paused again, it eases flat')
  await app.press(/^Play/)
  check((await reach(app, 40)) > 40, 'the line doesn’t bend')
  const last = await player.getByRole('slider', { name: 'Position' }).evaluate((el) => el.getBoundingClientRect().left)
  await page.waitForTimeout(800)
  await page.screenshot({ path: join(out, 'spectrum.png') })

  step('the line answers to nothing; the seekbar still seeks, with the mouse and the keyboard')
  const time = () => page.evaluate(() => document.querySelector('audio').currentTime)
  await app.press(/^Pause/)
  await app.flat()
  check(highest(await app.line()) <= 3, 'the line isn’t flat when paused')
  const was = await time()
  await page.mouse.click(last / 2, 400)
  await page.waitForTimeout(300)
  check(Math.abs((await time()) - was) < 0.1, 'a click on the line seeks')
  const bar = await player.getByRole('slider', { name: 'Position' }).boundingBox()
  await page.mouse.click(bar.x + bar.width * 0.6, bar.y + bar.height / 2)
  await page.waitForFunction((from) => document.querySelector('audio').currentTime > from + 1, was)
  const clicked = await time()
  await player.getByRole('slider', { name: 'Position' }).focus()
  await page.keyboard.press('Enter')
  await page.keyboard.press('ArrowLeft')
  await page.waitForFunction((from) => document.querySelector('audio').currentTime < from - 0.5, clicked)
  await page.keyboard.press('Escape')
  if (!(await player.isVisible())) await app.open()

  step('Glow, on again: at once, the line and the bar’s played part glow and crackle; the handle doesn’t')
  check((await glow.getAttribute('aria-checked')) === 'false', 'Glow came back on by itself')
  await glow.focus()
  await page.keyboard.press('Space')
  await player.locator('canvas[data-spectrum="glow"]').waitFor()
  await app.press(/^Play/)
  check((await reach(app, 40)) > 40, 'the glowing line doesn’t bend')
  await page.waitForTimeout(800)
  await page.screenshot({ path: join(out, 'spectrum-glow.png') })

  step('the next song: its own colour')
  await app.press('Next track')
  let color
  for (let i = 0; i < 40 && color !== 'rgb(126, 224, 138)'; i++) {
    color = await canvas.evaluate((el) => getComputedStyle(el).color)
    await page.waitForTimeout(100)
  }
  check(color === 'rgb(126, 224, 138)', `the next song’s line is ${color}`)

  step('the lyrics take the room: only the bar’s part shows; closed, the line is back')
  await app.press('Lyrics')
  await player.locator('[data-lyrics]').waitFor()
  await page.waitForTimeout(200)
  check((await app.line()).tops.slice(0, 80).every((top) => top === null), 'the line shows over the lyrics')
  await app.press('Lyrics')
  await page.waitForFunction(() => !document.querySelector('[data-lyrics]'))
  check((await reach(app, 40)) > 40, 'the line didn’t come back')

  step('about this song, open: the seekbar hasn’t moved')
  await app.press('About this song')
  check((await app.offMiddle()) <= 2, 'the seekbar moved')
  await app.press('About this song')

  step('a reload: both choices are kept')
  await app.open()
  await player.locator('canvas[data-spectrum="glow"]').waitFor()
  await app.context.close()
}

const chosen = () => localStorage.setItem('lithium-cover-animation', 'spectrum')
/** Phones, each way up, and a TV's screen: the bar in the middle, nothing over anything else. */
async function screens() {
  for (const [name, options] of Object.entries({
    upright: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
    small: { viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true },
    sideways: { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true },
    wide: { viewport: { width: 1920, height: 1080 } },
  })) {
    step(`${name}: the seekbar in the middle, the line to the edge, nothing cut`)
    const app = await start(options, chosen)
    await app.open()
    await app.canvas.waitFor()
    await app.press(/^Play/)
    check((await reach(app, 20)) > 20, 'the line doesn’t bend')
    await app.page.waitForTimeout(800)
    await app.page.screenshot({ path: join(out, `spectrum-${name}.png`) })
    const phone = name === 'upright' || name === 'small'
    if (!phone) check((await app.offMiddle()) <= 2, `the seekbar is ${await app.offMiddle()} px from the middle`)
    const [title, bar, close, play] = await Promise.all([app.player.getByRole('heading').first().boundingBox(), app.player.getByRole('slider', { name: 'Position' }).boundingBox(), app.player.getByRole('button', { name: 'Close the player', exact: true }).boundingBox(), app.player.locator('[data-np="play"]').boundingBox()])
    check(title.y >= close.y + close.height - 1 && title.y + title.height <= bar.y + 1, 'the title is over the bar or the top row')
    check(play.y >= bar.y + bar.height, 'the controls are over the bar')
    if (phone) {
      const room = await app.player.locator('.spectrum-room').boundingBox()
      check(room.y + room.height <= title.y, 'the line’s room is over the title')
      const last = await app.player.locator('[data-np="details"]').boundingBox()
      check(options.viewport.height - last.y - last.height < 40, 'the controls aren’t at the bottom')
      await app.press(/^Pause/)
      await app.flat()
      // Down the screen's left edge and its middle: where the line is, and nothing else on the way to the bar.
      const [edge, middle] = await app.canvas.evaluate((el) => {
        const box = el.getBoundingClientRect()
        const sharp = el.width / box.width
        return [3, box.width * 0.6].map((x) => {
          const { data } = el.getContext('2d').getImageData(Math.round(x * sharp), 0, 1, el.height)
          return Array.from({ length: el.height }, (_, y) => y).filter((y) => data[y * 4 + 3] > 200).map((y) => box.top + y / sharp)
        })
      })
      check(middle[0] > title.y * 0.55 && middle[0] < title.y * 0.68, `the line is at ${middle[0]}, not a little under halfway to the title at ${title.y}`)
      check(edge.every((y) => Math.abs(y - middle[0]) < 8 || Math.abs(y - bar.y - bar.height / 2) < 8) && edge.some((y) => y > title.y), 'the line comes down the screen’s edge')
    }
    check(await app.player.evaluate((el) => el.scrollWidth <= el.clientWidth), 'the player scrolls sideways')
    await app.context.close()
  }
}

/** On a TV the pages keep their own colours while music plays; the spectrum is in its song's. */
async function tv() {
  step('a TV: the line is in the song’s colour there too')
  const app = await start({ viewport: { width: 1920, height: 1080 } }, () => (sessionStorage.setItem('lithium-tv', '1'), localStorage.setItem('lithium-cover-animation', 'spectrum')))
  await app.open()
  const color = () => app.canvas.evaluate((el) => getComputedStyle(el).color)
  await app.page.waitForFunction(() => getComputedStyle(document.querySelector('canvas[data-spectrum]')).color === 'rgb(128, 200, 255)', null, { timeout: 5000 }).catch(async () => check(false, `the line is ${await color()}`))
  check((await app.offMiddle()) <= 2, `the seekbar is ${await app.offMiddle()} px from the middle`)
  await app.press(/^Play/)
  check((await reach(app, 40)) > 40, 'the line doesn’t bend')
  await app.page.screenshot({ path: join(out, 'spectrum-tv.png') })
  await app.context.close()
}

async function still() {
  step('reduced motion: a flat line that never moves, even with Glow')
  const app = await start({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' }, () => (localStorage.setItem('lithium-cover-animation', 'spectrum'), localStorage.setItem('lithium-cover-glow', 'on')))
  await app.open()
  await app.press(/^Play/)
  await app.page.waitForFunction(() => document.querySelector('audio')?.currentTime > 1)
  for (let i = 0; i < 10; i++) {
    check(highest(await app.line()) <= 12, 'the line moves')
    await app.page.waitForTimeout(80)
  }
  await app.context.close()
}

/** Every frame of the half second after "Next track": where the full player's handle and line end are (px), and the music bar's place (0 to 1). */
async function nextSong(app) {
  // As long as the sound it's given: the handle can then go far.
  await app.page.route(/\/api\/v1\/files\/\d+\/playback$/, async (route) => {
    const response = await route.fetch()
    return route.fulfill({ response, json: { ...(await response.json()), duration: 12 } })
  })
  await app.open()
  await app.press(/^Play/)
  await app.page.waitForFunction(() => document.querySelector('audio')?.currentTime > 0.3)
  const bar = await app.player.getByRole('slider', { name: 'Position' }).boundingBox()
  await app.page.mouse.click(bar.x + bar.width * 0.7, bar.y + bar.height / 2)
  await app.page.waitForFunction(() => document.querySelector('audio').currentTime > 7)
  await app.press(/^Pause/)
  // It has landed there, and the bar is back at rest.
  await app.page.waitForTimeout(600)
  return app.player.evaluate(async (el) => {
    const canvas = el.querySelector('canvas[data-spectrum]')
    const frames = []
    const look = (from) => {
      const slider = el.querySelector('input[aria-label="Position"]')
      const [box, sheet] = [slider.getBoundingClientRect(), canvas.getBoundingClientRect()]
      const sharp = canvas.width / sheet.width
      const { data } = canvas.getContext('2d').getImageData(0, Math.round((box.top + box.height / 2 - sheet.top) * sharp), canvas.width, 1)
      let end = canvas.width - 1
      while (end > 0 && data[end * 4 + 3] < 200) end--
      const small = document.querySelector('[data-bottom-bar] input[aria-label="Position"]')
      frames.push({ at: performance.now() - from, handle: 8 + (box.width - 16) * (slider.value / slider.max), line: sheet.left + end / sharp - box.left, small: small && small.value / small.max, whole: box.width })
    }
    const from = performance.now()
    look(from)
    el.querySelector('[data-np="next"]').click()
    while (performance.now() - from < 700) {
      await new Promise(requestAnimationFrame)
      look(from)
    }
    return frames
  })
}
async function glides() {
  step('the next song: the handle goes to the start, the line with it, and so does the music bar’s')
  const app = await start({ viewport: { width: 1440, height: 800 } }, () => (localStorage.setItem('lithium-cover-animation', 'spectrum'), localStorage.setItem('lithium-cover-glow', 'off')))
  const frames = await nextSong(app)
  const said = JSON.stringify(frames.map(({ at, handle, line, small }) => [at, handle, line, small && small * 100].map(Math.round)))
  const { whole } = frames[0]
  check(frames[0].handle > whole * 0.5, `the first song isn’t far enough: ${said}`)
  // A second of the new song, which plays, is a twelfth of it.
  const between = frames.filter(({ handle }) => handle > whole * 0.12 && handle < frames[0].handle - whole * 0.05)
  check(between.length >= 3, `the handle jumps: ${said}`)
  check(between.at(-1).at - between[0].at < 350, `it takes too long: ${said}`)
  check(frames.every(({ handle, line }) => Math.abs(line - handle) < 5), `the line comes apart from the handle: ${said}`)
  check(frames.at(-1).handle < whole * 0.12, `it isn’t at the start: ${said}`)
  check(frames.filter(({ small }) => small > 0.05 && small < 0.5).length >= 2, `the music bar’s handle jumps: ${said}`)
  await app.context.close()

  step('reduced motion: it’s there at once')
  const calm = await start({ viewport: { width: 1440, height: 800 }, reducedMotion: 'reduce' }, () => (localStorage.setItem('lithium-cover-animation', 'spectrum'), localStorage.setItem('lithium-cover-glow', 'off')))
  const jumps = await nextSong(calm)
  check(jumps.every(({ handle, whole }) => handle < whole * 0.12 || handle > jumps[0].handle - 1), `the handle moves: ${JSON.stringify(jumps.map(({ handle }) => Math.round(handle)))}`)
  await calm.context.close()
}

async function unheard() {
  step('a sound that can’t be heard: a calm, slow wave, only while it plays')
  const app = await start({ viewport: { width: 1280, height: 800 } }, () => {
    delete window.AudioContext
    localStorage.setItem('lithium-cover-animation', 'spectrum')
  })
  await app.open()
  await app.press(/^Play/)
  check((await reach(app, 25)) > 25, 'no wave')
  const one = await app.line()
  await app.page.waitForTimeout(100)
  const two = await app.line()
  // By the time that really went by, more than asked for on a busy computer: it still rises from flat, 200 px a second at most
  // (220 px high, spectrum.ts's pace); 20 px for a picture some frames old. Music heard moves it by thousands.
  const far = 20 + (200 * (two.at - one.at)) / 1000
  check(two.tops.every((top, i) => Math.abs(top - one.tops[i]) < far), 'the wave isn’t slow')
  await app.page.screenshot({ path: join(out, 'spectrum-calm.png') })
  await app.press(/^Pause/)
  await app.flat()
  check(highest(await app.line()) <= 3, 'it waves when paused')
  await app.context.close()
}

try {
  await desktop()
  await Promise.all([screens(), tv(), still(), unheard(), glides()])
  check(!errors.length, `errors on the page: ${errors.join(' | ')}`)
  console.log('✔ the audio spectrum')
} finally {
  await browser.close()
}
