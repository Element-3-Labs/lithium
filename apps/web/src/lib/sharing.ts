/** How long finished downloads keep sharing: the choices an indexer or a download offers. */
export const SHARING = [
  { id: 'global', label: 'Same as Downloads settings' },
  { id: 'once', label: 'Until shared once', ratio: 1, minutes: 0 },
  { id: 'day', label: 'For a day', ratio: 0, minutes: 1440 },
  { id: 'always', label: 'Always', ratio: 0, minutes: 0 },
  { id: 'custom', label: 'Custom' },
] as const
export type Sharing = (typeof SHARING)[number]['id']

type Goal = { seed_ratio?: number | null; seed_minutes?: number | null }

/** The choice that matches a goal: none set follows the settings; no preset is custom. */
export function sharingOf({ seed_ratio, seed_minutes }: Goal): Sharing {
  if (seed_ratio == null && seed_minutes == null) return 'global'
  return SHARING.find((s) => 'ratio' in s && s.ratio === seed_ratio && s.minutes === seed_minutes)?.id ?? 'custom'
}

/** The goal a choice saves; `ratio` and `hours` are the custom fields (empty: not set). */
export function sharingGoal(sharing: Sharing, ratio: string, hours: string): { seed_ratio: number | null; seed_minutes: number | null } {
  const preset = SHARING.find((s) => s.id === sharing)
  if (sharing === 'global') return { seed_ratio: null, seed_minutes: null }
  if (preset && 'ratio' in preset) return { seed_ratio: preset.ratio, seed_minutes: preset.minutes }
  return { seed_ratio: ratio === '' ? null : Number(ratio), seed_minutes: hours === '' ? null : Math.round(Number(hours) * 60) }
}
