// WhatsApp: until the server has a number linked, WhatsApp can't be chosen as a channel. An admin
// links one (Server → Settings → Notifications, a QR code) and sees it; a person adds their number
// and tests it; an admin adds a server channel posting in one of its groups; unlinked, the kind is
// greyed out again and the person's channel says why it fails. Never the real WhatsApp: the
// server runs with LITHIUM_FAKE_WHATSAPP=1 (the runner sets it), which links as +15550100.
// Usage: BASE_URL=http://localhost:18818 OUT_DIR=… node tests/e2e/whatsapp.mjs
import { chromium } from 'playwright-core'
import { PASSWORD } from './fixture.mjs'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18818'
const out = process.env.OUT_DIR ?? '.'
const step = (text) => console.log(`• [chrome] ${text}`)
const fail = (message) => {
  throw new Error(message)
}
const NOT_YET = 'The server’s admin links a WhatsApp number first.'

const key = (await (await fetch(`${base}/api/v1/health`)).json()).public_key
const server = (path) => `${base}/server/${encodeURIComponent(key)}${path}`

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const errors = []
const signIn = async (username) => {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)
  return page
}

/** The WhatsApp choice in "Add a channel" on `page`'s Notifications, then the dialog closed. */
const whatsappChoice = async (page) => {
  await page.goto(`${base}/settings/notifications`)
  await page.getByRole('button', { name: 'Add a channel' }).click()
  const choice = page.getByRole('dialog').getByRole('button', { name: /^WhatsApp/ })
  await choice.waitFor()
  const state = { disabled: await choice.isDisabled(), text: await choice.textContent() }
  await page.keyboard.press('Escape')
  return state
}

const sam = await signIn('sam')
step('nothing linked: WhatsApp is greyed out, saying why')
let choice = await whatsappChoice(sam)
if (!choice.disabled || !choice.text.includes(NOT_YET)) fail(`WhatsApp before linking: ${JSON.stringify(choice)}`)

step('an admin links a number with a QR code and sees it')
const alex = await signIn('alex')
await alex.goto(server('/settings/notifications'))
const card = alex.getByRole('region', { name: 'WhatsApp', exact: true })
await card.getByText('Use a spare number').waitFor()
await card.getByRole('button', { name: 'Link with a QR code' }).click()
await card.getByRole('img', { name: 'QR code to scan with WhatsApp' }).waitFor()
await alex.screenshot({ path: `${out}/whatsapp-qr-chrome.png`, fullPage: true })
await card.getByText('Linked to +15550100.').waitFor({ timeout: 15_000 })
await card.getByRole('button', { name: 'Unlink +15550100' }).waitFor()

step('a person adds their number and tests it')
choice = await whatsappChoice(sam)
if (choice.disabled) fail('WhatsApp still greyed out once linked')
await sam.getByRole('button', { name: 'Add a channel' }).click()
await sam.getByRole('dialog').getByRole('button', { name: /^WhatsApp/ }).click()
await sam.getByLabel('Your number').fill('079 123 45 67')
await sam.getByRole('button', { name: 'Add', exact: true }).click()
await sam.getByText('the phone number is in international format').first().waitFor()
await sam.getByLabel('Your number').fill('+41 79 123 45 67')
await sam.getByRole('button', { name: 'Add', exact: true }).click()
const mine = sam.getByRole('listitem').filter({ hasText: 'WhatsApp' })
await mine.waitFor()
await mine.getByRole('button', { name: 'Test' }).click()
await sam.getByText('Sent to WhatsApp').waitFor()
await sam.screenshot({ path: `${out}/whatsapp-person-chrome.png`, fullPage: true })

step('an admin adds a server channel posting in a group')
const channels = alex.getByRole('region', { name: 'Channels', exact: true })
await channels.getByRole('button', { name: 'Add a channel' }).click()
const dialog = alex.getByRole('dialog')
await dialog.getByRole('button', { name: /^WhatsApp/ }).click()
await dialog.getByText('Posts in one of the linked number’s groups.').waitFor()
await dialog.getByRole('combobox').click()
await alex.getByRole('option', { name: 'Family', exact: true }).click()
if ((await dialog.getByLabel('Name').inputValue()) !== 'Family') fail('picking a group doesn’t name the channel')
await dialog.getByRole('button', { name: 'Add', exact: true }).click()
const family = channels.getByRole('listitem').filter({ hasText: 'Family' })
await family.getByText('WhatsApp · 3 notifications').waitFor()
await family.getByRole('button', { name: 'Test' }).click()
await alex.getByText('Sent to Family').waitFor()
await alex.screenshot({ path: `${out}/whatsapp-server-chrome.png`, fullPage: true })

step('the card works with the keyboard alone')
await card.getByRole('button', { name: 'Unlink +15550100' }).focus()
await alex.keyboard.press('Enter')
await card.getByRole('button', { name: 'Link with a QR code' }).waitFor()
await card.getByText('Not linked').waitFor()

step('unlinked: greyed out again, and the person’s channel says why it fails')
choice = await whatsappChoice(sam)
if (!choice.disabled || !choice.text.includes(NOT_YET)) fail(`WhatsApp after unlinking: ${JSON.stringify(choice)}`)
await mine.getByRole('button', { name: 'Test' }).click()
await sam.getByText('No WhatsApp number is linked').first().waitFor()
await sam.screenshot({ path: `${out}/whatsapp-unlinked-chrome.png`, fullPage: true })

if (errors.length) fail(`page errors: ${errors.join('\n')}`)
await browser.close()
step('done')
