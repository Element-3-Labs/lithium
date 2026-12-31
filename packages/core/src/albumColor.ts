/** A hue (0 to 1; any number, it goes round), a saturation and a lightness, as `#rrggbb`. */
export function hslHex(h: number, s: number, l: number): string {
  const part = (n: number) => {
    const k = (n + ((h % 1) + 1) * 12) % 12
    return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0')
  }
  return `#${part(0)}${part(8)}${part(4)}`
}

function hueOf(color: string): { hue: number; much: number } {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16) / 255) as [number, number, number]
  const [max, min] = [Math.max(r, g, b), Math.min(r, g, b)]
  const d = max - min
  if (!d) return { hue: 0, much: 0 }
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return { hue: h / 6, much: d / (max + min > 1 ? 2 - max - min : max + min) }
}

/** Lithium's orange, and the accent the server gives artwork without a colour it can use (`DEFAULT_ACCENT`, palette.rs). */
const ORANGE = 0.085
const DEFAULT = hueOf('#e5a00d').hue
/**
 * An album's own hue (0 to 1). Greens and reds are never the server's accent: it gives its default one,
 * and the background says what the cover is like. Without any colour, Lithium's orange.
 */
export function albumHue(palette?: { background: string; accent: string } | null): number {
  if (!palette) return ORANGE
  const accent = hueOf(palette.accent)
  if (Math.abs(accent.hue - DEFAULT) > 0.004) return accent.hue
  const ground = hueOf(palette.background)
  return ground.much >= 0.25 ? ground.hue : ORANGE
}
