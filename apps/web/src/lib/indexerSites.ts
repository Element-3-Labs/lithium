import type { Schemas } from '@lithium/api-client'

export type CatalogEntry = Schemas['CatalogEntry']
export type Setting = Schemas['Setting']
/** A setting's value as the form holds it: text, or on/off for checkboxes. */
export type SettingValues = Record<string, string | boolean>

/** Definitions write their notes in HTML (`<b>`, `<br>`): shown as plain text. */
export function plainText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .trim()
}

/** Sites matching `query` (name, description or language); the ones that can be added first. */
export function filterCatalog(entries: CatalogEntry[], query: string): CatalogEntry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const found = entries.filter((e) => {
    const text = `${e.name} ${e.description} ${e.language}`.toLowerCase()
    return words.every((w) => text.includes(w))
  })
  return [...found.filter((e) => !e.unsupported), ...found.filter((e) => e.unsupported)]
}

/** Whether a setting is a secret: write-only, never shown back. */
export const isSecret = (s: Setting) => s.type === 'password' || s.name === 'cookie' || /apikey|passkey/.test(s.name)

/** A setting that only shows text. */
export const isInfo = (s: Setting) => s.type.startsWith('info')

/** The form's starting values: saved values, else the definition's defaults. Secrets start empty. */
export function initialValues(fields: Setting[], saved: Record<string, unknown> = {}): SettingValues {
  const out: SettingValues = {}
  for (const f of fields) {
    if (isInfo(f)) continue
    const value = saved[f.name]
    if (f.type === 'checkbox') out[f.name] = typeof value === 'boolean' ? value : (f.default ?? '') === 'true'
    else out[f.name] = isSecret(f) ? '' : typeof value === 'string' ? value : (f.default ?? '')
  }
  if (typeof saved.sitelink === 'string') out.sitelink = saved.sitelink
  return out
}

/**
 * What to send: every value, except secrets left empty (empty keeps a saved secret when
 * editing; adding has none to keep).
 */
export function settingsBody(fields: Setting[], values: SettingValues): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {}
  for (const f of fields) {
    if (isInfo(f) || !(f.name in values)) continue
    const value = values[f.name]!
    if (isSecret(f) && value === '') continue
    out[f.name] = value
  }
  if (typeof values.sitelink === 'string') out.sitelink = values.sitelink
  return out
}

/** A source the admin typed: a link (http or https) or an absolute folder on the server. */
export function validSource(source: string): boolean {
  const s = source.trim()
  if (s.startsWith('/')) return true
  try {
    return ['http:', 'https:'].includes(new URL(s).protocol)
  } catch {
    return false
  }
}
