// Makes the assets that copy the web UI's CSS effects, which tvOS can't draw itself:
// the default backdrop's glow and grain (styles.css .glow, .grain), the navigation tick
// (web lib/navSound.ts), the logo and the wordmark's font (Space Grotesk 500 as TTF).
// Run from apps/appletv: node scripts/assets.mjs  (needs Chrome, through apps/web's playwright-core)
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { inflateSync } from 'node:zlib'

const web = new URL('../../web/', import.meta.url)
const out = (path) => new URL(`../assets/${path}`, import.meta.url)
const require = createRequire(web)

copyFileSync(new URL('src/assets/logo.png', web), out('images/logo.png'))

// WOFF 1 → TTF: the same tables, inflated, in an sfnt directory.
const woff = readFileSync(require.resolve('@fontsource/space-grotesk/files/space-grotesk-latin-500-normal.woff'))
const count = woff.readUInt16BE(12)
const tables = Array.from({ length: count }, (_, i) => {
  const at = 44 + i * 20
  const [offset, compLength, origLength] = [woff.readUInt32BE(at + 4), woff.readUInt32BE(at + 8), woff.readUInt32BE(at + 12)]
  const raw = woff.subarray(offset, offset + compLength)
  return { tag: woff.subarray(at, at + 4), checksum: woff.readUInt32BE(at + 16), data: compLength < origLength ? inflateSync(raw) : raw }
})
const head = Buffer.alloc(12 + 16 * count)
woff.copy(head, 0, 4, 8)
head.writeUInt16BE(count, 4)
const power = 2 ** Math.floor(Math.log2(count))
head.writeUInt16BE(power * 16, 6)
head.writeUInt16BE(Math.log2(power), 8)
head.writeUInt16BE(count * 16 - power * 16, 10)
let offset = head.length
const bodies = tables.map((t, i) => {
  t.tag.copy(head, 12 + i * 16)
  head.writeUInt32BE(t.checksum, 16 + i * 16)
  head.writeUInt32BE(offset, 20 + i * 16)
  head.writeUInt32BE(t.data.length, 24 + i * 16)
  const padded = Buffer.alloc(Math.ceil(t.data.length / 4) * 4)
  t.data.copy(padded)
  offset += padded.length
  return padded
})
writeFileSync(out('fonts/SpaceGrotesk-Medium.ttf'), Buffer.concat([head, ...bodies]))

// The tick: a sine falling from 1400 to 900 Hz in 40 ms, up to 0.06 in 4 ms and down by 50 ms.
const rate = 44100
const samples = Math.round(rate * 0.06)
const pcm = Buffer.alloc(44 + samples * 2)
let phase = 0
for (let i = 0; i < samples; i++) {
  const t = i / rate
  const freq = 1400 * (900 / 1400) ** Math.min(1, t / 0.04)
  phase += (2 * Math.PI * freq) / rate
  const gain = t < 0.004 ? 0.0001 * (0.06 / 0.0001) ** (t / 0.004) : t < 0.05 ? 0.06 * (0.0001 / 0.06) ** ((t - 0.004) / 0.046) : 0
  pcm.writeInt16LE(Math.round(Math.sin(phase) * gain * 32767), 44 + i * 2)
}
pcm.write('RIFF', 0)
pcm.writeUInt32LE(36 + samples * 2, 4)
pcm.write('WAVEfmt ', 8)
pcm.writeUInt32LE(16, 16)
pcm.writeUInt16LE(1, 20)
pcm.writeUInt16LE(1, 22)
pcm.writeUInt32LE(rate, 24)
pcm.writeUInt32LE(rate * 2, 28)
pcm.writeUInt16LE(2, 32)
pcm.writeUInt16LE(16, 34)
pcm.write('data', 36)
pcm.writeUInt32LE(samples * 2, 40)
writeFileSync(out('sounds/tick.wav'), pcm)
// tvOS plays it itself on focus moves (modules/focus-sound bundles it).
writeFileSync(new URL('../modules/focus-sound/ios/tick.wav', import.meta.url), pcm)

// Glow and grain, drawn by Chrome from styles.css's own rules, at full strength: the app applies
// their opacity (0.045, 0.04), which keeps the 8-bit image from banding.
const { chromium } = require('playwright-core')
const browser = await chromium.launch({ channel: 'chrome' })
const css = readFileSync(new URL('src/styles.css', web), 'utf8')
const rule = (name) => css.slice(css.indexOf(`.${name} {`), css.indexOf('}', css.indexOf(`.${name} {`)) + 1)
// The glow over the 1920×1080 screen, where the web's FocusBackdrop puts it (still, as on TVs); half size, it's blurred anyway.
const glow = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 0.5 })
await glow.setContent(`<style>html,body{margin:0;background:transparent}${rule('glow').replace('var(--glow-angle)', '0deg')}.glow{animation:none;opacity:1}</style>
  <div class="glow" style="position:absolute;top:-25vh;right:-10%;height:60vh;width:60%;border-radius:9999px"></div>`)
await glow.screenshot({ path: out('images/glow.png').pathname, omitBackground: true })
// The grain (70% × 80vh, its radial mask applied) as black and white over the ground, standing in for
// mix-blend-mode: overlay, which tvOS can't do: on a ground of lightness b, overlay with noise n is b·2n,
// so darker spots are black at alpha 1−2n and lighter ones white at b(2n−1)/(1−b).
const grain = await browser.newPage({ viewport: { width: 1344, height: 864 } })
const url = /url\("([^"]+)"\)/.exec(rule('grain'))[1]
const png = await grain.evaluate(async (src) => {
  const tile = new Image()
  tile.src = src
  await tile.decode()
  const [w, h] = [1344, 864]
  const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h })
  const g = canvas.getContext('2d')
  g.fillStyle = g.createPattern(tile, 'repeat')
  g.fillRect(0, 0, w, h)
  const img = g.getImageData(0, 0, w, h)
  const b = 0x15 / 255
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      const n = img.data[i] / 255
      // closest-side ellipse: black to 40%, then fading out at the edge.
      const r = Math.hypot((x - w / 2) / (w / 2), (y - h / 2) / (h / 2))
      const mask = r <= 0.4 ? 1 : r >= 1 ? 0 : 1 - (r - 0.4) / 0.6
      const light = n > 0.5
      const alpha = (light ? (b * (2 * n - 1)) / (1 - b) : 1 - 2 * n) * mask
      img.data.set([light ? 255 : 0, light ? 255 : 0, light ? 255 : 0, Math.round(alpha * 255)], i)
    }
  g.putImageData(img, 0, 0)
  return canvas.toDataURL('image/png')
}, url)
writeFileSync(out('images/grain.png'), Buffer.from(png.split(',')[1], 'base64'))
await browser.close()
console.log('assets written')
