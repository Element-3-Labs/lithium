// Shuffle a library of old videos (AVI: Xvid and MP3, converted by the server), then Next quickly
// several times: the first video plays, and so does the one landed on. (MP3 audio copied into
// HLS's MP4 segments never played in Chrome: the player kept reconnecting.)
// Usage (through the runner): BASE_URL DB VIDEOS OUT_DIR
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• ${text}`)
const sql = (statement) => execFileSync('sqlite3', ['-cmd', '.timeout 5000', process.env.DB, statement]).toString().trim()

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const errors = []
try {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  const key = (await (await fetch(`${base}/api/v1/health`)).json()).public_key

  step('a library of eight videos')
  const made = await page.request.post(`${base}/api/v1/libraries`, { data: { name: 'Skip videos', kind: 'other', folders: [process.env.VIDEOS] } })
  if (!made.ok()) throw new Error(`the library wasn't made: ${made.status()} ${await made.text()}`)
  const id = (await made.json()).id
  for (let i = 0; i < 60 && sql(`SELECT count(*) FROM items WHERE library_id = ${id} AND kind = 'video'`) !== '8'; i++) await page.waitForTimeout(500)

  step('Shuffle, then Next seven times quickly: the last video still plays')
  await page.goto(`${base}/libraries/${key}/${id}`)
  await shown(page)
  await page.getByRole('button', { name: 'Shuffle', exact: true }).click()
  const player = page.locator('[data-player]')
  await player.waitFor({ timeout: 15000 })
  const playing = () => page.waitForFunction(() => {
    const v = document.querySelector('[data-player] video')
    return v && v.currentTime > 0.5 && !v.paused
  }, null, { timeout: 20000 })
  await playing()
  for (let i = 0; i < 7; i++) {
    const title = await page.getByRole('dialog', { name: /^Playing / }).getAttribute('aria-label')
    await page.mouse.move(700, 400 + i)
    await page.getByRole('button', { name: /^Next/ }).click()
    await page.waitForFunction((was) => document.querySelector('[role="dialog"][aria-label^="Playing "]')?.getAttribute('aria-label') !== was, title)
    await page.waitForTimeout(100)
  }
  await playing().catch(async () => {
    await page.screenshot({ path: `${out}/video-skip-stuck.png` })
    throw new Error('the video landed on after skipping quickly never plays')
  })
  await page.screenshot({ path: `${out}/video-skip.png` })
  if (errors.length) throw new Error(errors.join('\n'))
} finally {
  await browser.close()
}
console.log('✓ video-skip')
