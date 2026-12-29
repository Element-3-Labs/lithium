// Music without a cover in the full-screen player: the Lithium mark bounces in the cover's place, inside
// it and touching its sides, over smoke in the app's own colours; both stop with the song, and the mark
// goes on from one such song to the next. Each side touched sends a flash through the smoke from that
// point, a corner a larger one. The same for a picture that can't
// be had; a song with a cover has none of it. Under reduced motion, all still, the mark in the middle.
// “DVD-like logo”, chosen at the cover's bottom left, shows it for every song, kept on the device.
// Then the owner gives the server a logo of its own (Settings → Server): it bounces instead, in its own
// shape, until they go back to Lithium's.
// Usage: BASE_URL=http://localhost:18802 OUT_DIR=… node tests/e2e/no-cover-player.mjs
// The server has an `alex` owner account and a Music library with 3 songs or more.
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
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
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
const page = await context.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))

// Song 1 has the cover the server draws, song 2 a picture that fails, song 3 a real one.
const POSTERS = ['/api/v1/items/1/images/poster?v=d-', '/e2e-missing.jpg', '/e2e-cover.svg']
await page.route('**/e2e-missing.jpg*', (route) => route.fulfill({ status: 404 }))
await page.route('**/e2e-cover.svg*', (route) => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="640"><rect width="640" height="640" fill="#2471a3"/></svg>' }))
const posterOf = new Map()
await page.route(/\/api\/v1\/items\/\d+$/, async (route) => {
  const poster = posterOf.get(Number(route.request().url().match(/(\d+)$/)[1]))
  if (!poster || route.request().method() !== 'GET') return route.fallback()
  const response = await route.fetch()
  const colors = poster.includes('cover') ? { background: '#08233a', accent: '#80c8ff', text: '#000000' } : null
  return route.fulfill({ response, json: { ...(await response.json()), poster_url: poster, colors } })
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
const items = POSTERS.map((poster, n) => ({ ...songs[n], key: `e2e-${n}`, poster, item: { ...songs[n].item, poster_url: poster } }))
items.forEach((entry, n) => posterOf.set(entry.item.id, POSTERS[n]))
const serverKey = songs[0].server

/** Starts the app again with the songs queued, in the full player, paused at song `index`. */
async function open(index = 0) {
  await page.goto(`${base}/e2e-cover.svg`)
  await page.evaluate((state) => localStorage.setItem('lithium-queue', JSON.stringify(state)), { items, index, repeat: 'one' })
  await page.goto(`${base}/`)
  await shown(page)
  await page.getByRole('region', { name: /^Now playing/ }).waitFor()
  await page.keyboard.press('n')
  await page.getByRole('dialog').waitFor()
  await page.waitForTimeout(700)
}
const player = page.getByRole('dialog')
const cover = player.locator('[data-cover="now"]')
const screen = cover.locator('[data-no-cover]')
/** Lithium's amber, as the browser says it. */
const OWN = 'rgb(229, 160, 13)'
const accent = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--art-accent').trim())
/** Where the mark is in its screen: its sides, 0 to 1. */
const place = () =>
  screen.evaluate((el) => {
    const [box, mark] = [el.getBoundingClientRect(), el.querySelector('.bounce-mark').getBoundingClientRect()]
    return { left: (mark.left - box.left) / box.width, right: (box.right - mark.right) / box.width, top: (mark.top - box.top) / box.height, bottom: (box.bottom - mark.bottom) / box.height, ratio: mark.width / mark.height }
  })
/** The place at `seconds` of the mark's path (loops later: a browser shows nothing of an animation before 0). */
const placeAt = async (seconds) => {
  await screen.evaluate((el, s) => {
    const LOOP = 2 * 141.44
    for (const a of el.getAnimations({ subtree: true })) a.currentTime = (s + 0.001 + LOOP + parseFloat(getComputedStyle(el).getPropertyValue('--at'))) * 1000
  }, seconds)
  return place()
}

step('a song without a cover: the mark on its dark screen, over the smoke, in the app’s own colours; still while paused')
await open()
await screen.locator('img').waitFor()
await player.locator('[data-smoke="still"]').waitFor()
check((await player.locator('[data-backdrop=""]').count()) === 0, 'a blurred cover shows behind it')
check((await accent()) === OWN, `the colours are not the app’s own: ${await accent()}`)
const rest = await place()
await page.waitForTimeout(400)
check(JSON.stringify(rest) === JSON.stringify(await place()), 'the mark moves while the song is paused')

step('playing: it moves; paused again: it stops')
await player.getByRole('button', { name: /^Play/ }).first().click()
await cover.locator('[data-no-cover="playing"]').waitFor()
await player.locator('[data-smoke="playing"]').waitFor()
await page.waitForFunction((was) => {
  const mark = document.querySelector('[data-cover="now"] .bounce-mark').getBoundingClientRect().left
  window.was_ ??= mark
  return Math.abs(mark - window.was_) > 10 && was !== undefined
}, 0)
await page.screenshot({ path: join(out, 'no-cover.png') })
await player.getByRole('button', { name: /^Pause/ }).first().click()
await cover.locator('[data-no-cover="still"]').waitFor()

/** Across and down keep one clock: how far apart they are (ms). */
const drift = () =>
  screen.evaluate((el) => {
    const times = el.getAnimations({ subtree: true }).map((a) => a.currentTime)
    return Math.max(...times) - Math.min(...times)
  })
await page.waitForTimeout(500)
check((await drift()) < 1, `one way runs on while the other is paused: ${await drift()} ms apart`)

step('it stays inside, touches each side, and meets two corners')
for (let s = 0; s < 14; s += 0.7) {
  const at = await placeAt(s)
  check(Math.min(at.left, at.right, at.top, at.bottom) > -0.005, `it leaves its screen at ${s} s: ${JSON.stringify(at)}`)
}
for (const [seconds, sides] of [[0, ['left', 'top']], [5.44, ['right']], [4.16, ['bottom']], [70.72, ['right', 'bottom']]]) {
  const at = await placeAt(seconds)
  for (const side of sides) check(Math.abs(at[side]) < 0.005, `at ${seconds} s it doesn’t touch the ${side}: ${JSON.stringify(at)}`)
}

step('the smoke shows through its square; a side touched: a soft light in the background, from that very point, the way the mark was going; from a corner, a larger one')
check(await screen.evaluate((el) => [el, el.closest('[data-cover]')].every((box) => getComputedStyle(box).backgroundImage === 'none' && !/inset|\d{2}px/.test(getComputedStyle(box).boxShadow) && getComputedStyle(box).backgroundColor === 'rgba(0, 0, 0, 0)')), 'the square shows: it has a ground or a border')
// Where the mark touches the right side, read while everything is still.
await placeAt(5.44)
const touch = await screen.evaluate((el) => {
  const at = el.querySelector('.bounce-mark').getBoundingClientRect()
  return at.top + at.height / 2
})
await player.getByRole('button', { name: /^Play/ }).first().click()
await cover.locator('[data-no-cover="playing"]').waitFor()
/** Moves the mark to `seconds` while it plays. The jump itself may pass a side: its light goes. */
const goTo = async (seconds) => {
  await placeAt(seconds)
  await page.evaluate(async () => {
    for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame)
    for (const light of document.querySelectorAll('[data-flash]')) for (const a of light.getAnimations()) a.cancel()
  })
}
/** The `way` flash once it shows: where it starts, against the cover's square, and which way it goes (1: right, down). */
const flashOf = async (way) => {
  await page.waitForFunction((w) => document.querySelector(`[data-flash="${w}"]`).getAnimations().length > 0, way, { polling: 'raf', timeout: 5000 })
  return page.evaluate((w) => {
    const [flash, screen] = [`[data-flash="${w}"]`, '[data-cover="now"] .bounce'].map((s) => document.querySelector(s))
    const box = screen.getBoundingClientRect()
    const [move] = flash.getAnimations()
    move.pause()
    const middle = (time) => {
      move.currentTime = time
      const at = flash.getBoundingClientRect()
      return [at.left + at.width / 2, at.top + at.height / 2]
    }
    const [[x, y], [laterX, laterY]] = [middle(0), middle(500)]
    move.play()
    return { y, right: x - box.right, bottom: y - box.bottom, goes: [Math.sign(laterX - x), Math.sign(laterY - y)] }
  }, way)
}
// The mark reaches the right side at 5.44 s, on its way up since 4.16 s.
await goTo(5)
const side = await flashOf('x')
check(Math.abs(side.right) < 2, `the flash doesn’t start on the side touched: ${JSON.stringify(side)}`)
check(Math.abs(side.y - touch) < 2, `the flash doesn’t start where the mark touched: ${JSON.stringify({ touch, ...side })}`)
check(String(side.goes) === '1,-1', `the flash doesn’t go on up and to the right, as the mark did: ${side.goes}`)
await page.waitForTimeout(250)
await page.screenshot({ path: join(out, 'no-cover-side.png') })
await goTo(70.3)
const corner = await flashOf('corner')
check(Math.abs(corner.right) < 2 && Math.abs(corner.bottom) < 2, `the flash doesn’t start in the corner: ${JSON.stringify(corner)}`)
check(String(corner.goes) === '1,1', `the corner’s flash goes the wrong way: ${corner.goes}`)
await page.waitForTimeout(250)
await page.screenshot({ path: join(out, 'no-cover-corner.png') })

step('the next one, whose picture can’t be had: the mark too')
await player.getByRole('button', { name: 'Next track' }).click()
await player.getByRole('heading', { name: items[1].item.title }).waitFor()
await screen.locator('img').waitFor()
await player.locator('[data-smoke]').first().waitFor()
await cover.locator('[data-no-cover="playing"]').waitFor()
check((await drift()) < 1, `across and down drifted apart as the track changed: ${await drift()} ms apart`)

step('one with a cover: its cover and colours, no mark, no smoke')
await player.getByRole('button', { name: 'Next track' }).click()
await player.getByRole('heading', { name: items[2].item.title }).waitFor()
await cover.locator('img[src*="e2e-cover"]').waitFor()
await player.getByRole('switch', { name: 'React to the music' }).waitFor()
await page.waitForFunction(() => !document.querySelector('[data-smoke]') && !document.querySelector('[data-cover="now"] [data-no-cover]'))
await page.waitForFunction((own) => getComputedStyle(document.documentElement).getPropertyValue('--art-accent').trim() !== own, OWN)

step('“DVD-like logo” chosen at the cover’s bottom left: the mark in place of that cover too, at once, and after a reload')
const pill = player.locator('[data-np="animation"]')
const pillOpacity = () => pill.evaluate((el) => Number(getComputedStyle(el).opacity))
await page.mouse.move(5, 5)
await player.locator('[data-np="play"]').focus()
await page.waitForFunction(() => getComputedStyle(document.querySelector('[data-np="animation"]')).opacity === '0')
await pill.focus()
await page.waitForFunction(() => getComputedStyle(document.querySelector('[data-np="animation"]')).opacity === '1')
const [pillBox, coverBox] = [await pill.boundingBox(), await cover.boundingBox()]
check(pillBox.x - coverBox.x < 30 && coverBox.y + coverBox.height - pillBox.y - pillBox.height < 30, 'the choice isn’t at the cover’s bottom left')
await page.keyboard.press('Enter')
check(await page.getByRole('menuitemradio', { name: 'Covers' }).isChecked(), '“Covers” isn’t the default')
await page.screenshot({ path: join(out, 'no-cover-choice.png') })
await page.getByRole('menuitemradio', { name: 'DVD-like logo' }).click()
await screen.locator('img').waitFor()
await player.locator('[data-smoke]').waitFor()
await page.waitForFunction((own) => getComputedStyle(document.documentElement).getPropertyValue('--art-accent').trim() === own, OWN)
await open(2)
await screen.locator('img').waitFor()
await page.waitForTimeout(500)
check((await accent()) === OWN, 'the album’s colours show with the logo')
check((await cover.locator('img[src*="e2e-cover"]').count()) === 0, 'the cover still shows')

step('back to “Covers”: the cover again')
await pill.click()
await page.getByRole('menuitemradio', { name: 'Covers' }).click()
await cover.locator('img[src*="e2e-cover"]').waitFor()
await page.waitForFunction(() => !document.querySelector('[data-cover="now"] [data-no-cover]'))

step('“React to the music”: the mark touches the sides on the beat; off, it goes at its own speed again')
// Every song is a kick drum at 120 a minute for this step.
const drum = join(out, 'e2e-drum.wav')
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', "aevalsrc='0.8*sin(2*PI*60*t)*exp(-14*mod(t,0.5))':s=22050:d=60", drum])
const isSong = /\/playback\/[^/]+\/file/
await page.route(isSong, (route) => route.fulfill({ path: drum, contentType: 'audio/wav' }))
await open()
await player.getByRole('switch', { name: 'React to the music' }).focus()
await page.keyboard.press('Space')
await player.getByRole('button', { name: /^Play/ }).first().click()
const touches = await page.evaluate(async () => {
  const at = []
  const audio = document.querySelector('audio')
  document.addEventListener('no-cover-hit', () => audio.currentTime > 8 && at.push(audio.currentTime))
  await new Promise((done) => setTimeout(done, 26000))
  return at
})
const late = touches.map((at) => Math.abs(at / 0.5 - Math.round(at / 0.5)) * 0.5).sort((a, b) => a - b)
check(touches.length >= 5, `it touched only ${touches.length} sides`)
// By chance, half of them would be over 125 ms away.
check(late[Math.floor(late.length / 2)] < 0.07, `it doesn’t touch the sides on the beat (s away): ${late.map((s) => s.toFixed(3))}`)
check((await drift()) < 1, `across and down drifted apart as the pace changed: ${await drift()} ms apart`)
await player.getByRole('switch', { name: 'React to the music' }).focus()
await page.keyboard.press('Space')
await page.waitForFunction(() => document.querySelector('[data-cover="now"] .bounce').getAnimations({ subtree: true }).every((a) => a.playbackRate === 1))
console.log(`  ${touches.length} sides, ${(late[Math.floor(late.length / 2)] * 1000).toFixed(0)} ms from the beat`)
await page.unroute(isSong)

step('reduced motion: all still, the mark in the middle')
await page.emulateMedia({ reducedMotion: 'reduce' })
await open()
await screen.locator('img').waitFor()
await player.getByRole('button', { name: /^Play/ }).first().click()
await cover.locator('[data-no-cover="playing"]').waitFor()
const middle = await place()
check(Math.abs(middle.left - middle.right) < 0.01 && Math.abs(middle.top - middle.bottom) < 0.01, `the mark isn’t in the middle: ${JSON.stringify(middle)}`)
check((await screen.evaluate((el) => el.getAnimations({ subtree: true }).length)) === 0, 'it moves under reduced motion')
await page.emulateMedia({ reducedMotion: 'no-preference' })

step('Settings → Server: a file that isn’t a picture is refused, with the reason')
const settings = `${base}/server/${encodeURIComponent(serverKey)}/settings/server`
const section = page.locator('main')
const openSection = async () => {
  await page.goto(settings)
  await shown(page)
  await page.getByRole('button', { name: /Player logo/ }).click()
  await page.locator('[data-player-logo] img').waitFor()
}
await openSection()
check((await page.locator('[data-player-logo="lithium"]').count()) === 1, 'it doesn’t say Lithium’s logo is used')
const file = section.locator('input[type="file"]')
await file.setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: Buffer.from('not a picture') })
await page.getByRole('alert').filter({ hasText: /JPEG, PNG or WebP/ }).waitFor()

step('a wide logo with transparent margins: a spinner while it goes, then its preview')
const logo = join(out, 'e2e-logo.png')
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x2ecc71:s=300x100,format=rgba,pad=500:400:100:150:color=0x00000000', '-frames:v', '1', logo])
await page.route('**/api/v1/player/logo', async (route) => {
  if (route.request().method() === 'PUT') await new Promise((done) => setTimeout(done, 600))
  return route.fallback()
})
await file.setInputFiles(logo)
await page.getByRole('button', { name: /Use your own logo/ }).and(page.locator(':disabled')).locator('.animate-spin').waitFor()
await page.locator('[data-player-logo="own"] img').waitFor()
await page.screenshot({ path: join(out, 'no-cover-settings.png') })

step('it bounces in the player, in its own shape, touching the sides')
await open()
await screen.locator('img[src*="/player/logo/image"]').waitFor()
const own = await placeAt(5.44)
check(Math.abs(own.ratio - 3) < 0.05, `its shape changed: ${own.ratio}`)
check(Math.abs(own.right) < 0.005, `it doesn’t touch the right side: ${JSON.stringify(own)}`)
// It's green: so are the buttons and the smoke.
const green = (color) => {
  const [r, g, b] = color.match(/\d+/g).map(Number)
  return g > r + 40 && g > b + 40
}
await page.waitForFunction((lithium) => getComputedStyle(document.documentElement).getPropertyValue('--art-accent').trim() !== lithium, OWN)
check(green(await accent()), `the player doesn’t take the logo’s colour: ${await accent()}`)
const smoke = await player.locator('.smoke-light').first().evaluate((el) => getComputedStyle(el).backgroundColor)
check(green(smoke), `the smoke doesn’t take the logo’s colour: ${smoke}`)
await page.screenshot({ path: join(out, 'no-cover-own-logo.png') })

step('back to Lithium’s')
await openSection()
await page.getByRole('button', { name: /Use Lithium/ }).click()
await page.locator('[data-player-logo="lithium"] img').waitFor()
await open()
await screen.locator('img').waitFor()
check((await screen.locator('img[src*="/player/logo/image"]').count()) === 0, 'the server’s logo still shows')
await page.waitForFunction(() => document.querySelector('.smoke-light'))
check((await accent()) === OWN, `Lithium’s colours aren’t back: ${await accent()}`)

check(!errors.length, `errors on the page: ${errors.join('; ')}`)
writeFileSync(join(out, 'no-cover-player.txt'), 'passed\n')
await browser.close()
console.log('✓ no-cover-player')
