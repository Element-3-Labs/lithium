import type { Schemas } from '@lithium/api-client'

export type Group = Schemas['JumpGroup']
/** A jump bar entry: a group, or a letter with no titles (shown dimmed). */
export type Mark = { label: string; offset: number | null; count: number }

const LETTERS = ['#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ']

/** The marks to show: for a title sort every letter in display order (empty ones without an offset); otherwise the groups as they are. */
export function marks(index: Group[], sort: string, order: 'asc' | 'desc'): Mark[] {
  if (sort !== 'title') return index
  const byLabel = new Map(index.map((g) => [g.label, g]))
  const letters = order === 'asc' ? LETTERS : [...LETTERS].reverse()
  return letters.map((label) => byLabel.get(label) ?? { label, offset: null, count: 0 })
}

/** The group a position in the list falls in: the last one starting at or before it. */
export function groupAt(index: Group[], position: number): string | null {
  let current: string | null = null
  for (const group of index) {
    if (group.offset > position) break
    current = group.label
  }
  return current
}
