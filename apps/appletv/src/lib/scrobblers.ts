import type { Schemas } from '@lithium/api-client'
import { timeAgo } from '@lithium/core'

export type ScrobblerKind = 'listenbrainz' | 'lastfm'

export const SCROBBLER_LABEL: Record<ScrobblerKind, string> = { listenbrainz: 'ListenBrainz', lastfm: 'Last.fm' }

/** The card's status: the services linked, or "Not linked" (web components/settings/ListeningHistory.tsx). */
export const scrobblersStatus = (scrobblers: Schemas['Scrobblers'] | null) =>
  scrobblers?.linked.length ? scrobblers.linked.map((l) => SCROBBLER_LABEL[l.kind as ScrobblerKind] ?? l.kind).join(', ') : 'Not linked'

const plays = (n: number) => `${n.toLocaleString('en-US')} ${n === 1 ? 'play' : 'plays'}`

/** Where an import stands: running, its last result, or nothing yet (null). */
export function importLine(linked: Schemas['Scrobbler']): string | null {
  if (linked.importing) return 'Importing your past plays…'
  if (!linked.imported_at) return null
  const missing = linked.import_missing ? `, ${plays(linked.import_missing)} of tracks that aren’t in your libraries` : ''
  return `Last import ${timeAgo(linked.imported_at)}: ${plays(linked.import_added ?? 0)} added${missing}.`
}

/** When a play last went there, after "Linked as {name}". */
export const sentLine = (linked: Schemas['Scrobbler']) => (linked.last_ok_at ? ` · last play sent ${timeAgo(linked.last_ok_at)}` : ' · nothing sent yet')

/** A Last.fm approval lasts an hour: past it, waiting stops. */
export const APPROVAL_MS = 60 * 60_000
