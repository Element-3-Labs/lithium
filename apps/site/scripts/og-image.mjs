// The link-preview card (public/og.jpg, 1200×630): the Lithium logo and the home page's headline above its Home screenshot.
// Retake it after home.jpg changes: `pnpm build && pnpm exec astro preview --port 4391` then `node scripts/og-image.mjs`.
// `node scripts/og-image.mjs <url> github`: the repository's social preview instead (1280×640, assets/social-preview.jpg),
// uploaded by hand in the repository's Settings → General → Social preview (GitHub has no API for it).
import { chromium } from 'playwright-core'

const url = process.argv[2] ?? 'http://127.0.0.1:4391/'
const github = process.argv[3] === 'github'
const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage({ viewport: github ? { width: 1600, height: 800 } : { width: 1500, height: 788 }, deviceScaleFactor: 0.8 })
await page.goto(url, { waitUntil: 'networkidle' })
// Only the headline and the screenshot: no bar, animated logo, lead, buttons or cookie banner.
await page.addStyleTag({ content: `header[data-site-header], #cookie-banner, [data-hero-logo], main section:first-of-type :is(p, .btn, ul) { display: none !important }
  main section:first-of-type .wrap.pt-16 { padding-top: 0 !important } * { animation-play-state: paused !important }` })
// The Lithium mark and name above the headline: the header's own logo link, copied without its Beta badge.
await page.evaluate(() => {
  const logo = document.querySelector('header[data-site-header] a[href="/"]').cloneNode(true)
  logo.querySelector('.beta')?.remove()
  logo.removeAttribute('href')
  // Inline styles: the build ships only the utility classes the site uses.
  logo.className = 'font-logo font-medium tracking-tight'
  logo.style.cssText = 'display:flex; width:fit-content; align-items:center; gap:0.35rem; margin:0 auto 2.25rem; font-size:2.85rem; line-height:1'
  logo.querySelector('img').style.cssText = 'width:6.25rem; height:6.25rem; margin:-1.25rem -0.3rem -1.25rem 0'
  document.querySelector('main h1').before(logo)
})
await page.waitForTimeout(1200)
await page.screenshot({ path: new URL(github ? '../../../assets/social-preview.jpg' : '../public/og.jpg', import.meta.url).pathname, type: 'jpeg', quality: 85 })
await browser.close()
