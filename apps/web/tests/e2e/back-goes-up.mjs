// Back goes up, wherever the person came from: an album to its artist, its library, then Home; an
// episode to its season, its show, its library, then Home; never out of Home. Pages kept under the
// shown one come back as they were (no reload), on a desktop window and an iPad-sized one; a trackpad's
// two-finger swipe right goes back too, and left forward again. A link
// straight to an album has Back too, and a track's menu goes to its artist.
// Usage: BASE_URL=http://localhost:18802 OUT_DIR=… node tests/e2e/back-goes-up.mjs
// The server is the golden fixture: an `alex` owner, Music (Daft Punk, Discovery) and TV Shows (Breaking Bad, season 1).
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { shown as pageShown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
mkdirSync(out, { recursive: true })

/** The page being walked, for a screenshot when a step fails. */
let shown = null

async function run(name, viewport) {
  const step = (text) => console.log(`• [${name}] ${text}`)
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  const page = await browser.newPage({ viewport })
  shown = page
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await pageShown(page)

  const top = () => page.locator('[data-page-top]')
  /** The shown page's heading, once its slide is over. */
  const heading = async () => {
    await page.waitForFunction(() => {
      const shown = document.querySelector('[data-page-top]')
      return shown && shown.getAnimations().every((a) => a.playState !== 'running')
    })
    return (await top().locator('h1').first().textContent({ timeout: 10000 }))?.trim()
  }
  const expectHeading = async (want, at) => {
    await page.waitForFunction((w) => document.querySelector('[data-page-top] h1')?.textContent?.trim() === w, want, { timeout: 10000 }).catch(() => {})
    const got = await heading()
    if (got !== want) throw new Error(`${at}: expected “${want}”, the page shows “${got}” (${page.url()})`)
  }
  /** Opens what `target` names on the shown page, once that page has arrived. */
  const open = async (target) => {
    const before = page.url()
    await page.evaluate(() => document.querySelector('[data-page-top]')?.setAttribute('data-was', ''))
    await target.click()
    await page.waitForFunction((was) => {
      const shown = document.querySelector('[data-page-top]')
      return location.href !== was && shown && !shown.hasAttribute('data-was') && shown.getAttribute('data-path') === location.pathname && shown.getAnimations().every((a) => a.playState !== 'running')
    }, before)
  }
  const escape = async () => {
    // Keys land on the page, not in a field.
    await page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : null))
    await page.keyboard.press('Escape')
  }

  step('an album opened from a Home row: Back goes to its artist, the Music library, then Home, and stays there')
  const album = () => page.locator('[data-page-top] [data-media][href^="/title/mb-"]').filter({ hasText: 'Discovery' }).first()
  await album().waitFor()
  const href = await album().getAttribute('href')
  await open(album())
  await expectHeading('Discovery', 'the album')
  await escape()
  await expectHeading('Daft Punk', 'Back from the album')
  await escape()
  await expectHeading('Music', 'Back from the artist')
  await escape()
  await page.waitForURL(`${base}/`)
  await pageShown(page)
  await escape()
  await page.waitForTimeout(500)
  if (page.url() !== `${base}/`) throw new Error(`Back on Home left it: ${page.url()}`)

  step('a library kept under a title comes back as it was: same page, same scroll, no reload')
  await page.goto(`${base}/video`)
  await open(page.locator('main').getByRole('link', { name: /^TV Shows/ }).first())
  const library = page.url()
  await page.evaluate(() => {
    document.querySelector('[data-page-top]')?.setAttribute('data-kept-check', '')
    scrollTo(0, 120)
  })
  const scrolled = await page.evaluate(() => scrollY)
  let reloaded = 0
  page.on('request', (r) => /\/libraries\/\d+\/items|\/items\?/.test(r.url()) && reloaded++)
  await open(top().locator('[data-media]').filter({ hasText: 'Breaking Bad' }).first())
  await expectHeading('Breaking Bad', 'the show')
  reloaded = 0
  await top().getByRole('button', { name: 'Back' }).click()
  await page.waitForURL(library)
  await pageShown(page)
  await heading()
  if (!(await page.evaluate(() => document.querySelector('[data-page-top]')?.hasAttribute('data-kept-check')))) throw new Error('the library page was made again, not kept')
  if (reloaded) throw new Error(`the library loaded its titles again (${reloaded} requests)`)
  const y = await page.evaluate(() => scrollY)
  if (Math.abs(y - scrolled) > 2) throw new Error(`the library came back at ${y}px, it was left at ${scrolled}px`)

  step('a trackpad swipe right: a short one does nothing, a longer one goes back to the kept library')
  await open(top().locator('[data-media]').filter({ hasText: 'Breaking Bad' }).first())
  const show = page.url()
  await page.mouse.move(800, 500)
  for (let i = 0; i < 3; i++) await page.mouse.wheel(-20, 0)
  await page.waitForTimeout(600)
  if (page.url() !== show) throw new Error(`a short swipe went back: ${page.url()}`)
  for (let i = 0; i < 12; i++) await page.mouse.wheel(-60, 0)
  await page.waitForURL(library)
  await pageShown(page)
  await heading()
  if (!(await page.evaluate(() => document.querySelector('[data-page-top]')?.hasAttribute('data-kept-check')))) throw new Error('the swipe made the library again')
  await page.waitForTimeout(400)
  // Two fingers to the left: forward again to the show.
  for (let i = 0; i < 4; i++) await page.mouse.wheel(40, 0)
  await page.waitForURL(show)
  await pageShown(page)
  await expectHeading('Breaking Bad', 'forward again with two fingers')
  await page.waitForTimeout(400)
  await escape()
  await page.waitForURL(library)
  await pageShown(page)

  step('beside the phone, a page change is a quick cross-fade: nothing slides, no poster flies')
  const changes = page.evaluate(
    () =>
      new Promise((done) => {
        const seen = { fade: 0, moves: 0 }
        const look = () => {
          for (const a of document.getAnimations()) {
            const pseudo = String(a.effect?.pseudoElement ?? '')
            if (pseudo === '::view-transition-new(root)') seen.fade = a.effect.getTiming().duration
            if (!pseudo && a.effect?.target?.hasAttribute?.('data-page')) seen.moves++
            if (pseudo.includes('(poster)')) seen.moves++
          }
        }
        const timer = setInterval(look, 16)
        setTimeout(() => (clearInterval(timer), done(seen)), 1500)
      }),
  )
  await top().locator('[data-media]').filter({ hasText: 'Breaking Bad' }).first().click()
  await page.waitForURL(show)
  await pageShown(page)
  const seen = await changes
  if (seen.fade !== 150 || seen.moves) throw new Error(`expected a 150 ms cross-fade and nothing moving: ${JSON.stringify(seen)}`)
  await escape()
  await page.waitForURL(library)
  await pageShown(page)

  step('an episode: Back goes to its season, the show, the TV Shows library, then Home')
  await open(top().locator('[data-media]').filter({ hasText: 'Breaking Bad' }).first())
  await open(top().locator('a[href*="/title/"]').filter({ hasText: /Season 1/ }).first())
  await expectHeading('Season 1', 'the season')
  await open(top().locator('a[href*="/title/"]').filter({ hasText: /Pilot|Episode 1|S01E01/ }).first())
  await page.screenshot({ path: `${out}/back-goes-up-${name}-episode.png` })
  await escape()
  await expectHeading('Season 1', 'Back from the episode')
  await escape()
  await expectHeading('Breaking Bad', 'Back from the season')
  await escape()
  await expectHeading('TV Shows', 'Back from the show')
  await page.screenshot({ path: `${out}/back-goes-up-${name}-library.png` })
  await escape()
  await page.waitForURL(`${base}/`)
  await pageShown(page)

  step('a link straight to the album shows Back, which goes to the artist')
  await page.goto(`${base}${href}`)
  await expectHeading('Discovery', 'the album, opened straight')
  await top().getByRole('button', { name: 'Back' }).click()
  await expectHeading('Daft Punk', 'Back from the album opened straight')

  step('a track’s menu goes to its artist')
  await page.goto(`${base}${href}`)
  await expectHeading('Discovery', 'the album again')
  await top().locator('[role="row"], li').filter({ hasText: 'One More Time' }).first().click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Go to artist' }).click()
  await expectHeading('Daft Punk', 'Go to artist')

  if (errors.length) throw new Error(`page errors: ${errors.join('; ')}`)
  await browser.close()
}

/** `run`, with what the page showed when it failed. */
async function walk(name, viewport) {
  try {
    await run(name, viewport)
  } catch (e) {
    await shown?.screenshot({ path: `${out}/back-goes-up-${name}-failed.png` }).catch(() => {})
    console.log(`  (the page then: ${out}/back-goes-up-${name}-failed.png)`)
    throw e
  }
}

await walk('desktop', { width: 1440, height: 900 })
await walk('ipad', { width: 1024, height: 1366 })
console.log('back-goes-up: ok')
