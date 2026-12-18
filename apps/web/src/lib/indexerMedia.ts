/** The media types an indexer may be used for, as the server names them. */
export const MEDIA_TYPES = [
  { id: 'movie', label: 'Movies', kind: 'movies' },
  { id: 'show', label: 'Shows', kind: 'shows' },
  { id: 'album', label: 'Music', kind: 'music' },
] as const

/** The types an indexer is used for, as "Movies, Shows"; '' when it is used for everything. */
export function mediaLabel(media: string[]): string {
  return MEDIA_TYPES.filter((t) => media.includes(t.id))
    .map((t) => t.label)
    .join(', ')
}

/** Whether an indexer used for `media` (empty: all) serves a library of `kind` (movies, shows, music…). */
export function servesKind(media: string[], kind: string): boolean {
  const type = MEDIA_TYPES.find((t) => t.kind === kind)
  return !media.length || !type || media.includes(type.id)
}
