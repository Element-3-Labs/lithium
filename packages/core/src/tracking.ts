import type { Schemas } from '@lithium/api-client'
import { timeAgo } from './format'

export type TrackerKind = 'trakt' | 'simkl' | 'letterboxd'
export const TRACKER_LABEL: Record<TrackerKind, string> = { trakt: 'Trakt', simkl: 'Simkl', letterboxd: 'Letterboxd' }

/** "Synced 5 minutes ago: 3 added here, 2 sent" for a linked watch history. */
export function trackerStatus(t: Schemas['Tracker']): string {
  if (!t.synced_at) return t.last_error ? 'Not synced yet' : 'Syncing for the first time…'
  const parts = [t.sync_added ? `${t.sync_added} added here` : null, t.kind !== 'letterboxd' && t.sync_sent ? `${t.sync_sent} sent` : null].filter(Boolean)
  return `Synced ${timeAgo(t.synced_at)}${parts.length ? `: ${parts.join(', ')}` : ''}`
}
