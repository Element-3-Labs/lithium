/** Hues for initials avatars: blues, violets, pinks and ambers; never the red or green of states. */
const HUES = [212, 236, 262, 288, 312, 334, 52, 74]

/** A stable background colour for someone without a photo. */
export function avatarColor(seed: string | number): string {
  let hash = 0
  for (const char of String(seed)) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return `oklch(0.52 0.13 ${HUES[hash % HUES.length]})`
}

/** "Sam Lee" → "S" */
export function initial(name: string): string {
  return (name.trim()[0] ?? '?').toUpperCase()
}
