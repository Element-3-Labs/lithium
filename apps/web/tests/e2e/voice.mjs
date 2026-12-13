// Voice commands with a stand-in for the browser's speech recognition: "Daft Punk" opens the artist,
// "joue Daft Punk" plays it, "pause" pauses, something unclear shows the choices, and a tapped mic
// acts once the words stop.
// Usage: LITHIUM_URL=http://localhost:18817 BROWSER=chrome|webkit OUT_DIR=… node tests/e2e/voice.mjs
// The server has an `alex` / "a long password" owner and music by Daft Punk.
import { chromium, webkit } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.LITHIUM_URL ?? 'http://localhost:18817'
const name = process.env.BROWSER ?? 'chrome'
const out = process.env.OUT_DIR ?? '.'
const step = (text) => console.log(`• [${name}] ${text}`)
const noise = /access control checks|Load failed|could not be reached|play\(\) request was interrupted|NotAllowedError/
const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
const context = await browser.newContext({ viewport: { width: 1280, height: 860 } })
// Says whatever `window.__say` holds, word by word, then ends when stopped.
await context.addInitScript(() => {
  window.SpeechRecognition = window.webkitSpeechRecognition = class {
    start() {
      const words = String(window.__say ?? '').split(' ')
      words.forEach((_, i) => setTimeout(() => this.onresult?.({ results: [[{ transcript: words.slice(0, i + 1).join(' ') }]] }), 30 * (i + 1)))
    }
    stop() {
      setTimeout(() => this.onend?.(), 20)
    }
    abort() {
      this.onend?.()
    }
  }
})
const page = await context.newPage()
const errors = []
page.on('pageerror', (e) => noise.test(e.message) || errors.push(e.message))
await page.goto(`${base}/login`)
await page.getByLabel('Username').fill('alex')
await page.getByLabel('Password').fill('a long password')
await page.getByRole('button', { name: 'Sign in' }).click()
await page.waitForURL(`${base}/`)
await shown(page)

/** Holds ⌥ Space while `words` are said, then lets go. */
async function say(words) {
  await page.getByRole('button', { name: 'Speak a command' }).waitFor()
  await page.evaluate((w) => (window.__say = w), words)
  await page.keyboard.down('Alt')
  await page.keyboard.down('Space')
  await page.getByRole('status').filter({ hasText: words.split(' ').at(-1) }).waitFor()
  await page.keyboard.up('Space')
  await page.keyboard.up('Alt')
}

step('"Daft Punk" opens the artist')
await say('Daft Punk')
await page.waitForURL(/\/title\//)
await shown(page)
await page.getByRole('heading', { name: 'Daft Punk' }).first().waitFor()

step('"Play" on the artist\'s page plays the artist')
await say('Play')
await page.getByRole('button', { name: /^Pause / }).first().waitFor({ timeout: 15_000 })
await say('pause')

step('"joue Daft Punk" plays it')
await page.goto(`${base}/`)
await say('joue Daft Punk')
// The music bar's button: "Pause <song>" while it plays.
await page.getByRole('button', { name: /^Pause / }).first().waitFor({ timeout: 15_000 })
await page.screenshot({ path: `${out}/voice-play-${name}.png` })

step('"pause" pauses')
await say('pause')
await page.getByRole('button', { name: /^Play .+/ }).first().waitFor({ timeout: 10_000 })

step('something unclear shows the choices')
await say('play zzqx')
await page.getByRole('dialog', { name: 'Search or jump to' }).waitFor()
await page.keyboard.press('Escape')

step('the mic button listens too, and acts once the words stop (no second tap)')
await page.evaluate(() => (window.__say = 'suivant'))
await page.getByRole('button', { name: 'Speak a command' }).click()
await page.getByRole('button', { name: 'Stop listening' }).waitFor()
await page.getByRole('status').filter({ hasText: 'suivant' }).waitFor()
// Stopped by itself after the quiet moment: the button is back.
await page.getByRole('button', { name: 'Speak a command' }).waitFor({ timeout: 5000 })

if (errors.length) throw new Error(`page errors: ${errors.join(' | ')}`)
console.log(`✓ [${name}] voice`)
await browser.close()
