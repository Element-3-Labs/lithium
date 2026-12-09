/** `album` and `artist` (music): their names and pages, linked from the music bar. */
/** `to` and `subtitleTo` (videos): the pages the title and the line under it open (the item's own page by default). */
export type PlayerMeta = { title: string; subtitle?: string; poster?: string | null; overview?: string | null; album?: { name: string; to: string }; artist?: { name: string; to: string }; to?: string; subtitleTo?: string; /** What plays it, before the artist and album ("Radio · House"). */ source?: string }

export type PlayerEpisode = { ref: string; label: string; title: string; watched: boolean; progress: number; poster?: string | null; server: string }

export type PlayerEpisodes = { items: PlayerEpisode[]; current: string; onPlay: (ref: string) => void }

export type PlayerNext = { label: string; title: string; poster?: string | null; server: string; play: () => void }

export type { PlayerMarkers } from '@lithium/core'
