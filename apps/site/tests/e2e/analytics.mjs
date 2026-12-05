// Analytics: nothing reaches PostHog before Accept or after Decline; after Accept, page views and the
// site's events arrive with the right properties. PostHog's own script loads, but its event requests are
// answered here, so no test event reaches the real project.
// Usage: PUBLIC_LITHIUM_VERSION=0.1.0 pnpm build && BASE_URL=http://localhost:4399 node tests/e2e/analytics.mjs  (serve dist/ first)
import assert from 'node:assert/strict'
import { gunzipSync } from 'node:zlib'
import { chromium } from 'playwright-core'

const base = process.env.BASE_URL ?? 'http://localhost:4399'
const browser = await chromium.launch({ channel: 'chrome', headless: true })

/** A visitor whose PostHog events are collected instead of sent. */
async function visitor() {
  // PostHog drops headless Chrome as a bot: present an ordinary desktop Chrome.
  const context = await browser.newContext({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36' })
  await context.addInitScript(() => Object.defineProperty(navigator, 'webdriver', { get: () => false }))
  const events = []
  await context.route((url) => url.host === 'eu.i.posthog.com', async (route) => {
    const req = route.request()
    const raw = req.postDataBuffer()
    if (raw?.length) {
      const text = raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw).toString() : raw.toString()
      const body = JSON.parse(text.startsWith('data=') ? Buffer.from(decodeURIComponent(text.slice(5)), 'base64').toString() : text)
      events.push(...(Array.isArray(body) ? body : body.batch ?? [body]))
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{"status":1}' })
  })
  // Release files and other sites: answered empty, so clicking a download stays local.
  await context.route((url) => url.host === 'github.com', (route) => route.fulfill({ status: 200, body: '' }))
  const page = await context.newPage()
  return { context, page, events, banner: page.getByRole('region', { name: 'Cookie choice' }) }
}
const named = (events, name) => events.filter((e) => e.event === name)
const until = async (fn) => {
  for (let i = 0; i < 50 && !fn(); i++) await new Promise((r) => setTimeout(r, 200))
  return fn()
}

{
  const { context, page, events, banner } = await visitor()
  await page.goto(base + '/')
  await page.getByRole('link', { name: 'Download Lithium' }).click()
  await page.waitForURL('**/download/')
  await page.waitForTimeout(1500)
  assert.equal(events.length, 0)
  await banner.getByRole('button', { name: 'Decline' }).click()
  await page.goto(base + '/donate/thanks/')
  await page.waitForTimeout(1500)
  assert.equal(events.length, 0)
  assert.equal(await page.evaluate(() => window.posthog?.__loaded), undefined)
  console.log('• nothing is sent before Accept or with Decline')
  await context.close()
}

{
  const { context, page, events, banner } = await visitor()
  await page.goto(base + '/')
  await banner.getByRole('button', { name: 'Accept' }).click()
  assert.ok(await until(() => named(events, '$pageview').length), 'a page view after Accept')
  console.log('• Accept counts the page view')

  await page.getByRole('link', { name: 'Download Lithium' }).click()
  await page.waitForURL('**/download/')
  assert.ok(await until(() => named(events, 'cta_clicked').some((e) => e.properties.target === 'download')))
  await page.getByRole('link', { name: 'Download for macOS' }).click()
  assert.ok(await until(() => named(events, 'download_clicked').length), 'download_clicked')
  const dl = named(events, 'download_clicked')[0].properties
  assert.deepEqual([dl.app, dl.platform, dl.arch, dl.format, dl.location], ['desktop', 'macos', 'arm64', 'dmg', '/download/'])
  console.log('• download clicks carry platform, arch and format')

  await page.goto(base + '/donate/thanks/')
  assert.ok(await until(() => named(events, 'donate_completed').length), 'donate_completed (sent from a page script before PostHog loads)')
  await page.goto(base + '/no-such-page/')
  assert.ok(await until(() => named(events, 'page_not_found').some((e) => e.properties.path === '/no-such-page/')))
  console.log('• page events are queued until PostHog loads, then sent')

  await page.getByRole('button', { name: 'Cookie settings' }).click()
  await banner.getByRole('button', { name: 'Decline' }).click()
  assert.deepEqual(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('ph_') || k.startsWith('__ph'))), [])
  const before = events.length
  await page.goto(base + '/download/')
  await page.waitForTimeout(1500)
  assert.equal(events.length, before)
  console.log('• Decline after Accept stops counting and deletes PostHog’s identifier')
  await context.close()
}

await browser.close()
