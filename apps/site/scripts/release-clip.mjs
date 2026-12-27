// A short clip of the app for a release (≤ 20 s): the Movies library, a film's page, playback. Run after
// screenshots.mjs on the same demo server (it sets up the owner, the libraries and Sintel's picture).
// BASE_URL=http://localhost:18900 OUT_DIR=<dir> node scripts/release-clip.mjs
// Writes <OUT_DIR>/lithium.mp4 and lithium.gif (README size). Review it like any capture: only
// credited works may appear (src/content/legal/credits.md).
import { execFileSync } from 'node:child_process'
import { mkdirSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

const base = process.env.BASE_URL ?? 'http://localhost:18900'
const out = process.env.OUT_DIR
if (!out) throw new Error('OUT_DIR is required')
const raw = join(out, 'clip-raw')
mkdirSync(raw, { recursive: true })
const size = { width: 1280, height: 800 }

const browser = await chromium.launch({ channel: 'chrome', headless: true })
// Sign in before recording, so the clip starts on Home.
const login = await browser.newContext({ viewport: size })
const page0 = await login.newPage()
await page0.goto(base + '/login')
await page0.getByLabel('Username').fill('demo')
await page0.getByLabel('Password').fill('a long demo password')
await page0.getByRole('button', { name: 'Sign in' }).click()
await page0.waitForURL((u) => !u.pathname.startsWith('/login'))
const state = await login.storageState()
await login.close()

const context = await browser.newContext({ viewport: size, storageState: state, recordVideo: { dir: raw, size } })
// No splash, no job pills (the screenshots' rule).
await context.addInitScript(() => addEventListener('DOMContentLoaded', () => { document.getElementById('splash')?.remove(); document.head.append(Object.assign(document.createElement('style'), { textContent: '[aria-label$=": open Jobs"] { display: none !important }' })) }))
// The demo media has no upcoming releases: no empty "Coming this week" on Home (as in screenshots.mjs).
await context.addInitScript(() => localStorage.setItem('lithium-home', JSON.stringify({ ...JSON.parse(localStorage.getItem('lithium-home') ?? '{}'), coming: false })))
const page = await context.newPage()
const pause = (ms) => page.waitForTimeout(ms)
// No resume point left by the screenshots: Sintel starts from its page like a first watch.
const api = (path, method = 'GET', body) => page.evaluate(async ([path, method, body]) => (await fetch(path, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined })).json().catch(() => null), [path, method, body])
await page.goto(base + '/')
const movies = (await api('/api/v1/libraries')).find((l) => l.name === 'Movies')
const list = await api(`/api/v1/libraries/${movies.id}/items`)
const sintel = (list.items ?? list).find((m) => m.title === 'Sintel')
if (sintel) await api(`/api/v1/items/${sintel.id}/progress`, 'PUT', { position: 0, duration: sintel.length ?? 1 })
await page.getByRole('link', { name: 'Movies', exact: true }).first().click()
await page.waitForLoadState('networkidle')
await pause(2500)
// The wheel scrolls what is under the pointer: the grid, not the sidebar.
await page.mouse.move(800, 500)
await page.mouse.wheel(0, 400)
await pause(1500)
await page.mouse.wheel(0, -400)
await pause(800)
await page.getByRole('link', { name: /Sintel/ }).first().click()
await page.waitForLoadState('networkidle')
await pause(3000)
await page.getByRole('button', { name: /^(Play|Resume from .*)$/ }).first().click()
await page.locator('video').waitFor()
await page.evaluate(() => new Promise((done) => { const v = document.querySelector('video'); v.currentTime = 312; v.addEventListener('playing', done, { once: true }); v.play().catch(done) }))
await page.mouse.move(640, 400)
await pause(4000)
await context.close()
await browser.close()

const webm = join(raw, readdirSync(raw).find((f) => f.endsWith('.webm')))
const ffmpeg = (...args) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...args])
ffmpeg('-i', webm, '-t', '20', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '23', '-movflags', '+faststart', '-an', join(out, 'lithium.mp4'))
// The README's GIF: 720 px wide, 8 fps, one palette for the whole clip (under 5 MB, GitHub's limit for a README picture).
ffmpeg('-i', webm, '-t', '20', '-vf', 'fps=8,scale=720:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128[p];[b][p]paletteuse=dither=bayer:bayer_scale=4', join(out, 'lithium.gif'))
rmSync(raw, { recursive: true })
console.log(`• ${out}/lithium.mp4 and lithium.gif`)
