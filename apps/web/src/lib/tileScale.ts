/** The sizes a library's tiles can take, from its usual one: a pinch moves one step. */
const SCALES = [0.75, 1, 1.25, 1.5, 2]

/** A remembered size, else the usual one. */
export const tileScale = (stored: string | null) => (SCALES.includes(Number(stored)) ? Number(stored) : 1)

/** One step bigger (`out`, spreading the fingers) or smaller (`in`), stopping at the ends. */
export function nextTileScale(scale: number, way: 'in' | 'out'): number {
  const at = SCALES.indexOf(scale)
  return SCALES[Math.min(SCALES.length - 1, Math.max(0, (at < 0 ? 1 : at) + (way === 'out' ? 1 : -1)))]!
}
