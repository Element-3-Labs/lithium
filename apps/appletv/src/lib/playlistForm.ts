import type { Schemas } from '@lithium/api-client'
import { KIND_LABELS, ROLE_LABELS } from '@lithium/core'

export type SmartRules = Schemas['SmartRules']

/** Every kind a playlist can take (web KindPicker). */
export const KINDS = Object.keys(KIND_LABELS)

/** A new smart playlist's rules (web RuleEditor `NEW_RULES`). */
export const NEW_RULES: SmartRules = { kinds: ['movie'], unwatched: true, sort: 'added', limit: 100 }

/** The roles one can give, as the web's Share dialog lists them. */
export const ROLE_OPTIONS = (Object.keys(ROLE_LABELS) as (keyof typeof ROLE_LABELS)[]).map((role) => ({ value: role, label: ROLE_LABELS[role] }))

/** A kind checked or unchecked among `checked`; everything (or, while choosing, nothing) means anything: `null`. */
export function toggleKind(checked: string[], kind: string): string[] | null {
  const next = checked.includes(kind) ? checked.filter((k) => k !== kind) : [...checked, kind]
  return next.length === KINDS.length || next.length === 0 ? null : next
}

/** A number field's text as a rule: empty (or not a number) is "no limit". */
export function numberOrNull(text: string): number | null {
  const trimmed = text.trim()
  if (!trimmed) return null
  const value = Number(trimmed)
  return Number.isFinite(value) ? value : null
}

/** What Edit details sends: the kinds it takes are the owner's, and a smart playlist has none. */
export function detailsChange(playlist: Pick<Schemas['Playlist'], 'role' | 'kind'>, name: string, description: string, kinds: string[] | null): Schemas['PlaylistUpdate'] {
  const owner = playlist.role === 'owner'
  return { name, description, ...(owner && playlist.kind !== 'smart' ? (kinds ? { allowed_kinds: kinds } : { any_kind: true }) : {}) }
}
