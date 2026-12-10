import { encode } from 'uqr'

/** A QR code of `text` as one SVG path (a unit square per dark module) and its size in modules, 2 of border. */
export function qrPath(text: string): { path: string; size: number } {
  const { data, size } = encode(text, { border: 2 })
  const path = data.flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : ''))).join('')
  return { path, size }
}
