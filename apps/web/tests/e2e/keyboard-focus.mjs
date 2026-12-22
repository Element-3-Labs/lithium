// Keyboard and remote only: a new page focuses its first media; in a row of tiles Right and Left go
// tile by tile (scrolled-away ones too), stop at the row's end and never land on the buttons over it,
// Left leaves for the sidebar only from the first tile, Up reaches the buttons; Enter then Back puts
// focus back on the same tile (a later row, a tile scrolled out of view, a second copy of a title);
// the focus ring shows throughout; TV mode (`?tv=1`) starts on the first media and Escape goes back;
// Backspace goes back outside fields; in TV mode, movies, shows, albums and playlists open on Play, an
// artist on its first album, a settings page on its own control, and OK on Back leaves Back.
// Usage: BASE_URL=http://localhost:18802 BROWSERS=chrome,webkit OUT_DIR=… node tests/e2e/keyboard-focus.mjs
// The server has an `alex` / "a long password" owner and libraries Movies (3 movies), TV Shows and
// Music; the script adds a playlist of everything ("Everything", 15 entries) to Home for a long row.
import { mkdirSync } from 'node:fs'
import { chromium, webkit } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
const browsers = (process.env.BROWSERS ?? 'chrome,webkit').split(',')
mkdirSync(out, { recursive: true })

async function run(name) {
  const step = (text) => console.log(`• [${name}] ${text}`)
  const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  const errors = []
  // WebKit reports a cross-site request the page drops (Home's release calendar) as an error.
  page.on('pageerror', (e) => /access control checks/.test(e.message) || errors.push(e.message))

  /** What has focus: its link, its place among the links to the same page, its row and tile index. */
  const focused = (p = page) =>
    p.evaluate(() => {
      const a = document.activeElement
      const main = document.querySelector('main')
      const href = a?.getAttribute('href') ?? null
      const row = a?.closest('[data-nav-row]')
      return {
        tag: a?.tagName,
        href,
        label: (a?.getAttribute('aria-label') || a?.textContent || '').trim().slice(0, 40),
        nth: href ? [...main.querySelectorAll(`a[href="${CSS.escape(href)}"]`)].indexOf(a) : -1,
        media: !!a?.hasAttribute('data-media'),
        side: !!a?.closest('[data-nav-side]'),
        sideIndex: [...document.querySelectorAll('[data-nav-side] a[href], [data-nav-side] button')].indexOf(a),
        row: a?.closest('section')?.querySelector('h2')?.textContent ?? null,
        tile: row ? [...row.querySelectorAll('[data-media]')].indexOf(a) : -1,
        tiles: row ? row.querySelectorAll('[data-media]').length : 0,
      }
    })
  const show = (f) => `${f.tag} ${f.href ?? ''} "${f.label}" row=${f.row} tile=${f.tile}`
  /** The focused element shows a ring: a tile's poster has the outline, other controls their own outline or ring. */
  const ring = (p = page) =>
    p.evaluate(() => {
      const a = document.activeElement
      const s = getComputedStyle(a.hasAttribute('data-media') ? (a.querySelector(':scope > div') ?? a) : a)
      return (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== 'none'
    })
  const expectRing = async (where, p = page) => {
    if (!(await ring(p))) throw new Error(`no focus ring on ${where}: ${show(await focused(p))}`)
  }
  const press = async (key, p = page) => {
    await p.keyboard.press(key)
    // Smooth scrolling into view, and the tint following focus.
    await p.waitForTimeout(150)
  }
  /** Waits until focus is on the first media of the page. */
  const onFirstMedia = (p = page) =>
    p
      .waitForFunction(() => {
        const first = document.querySelector('main [data-media]')
        return first && document.activeElement === first
      }, null, { timeout: 10000 })
      .catch(async () => {
        throw new Error(`the page didn't focus its first media: ${show(await focused(p))}`)
      })
  /** Back to the page before: focus returns to `spot` (the same link, the same copy of it). */
  const backTo = async (spot, p = page) => {
    await p.goBack()
    await p
      .waitForFunction(({ href, nth }) => {
        const a = document.activeElement
        return a?.getAttribute('href') === href && [...document.querySelectorAll(`main a[href="${CSS.escape(href)}"]`)].indexOf(a) === nth
      }, spot, { timeout: 10000 })
      .catch(async () => {
        throw new Error(`Back didn't return focus to ${show(spot)} (copy ${spot.nth}): ${show(await focused(p))}`)
      })
    // The page's scroll comes back too, a moment later.
    await p
      .waitForFunction(() => {
        const r = document.activeElement.getBoundingClientRect()
        return r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth
      }, null, { timeout: 5000 })
      .catch(() => {
        throw new Error(`the tile focus came back to is off screen: ${show(spot)}`)
      })
  }
  /** Presses `key` until `done(focused)`, at most `max` times. */
  const until = async (key, done, max = 20) => {
    for (let i = 0; i < max; i++) {
      if (done(await focused())) return
      await press(key)
    }
    if (!done(await focused())) throw new Error(`${key} didn't get there: ${show(await focused())}`)
  }
  /** In the sidebar, Up or Down to its link named `label`. */
  const sideTo = async (label) => {
    const target = await page.evaluate((label) => [...document.querySelectorAll('[data-nav-side] a[href], [data-nav-side] button')].findIndex((a) => a.tagName === 'A' && (a.querySelector('span')?.firstChild?.textContent ?? a.textContent).trim() === label), label)
    if (target < 0) throw new Error(`no "${label}" in the sidebar`)
    for (let i = 0; i < 20; i++) {
      const at = await focused()
      if (!at.side) throw new Error(`focus left the sidebar: ${show(at)}`)
      if (at.sideIndex === target) return
      await press(at.sideIndex < target ? 'ArrowDown' : 'ArrowUp')
    }
    throw new Error(`"${label}" not reached in the sidebar: ${show(await focused())}`)
  }

  step('sign in; a playlist of everything goes on Home (a row longer than the screen)')
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)
  const made = await page.evaluate(async () => {
    const send = async (method, url, body) => {
      const r = await fetch(url, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      if (!r.ok) throw new Error(`${method} ${url}: ${r.status}`)
      return r.json()
    }
    const libraries = await (await fetch('/api/v1/libraries')).json()
    const ids = []
    for (const library of libraries) ids.push(...(await (await fetch(`/api/v1/libraries/${library.id}/items?limit=100`)).json()).items.map((i) => i.id))
    const playlist = await send('POST', '/api/v1/playlists', { name: 'Everything' })
    // Shows add their episodes, artists their songs.
    const { added } = await send('POST', `/api/v1/playlists/${playlist.id}/items`, { item_ids: ids })
    await send('PATCH', `/api/v1/playlists/${playlist.id}/me`, { on_home: true })
    return added
  })
  if (made < 12) throw new Error(`the playlist has only ${made} entries`)
  await page.reload()
  const everything = page.getByRole('region', { name: 'Everything', exact: true })
  await everything.locator('[data-media]').nth(made - 1).waitFor({ state: 'attached' })
  await page.getByRole('region', { name: 'Movies', exact: true }).locator('[data-media]').first().waitFor()

  step('the first arrow focuses the first media, with a ring')
  await press('ArrowDown')
  let f = await focused()
  if (!f.media || f.row !== 'Recently added' || f.tile !== 0) throw new Error(`the first arrow focused ${show(f)}`)
  await expectRing('the first media')

  step('in the long row, Right goes tile by tile (scrolled-away ones too) and stops at its end')
  await until('ArrowDown', (x) => x.row === 'Everything')
  await until('ArrowLeft', (x) => x.tile === 0)
  f = await focused()
  if (f.tiles !== made) throw new Error(`the row has ${f.tiles} tiles, not ${made}`)
  const offscreen = await everything.locator('[data-media]').evaluateAll((tiles) => tiles.filter((t) => t.getBoundingClientRect().left > innerWidth).length)
  if (!offscreen) throw new Error('every tile of the long row fits on screen: nothing to scroll to')
  for (let i = 1; i < made; i++) {
    await press('ArrowRight')
    f = await focused()
    if (f.row !== 'Everything' || f.tile !== i) throw new Error(`Right from tile ${i - 1} went to ${show(f)}`)
  }
  await expectRing('the last tile of the row')
  const last = await page.evaluate(() => {
    const r = document.activeElement.getBoundingClientRect()
    return r.left >= 0 && r.right <= innerWidth
  })
  if (!last) throw new Error('the last tile wasn’t scrolled into view')
  for (let i = 0; i < 2; i++) {
    await press('ArrowRight')
    f = await focused()
    if (f.row !== 'Everything' || f.tile !== made - 1) throw new Error(`Right at the row's end went to ${show(f)}`)
  }
  await page.screenshot({ path: `${out}/keyboard-focus-${name}-row-end.png` })

  step('Up from the row’s end reaches the buttons over it; Down comes back to the row')
  await press('ArrowUp')
  f = await focused()
  if (f.tag !== 'BUTTON' && f.tag !== 'A') throw new Error(`Up went to ${show(f)}`)
  if (f.media || !/^(Play Everything|Show all)$/.test(f.label)) throw new Error(`Up went to ${show(f)}, not the row's Play or Show all`)
  await expectRing(`the "${f.label}" button`)
  await press('ArrowDown')
  f = await focused()
  if (f.row !== 'Everything' || !f.media) throw new Error(`Down from the buttons went to ${show(f)}`)

  step('Left goes back through every tile, then to the sidebar')
  await until('ArrowRight', (x) => x.tile === made - 1)
  for (let i = made - 2; i >= 0; i--) {
    await press('ArrowLeft')
    f = await focused()
    if (f.row !== 'Everything' || f.tile !== i) throw new Error(`Left from tile ${i + 1} went to ${show(f)}`)
  }
  await press('ArrowLeft')
  f = await focused()
  if (!f.side) throw new Error(`Left from the first tile went to ${show(f)}, not the sidebar`)
  await expectRing('the sidebar')

  step('a library opened from the sidebar focuses its first media')
  await sideTo('Movies')
  await press('Enter')
  await page.waitForURL(/\/libraries\//)
  await shown(page)
  await onFirstMedia()
  await expectRing('the library’s first media')

  step('in the library, Right moves to the next title; Enter then Back returns to it')
  const first = await focused()
  await press('ArrowRight')
  f = await focused()
  if (!f.media || f.href === first.href) throw new Error(`Right in the library went to ${show(f)}`)
  await press('Enter')
  await page.waitForURL(`${base}${f.href}`)
  await shown(page)
  await page.waitForTimeout(800)
  await backTo(f)
  await expectRing('the library tile after Back')

  step('Home from the sidebar focuses its first media')
  await until('ArrowLeft', (x) => x.side)
  await sideTo('Home')
  await press('Enter')
  await page.waitForURL(`${base}/`)
  await shown(page)
  // Also when a lower row (the playlist's) loads before the ones above it.
  await onFirstMedia()
  await expectRing('Home’s first media')

  step('Enter on a tile scrolled out of view, then Back: focus returns to that same tile (a second copy of its link)')
  // Home loads its rows again: Down can't reach the playlist's before it's there (slow runners).
  await everything.locator('[data-media]').first().waitFor()
  await until('ArrowDown', (x) => x.row === 'Everything')
  await until('ArrowLeft', (x) => x.tile === 0)
  // The first tile out of view whose link shows earlier on the page too (an album's second song, a title in Recently added).
  const far = await everything.locator('[data-media]').evaluateAll((tiles) =>
    tiles.findIndex((t) => t.getBoundingClientRect().left > innerWidth && [...document.querySelectorAll(`main a[href="${CSS.escape(t.getAttribute('href'))}"]`)].indexOf(t) > 0),
  )
  if (far < 0) throw new Error('no tile out of view repeats a link shown before it')
  await until('ArrowRight', (x) => x.tile === far)
  f = await focused()
  await press('Enter')
  await page.waitForURL(/\/title\//)
  await shown(page)
  await page.waitForTimeout(800)
  await backTo(f)
  await expectRing('the tile after Back')

  step('the same title in a later row (its second copy on Home): Back returns to that copy')
  // The playlist rows (Everything) come last on Home: Movies is above them.
  await until('ArrowUp', (x) => x.row === 'Movies')
  await until('ArrowLeft', (x) => x.tile === 0)
  f = await focused()
  if (f.nth < 1) throw new Error(`the Movies row's first title isn't a second copy: ${show(f)}`)
  await press('Enter')
  await page.waitForURL(`${base}${f.href}`)
  await shown(page)
  await page.waitForTimeout(800)
  await backTo(f)
  await expectRing('the later row’s tile after Back')
  await page.screenshot({ path: `${out}/keyboard-focus-${name}-back.png` })

  step('TV mode: Home starts on its first media; Right, Enter, then Escape (Back) returns to Home on that same tile; Escape on Home goes back to its first media')
  const tv = await context.newPage()
  tv.on('pageerror', (e) => /access control checks/.test(e.message) || errors.push(e.message))
  await tv.goto(`${base}/?tv=1`)
  if (!(await tv.evaluate(() => document.documentElement.classList.contains('tv')))) throw new Error('?tv=1 didn’t turn on TV mode')
  // Home's own rows load after the libraries' rows: focus moves up to them, so wait for them before a key takes over.
  await tv.getByRole('region', { name: 'Recently added', exact: true }).locator('[data-media]').first().waitFor({ timeout: 10000 })
  await onFirstMedia(tv)
  await press('ArrowRight', tv)
  f = await focused(tv)
  if (!f.media || f.tile !== 1) throw new Error(`Right in TV mode went to ${show(f)}`)
  await expectRing('a tile in TV mode', tv)
  await press('Enter', tv)
  await tv.waitForURL(/\/title\//)
  await shown(tv)
  await tv.waitForTimeout(800)
  // Back is the page before: Home, on the tile that was opened.
  await tv.keyboard.press('Escape')
  await tv.waitForURL((u) => u.pathname === '/')
  await tv.waitForFunction(() => document.activeElement?.closest('[data-media]'), null, { timeout: 10000 }).catch(() => {})
  f = await focused(tv)
  if (!f.media || f.tile !== 1) throw new Error(`Back to Home in TV mode focused ${show(f)}, not the tile opened`)
  // On Home, Back goes back to its top: the first media.
  await tv.keyboard.press('Escape')
  if (new URL(tv.url()).pathname !== '/') throw new Error(`Escape on the TV's Home left it: ${tv.url()}`)
  await onFirstMedia(tv)
  await tv.screenshot({ path: `${out}/keyboard-focus-${name}-tv.png` })

  step('TV mode: each page starts where it should (Play, the first album, a settings page’s own control), never on Back')
  /** Waits until focus is where `test` says, else fails with what has it. */
  const startsOn = (what, test) =>
    tv.waitForFunction(test, null, { timeout: 10000 }).catch(async () => {
      throw new Error(`${what} didn't start where it should: ${show(await focused(tv))}`)
    })
  const onPlay = () => {
    const a = document.activeElement
    return a?.tagName === 'BUTTON' && !!a.querySelector('svg.lucide-play') && !a.closest('[data-back]')
  }
  const sideHref = (label) => tv.evaluate((label) => [...document.querySelectorAll('[data-nav-side] a[href]')].find((a) => (a.querySelector('span')?.firstChild?.textContent ?? a.textContent).trim() === label)?.getAttribute('href'), label)
  const firstTile = async (href) => {
    await tv.goto(base + href)
    await onFirstMedia(tv)
    return (await focused(tv)).href
  }
  const [movies, shows, music] = [await sideHref('Movies'), await sideHref('TV Shows'), await sideHref('Music')]
  if (!movies || !shows || !music) throw new Error(`the sidebar lacks a library: ${movies} ${shows} ${music}`)
  await tv.goto(base + (await firstTile(movies)))
  await startsOn('a movie', onPlay)
  await tv.goto(base + (await firstTile(shows)))
  await startsOn('a show', onPlay)
  await tv.goto(base + (await firstTile(music)))
  await startsOn('an artist', () => !!document.activeElement?.closest('main [data-media]'))
  const album = (await focused(tv)).href
  await tv.goto(base + album)
  await startsOn('an album', onPlay)
  await tv.goto(`${base}/playlists`)
  await onFirstMedia(tv)
  // "Everything" (Favorites and Later are empty: their Play is off, and they start on their first button).
  await tv.goto(base + (await tv.locator('main a[data-media]:not([inert] a)', { hasText: 'Everything' }).first().getAttribute('href')))
  await startsOn('a playlist', onPlay)
  await tv.goto(`${base}/settings/notifications`)
  await startsOn('the notifications settings', () => document.activeElement?.getAttribute('role') === 'switch')

  step('TV mode: OK on Back goes back, and focus leaves Back for the page before')
  await tv.goto(base + movies)
  await onFirstMedia(tv)
  await press('Enter', tv)
  await tv.waitForURL(/\/title\//)
  await shown(tv)
  await startsOn('the movie opened from the library', onPlay)
  for (let i = 0; i < 6 && !(await tv.evaluate(() => !!document.activeElement?.closest('[data-back]'))); i++) await press('ArrowUp', tv)
  if (!(await tv.evaluate(() => !!document.activeElement?.closest('[data-back]')))) throw new Error(`Up from Play didn't reach Back: ${show(await focused(tv))}`)
  await press('Enter', tv)
  await tv.waitForURL(`${base}${movies}`)
  await shown(tv)
  await startsOn('the library after Back', () => !!document.activeElement?.closest('main [data-media]'))

  step('Backspace goes back from a page, but only deletes in a field')
  await page.goto(`${base}/settings`)
  const before = page.url()
  await page.getByRole('link', { name: 'Languages', exact: true }).first().click()
  await page.waitForURL(`${base}/settings/languages`)
  await shown(page)
  await page.evaluate(() => document.activeElement?.blur())
  await page.keyboard.press('Backspace')
  await page.waitForURL(before)
  await shown(page)
  await page.locator('main').getByRole('button', { name: /^Profile/ }).first().click()
  const field = page.getByLabel('Name')
  await field.fill('Alex')
  await field.press('Backspace')
  if ((await field.inputValue()) !== 'Ale' || page.url() !== before) throw new Error(`Backspace in a field: "${await field.inputValue()}" at ${page.url()}`)

  if (errors.length) throw new Error(`page errors:\n${errors.join('\n')}`)
  console.log(`✓ [${name}] keyboard focus test passed`)
  await browser.close()
}

for (const name of browsers) await run(name)
