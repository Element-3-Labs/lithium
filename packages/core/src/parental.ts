import type { Schemas } from '@lithium/api-client'

/** Hours someone may watch: on `days` (1 Monday … 7 Sunday), from `from` to `to` (`HH:MM`). */
export type ViewingWindow = Schemas['Window']
/** Tag limits and viewing hours, as the server takes them for a person or a profile. */
export type Limits = { blocked_tags: string[]; allowed_tags: string[] | null; schedule: ViewingWindow[] | null }
/** The same while edited: tags as typed, comma separated; `hours` null for any time. */
export type LimitsDraft = { blocked: string; allowed: string; hours: ViewingWindow[] | null }

export const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

export const newWindow = (): ViewingWindow => ({ days: [1, 2, 3, 4, 5, 6, 7], from: '16:00', to: '20:00' })

export function limitsDraft(limits?: Partial<Limits> | null): LimitsDraft {
  return {
    blocked: (limits?.blocked_tags ?? []).join(', '),
    allowed: (limits?.allowed_tags ?? []).join(', '),
    // A time field has no 24:00; 00:00 as an end means the same: midnight.
    hours: limits?.schedule?.map((w) => ({ ...w, to: w.to === '24:00' ? '00:00' : w.to })) ?? null,
  }
}

const tags = (text: string) =>
  text
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean)

export function limitsBody(draft: LimitsDraft): Limits {
  const allowed = tags(draft.allowed)
  return { blocked_tags: tags(draft.blocked), allowed_tags: allowed.length ? allowed : null, schedule: draft.hours }
}

/** "Mon–Fri 16:00–20:00": a period's days as ranges, then its hours. */
export function describeWindow(w: ViewingWindow): string {
  const days = [...new Set(w.days)].sort((a, b) => a - b)
  // Runs of following days: [first, last].
  const runs: [number, number][] = []
  for (const day of days) {
    const last = runs.at(-1)
    if (last && day === last[1] + 1) last[1] = day
    else runs.push([day, day])
  }
  const name = (day: number) => DAY_NAMES[day - 1] ?? '?'
  const text = runs.map(([a, b]) => (b - a >= 2 ? `${name(a)}–${name(b)}` : b > a ? `${name(a)}, ${name(b)}` : name(a))).join(', ')
  return `${days.length === 7 ? 'Every day' : text} ${w.from}–${w.to === '00:00' ? '24:00' : w.to}`
}
