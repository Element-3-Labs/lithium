import type { Schemas } from '@lithium/api-client'

type Status = Schemas['WantedStatus']

export type WantedKind = 'movie' | 'show' | 'album'

/** The library kind each wanted kind goes into. */
export const LIBRARY_KIND: Record<WantedKind, string> = { movie: 'movies', show: 'shows', album: 'music' }

/** What each wanted status means to the owner. */
export const WANTED_STATUS: Record<Status, { label: string; tone: string }> = {
  missing: { label: 'Missing', tone: 'text-warning' },
  downloading: { label: 'Downloading', tone: 'text-info' },
  available: { label: 'In your library', tone: 'text-success' },
  upgradable: { label: 'Looking for better quality', tone: 'text-muted-foreground' },
}
