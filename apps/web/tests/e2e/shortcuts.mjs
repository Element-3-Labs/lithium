// The keyboard shortcuts cheatsheet: the profile menu opens it on a device with a keyboard or a remote,
// listing only that device's shortcuts with its own key names; a touch-only tablet has no entry.
// Usage: BASE_URL=http://localhost:18891 OUT_DIR=… node tests/e2e/shortcuts.mjs
// The server's owner is `alex` ("a long password").
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18880'
const out = process.env.OUT_DIR ?? '.impeccable/review'
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• ${text}`)
const fail = (message) => {
  throw new Error(message)
}

async function signIn(context, path = '/') {
  const page = await context.newPage()
  page.on('pageerror', (e) => console.error(e.message))
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  if (path !== '/') await page.goto(`${base}${path}`)
  await shown(page)
  return page
}

/** Opens the profile menu from the keyboard, then Keyboard shortcuts with Enter. */
async function openFromMenu(page) {
  const menu = page.getByRole('button', { name: /profile, settings and servers/ })
  await menu.focus()
  await page.keyboard.press('Enter')
  const entry = page.getByRole('menuitem', { name: 'Keyboard shortcuts' })
  if (!(await entry.waitFor({ timeout: 5000 }).then(() => true, () => false))) fail(`no Keyboard shortcuts in the profile menu: ${(await page.getByRole('menuitem').allInnerTexts()).join(' | ')}`)
  await entry.focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' })
  await dialog.waitFor()
  return { menu, dialog }
}

/** The key labels shown beside a shortcut's description. */
const keysOf = (dialog, does) => dialog.locator('dt', { hasText: new RegExp(`^${does}$`) }).first().locator('xpath=following-sibling::dd[1]').locator('kbd').allInnerTexts()

const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  step('a computer: the profile menu opens Keyboard shortcuts from the keyboard')
  const desk = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await signIn(desk)
  const { menu, dialog } = await openFromMenu(page)

  step('Find with ⌘P or Ctrl P as the system names it, the player’s keys, holding Down; no history keys in a browser')
  const mac = await page.evaluate(() => /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent))
  const find = await keysOf(dialog, 'Find a title, a page or a setting')
  if (find.join() !== (mac ? '⌘P' : 'Ctrl P')) fail(`Find: ${find}`)
  for (const group of ['Everywhere', 'Moving around', 'Titles and tiles', 'Video player']) await dialog.getByRole('region', { name: group }).waitFor()
  if ((await keysOf(dialog, 'Back 10 seconds')).join() !== '←,J') fail('the player’s ← / J row is missing')
  const assistant = await keysOf(dialog, 'Ask the assistant')
  if (assistant.join() !== (mac ? '⌘I' : 'Ctrl I')) fail(`Ask the assistant: ${assistant}`)
  if (!(await dialog.getByText('Jump to the music bar').isVisible())) fail('holding Down is missing')
  if (await dialog.getByText('Back in history').count()) fail('history keys listed in a browser')
  if ((await page.evaluate(() => document.activeElement?.hasAttribute('data-arrival'))) !== true) fail('focus did not land on the list')
  await page.screenshot({ path: `${out}/shortcuts-desktop.png` })

  step('Escape closes it and gives the focus back to the profile button')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await menu.evaluate((el) => new Promise((ok, no) => { const t = Date.now(); (function check() { if (el === document.activeElement) ok(); else if (Date.now() - t > 2000) no(new Error('focus did not come back to the profile menu')); else requestAnimationFrame(check) })() }))
  await desk.close()

  step('TV mode: OK and Back, the D-pad, no palette and no letters')
  const tv = await browser.newContext({ viewport: { width: 1920, height: 1080 } })
  const tvPage = await signIn(tv, '/?tv=1')
  const tvSheet = (await openFromMenu(tvPage)).dialog
  if (await tvSheet.getByText('Find a title, a page or a setting').count()) fail('Find listed on a TV')
  if ((await keysOf(tvSheet, 'Go back to the page above')).join() !== 'Back') fail('Back is not named Back')
  if ((await keysOf(tvSheet, 'Move to the next item in that direction')).join() !== 'D-pad') fail('no D-pad row')
  const labels = await tvSheet.locator('kbd').allInnerTexts()
  if (labels.some((k) => /^[A-Z]$|Ctrl|Esc|Enter/.test(k))) fail(`keys a remote doesn't have: ${labels.join(' ')}`)
  await tvPage.screenshot({ path: `${out}/shortcuts-tv.png` })
  await tvPage.keyboard.press('Escape')
  await tvSheet.waitFor({ state: 'hidden' })
  await tv.close()

  step('a touch-only tablet: no Keyboard shortcuts in the menu')
  const tablet = await browser.newContext({ viewport: { width: 1024, height: 768 }, hasTouch: true, isMobile: true })
  const tabletPage = await signIn(tablet)
  if (!(await tabletPage.evaluate(() => matchMedia('(hover: none) and (pointer: coarse)').matches))) fail('the tablet is not touch-only')
  await tabletPage.getByRole('button', { name: /profile, settings and servers/ }).click()
  await tabletPage.getByRole('menuitem').first().waitFor()
  if (await tabletPage.getByRole('menuitem', { name: 'Keyboard shortcuts' }).count()) fail('Keyboard shortcuts offered on a touch-only tablet')
  await tablet.close()
  console.log('shortcuts: all passed')
} finally {
  await browser.close()
}
