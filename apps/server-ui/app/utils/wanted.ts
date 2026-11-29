import type { Schemas } from '@lithium/api-client'

type Status = Schemas['WantedStatus']

/** What each wanted status means to the owner. */
export const WANTED_STATUS: Record<Status, { label: string; tone: string }> = {
  missing: { label: 'Missing', tone: 'text-warning' },
  downloading: { label: 'Downloading', tone: 'text-info' },
  available: { label: 'In your library', tone: 'text-success' },
  upgradable: { label: 'Looking for better quality', tone: 'text-muted-foreground' },
}

/** A smaller TMDB rendition (posters are stored at their original size). Other URLs are left as they are. */
export function providerImage(url: string | null | undefined, width = 342): string | undefined {
  return url?.replace('/t/p/original/', `/t/p/w${width}/`)
}

/** "S01E02" */
export function episodeCode(season: number | null | undefined, episode?: number | null): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return episode == null ? `Season ${season ?? 0}` : `S${pad(season ?? 0)}E${pad(episode)}`
}
