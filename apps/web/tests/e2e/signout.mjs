// An app signed out of its only server stays in Lithium, on its servers, and signs in again from there.
// Usage: APP_URL=http://localhost:4173 SERVER=localhost:18814 node tests/e2e/signout.mjs
// The server has an `alex` / "a long password" account; APP_URL serves the web build (vite preview).
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const app = process.env.APP_URL ?? 'http://localhost:4173'
const server = process.env.SERVER ?? 'localhost:18814'
const step = (text) => console.log(`• ${text}`)
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const context = await browser.newContext({ viewport: { width: 1280, height: 860 } })
await context.addInitScript(() => {
  window.lithiumShell = { platform: 'tizen', tv: true }
})
const page = await context.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const signIn = async () => {
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
}

step('connect and sign in')
await page.goto(`${app}/`)
await page.getByRole('button', { name: /Connect to a server/ }).click()
await page.getByLabel('Server address').fill(server)
await page.getByRole('button', { name: 'Connect' }).click()
await signIn()
await page.waitForURL(`${app}/`)
await shown(page)

step('signing out of the only server stays in Lithium')
await page.goto(`${app}/settings/servers`)
await page.getByRole('button', { name: 'Sign out of this server' }).click()
await page.getByRole('link', { name: 'Sign in again' }).waitFor()
await page.waitForTimeout(1500)
if (!page.url().endsWith('/settings/servers')) throw new Error(`left for ${page.url()}`)
step('opening Home comes back to the servers')
await page.goto(`${app}/`)
await page.waitForURL(`${app}/settings/servers`)
await shown(page)
await page.getByRole('link', { name: 'Add a server' }).waitFor()

step('signs in again from there')
await page.getByRole('link', { name: 'Sign in again' }).click()
await signIn()
await page.waitForURL(`${app}/`)
await shown(page)
await page.goto(`${app}/settings/servers`)
await page.getByRole('button', { name: 'Sign out of this server' }).waitFor()

if (errors.length) throw new Error(`page errors: ${errors.join(' | ')}`)
console.log('✓ sign out')
await browser.close()
