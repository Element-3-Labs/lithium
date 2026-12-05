import type { Schemas } from '@lithium/api-client'
import { formatRuntime } from '@lithium/core'

/** What's left of a seed goal: "Shares ratio 0.40 or 3 h more", or "Shares for good". */
export function seedLeft(d: Schemas['Download'], goal: Schemas['SeedGoal']): string {
  const parts = [
    goal.ratio > 0 && `ratio ${Math.max(0, goal.ratio - d.ratio).toFixed(2)}`,
    goal.minutes > 0 && formatRuntime(Math.max(1, goal.minutes - goal.seeded_minutes)),
  ].filter((p) => !!p)
  return parts.length ? `Shares ${parts.join(goal.both ? ' and ' : ' or ')} more` : 'Shares for good'
}
