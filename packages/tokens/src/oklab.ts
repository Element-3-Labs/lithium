// CSS Color 4's sRGB ↔ OKLab (its matrices, which browsers use), for `color-mix(in oklab, …)` outside a browser.
type Vec = [number, number, number]
const mul = (m: number[][], v: Vec): Vec => m.map((r) => r[0]! * v[0] + r[1]! * v[1] + r[2]! * v[2]) as Vec

const TO_LMS = [
  [0.41222146947076305, 0.5363325372617348, 0.05144599326750221],
  [0.21190349581782522, 0.6806995506452344, 0.10739695353694056],
  [0.08830245919005643, 0.2817188391361215, 0.6299787016738222],
]
const TO_LAB = [
  [0.210454268309314, 0.7936177747023054, -0.0040720430116193],
  [1.9779985324311684, -2.4285922420485799, 0.450593709617411],
  [0.0259040424655478, 0.7827717124575296, -0.8086757549230774],
]
const FROM_LAB = [
  [1, 0.39633777737617504, 0.21580375730991364],
  [1, -0.10556134581565856, -0.06385417282581334],
  [1, -0.08948417752981182, -1.2914855480194094],
]
const FROM_LMS = [
  [4.076741636075957, -3.3077115392580616, 0.2309699031821044],
  [-1.2684379732850315, 2.609757349287689, -0.3413193760026573],
  [-0.004196076138675533, -0.7034186179359364, 1.707614694074612],
]

const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const gamma = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)
const byte = (c: number) => Math.round(Math.min(1, Math.max(0, c)) * 255)
const hex2 = (n: number) => n.toString(16).padStart(2, '0')

function parse(hex: string): Vec {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) throw new Error(`not a #rrggbb colour: ${hex}`)
  const n = parseInt(m[1]!, 16)
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}
const toLab = (rgb: Vec) => mul(TO_LAB, mul(TO_LMS, rgb.map(linear) as Vec).map(Math.cbrt) as Vec)
const fromLab = (lab: Vec) => mul(FROM_LMS, mul(FROM_LAB, lab).map((c) => c ** 3) as Vec).map(gamma) as Vec

/**
 * `color-mix(in oklab, a aWeight%, b bWeight%)` for opaque `#rrggbb` colours. As in CSS, weights that
 * add up to less than 100 are scaled to 100 and the rest becomes transparency: the result is then
 * `#rrggbbaa` (the browser keeps 8 bits a channel; `flatten` composites it like the browser does).
 */
export function mixOklab(a: string, aWeight: number, b: string, bWeight: number): string {
  const sum = aWeight + bWeight
  if (!(sum > 0) || aWeight < 0 || bWeight < 0) throw new Error('color-mix weights must be positive')
  const [la, lb] = [toLab(parse(a)), toLab(parse(b))]
  const mixed = fromLab(la.map((c, i) => (c * aWeight + lb[i]! * bWeight) / sum) as Vec)
  const rgb = mixed.map((c) => hex2(byte(c))).join('')
  return sum >= 100 ? `#${rgb}` : `#${rgb}${hex2(byte(sum / 100))}`
}

/** A `#rrggbbaa` colour drawn over an opaque `ground`, as `#rrggbb`. */
export function flatten(color: string, ground: string): string {
  if (color.length !== 9) return color
  const alpha = parseInt(color.slice(7), 16) / 255
  const top = parse(color.slice(0, 7))
  const under = parse(ground)
  return `#${top.map((c, i) => hex2(Math.round((c * alpha + under[i]! * (1 - alpha)) * 255))).join('')}`
}

/** A CSS `oklch(L C H)` colour (L 0–1, H in degrees; as `avatarColor` makes them) as `#rrggbb`, for platforms without oklch(). */
export function oklchToHex(css: string): string {
  const m = /^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\)$/.exec(css.trim())
  if (!m) throw new Error(`not an oklch() colour: ${css}`)
  const [l, c, h] = [Number(m[1]), Number(m[2]), (Number(m[3]) * Math.PI) / 180]
  return `#${fromLab([l, c * Math.cos(h), c * Math.sin(h)])
    .map((v) => hex2(byte(v)))
    .join('')}`
}
