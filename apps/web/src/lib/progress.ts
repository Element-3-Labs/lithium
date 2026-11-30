/** Where a countdown (items left in a library task) started, per task. */
const starts = new Map<string, { total: number; at: number }>()

export type Progress = { percent: number; eta: number | null }

/**
 * How far along a task is from how many items are left: 0–100, and the seconds left at the pace
 * so far (`null` until something got done). `total` raises when more work arrives mid-way.
 */
export function progressOf(total: number, remaining: number, startedAt: number, now: number): Progress {
  const done = Math.max(0, total - remaining)
  const percent = total > 0 ? Math.min(100, (done / total) * 100) : 0
  const elapsed = (now - startedAt) / 1000
  // A pace needs a little time and some work done, or the estimate jumps around.
  const eta = done > 0 && elapsed >= 3 ? (remaining / done) * elapsed : null
  return { percent, eta }
}

/** Progress of task `key` with `remaining` items left; `null` when nothing is left (and it forgets). */
export function track(key: string, remaining: number, now = Date.now()): Progress | null {
  if (remaining <= 0) {
    starts.delete(key)
    return null
  }
  let start = starts.get(key)
  if (!start || remaining > start.total) {
    start = { total: Math.max(remaining, start?.total ?? 0), at: start?.at ?? now }
    starts.set(key, start)
  }
  return progressOf(start.total, remaining, start.at, now)
}
