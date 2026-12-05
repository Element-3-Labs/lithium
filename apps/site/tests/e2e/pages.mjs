// Every route: no console errors, no horizontal scroll at phone width, a full-page capture.
// Usage: pnpm build && BASE_URL=http://localhost:4399 OUT_DIR=… node tests/e2e/pages.mjs  (serve dist/ first)
import { mkdirSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

const base = process.env.BASE_URL ?? 'http://localhost:4399'
const out = process.env.OUT_DIR ?? '.impeccable/review'
mkdirSync(out, { recursive: true })

const files = (dir) => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : [join(dir, f)]))
const routes = files('dist').filter((f) => f.endsWith('index.html')).map((f) => f.slice(4, -10) || '/')

const browser = await chromium.launch({ channel: 'chrome', headless: true })
let failed = false
for (const [width, height] of [[1440, 900], [375, 800]]) {
  const page = await browser.newPage({ viewport: { width, height } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  for (const route of routes) {
    await page.goto(base + route)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    await page.screenshot({ path: `${out}/${route.replace(/\//g, '_').replace(/^_|_$/g, '') || 'home'}-${width}.png`, fullPage: true })
    const problems = [...errors.splice(0), ...(overflow > 0 ? [`overflows by ${overflow}px`] : [])]
    if (problems.length) failed = true
    console.log(`${problems.length ? '✗' : '•'} ${width}px ${route} ${problems.join(' | ')}`)
  }
  await page.close()
}
await browser.close()
if (failed) process.exit(1)
