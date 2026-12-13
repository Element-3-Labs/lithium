// The command palettes: Cmd/Ctrl+P finds (titles, places, keyboard, Recent, the Search row), with Shift the actions; TV mode.
// Usage: BASE_URL=http://localhost:18890 TITLE="Test Pattern" ALBUM="Origin of Symmetry" BROWSER=chrome|webkit OUT_DIR=… node tests/e2e/palette.mjs
// The server has a movie titled TITLE and the owner `alex` ("a long password").
import { mkdirSync } from 'node:fs'
import { chromium, webkit } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18880'
const title = process.env.TITLE ?? 'Test Pattern'
/** An album (optional): its page, its tracks and the music bar get tested too. */
const album = process.env.ALBUM
const out = process.env.OUT_DIR ?? '.impeccable/review'
const engine = process.env.BROWSER === 'webkit' ? 'webkit' : 'chrome'
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• [${engine}] ${text}`)

const browser = engine === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.on('pageerror', (e) => console.error(e.message))
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)
  const mod = await page.evaluate(() => (/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? 'Meta' : 'Control'))
  const palette = page.getByRole('dialog', { name: /^(Search or jump to|Actions)$/ })
  const input = palette.getByRole('combobox')
  const open = async (actions = false) => {
    // The layout (and the shortcut) is there once the sidebar's entry is; an open palette hides it.
    if (!(await palette.count())) await page.getByRole('button', { name: 'Search or jump to' }).waitFor()
    await page.keyboard.press(actions ? `${mod}+Shift+p` : `${mod}+p`)
    await page.getByRole('combobox', { name: actions ? 'Actions' : 'Search or jump to' }).waitFor()
  }
  const openActions = () => open(true)

  step('Cmd/Ctrl+P opens it from a text field; Esc closes it and gives focus back')
  await page.goto(`${base}/search`)
  const field = page.getByRole('searchbox').or(page.getByPlaceholder(/search/i)).first()
  await field.click()
  await open()
  if (!(await input.evaluate((el) => el === document.activeElement))) throw new Error('the input is not focused')
  await page.screenshot({ path: `${out}/palette-${engine}-empty.png` })
  await page.keyboard.press('Escape')
  await palette.waitFor({ state: 'detached' })
  // The dialog gives focus back just after it leaves the page.
  await (await field.elementHandle()).waitForElementState('stable')
  await page.waitForFunction((el) => el === document.activeElement, await field.elementHandle(), { timeout: 2000 }).catch(() => {
    throw new Error('focus did not come back to the field')
  })

  step('a title by name, Enter opens it')
  await page.goto(`${base}/`)
  await open()
  await input.fill(title.slice(0, 4).toLowerCase())
  const titleRow = palette.getByRole('option', { name: new RegExp(title) })
  await titleRow.waitFor()
  await page.screenshot({ path: `${out}/palette-${engine}-titles.png` })
  // The first row is the title (Titles come first).
  if ((await palette.getByRole('option').first().getAttribute('aria-selected')) !== 'true') throw new Error('the first row is not selected')
  await page.keyboard.press('Enter')
  await page.getByRole('heading', { name: title }).waitFor()

  step('Recent lists it, a place opens by a few letters, arrows wrap')
  await open()
  await palette.getByRole('group', { name: 'Recent' }).getByRole('option', { name: new RegExp(title) }).waitFor()
  await input.fill('dl set')
  await palette.getByRole('option', { name: /Download settings/ }).waitFor()
  const rows = await palette.getByRole('option').count()
  await page.keyboard.press('ArrowUp')
  if ((await palette.getByRole('option').nth(rows - 1).getAttribute('aria-selected')) !== 'true') throw new Error('Up from the first row did not wrap to the last')
  await page.keyboard.press('ArrowDown')
  await palette.getByRole('option', { name: /Download settings/ }).click()
  await page.waitForURL(/\/settings\/downloads$/)
  await shown(page)

  step('Find has no actions; Shift switches to the actions, its shortcut again closes them')
  await open()
  await palette.getByRole('group', { name: 'Recent' }).waitFor()
  if (await palette.getByRole('group', { name: 'Actions' }).count()) throw new Error('Find lists actions')
  await input.fill('sign out')
  await palette.getByRole('option', { name: /^Search for/ }).waitFor()
  if (await palette.getByRole('option', { name: 'Sign out', exact: true }).count()) throw new Error('Find offers Sign out')
  await openActions()
  await palette.getByRole('group', { name: 'Actions' }).getByRole('option', { name: 'Sign out' }).waitFor()
  if ((await input.inputValue()) !== '') throw new Error('the actions palette kept the text')
  await page.screenshot({ path: `${out}/palette-${engine}-global-actions.png` })
  await page.keyboard.press(`${mod}+Shift+p`)
  await palette.waitFor({ state: 'detached' })

  step('the last row opens the Search page with the text')
  await open()
  await input.fill('zzz nothing')
  await palette.getByRole('option', { name: 'Search for “zzz nothing”' }).click()
  await page.waitForURL(/\/search\?q=zzz(\+|%20)nothing/)
  await shown(page)

  if (album) {
    const bar = page.getByRole('region', { name: /^Now playing: / })
    const run = async (text, row, actions = false) => {
      await open(actions)
      await input.fill(text)
      const option = palette.getByRole('option', { name: row })
      await option.waitFor()
      await option.click()
    }

    step('on the album, "Shuffle <album>" plays it')
    const albumId = await page.evaluate(async (name) => {
      const found = await (await fetch(`/api/v1/search/everything?q=${encodeURIComponent(name)}`)).json()
      return found.items.find((f) => f.item.kind === 'album').item.id
    }, album)
    await page.goto(`${base}/items/${albumId}`)
    await page.getByRole('heading', { name: album }).waitFor()
    await openActions()
    await palette.getByRole('group', { name: album }).getByRole('option', { name: `Shuffle ${album}` }).click()
    await bar.waitFor()

    step('→ on the album under Recent lists its actions; ← goes back')
    await open()
    const recentAlbum = palette.getByRole('group', { name: 'Recent' }).getByRole('option', { name: new RegExp(album) })
    await recentAlbum.hover()
    await input.press('ArrowRight')
    const actions = palette.getByRole('group', { name: album, exact: true })
    await actions.getByRole('option', { name: 'Add to queue' }).waitFor()
    await actions.getByRole('option', { name: 'Shuffle' }).waitFor()
    await input.press('ArrowLeft')
    await palette.getByRole('group', { name: 'Recent' }).waitFor()
    await page.keyboard.press('Escape')

    step('"Next track" from the palette moves on')
    const before = await bar.getAttribute('aria-label')
    await run('next tr', 'Next track', true)
    await page.waitForFunction((was) => document.querySelector('[role=region][aria-label^="Now playing: "]')?.getAttribute('aria-label') !== was, before)

    step('"play <album>" from Home plays it; → on a result lists its actions')
    await page.goto(`${base}/`)
    await run(`play ${album.slice(0, 6)}`, `Play ${album}`)
    await bar.waitFor()
    await open()
    await input.fill(album.slice(0, 6))
    const result = palette.getByRole('option', { name: new RegExp(`^${album}`) }).first()
    await result.waitFor()
    await result.hover()
    await input.press('End')
    await input.press('ArrowRight')
    await palette.getByRole('group', { name: album, exact: true }).getByRole('option', { name: 'Add to queue' }).waitFor()
    await page.screenshot({ path: `${out}/palette-${engine}-actions.png` })
    await page.keyboard.press('ArrowLeft')
    await palette.getByRole('group', { name: 'Albums & tracks' }).waitFor()
    await page.keyboard.press('Escape')

    step('"Unwatched Movies" opens the filtered library')
    await run('unwatched mov', 'Unwatched Movies')
    await page.waitForURL(/\/libraries\/.+\?unwatched=1$/)
    await shown(page)

    step('in the video player: "Subtitles: Off", and focus back to the player')
    await page.goto(`${base}/`)
    await run(title.slice(0, 4).toLowerCase(), new RegExp(title))
    await page.getByRole('heading', { name: title }).waitFor()
    await page.getByRole('button', { name: /^(Resume|Play)( |$)/ }).first().click()
    const player = page.getByRole('dialog', { name: /^Playing / })
    await player.waitFor()
    // Subtitles on from the palette first (the movie's aren't on by default)…
    await openActions()
    await palette.getByRole('option', { name: /^Subtitles: (?!Off)/ }).first().click()
    await page.waitForFunction(() => [...(document.querySelector('video')?.textTracks ?? [])].some((t) => t.mode === 'showing'), null, { timeout: 15_000 })
    // …then off.
    await openActions()
    await page.screenshot({ path: `${out}/palette-${engine}-player.png` })
    await palette.getByRole('option', { name: 'Subtitles: Off' }).click()
    await palette.waitFor({ state: 'detached' })
    await page.waitForFunction(() => [...document.querySelector('video').textTracks].every((t) => t.mode !== 'showing'))
    await page.waitForFunction(() => document.querySelector('[role=dialog][aria-label^="Playing "]')?.contains(document.activeElement))
    await page.keyboard.press('Escape')
  }

  step('no palette in TV mode')
  await page.evaluate(() => document.documentElement.classList.add('tv'))
  await page.keyboard.press(`${mod}+p`)
  await page.waitForTimeout(300)
  if (await palette.count()) throw new Error('the palette opened in TV mode')
  console.log(`palette (${engine}): all passed`)
} finally {
  await browser.close()
}
