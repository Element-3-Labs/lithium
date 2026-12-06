/** `chosen` with `code` turned on or off, in the order of `offered` (codes chosen but not offered last). */
export function toggleLanguage(offered: string[], chosen: string[], code: string, on: boolean): string[] {
  if (!on) return chosen.filter((c) => c !== code)
  const all = [...offered, ...chosen.filter((c) => !offered.includes(c))]
  return all.filter((c) => c === code || chosen.includes(c))
}
