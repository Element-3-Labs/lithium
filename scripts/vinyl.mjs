// Draws the record of the full-screen player's "Vinyl", for the web UI and the Apple TV app:
// - light: the lamp's reflections on the grooves, as fans whose edges break into fine streaks, since each groove
//   sends the light back a little differently. White with transparency: the apps give it the album's colour.
// - wear: what turns with the record, seen where the light falls: grooves cut deeper here and there, and dust.
// - pin: the turntable's steel pin seen from above, ray traced under the light of a photographed studio.
// Needs ImageMagick 7 (`magick`), and for the pin a studio's light from Poly Haven (CC0), not kept here:
// https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/studio_small_09_1k.hdr
// Usage: node scripts/vinyl.mjs [studio_small_09_1k.hdr]   (without the file, the pin stays as it is)
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { VINYL_EXTENT, VINYL_GAPS, VINYL_START } from '../packages/core/src/vinylGaps.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const web = join(root, 'apps/web/src/visualizers/vinyl')
mkdirSync(web, { recursive: true })
function save(name, size, pixels, quality) {
  const file = join(web, `${name}.webp`)
  execFileSync('magick', ['-size', `${size}x${size}`, '-depth', '8', 'rgba:-', '-quality', String(quality), '-define', `webp:alpha-quality=${quality}`, '-define', 'webp:method=6', file], { input: pixels })
  copyFileSync(file, join(root, 'apps/appletv/src/visualizers/vinyl', `${name}.webp`))
}

const clamp = (v) => Math.min(1, Math.max(0, v))
const step = (from, to, v) => { const t = clamp((v - from) / (to - from)); return t * t * (3 - 2 * t) }
/** From 0 to 1, the same at each run. */
function hash(x, y, seed) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 2246822519)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32
}
const line = (x, seed) => { const i = Math.floor(x); return hash(i, 0, seed) + (hash(i + 1, 0, seed) - hash(i, 0, seed)) * (x - i) }
/** Noise along a groove (`turn`, 0 to 1, `cells` round), another for each groove. */
function along(turn, groove, cells, seed) {
  const [x, y] = [turn * cells, Math.floor(groove)]
  const i = Math.floor(x)
  const mix = (row) => { const [a, b] = [hash(i % cells, row, seed), hash((i + 1) % cells, row, seed)]; return a + (b - a) * step(0, 1, x - i) }
  return mix(y) + (mix(y + 1) - mix(y)) * (groove - y)
}

const SIZE = 2048
/** Each point of the record: its place in label radii, its angle (degrees, clockwise from the right), its groove. */
function record(draw) {
  const pixels = Buffer.alloc(SIZE * SIZE * 4, 255)
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      const [dx, dy] = [x + 0.5 - SIZE / 2, y + 0.5 - SIZE / 2]
      const points = Math.hypot(dx, dy)
      const r = (points / (SIZE / 2)) * VINYL_EXTENT
      const [value, alpha] = r < VINYL_START * 0.98 || r > VINYL_EXTENT * 1.42 ? [255, 0] : draw(r, ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360, points)
      const at = (y * SIZE + x) * 4
      pixels.fill(value, at, at + 3)
      pixels[at + 3] = Math.round(255 * clamp(alpha))
    }
  return pixels
}

/** The reflections: from and to (degrees), how bright. Two lamps, each seen on both sides of the middle. */
const FANS = [[296, 340, 1], [116, 160, 0.9], [207, 231, 0.38], [27, 49, 0.34]]
save('light', SIZE, record((r, angle, points) => {
  const track = VINYL_GAPS.findIndex((gap) => r < gap)
  // Each track was cut a little differently; within it, each groove too.
  const [shift, level] = [(hash(track, 1, 5) - 0.5) * 5, 0.82 + 0.18 * hash(track, 2, 5)]
  const groove = points / 1.4
  let light = 0
  FANS.forEach(([from, to, bright], n) => {
    const ragged = (seed, wide) => ((line(groove, seed + n) - 0.5) * 0.6 + (line(points / 9, seed + 20 + n) - 0.5) * 0.4 + (along(angle / 360, groove, 300, seed + 40 + n) - 0.5) * 0.7) * (wide * 1.3) / Math.sqrt(r)
    // The far edge is crisp, and shows each groove; the near one fades.
    const [a, b] = [angle - from - shift - ragged(100, 5), to + shift * 0.6 - angle - ragged(200, 6)]
    const shape = step(-7, 13, a) * (0.75 * step(-1.5, 5, b) + 0.25 * step(-14, 4, b))
    light += bright * shape * (0.5 + 0.5 * step(0.2, 1, (angle - from) / (to - from)))
  })
  return [255, light * level * (0.88 + 0.12 * line(groove, 9)) * step(VINYL_START * 0.985, VINYL_START * 1.01, r)]
}), 70)

save('wear', SIZE, record((r, angle, points) => {
  const turn = angle / 360
  const deep = step(0.5, 0.95, along(turn, points / 1.6, 30, 1)) * 0.26 + step(0.45, 1, along(turn, points / 40, 9, 2)) * 0.4
  const speck = along(turn, points / 1.3, Math.max(40, Math.round(points * 3)), 3)
  return speck > 0.988 ? [255, 0.13] : [0, deep]
}), 45)

/** The studio's light (Radiance RGBE, run-length encoded), seen towards x, y, z (z up, to the eye). */
function studio(path) {
  const file = readFileSync(path)
  let at = file.indexOf('\n\n') + 2
  const end = file.indexOf('\n', at)
  const [, height, width] = file.toString('latin1', at, end).match(/-Y (\d+) \+X (\d+)/).map(Number)
  at = end + 1
  const bytes = Buffer.alloc(width * height * 4)
  for (let y = 0; y < height; y++) {
    at += 4
    for (let part = 0; part < 4; part++)
      for (let x = 0; x < width; ) {
        const count = file[at++]
        const same = count > 128
        for (let i = 0; i < (same ? count - 128 : count); i++) bytes[(y * width + x++) * 4 + part] = same ? file[at] : file[at + i]
        at += same ? 1 : count
      }
  }
  return (x, y, z) => {
    const across = Math.floor((Math.atan2(y, x) / (2 * Math.PI) + 0.5) * width) % width
    const p = (Math.min(height - 1, Math.floor((Math.acos(Math.min(1, Math.max(-1, z))) / Math.PI) * height)) * width + across) * 4
    const scale = 2 ** (bytes[p + 3] - 136)
    return [bytes[p] * scale, bytes[p + 1] * scale, bytes[p + 2] * scale]
  }
}

const hdr = process.argv[2]
if (hdr) {
  const light = studio(hdr)
  const PIN = 192
  const pixels = Buffer.alloc(PIN * PIN * 4)
  // The pin fills 90% of the hole. Its top is turned flat, with a bevel around it.
  const EDGE = 0.9
  const [TILT, TURN] = [45, 0].map((d) => [Math.cos((d * Math.PI) / 180), Math.sin((d * Math.PI) / 180)])
  // What the sleeve, the wall and the person send back.
  const FILL = 0.16
  const slope = (r) => 0.02 + 0.62 * step(0.72, 0.77, r) + 2 * step(0.92, 1, r)
  for (let y = 0; y < PIN; y++)
    for (let x = 0; x < PIN; x++) {
      const sum = [0, 0, 0, 0]
      const RAYS = 144
      for (let ray = 0; ray < RAYS; ray++) {
        const [px, py] = [((x + hash(ray, x, y)) / PIN) * 2 - 1, ((y + hash(ray, y, x + 999)) / PIN) * 2 - 1]
        const out = Math.hypot(px, py)
        if (out > 0.99) continue
        sum[3]++
        const r = out / EDGE
        if (r > 1) continue // the hole's dark
        const [ux, uy] = out ? [px / out, py / out] : [1, 0]
        // The lathe's marks: fine rings, which spread the light away from the middle and towards it.
        const mark = (line(r * 22, 7) - 0.5) * 0.2 + (hash(ray, x + 5, y + 5) - 0.5) * (r < 0.74 ? 0.95 : 0.3)
        const s = slope(r) + mark
        const long = Math.hypot(s, 1)
        const [nx, ny, nz] = [(ux * s) / long, (uy * s) / long, 1 / long]
        const [rx, ry, rz] = [2 * nz * nx, 2 * nz * ny, 2 * nz * nz - 1]
        // The studio's lamp is brought above the record, at the top right as the one of the grooves.
        const [tx, tz] = [rx * TILT[0] - rz * TILT[1], rx * TILT[1] + rz * TILT[0]]
        const color = light(tx * TURN[0] - ry * TURN[1], tx * TURN[1] + ry * TURN[0], tz)
        // Down its side, the record hides the room.
        const open = 1 - 0.75 * step(0.86, 1, r)
        ;[0.58, 0.57, 0.55].forEach((steel, i) => { sum[i] += (Math.min(color[i], 3) + FILL) * steel * open })
      }
      const at = (y * PIN + x) * 4
      if (!sum[3]) continue
      for (let i = 0; i < 3; i++) {
        const v = (sum[i] / sum[3]) * 0.9
        pixels[at + i] = Math.round(255 * clamp((v * (2.51 * v + 0.03)) / (v * (2.43 * v + 0.59) + 0.14)) ** (1 / 2.2))
      }
      pixels[at + 3] = Math.round((255 * sum[3]) / RAYS)
    }
  save('pin', PIN, pixels, 92)
}
