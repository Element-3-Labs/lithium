import type { Schemas } from '@lithium/api-client'
import { plural } from '@lithium/core'

/** OMDb's free key: titles a day. */
const DAILY = 1000

/** How far OMDb scoring got: "1,240 of 3,124 titles scored · about 2 more days…", or a pause. */
export function omdbProgress(s: Pick<Schemas['MetadataSettings'], 'omdb_total' | 'omdb_scored' | 'omdb_paused_until'>, now = new Date()): string {
  const n = (v: number) => v.toLocaleString('en-US')
  if (s.omdb_total === 0) return 'Movies and shows are scored once they are matched.'
  if (s.omdb_scored >= s.omdb_total) return `All ${plural(s.omdb_total, 'title')} scored.`
  const done = `${n(s.omdb_scored)} of ${n(s.omdb_total)} titles scored`
  if (s.omdb_paused_until) {
    const until = new Date(s.omdb_paused_until)
    const time = until.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    const day = until.toDateString() === now.toDateString() ? '' : 'tomorrow '
    return `${done} · Daily limit reached, resumes ${day}at ${time}.`
  }
  const days = Math.ceil((s.omdb_total - s.omdb_scored) / DAILY)
  return days > 1 ? `${done} · about ${days} more days at OMDb’s free 1,000 a day.` : `${done}.`
}
