import type { Currency } from './donation'

// shortcut: fixed rates, only used to rank donors; use a rate source if non-CHF volume grows.
export const TO_CHF: Record<Currency, number> = { chf: 1, eur: 0.94, usd: 0.8 }

export type Row = { name: string; message: string; amount_cents: number; currency: string; public: number; hidden: number; created_at: string }
export type Donor = { name: string; totalChfCents: number; message: string; donations: number }
export type Board = { donors: Donor[]; anonymous: number }

export const BOARD_SIZE = 50

/** Public donors grouped by display name (case-insensitive), highest total first. Hidden rows don't count. */
export function rankBoard(rows: Row[]): Board {
  const groups = new Map<string, Donor & { first: string; last: string }>()
  let anonymous = 0
  for (const row of rows) {
    if (row.hidden) continue
    if (!row.public) {
      anonymous++
      continue
    }
    const chf = Math.round(row.amount_cents * (TO_CHF[row.currency as Currency] ?? 0))
    const key = row.name.trim().toLowerCase()
    const g = groups.get(key)
    if (!g) {
      groups.set(key, { name: row.name, totalChfCents: chf, message: row.message, donations: 1, first: row.created_at, last: row.created_at })
      continue
    }
    g.totalChfCents += chf
    g.donations++
    if (row.created_at < g.first) g.first = row.created_at
    if (row.created_at >= g.last) {
      g.last = row.created_at
      g.name = row.name
      if (row.message) g.message = row.message
    }
  }
  const donors = [...groups.values()]
    // Equal totals: whoever gave first ranks higher.
    .sort((a, b) => b.totalChfCents - a.totalChfCents || a.first.localeCompare(b.first))
    .slice(0, BOARD_SIZE)
    .map(({ name, totalChfCents, message, donations }) => ({ name, totalChfCents, message, donations }))
  return { donors, anonymous }
}
