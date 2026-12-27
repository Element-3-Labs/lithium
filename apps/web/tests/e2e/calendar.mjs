// Calendar: Rita opens Calendar from the nav (Only my libraries is on), switches it off to see
// everything coming out (a strip of day columns that slides sideways, each day scrolling on its own), goes to next week, opens a title no server has and finds Request to add,
// comes back with Back to the same week, switches to Music and opens an album, and the toggle stays off after a reload.
// Usage: BASE_URL=http://localhost:18802 BROWSERS=chrome,webkit OUT_DIR=… node tests/e2e/calendar.mjs
// The server has a `rita` user who sees the TV shows library. TVmaze (and TMDB, when the web build
// has a key) and ListenBrainz are live, so the titles listed change from week to week.
import { mkdirSync } from 'node:fs'
import { chromium, webkit } from 'playwright-core'
import { shown as pageShown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
const browsers = (process.env.BROWSERS ?? 'chrome,webkit').split(',')
mkdirSync(out, { recursive: true })

/** Focus is on a day's first title, or on the day itself when it has none. */
const onDayStart = () => {
  const day = document.activeElement.closest('section[data-day]')
  return !!day && document.activeElement === (day.querySelector('li a') ?? day)
}

/** Waits until focus is on a day of the week in the address (the old week may still be on screen). */
const focusInWeek = (page) =>
  page.waitForFunction(
    () => {
      const week = new URL(location.href).searchParams.get('week')
      const day = document.activeElement?.closest('section[data-day]')?.dataset.day
      if (!week || !day) return false
      const end = new Date(`${week}T00:00:00Z`)
      end.setUTCDate(end.getUTCDate() + 7)
      return day >= week && day < end.toISOString().slice(0, 10)
    },
    null,
    { timeout: 60000 },
  )

async function run(name) {
  let current = ''
  const step = (text) => console.log(`• [${name}] ${(current = text)}`)
  const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
  const errors = []
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  page.on('pageerror', (e) => errors.push(`${current} @ ${page.url()}: ${e.message}`))
  try {
    step('sign in and open Calendar from the nav')
    await page.goto(`${base}/login`)
    await page.getByLabel('Username').fill('rita')
    await page.getByLabel('Password').fill('a long password')
    await page.getByRole('button', { name: 'Sign in' }).click()
    await page.waitForURL(`${base}/`)
    await pageShown(page)
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Calendar' }).click()
    await page.getByRole('heading', { name: 'Calendar', level: 1 }).waitFor()
    const toggle = page.getByRole('switch', { name: 'Only my libraries' })
    if ((await toggle.getAttribute('aria-checked')) !== 'true') throw new Error('Only my libraries should be on at first')

    step('my libraries: days with titles here, or the empty state')
    const main = page.locator('main')
    await main.locator('[aria-busy="true"]').waitFor({ state: 'detached', timeout: 60000 })
    const here = main.getByText('Available')
    const empty = main.getByText('Nothing coming for your libraries this week.')
    if (!(await here.count()) && !(await empty.count())) throw new Error('neither titles from the libraries nor the empty state')
    if ((await main.locator('li').filter({ hasNotText: 'Available' }).count()) > 0) throw new Error('a title not here is listed with Only my libraries on')
    await page.screenshot({ path: `${out}/calendar-${name}-mine.png` })

    step('an empty week still shows its days, and the arrow keys walk through them')
    if (await empty.count()) {
      const days = main.locator('section[data-day]')
      if ((await days.count()) !== 7) throw new Error('an empty week should still show its 7 days')
      const mineWeek = await days.first().getAttribute('data-day')
      await days.first().focus()
      for (let n = 1; n < 7; n++) {
        await page.keyboard.press('ArrowRight')
        const now = await page.evaluate(() => document.activeElement.dataset.day)
        if (now !== (await days.nth(n).getAttribute('data-day'))) throw new Error(`Right went to ${now} on an empty day`)
      }
      await page.keyboard.press('ArrowRight')
      await page.waitForURL((u) => !!u.searchParams.get('week'))
      await pageShown(page)
      await focusInWeek(page)
      if (!(await page.evaluate(onDayStart))) throw new Error('next week did not open on its first day')
      await page.keyboard.press('ArrowLeft')
      await page.waitForURL((u) => u.searchParams.get('week') === mineWeek)
      await pageShown(page)
      await focusInWeek(page)
      await page.goto(`${base}/calendar`)
      await main.locator('[aria-busy="true"]').waitFor({ state: 'detached', timeout: 60000 })
    }

    step('everything, with the keyboard')
    await toggle.focus()
    await page.keyboard.press('Space')
    await page.waitForURL(/mine=0/)
    await pageShown(page)
    await main.locator('[aria-busy="true"]').waitFor({ state: 'detached', timeout: 60000 })
    await main.locator('li a').first().waitFor()

    step('next week')
    await page.getByRole('link', { name: 'Next week' }).click()
    await page.waitForURL(/week=\d{4}-\d{2}-\d{2}/)
    await pageShown(page)
    const week = new URL(page.url()).searchParams.get('week')
    // The new week, not the old one still on screen for a moment.
    await main.locator(`section[data-day="${week}"]`).waitFor({ timeout: 60000 })
    await page.screenshot({ path: `${out}/calendar-${name}-everything.png` })

    step('Left and Right move day by day inside the week, sliding it, never to the sidebar')
    const firstDay = main.locator('section[data-day]').first()
    await ((await firstDay.locator('li a').count()) ? firstDay.locator('li a').first() : firstDay).focus()
    // Every day, empty ones included: an empty day takes focus itself.
    const filledDays = await main.locator('section[data-day]').evaluateAll((s) => s.map((x) => x.dataset.day))
    for (const day of filledDays.slice(1)) {
      await page.keyboard.press('ArrowRight')
      const now = await page.evaluate(() => document.activeElement.closest('section[data-day]')?.dataset.day)
      if (now !== day) throw new Error(`Right went to ${now}, not ${day}`)
    }
    await page.waitForTimeout(600)
    const shown = await page.evaluate(() => {
      const r = document.activeElement.closest('section').getBoundingClientRect()
      return r.left >= document.querySelector('main').getBoundingClientRect().left && r.right <= window.innerWidth
    })
    if (!shown) throw new Error('the focused day was not slid into view')
    for (const day of filledDays.slice(0, -1).reverse()) {
      await page.keyboard.press('ArrowLeft')
      const now = await page.evaluate(() => document.activeElement.closest('section[data-day]')?.dataset.day ?? document.activeElement.textContent)
      if (now !== day) throw new Error(`Left went to ${now}, not ${day}`)
    }

    step('Right from the last day opens the next week on its first title; Left from the first day goes back, to the first title of the last day')
    const lastDay = main.locator('section[data-day]').last()
    await ((await lastDay.locator('li a').count()) ? lastDay.locator('li a').first() : lastDay).focus()
    await page.keyboard.press('ArrowRight')
    await page.waitForURL((u) => u.searchParams.get('week') !== week)
    await pageShown(page)
    await focusInWeek(page)
    const focusedDay = await page.evaluate(() => document.activeElement.closest('section[data-day]').dataset.day)
    const firstFilled = await main.locator('section[data-day]').first().getAttribute('data-day')
    if (focusedDay !== firstFilled || !(await page.evaluate(onDayStart))) throw new Error(`focus went to ${focusedDay}, not the first day with titles (${firstFilled})`)
    const ring = await page.evaluate(() => {
      // An entry, or an empty day: either way the outline is drawn inside, where nothing clips it.
      return parseFloat(getComputedStyle(document.activeElement).outlineOffset) <= 0
    })
    if (!ring) throw new Error('the focus outline is drawn outside the entry, where the list clips it')
    await page.keyboard.press('ArrowLeft')
    await page.waitForURL((u) => u.searchParams.get('week') === week)
    await pageShown(page)
    await focusInWeek(page)
    const backDay = await page.evaluate(() => document.activeElement.closest('section[data-day]').dataset.day)
    const lastFilled = await main.locator('section[data-day]').last().getAttribute('data-day')
    const firstOfLast = await page.evaluate(onDayStart)
    if (backDay !== lastFilled || !firstOfLast) throw new Error(`Left went to ${backDay}, not the first title of the last day (${lastFilled})`)
    await page.screenshot({ path: `${out}/calendar-${name}-focus.png` })

    step('open a title no server has: Request to add')
    const column = main.locator('section ul').first()
    if (!(await column.evaluate((ul) => getComputedStyle(ul).overflowY === 'auto'))) throw new Error('a day does not scroll on its own')
    const tile = main.locator('li a').filter({ hasNotText: /Available|Requested/ }).first()
    await tile.focus()
    await page.keyboard.press('Enter')
    await page.getByText('Not in your libraries yet').waitFor({ timeout: 60000 })
    await page.getByRole('button', { name: /Request to add/ }).first().waitFor()

    step('Back returns to the same week, everything shown')
    await page.goBack()
    await page.getByRole('heading', { name: 'Calendar', level: 1 }).waitFor()
    const back = new URL(page.url()).searchParams
    if (back.get('week') !== week || back.get('mine') !== '0') throw new Error(`Back landed on ${page.url()}`)

    step('Music: albums and EPs coming out, square covers, opening their album page')
    await page.getByRole('navigation', { name: 'Kind' }).getByRole('link', { name: 'Music' }).click()
    await page.waitForURL(/kind=music/)
    await pageShown(page)
    await main.locator('[aria-busy="true"]').waitFor({ state: 'detached', timeout: 60000 })
    const album = main.locator('li a[href*="/title/mb-"]').first()
    // ListenBrainz lists nothing for a quiet week (New Year's): earlier weeks are looked at, as a person would.
    for (let earlier = 0; ; earlier++) {
      await album.or(main.getByText('Nothing found for this week.')).first().waitFor({ timeout: 60000 })
      if (await album.isVisible()) break
      if (earlier === 4) throw new Error('ListenBrainz lists no album for the last 5 weeks')
      const before = page.url()
      await page.getByRole('navigation', { name: 'Week' }).getByRole('link', { name: 'Previous week' }).click()
      await page.waitForURL((u) => u.href !== before)
      await main.locator('[aria-busy="true"]').waitFor({ state: 'detached', timeout: 60000 })
    }
    // The week of every kind fades out first.
    await page
      .waitForFunction(() => [...document.querySelectorAll('main li a')].every((a) => a.getAttribute('href').includes('/title/mb-')), null, { timeout: 10000 })
      .catch(() => {
        throw new Error('Music lists something other than albums')
      })
    const square = await album.locator('span').first().evaluate((s) => Math.abs(s.offsetWidth - s.offsetHeight) <= 1)
    if (!square) throw new Error('an album cover is not square')
    if ((await main.getByRole('combobox', { name: 'Network' }).count()) > 0) throw new Error('Music offers networks')
    await page.waitForTimeout(800)
    await page.screenshot({ path: `${out}/calendar-${name}-music.png` })
    const albumName = (await album.locator('span.font-medium').textContent()).trim()
    await album.focus()
    await page.keyboard.press('Enter')
    await page.waitForURL(/\/title\/mb-/)
    await pageShown(page)
    // MusicBrainz is often busy (503): the page then offers Try again, pressed as a person would.
    const heading = page.getByRole('heading', { name: albumName, level: 1 })
    const retry = page.getByRole('button', { name: 'Try again' })
    for (let attempt = 0; ; attempt++) {
      await heading.or(retry).first().waitFor({ timeout: 60000 })
      if (await heading.isVisible()) break
      if (attempt === 5) throw new Error('the album’s details stayed unreachable (MusicBrainz busy)')
      await page.waitForTimeout(3000 * (attempt + 1))
      // The page may have loaded meanwhile, taking Try again away.
      if (await retry.isVisible()) await retry.click()
    }
    await page.goBack()
    await page.getByRole('heading', { name: 'Calendar', level: 1 }).waitFor()

    step('the choice is remembered on this device')
    await page.goto(`${base}/calendar`)
    if ((await page.getByRole('switch', { name: 'Only my libraries' }).getAttribute('aria-checked')) !== 'false') throw new Error('the toggle was not remembered')
  } catch (e) {
    await page.screenshot({ path: `${out}/calendar-${name}-failed.png` })
    throw new Error(`[${name}] ${current}: ${e.message}`)
  } finally {
    await browser.close()
  }
  if (errors.length) throw new Error(`[${name}] page errors:\n${errors.join('\n')}`)
  console.log(`✓ [${name}] calendar`)
}

for (const name of browsers) await run(name)
