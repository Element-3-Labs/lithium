// Discord's "Listening to", in the desktop app with Tauri's bridge stubbed (Discord itself can't be
// reached here): no setting in a browser, nor in a desktop app built without a Discord id; with one,
// it's off by default and nothing is sent; turned on, a playing song is sent and pausing clears it.
// Usage: SERVER=http://localhost:18802 USER_NAME=… USER_PASSWORD=… APP_URL=… LIBRARY=Music node tests/e2e/discord-presence.mjs
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const server = process.env.SERVER ?? 'http://localhost:18802'
const library = process.env.LIBRARY ?? 'Music'
const login = await (await fetch(`${server}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: process.env.USER_NAME, password: process.env.USER_PASSWORD }) })).json()
const health = await (await fetch(`${server}/api/v1/health`)).json()
const entry = { key: health.public_key, url: server, name: health.server_name, token: login.token, user: null }
const app = process.env.APP_URL ?? 'http://localhost:4173'
const step = (name) => console.log(`• ${name}`)
const SWITCH = 'Show what I listen to on Discord'

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] })
const errors = []

/** A signed-in page of the desktop app (Tauri's bridge stubbed), built with a Discord id or not. */
async function open(discord) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  await context.addInitScript(
    ([entry, discord]) => {
      localStorage.setItem('lithium-servers', JSON.stringify([entry]))
      const callbacks = {}
      let next = 1
      window.__discord = []
      window.__TAURI_INTERNALS__ = {
        metadata: { currentWindow: { label: 'main' }, currentWebview: { windowLabel: 'main', label: 'main' } },
        transformCallback: (callback) => {
          const id = next++
          callbacks[id] = callback
          return id
        },
        invoke: async (command, args) => {
          if (command === 'discord_available') return discord
          if (command === 'discord_update' || command === 'discord_clear') window.__discord.push({ command, ...args })
          if (command === 'nearby_state') return { device: 'Test Mac', apps: [], servers: [] }
          if (command === 'tray_enabled') return true
          if (command === 'plugin:event|listen') return 1
          return null
        },
      }
    },
    [entry, discord],
  )
  const page = await context.newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  return page
}

async function settings(page) {
  await page.goto(`${app}/settings/playback`)
  await page.getByRole('region', { name: 'Crossfade between songs' }).waitFor().catch(async (e) => {
    await page.screenshot({ path: `${process.env.OUT_DIR ?? '.'}/discord-settings.png` })
    throw e
  })
}

async function play(page) {
  await page.goto(`${app}/`)
  await page.getByRole('link', { name: library, exact: true }).click()
  await page.waitForURL(/\/libraries\//)
  await shown(page)
  await page.locator('main a[href^="/title/"]:not([inert] a)').first().click()
  await page.waitForURL(/\/title\//)
  await shown(page)
  await page.getByRole('button', { name: 'Play', exact: true }).first().click()
  await page.waitForFunction(() => (document.querySelector('audio')?.currentTime ?? 0) > 1, null, { timeout: 20000 })
  // The media session's title comes a moment after the sound starts.
  return (await page.waitForFunction(() => navigator.mediaSession.metadata?.title, null, { timeout: 10000 })).jsonValue()
}
const sent = (page) => page.evaluate(() => window.__discord)

step('in a browser (the UI the server serves): no Discord setting')
let page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
page.on('pageerror', (e) => errors.push(e.message))
await page.goto(`${server}/login`)
await page.getByLabel('Username').fill(process.env.USER_NAME)
await page.getByLabel('Password').fill(process.env.USER_PASSWORD)
await page.getByRole('button', { name: 'Sign in' }).click()
await page.waitForURL(`${server}/`)
await shown(page)
await page.goto(`${server}/settings/playback`)
await page.getByRole('region', { name: 'Crossfade between songs' }).waitFor()
if (await page.getByText(SWITCH).count()) throw new Error('the Discord setting shows in a browser')

step('a desktop app built without a Discord id: no Discord setting')
page = await open(false)
await settings(page)
await page.getByRole('region', { name: 'Tray player' }).waitFor()
if (await page.getByRole('region', { name: 'Discord' }).count()) throw new Error('the Discord setting shows without an id')

step('with an id: off by default, and a song plays without telling Discord')
page = await open(true)
await settings(page)
const section = page.getByRole('region', { name: 'Discord' })
await section.getByRole('button', { expanded: false }).click()
const toggle = section.getByRole('switch', { name: SWITCH })
if ((await toggle.getAttribute('aria-checked')) !== 'false') throw new Error('the Discord setting starts on')
await play(page)
await page.waitForTimeout(1000)
if ((await sent(page)).length) throw new Error(`Discord was told while off: ${JSON.stringify(await sent(page))}`)

step('turned on: the playing song is sent, and pausing clears it')
await settings(page)
await section.getByRole('button', { expanded: false }).click()
await toggle.click()
if ((await toggle.getAttribute('aria-checked')) !== 'true') throw new Error('the Discord setting didn’t turn on')
const title = await play(page)
await page.waitForFunction((title) => window.__discord.some((c) => c.command === 'discord_update' && c.update.title === title), title, { timeout: 15000 })
const update = (await sent(page)).find((c) => c.command === 'discord_update').update
if (update.cover !== null || !(update.duration > 0)) throw new Error(`unexpected update: ${JSON.stringify(update)}`)
await page.getByRole('region', { name: /Now playing/ }).getByRole('button', { name: /^Pause/ }).click()
await page.waitForFunction(() => window.__discord.at(-1)?.command === 'discord_clear', null, { timeout: 5000 })

if (errors.length) throw new Error(`page errors:\n${errors.join('\n')}`)
await browser.close()
console.log('discord-presence: ok')
