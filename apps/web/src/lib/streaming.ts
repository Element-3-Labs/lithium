import { unwrap } from '@lithium/core'
import { type Library, useLibraries } from '@/lib/libraries'
import { api } from '@/lib/servers'
import { parseRef } from '@/lib/titles'

/** The streaming libraries a title of `kind` (`movie` or `show`) can be added to, for this person. */
export function useStreamTargets(kind: string): Library[] {
  const libraries = useLibraries().libraries
  const want = kind === 'movie' ? 'movies' : kind === 'show' ? 'shows' : null
  return want ? libraries.filter((l) => l.source === 'indexers' && l.kind === want) : []
}

/**
 * Adds the title at `reference` (`tmdb-603`, `tvmaze-169`, `thetvdb-81189`) to a streaming library;
 * returns the page of its copy there, which shows its first check.
 */
export async function addToStreaming(library: Library, reference: string): Promise<string> {
  const ref = parseRef(reference)
  if (ref?.by !== 'provider') throw new Error('This title can’t be streamed.')
  const item = await unwrap(
    api(library.server).POST('/api/v1/libraries/{id}/titles', {
      params: { path: { id: library.id } },
      body: { provider: ref.provider, id: ref.id },
    }),
  )
  return `/title/s-${library.server}-${item.id}`
}
