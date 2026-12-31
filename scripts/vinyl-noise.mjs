// Draws the dust on the full player's "Vinyl": white grains, few of them bright, as a square which repeats without a
// seam. The same picture for the web UI and the Apple TV, and the same at each run.
// Usage: node scripts/vinyl-noise.mjs
import { writeFileSync } from 'node:fs'
import { crc32, deflateSync } from 'node:zlib'

const SIZE = 256
let seed = 1
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
// Each row: no filter, then grey and alpha for each point.
const rows = Buffer.alloc(SIZE * (1 + SIZE * 2))
for (let y = 0; y < SIZE; y++)
  for (let x = 0; x < SIZE; x++) {
    const at = y * (1 + SIZE * 2) + 1 + x * 2
    rows[at] = 255
    rows[at + 1] = Math.round(255 * random() ** 4)
  }
const chunk = (name, data) => {
  const body = Buffer.concat([Buffer.from(name), data])
  const [size, sum] = [Buffer.alloc(4), Buffer.alloc(4)]
  size.writeUInt32BE(data.length)
  sum.writeUInt32BE(crc32(body))
  return Buffer.concat([size, body, sum])
}
const header = Buffer.alloc(13)
header.writeUInt32BE(SIZE, 0)
header.writeUInt32BE(SIZE, 4)
header.set([8, 4], 8)
const png = Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', header), chunk('IDAT', deflateSync(rows, { level: 9 })), chunk('IEND', Buffer.alloc(0))])
for (const path of ['apps/web/src/assets/vinyl/noise.png', 'apps/appletv/assets/images/vinyl-noise.png']) writeFileSync(new URL(`../${path}`, import.meta.url), png)
