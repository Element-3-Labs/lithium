/**
 * Languages a person can choose to speak and read descriptions in: tags with a region, as speech
 * recognizers, text-to-speech and TMDB want them.
 */
export const LOCALES = ['en-US', 'en-GB', 'fr-FR', 'fr-CA', 'de-DE', 'es-ES', 'es-MX', 'it-IT', 'pt-BR', 'pt-PT', 'nl-NL', 'sv-SE', 'nb-NO', 'da-DK', 'fi-FI', 'pl-PL', 'ru-RU', 'ja-JP', 'ko-KR', 'zh-CN'] as const

/** A language's name in that language, capitalized ("Français (France)"); the tag itself when unknown. */
export function localeName(tag: string): string {
  try {
    const name = new Intl.DisplayNames([tag], { type: 'language', languageDisplay: 'standard' }).of(tag)
    return name ? name.charAt(0).toLocaleUpperCase(tag) + name.slice(1) : tag
  } catch {
    return tag
  }
}

/** The listed language closest to the device's (`fr-BE` → `fr-FR`); en-US when none is close. */
export function bestLocale(device: string | null | undefined): string {
  if (!device) return 'en-US'
  const exact = LOCALES.find((l) => l.toLowerCase() === device.toLowerCase())
  if (exact) return exact
  const language = device.split('-')[0]!.toLowerCase()
  return LOCALES.find((l) => l.startsWith(`${language}-`)) ?? 'en-US'
}
