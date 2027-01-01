// “Night drive” in the full-screen player: a car on an endless road behind the whole player, which changes
// lane on the drums, and jumps off ramps to land on one (that it never touches a block is core's drive.test.ts). It goes on with the song, comes to a
// stop with it, goes on from one song to the next without starting again, takes the album's colours, and is still under reduced motion. The controls
// stay where they are with the covers. Without 3D, the covers show and the choice isn't there.
// Usage: BASE_URL=http://localhost:18802 OUT_DIR=… node tests/e2e/night-drive.mjs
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

/** A bar of 2 s, over again for a minute: a bass drum at each of these, over a quiet chord. */
const BAR = 2
const KICKS = [0, 0.75, 1.25]
const SONG = (() => {
  const rate = 22050
  const wav = Buffer.alloc(44 + 60 * rate * 2)
  wav.write('RIFF')
  wav.writeUInt32LE(wav.length - 8, 4)
  wav.write('WAVEfmt ', 8)
  for (const [at, value, long] of [[16, 16, 1], [20, 1], [22, 1], [24, rate, 1], [28, rate * 2, 1], [32, 2], [34, 16], [40, wav.length - 44, 1]]) wav[long ? 'writeUInt32LE' : 'writeUInt16LE'](value, at)
  wav.write('data', 36)
  for (let i = 0; i < 60 * rate; i++) {
    const t = i / rate
    const drums = KICKS.reduce((sum, at) => {
      const since = (t - at + BAR) % BAR
      return sum + 0.6 * Math.sin(2 * Math.PI * (50 * since + 3 * (1 - Math.exp(-since / 0.02)))) * Math.exp(-12 * since)
    }, 0)
    const chord = [220, 277, 330].reduce((sum, note) => sum + Math.sin(2 * Math.PI * note * t), 0) * 0.03
    wav.writeInt16LE(Math.round(Math.max(-1, Math.min(1, drums + chord)) * 30000), 44 + i * 2)
  }
  return wav
})()
const COLORS = [{ background: '#141a2e', accent: '#80c8ff', text: '#000000' }, { background: '#242424', accent: '#e5a00d', text: '#000000' }]

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] })
const errors = []

/** A page signed in, with two songs waiting: a blue album's, then one of a cover without colour. */
async function start(before) {
  // The same page, drawn with a sixteenth of the points, and without smoothed edges (below): where the tests run without a graphics card, the processor draws
  // the road, and at a picture a second what's looked at falls between two. So it's twelve times as fast.
  const context = await browser.newContext({ viewport: { width: 1100, height: 700 }, deviceScaleFactor: 0.25 })
  // Where the tests run, there may be no graphics card: what draws there passes for one. And what it drew can be read later (`turning`).
  await context.addInitScript(() => {
    const { renderbufferStorageMultisample: smooth } = WebGL2RenderingContext.prototype
    WebGL2RenderingContext.prototype.renderbufferStorageMultisample = function (target, _, ...rest) {
      return smooth.call(this, target, 0, ...rest)
    }
    const real = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (kind, options) {
      return real.call(this, kind, options && { ...options, failIfMajorPerformanceCaveat: false, preserveDrawingBuffer: true })
    }
  })
  if (before) await context.addInitScript(typeof before === 'string' ? { content: before } : before)
  const page = await context.newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  // A shader that doesn't compile only says so there: what it draws is missing.
  page.on('console', (message) => message.type() === 'error' && message.text().includes('THREE') && errors.push(message.text().slice(0, 600)))
  await page.route(/\/e2e-cover-\d\.svg/, (route) => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="640"><rect width="640" height="640" fill="#2471a3"/></svg>' }))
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
  const items = COLORS.map((colors, n) => ({ ...songs[n], key: `e2e-${n}`, poster: `/e2e-cover-${n}.svg`, item: { ...songs[n].item, poster_url: `/e2e-cover-${n}.svg`, colors } }))
  await page.route(/\/api\/v1\/items\/\d+$/, async (route) => {
    const entry = items.find(({ item }) => item.id === Number(route.request().url().match(/(\d+)$/)[1]))
    if (!entry || route.request().method() !== 'GET') return route.fallback()
    const response = await route.fetch()
    return route.fulfill({ response, json: { ...(await response.json()), poster_url: entry.poster, colors: entry.item.colors } })
  })
  // The app isn't running there: it would keep its own queue.
  await page.goto(`${base}/e2e-cover-0.svg`)
  await page.evaluate((state) => localStorage.setItem('lithium-queue', JSON.stringify(state)), { items, index: 0, repeat: 'one' })
  const player = page.getByRole('dialog')
  const open = async () => {
    await page.goto(`${base}/`)
    await shown(page)
    await page.getByRole('region', { name: /^Now playing/ }).waitFor()
    await page.keyboard.press('n')
    await player.waitFor()
    await page.waitForFunction(() => Math.abs(document.querySelector('[role="dialog"]').getBoundingClientRect().top) < 0.5)
  }
  return { page, player, open, items, press: (name) => player.getByRole('button', { name }).first().click() }
}

const { page, player, open, items, press } = await start()
const road = player.locator('[data-drive]')
const pill = player.locator('[data-np="animation"]')
/** Where every control is laid out, however it leans there (the title is larger there, and grows upwards). */
const controls = () => player.evaluate((el) => [...el.querySelectorAll('[data-np="previous"], [data-np="play"], [data-np="next"], [data-np="animation"], input[type="range"]')].map((each) => { let [x, y] = [0, 0]; for (let at = each; at; at = at.offsetParent) (x += at.offsetLeft, y += at.offsetTop); return [x, y] }))
/** The colour of the road's picture, up in the sky over the title: the middle one of its points, for the lamps and the gates which pass there not to count. */
const sky = async () => {
  const shot = await page.screenshot({ clip: { x: 330, y: 90, width: 120, height: 60 } })
  return page.evaluate(async (data) => {
    const picture = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob())
    const pen = new OffscreenCanvas(picture.width, picture.height).getContext('2d')
    pen.drawImage(picture, 0, 0)
    const points = pen.getImageData(0, 0, picture.width, picture.height).data
    return [0, 1, 2].map((channel) => points.filter((_, i) => i % 4 === channel).sort()[points.length / 8])
  }, shot.toString('base64'))
}

step('chosen with the keyboard: the road shows behind the player, nothing else moves, and it’s kept after a reload')
await open()
const before = await controls()
await pill.focus()
await page.keyboard.press('Enter')
await page.getByRole('menuitemradio', { name: 'Night drive' }).focus()
await page.keyboard.press('Enter')
await road.locator('canvas:not(.opacity-0)').waitFor()
check((await player.locator('[data-backdrop=""]').count()) === 0, 'the blurred cover still shows')
await page.keyboard.press('Escape').catch(() => {})
await open()
await road.locator('canvas:not(.opacity-0)').waitFor()
check(JSON.stringify(await controls()) === JSON.stringify(before), `the controls moved: ${JSON.stringify([before, await controls()])}`)

step('playing: the car changes lane on the drums, and lands on one when it jumps')
/** For `seconds`: when, in the song, the car changed lane, when it came down, and how long a frame took. */
const watch = (seconds) =>
  page.evaluate(async (seconds) => {
    const audio = [...document.querySelectorAll('audio')].find((each) => !each.paused)
    const road = document.querySelector('[data-drive]')
    const [changes, landings] = [[], []]
    let flying = false
    let frames = 0
    let lane = road.dataset.lane
    const from = performance.now()
    while (performance.now() - from < seconds * 1000) {
      await new Promise(requestAnimationFrame)
      frames++
      if (road.dataset.lane !== lane) (changes.push(audio.currentTime), (lane = road.dataset.lane))
      if (flying && !road.hasAttribute('data-flying')) landings.push(audio.currentTime)
      flying = road.hasAttribute('data-flying')
    }
    return { changes, landings, frame: seconds / frames }
  }, seconds)
await press(/^Play/)
await player.locator('[data-drive="playing"]').waitFor()
await page.waitForFunction(() => [...document.querySelectorAll('audio')].some((audio) => audio.currentTime > 6))
const onDrums = ({ changes, landings, frame }, least) => {
  const away = (at) => Math.min(...[...KICKS, BAR].map((kick) => Math.abs((at % BAR) - kick)))
  const off = changes.filter((at) => away(at) > 0.07 + frame)
  check(changes.length >= least, `only ${changes.length} lane changes, ${least} expected, at ${(1 / frame).toFixed(1)} frames a second`)
  check(!off.length, `lane changes away from a drum: ${off.map((at) => (at % BAR).toFixed(2))}`)
  // (Seen as down from 30 cm over the road.)
  const early = landings.filter((at) => away(at) > 0.11 + frame)
  check(!early.length, `landings away from a drum: ${early.map((at) => (at % BAR).toFixed(2))}`)
  console.log(`  ${changes.length} lane changes and ${landings.length} landings, all on a drum; ${Math.round(1 / frame)} frames a second`)
}
// At least the first and the second of each bar, or the first and the third; a jump, or doors, take the place of two or three.
const first = await watch(11)
onDrums(first, 4)
check(first.landings.length >= 1, 'no jump in 11 s of a strong song')
await page.screenshot({ path: join(out, 'night-drive.png') })
const [r, , b] = await sky()
check(b > r, `the sky isn’t in the blue album’s colours: ${r}, ${b}`)

step('sought: it goes on from there, on the drums')
await page.evaluate(() => void ([...document.querySelectorAll('audio')].find((audio) => !audio.paused).currentTime = 30))
await page.waitForTimeout(1500)
onDrums(await watch(4), 2)

step('the next song: the same road goes on, and its colours turn into those of a cover without colour, little by little')
await road.locator('canvas').evaluate((canvas) => void (canvas.dataset.same = ''))
/** For `seconds`, at each picture: the sky's colour (as `sky`, read from the road itself: a screenshot takes longer than the change on a slow machine) and the player's, and now and then whether all its parts have it (its words' edge, its buttons, its bar). */
const turning = (seconds) =>
  player.evaluate(async (el, seconds) => {
    const of = (at) => getComputedStyle(el.querySelector(at))
    const drive = (each) => getComputedStyle(each).getPropertyValue('--drive')
    const pen = new OffscreenCanvas(30, 15).getContext('2d', { willReadFrequently: true })
    const looks = []
    const from = performance.now()
    while (performance.now() - from < seconds * 1000) {
      await new Promise(requestAnimationFrame)
      const road = el.querySelector('[data-drive] canvas')
      const scale = road.width / road.clientWidth
      pen.drawImage(road, 330 * scale, 90 * scale, 120 * scale, 60 * scale, 0, 0, 30, 15)
      const points = pen.getImageData(0, 0, 30, 15).data
      looks.push({
        at: (performance.now() - from) / 1000,
        sky: [0, 1, 2].map((channel) => points.filter((_, i) => i % 4 === channel).sort()[points.length / 8]),
        drive: drive(el).match(/[\d.]+/g).slice(0, 3).map(Number),
        ...(looks.length % 4 === 0 && {
          edges: [of('.drive-title').webkitTextStrokeColor, of('[data-part~="times"]').webkitTextStrokeColor, of('[data-np="previous"]').backgroundColor, of('[data-np="play"]').borderTopColor, of('[data-rail]').boxShadow.match(/^\w+\([^)]*\)/)[0]],
          late: [...el.querySelectorAll('*')].filter((each) => drive(each) !== drive(el)).map((each) => `${each.tagName} ${each.dataset.np ?? ''}`),
        }),
      })
    }
    return { looks, every: seconds / looks.length }
  }, seconds)
// Looked at from before it's pressed: nothing of the change is missed.
const pressed = 1
const turned = turning(9)
await page.waitForTimeout(pressed * 1000)
await press('Next track')
const { looks, every } = await turned
for (const { edges, late } of looks.filter((look) => look.edges)) check(new Set(edges).size === 1 && !late.length, `the player's parts change colour apart: ${edges}; behind the others: ${late}`)
await player.getByRole('heading', { name: items[1].item.title }).waitFor()
const [red, , blue] = looks.at(-1).sky
check(red > blue * 1.3, `the sky isn’t orange: ${red}, ${blue}`)
check((await road.locator('canvas[data-same]').count()) === 1, 'the road was drawn afresh for the next song')
/** From the blue (0) to the orange (1), the road and the player: red against blue, which the white light of a drum hardly changes. Each end is the middle one of a second's. */
const far = (list) => {
  const hues = list.map(([r, , b]) => r - b)
  const middle = (near) => {
    const some = hues.filter((_, i) => near(looks[i].at)).sort((a, b) => a - b)
    return some[some.length >> 1]
  }
  const [first, last] = [middle((at) => at < Math.max(pressed, looks[0].at + 0.01)), middle((at) => at > looks.at(-1).at - 1)]
  return hues.map((each) => (each - first) / (last - first))
}
const [warm, worn] = [far(looks.map((look) => look.sky)), far(looks.map((look) => look.drive))]
const between = warm.filter((part) => part > 0.15 && part < 0.85)
// That part of the change takes a second: 4 looks at most are asked for, fewer on a slow machine (at once, there would be none).
check(between.length >= Math.max(1, Math.min(4, Math.floor(1 / every) - 1)), `the colours changed at once: ${warm.map((each) => each.toFixed(2))}`)
// While the player's words and controls turn, the road is as far (or as it was a picture before: it may not be drawn yet).
const turns = looks.flatMap((_, i) => (worn[i] > 0.05 && worn[i] < 0.95 ? [[warm[i], worn[i - 1], worn[i]]] : []))
check(turns.length > 0, 'the player’s colour changed at once')
for (const [part, before, now] of turns) check(part > before - 0.25 && part < now + 0.25, `the road and the player change colour apart: ${part.toFixed(2)}, ${now.toFixed(2)}`)
console.log(`  ${turns.length} looks as they turn, at most ${Math.max(...turns.map(([part, , now]) => Math.abs(part - now))).toFixed(2)} apart; ${Math.round(1 / every)} a second`)
await page.screenshot({ path: join(out, 'night-drive-orange.png') })

step('“Hide the player”: the road alone, until it’s pressed again')
await player.getByRole('button', { name: 'Hide the player' }).click()
await page.waitForFunction(() => { const away = document.querySelector('[role="dialog"] [inert]'); return away && getComputedStyle(away).opacity === '0' && ['close', 'stop', 'play'].every((name) => away.querySelector(`[data-np="${name}"]`)) })
await page.screenshot({ path: join(out, 'night-drive-alone.png') })
await player.getByRole('button', { name: 'Show the player' }).click()
await page.waitForFunction(() => !document.querySelector('[role="dialog"] [inert]'))

step('paused: it slows down to a stop')
await press(/^Pause/)
await player.locator('[data-drive="still"]').waitFor()
/** The road where nothing is over it: the controls' clock goes on. */
const picture = () => page.screenshot({ clip: { x: 40, y: 120, width: 440, height: 440 } }).then((shot) => shot.toString('base64'))
// Not a moment later: it brakes.
const braking = await picture()
await page.waitForTimeout(300)
check(braking !== (await picture()), 'the car stopped dead')
await page.waitForTimeout(6000)
const still = await picture()
await page.waitForTimeout(500)
check(still === (await picture()), 'the road moves while the song is paused')

step('reduced motion: a still picture while it plays')
await page.emulateMedia({ reducedMotion: 'reduce' })
await open()
await road.locator('canvas:not(.opacity-0)').waitFor()
if (await player.getByRole('button', { name: /^Play/ }).first().isVisible()) await press(/^Play/)
await player.locator('[data-drive="playing"]').waitFor()
await page.waitForTimeout(1000)
const rest = await picture()
await page.waitForTimeout(700)
check(rest === (await picture()), 'it moves under reduced motion')

step('back to “Covers”: the cover again')
await pill.focus()
await page.keyboard.press('Enter')
await page.getByRole('menuitemradio', { name: 'Covers' }).click()
await player.locator('[data-cover="now"] img').waitFor()
check((await road.count()) === 0, 'the road still shows')
await page.context().close()

step('without 3D, with it but no graphics card, or without its pictures of full light: the covers, though the road was chosen, and it isn’t in the list')
await Promise.all(['none', 'slow', 'plain'].map(async (lacks) => {
  const flat = await start(`(${(lacks) => {
    localStorage.setItem('lithium-cover-animation', 'drive')
    const real = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (kind, options) {
      if (kind.startsWith('webgl') && (lacks === 'none' || (lacks === 'slow' && options?.failIfMajorPerformanceCaveat))) return null
      const context = real.call(this, kind, options)
      if (kind.startsWith('webgl') && lacks === 'plain') context.getExtension = () => null
      return context
    }
  }})('${lacks}')`)
  await flat.open()
  await flat.player.locator('[data-cover="now"] img').waitFor()
  await flat.player.locator('[data-np="animation"]').focus()
  await flat.page.keyboard.press('Enter')
  await flat.page.getByRole('menuitemradio', { name: 'Covers' }).waitFor()
  check((await flat.page.getByRole('menuitemradio', { name: 'Night drive' }).count()) === 0, `“Night drive” is offered with 3D: ${lacks}`)
  await flat.page.context().close()
}))

check(!errors.length, `errors on the page: ${errors.join('; ')}`)
await browser.close()
console.log('✓ night drive')
