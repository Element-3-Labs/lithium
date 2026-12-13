// Dictation in text fields: hold the mic (Enter, like a remote's OK, or the pointer), words appear, release keeps them,
// Escape restores, the dialog stays open. The browser's speech recognition is faked: it "hears" a fixed sentence.
// Usage: BASE_URL=http://localhost:18891 BROWSER=chrome|webkit OUT_DIR=… node tests/e2e/dictation.mjs
// The server's owner is `alex` ("a long password").
import { mkdirSync } from 'node:fs'
import { chromium, webkit } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18880'
const out = process.env.OUT_DIR ?? '.impeccable/review'
const engine = process.env.BROWSER === 'webkit' ? 'webkit' : 'chrome'
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• [${engine}] ${text}`)
const fail = (text) => {
  throw new Error(text)
}

const browser = engine === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.on('pageerror', (e) => console.error(e.message))
  // A fake recognizer: once started, hears "the movie stops" then "the movie stops after a minute".
  await page.addInitScript(() => {
    class FakeRecognition {
      start() {
        const say = (text) => this.onresult?.({ results: [[{ transcript: text }]] })
        this.timers = [setTimeout(() => say('the movie stops'), 50), setTimeout(() => say('the movie stops after a minute'), 150)]
      }
      stop() {
        setTimeout(() => this.onend?.(), 10)
      }
      abort() {
        this.timers.forEach(clearTimeout)
        this.onend?.()
      }
    }
    window.SpeechRecognition = FakeRecognition
    window.webkitSpeechRecognition = FakeRecognition
  })

  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)
  // The app is up (its shortcuts listen) once the sidebar shows.
  await page.getByRole('navigation', { name: 'Main' }).waitFor()

  step('"Declare an issue" shows a mic in its text field')
  const mod = await page.evaluate(() => (/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? 'Meta' : 'Control'))
  await page.keyboard.press(`${mod}+Shift+p`)
  const palette = page.getByRole('dialog', { name: 'Actions' })
  await palette.getByRole('combobox').fill('declare')
  await palette.getByRole('option', { name: /Declare an issue/ }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('heading', { name: 'Declare an issue' }).waitFor()
  const mics = dialog.getByRole('button', { name: 'Hold to dictate' })
  if ((await mics.count()) !== 1) fail(`expected 1 mic, found ${await mics.count()}`)
  const what = dialog.locator('#fb-what')

  step('Enter held on the mic, like OK on a remote: words appear live, release keeps them, focus at the end')
  await page.waitForFunction(() => document.activeElement?.id === 'fb-what')
  await page.keyboard.type('Playback:')
  // WebKit's Tab skips buttons (Safari's default); the D-pad and Chrome's Tab reach the mic.
  if (engine === 'webkit') await mics.first().focus()
  else await page.keyboard.press('Tab')
  if ((await mics.first().evaluate((el) => el === document.activeElement)) !== true) fail('Tab from the field does not reach its mic')
  await page.keyboard.down('Enter')
  await page.waitForFunction(() => document.querySelector('#fb-what')?.value.includes('after a minute'), null, { timeout: 3000 }).catch(() => fail('the heard words did not appear'))
  if ((await mics.first().getAttribute('aria-pressed')) !== 'true') fail('the mic does not show it is listening')
  await page.screenshot({ path: `${out}/dictation-${engine}-listening.png` })
  await page.keyboard.up('Enter')
  await page.waitForFunction(() => document.activeElement?.id === 'fb-what', null, { timeout: 3000 }).catch(() => fail('focus did not move to the field'))
  if ((await what.inputValue()) !== 'Playback: the movie stops after a minute') fail(`unexpected text: ${await what.inputValue()}`)
  if ((await what.evaluate((el) => el.selectionStart === el.value.length)) !== true) fail('the caret is not at the end')

  step('Escape while holding restores the text, and the dialog stays open')
  await mics.first().focus()
  await page.keyboard.down('Enter')
  await page.waitForFunction(() => document.querySelector('#fb-what')?.value.endsWith('minute the movie stops'), null, { timeout: 3000 }).catch(() => fail('second dictation did not start'))
  await page.keyboard.press('Escape')
  await page.keyboard.up('Enter')
  if ((await what.inputValue()) !== 'Playback: the movie stops after a minute') fail(`Escape did not restore: ${await what.inputValue()}`)
  if (!(await dialog.isVisible())) fail('Escape closed the dialog')

  step('the pointer held on the mic dictates too')
  const box = await mics.first().boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.waitForFunction(() => document.querySelector('#fb-what')?.value.endsWith('minute the movie stops after a minute'), null, { timeout: 3000 }).catch(() => fail('pointer dictation did not start'))
  await page.mouse.up()
  await page.waitForFunction(() => document.activeElement?.id === 'fb-what', null, { timeout: 3000 }).catch(() => fail('focus did not move to the field'))
  if ((await what.inputValue()) !== 'Playback: the movie stops after a minute the movie stops after a minute') fail(`unexpected text: ${await what.inputValue()}`)
  await page.screenshot({ path: `${out}/dictation-${engine}-done.png` })
  console.log(`✓ [${engine}] dictation`)
} finally {
  await browser.close()
}
