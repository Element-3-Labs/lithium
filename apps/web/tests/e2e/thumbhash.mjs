// Posters and backdrops show their blurred copy (ThumbHash) until they have loaded: in a library's grid, on a title's
// page (its backdrop too) and for an episode's frame once it was made; the picture then shows alone. One that fails
// leaves the tile's own background. On a slow computer, a page of blurs never holds a frame for long.
// Usage: BASE_URL=… OUT_DIR=… node tests/e2e/thumbhash.mjs   (the golden fixture, owner `alex`)
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { session, waitIdle } from './fixture.mjs'
import { shown } from './lib/pages.mjs'
import { signIn, until } from './lib/torrents.mjs'

const base = process.env.BASE_URL
const out = process.env.OUT_DIR ?? '.impeccable/review'
const step = (text) => console.log(`• ${text}`)
const fail = (message) => {
  throw new Error(message)
}
const ff = (...args) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', ...args])

/** The full colour at `hue` degrees (0 red, 240 blue), as FFmpeg writes it. */
const colour = (hue) => `0x${[0, 8, 4].map((n) => (n + hue / 30) % 12).map((k) => Math.round(255 * (0.5 - 0.5 * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0')).join('')}`

// 40 films, the first's poster red above and blue below, each other's in its own colours (no blur is shared), and one episode with a video to take a frame from.
const films = join(out, 'blur-films')
mkdirSync(films, { recursive: true })
const clip = join(out, 'clip.mp4')
ff('-i', 'color=c=0x20c040:s=320x180:d=5:r=10', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', clip)
ff('-i', 'color=c=orange:s=1280x720', '-frames:v', '1', join(out, 'fanart.jpg'))
for (let n = 1; n <= 40; n++) {
  const name = `Blur ${String(n).padStart(2, '0')} (2001)`
  mkdirSync(join(films, name))
  copyFileSync(clip, join(films, name, `${name}.mp4`))
  copyFileSync(join(out, 'fanart.jpg'), join(films, name, 'fanart.jpg'))
  // Only a fill and a box: Ubuntu's FFmpeg 6.1 (CI) crashed stacking two pictures and turning their hue.
  ff('-i', `color=c=${colour(n * 9 - 9)}:s=300x448,drawbox=y=224:h=224:color=${colour(n * 9 + 231)}:t=fill`, '-frames:v', '1', join(films, name, 'poster.jpg'))
}
const season = join(out, 'blur-shows', 'Green Hours', 'Season 1')
mkdirSync(season, { recursive: true })
copyFileSync(clip, join(season, 'Green Hours - S01E01.mp4'))

const api = await session(base)
const key = (await (await fetch(`${base}/api/v1/health`)).json()).public_key
const library = await api.post('/libraries', { name: 'Blurs', kind: 'movies', folders: [films] })
const shows = await api.post('/libraries', { name: 'Hours', kind: 'shows', folders: [join(out, 'blur-shows')] })
const all = async (id) => (await api.get(`/libraries/${id}/items?limit=50`)).items
await until('the films have their hashes', async () => {
  const items = await all(library.id)
  return items.length === 40 && items.every((i) => /&h=/.test(i.poster_url) && /&h=/.test(i.backdrop_url))
}, 120_000)
await waitIdle(api, { metadata: false })
const film = (await all(library.id))[0]
const page$ = (id) => `${base}/title/s-${encodeURIComponent(key)}-${id}`
const grid = `${base}/libraries/${encodeURIComponent(key)}/${library.id}`

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const errors = []
let page
try {
  page = await signIn(browser, base, errors)
  const main = page.getByRole('main')
  // Pictures wait (`hold`), fail, or go through.
  let hold = true
  let broken = false
  const held = []
  await page.route('**/api/v1/items/*/images/**', (route) => {
    if (new URL(route.request().url()).searchParams.has('h')) errors.push(`the hash was sent: ${route.request().url()}`)
    if (broken) return route.fulfill({ status: 404 })
    if (hold) return void held.push(route)
    return route.continue()
  })
  const release = async () => {
    hold = false
    await Promise.all(held.splice(0).map((r) => r.continue().catch(() => {})))
  }
  const blurs = (where) => where.locator('[data-thumbhash]')
  /** How many blurs are on the screen (further down, pictures wait for the scroll, blurred). */
  const onScreen = (where) => blurs(where).evaluateAll((all) => all.filter((e) => e.getBoundingClientRect().top < innerHeight).length)
  /** The colours of the blur at the top and the bottom. */
  const colours = (blur) =>
    blur.evaluate(async (element) => {
      const image = new Image()
      image.src = getComputedStyle(element).backgroundImage.slice(5, -2)
      await image.decode()
      const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height })
      const context = canvas.getContext('2d')
      context.drawImage(image, 0, 0)
      const at = (y) => [...context.getImageData(image.width >> 1, y, 1, 1).data]
      const box = element.getBoundingClientRect()
      return { top: at(2), bottom: at(image.height - 3), box: [box.width, box.height] }
    })

  step('the grid shows each poster’s blurred copy while the pictures are on their way')
  await page.goto(grid)
  await shown(page)
  const tile = main.getByRole('link', { name: /Blur 01/ }).first()
  await blurs(tile).first().waitFor()
  const { top, bottom, box } = await colours(blurs(tile).first())
  if (!(top[0] > 150 && top[2] < 110 && bottom[2] > 150 && bottom[0] < 110)) fail(`not the poster's colours: ${top} / ${bottom}`)
  if (box[0] < 60 || Math.abs(box[1] / box[0] - 1.5) > 0.1) fail(`the blur isn't the tile's size: ${box}`)
  await page.screenshot({ path: `${out}/thumbhash-grid.png` })

  step('the posters arrive: they show alone')
  await release()
  await until('no blur is left', async () => (await onScreen(main)) === 0)
  if (!(await tile.locator('img').first().evaluate((i) => i.complete && i.naturalWidth > 0))) fail('the poster isn’t there')

  step('a title’s page: its backdrop and its cover')
  hold = true
  await page.goto(page$(film.id))
  await shown(page)
  await blurs(page.locator('[data-backdrop=page]')).first().waitFor()
  await blurs(main).first().waitFor()
  const opacity = await blurs(page.locator('[data-backdrop=page]')).first().evaluate((e) => Number(getComputedStyle(e).opacity))
  if (!opacity) fail('the backdrop’s blur is hidden')
  await page.screenshot({ path: `${out}/thumbhash-title.png` })
  await release()
  await until('the page’s pictures show alone', async () => (await onScreen(page.locator('body'))) === 0)

  step('pictures that can’t be had leave no blur behind')
  broken = true
  await page.goto(grid)
  await shown(page)
  await tile.waitFor()
  await until('the blurs go', async () => (await onScreen(main)) === 0 && (await tile.locator('img').count()) === 0)
  broken = false

  step('an episode’s frame has its blur once it was shown')
  const show = await until('the show is scanned', async () => (await all(shows.id))[0])
  const [s1] = await api.get(`/items/${show.id}/children`)
  const episode = async () => (await api.get(`/items/${s1.id}/children`))[0]
  if (/&h=/.test((await episode()).poster_url)) fail('a frame not made yet has a hash')
  await fetch(`${base}${(await episode()).poster_url}&width=320`, { headers: { authorization: `Bearer ${api.token}` } })
  await until('the frame has its hash', async () => /&h=/.test((await episode()).poster_url))

  step('on a computer 6 times slower, the blurs hold no frame for long')
  hold = true
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 })
  await page.addInitScript(() => {
    // The time spent in each frame's callbacks: the blurs are made there.
    window.slices = []
    const ask = window.requestAnimationFrame.bind(window)
    window.requestAnimationFrame = (run) =>
      ask((at) => {
        const start = performance.now()
        run(at)
        if (run.name === 'makeBlurs' || /thumb|performance\.now\(\)/.test(String(run))) window.slices.push(performance.now() - start)
      })
  })
  await page.goto(grid)
  await shown(page)
  await until('the blurs show', async () => (await blurs(main).count()) > 10)
  const slices = await page.evaluate(() => window.slices)
  console.log(`  longest slice: ${Math.max(...slices).toFixed(1)} ms of ${slices.length}`)
  const kinds = await blurs(main).evaluateAll((all) => new Set(all.map((e) => e.style.backgroundImage)).size)
  if (!slices.length || kinds < 10) fail(`too little to measure: ${kinds} different blurs`)
  if (Math.max(...slices) > 50) fail('making blurs held a frame')
  await release()

  if (errors.length) fail(`page errors: ${errors.join(' | ')}`)
  step('done')
} catch (e) {
  await page?.screenshot({ path: `${out}/thumbhash-failed.png`, fullPage: true }).catch(() => {})
  throw e
} finally {
  await browser.close()
}
