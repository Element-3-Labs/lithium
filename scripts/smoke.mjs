// Draws what the full-screen player shows for music without a cover, for the web UI and the Apple TV app:
// the Lithium mark, cut to its edges (it bounces on them), and the "smoke" behind: two pictures of soft noise
// that the apps slide over each other. White, with transparency: the apps give them the logo's colours (`smokeColors`).
// Needs ImageMagick 7 (`magick`). Usage: node scripts/smoke.mjs
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const web = join(root, 'apps/web/src/visualizers/caged-logo')
const tv = join(root, 'apps/appletv/src/visualizers/caged-logo')
mkdirSync(web, { recursive: true })

const [W, H] = [480, 300]
const smooth = (t) => t * t * t * (t * (t * 6 - 15) + 10)
/** Value noise from 0 to 1, the same at each run (`seed`), `cells` across. */
function noise(seed, cells) {
  const at = (x, y) => {
    let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 2246822519)
    h = Math.imul(h ^ (h >>> 13), 1274126177)
    return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32
  }
  return (px, py) => {
    const [x, y] = [(px / W) * cells, (py / W) * cells]
    const [i, j] = [Math.floor(x), Math.floor(y)]
    const [u, v] = [smooth(x - i), smooth(y - j)]
    const mix = (a, b, t) => a + (b - a) * t
    return mix(mix(at(i, j), at(i + 1, j), u), mix(at(i, j + 1), at(i + 1, j + 1), u), v)
  }
}
/** Two octaves, the second bending the first: smoke rather than blobs. */
function smoke(seed) {
  const [bend, big, small] = [noise(seed, 3), noise(seed + 1, 4), noise(seed + 2, 9)]
  return (x, y) => {
    const b = (bend(x, y) - 0.5) * 160
    return 0.78 * big(x + b + 500, y - b + 500) + 0.22 * small(x + b + 500, y + 500)
  }
}
const step = (from, to, v) => smooth(Math.min(1, Math.max(0, (v - from) / (to - from))))

function picture(name, pixel) {
  const raw = Buffer.alloc(W * H * 4)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) raw.set(pixel(x, y).map(Math.round), (y * W + x) * 4)
  const file = join(web, `${name}.webp`)
  execFileSync('magick', ['-size', `${W}x${H}`, '-depth', '8', 'rgba:-', '-virtual-pixel', 'edge', '-blur', '0x16', '-quality', '100', file], { input: raw })
  copyFileSync(file, join(tv, `${name}.webp`))
}
const body = smoke(11)
picture('smoke', (x, y) => [255, 255, 255, 255 * step(0.2, 0.9, body(x, y))])
// Light behind the smoke: about a sixth of the picture, brightest in its middle.
const light = smoke(3)
picture('light', (x, y) => [255, 255, 255, 140 * step(0.48, 0.95, light(x, y)) ** 1.2])

// The light that leaves a side touched, fading as softly as the web's (drawn in CSS there: tvOS has no radial gradient).
const glow = Buffer.alloc(256 * 256 * 4)
for (let i = 0; i < 256 * 256; i++) {
  const r = Math.min(1, Math.hypot((i % 256) - 127.5, Math.floor(i / 256) - 127.5) / 127.5) ** 2
  glow.set([255, 255, 255, Math.round(204 * Math.exp(-1.6 * r) * (1 - r) ** 2)], i * 4)
}
execFileSync('magick', ['-size', '256x256', '-depth', '8', 'rgba:-', '-quality', '100', join(tv, 'glow.webp')], { input: glow })

const mark = join(root, 'apps/web/src/assets/no-cover/mark.webp')
const source = join(root, 'apps/desktop/src-tauri/icons/Icon.icon/Assets/mark.png')
const box = execFileSync('magick', [source, '-alpha', 'extract', '-threshold', '50%', '-format', '%@', 'info:'], { encoding: 'utf8' })
execFileSync('magick', [source, '-crop', box, '+repage', '-resize', '480x480', '-quality', '88', mark])
copyFileSync(mark, join(root, 'apps/appletv/assets/images/no-cover-mark.webp'))
