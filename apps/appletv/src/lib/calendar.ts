import type { ApiClient, Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { libraryArtists } from '@lithium/core/src/discover/calendar'

/** The MusicBrainz ids of the artists in the music libraries of every server: what "only my libraries" keeps albums by. */
export const artistsOn = (apiFor: (key: string) => ApiClient, libraries: (Schemas['Library'] & { server: string })[]) =>
  libraryArtists(
    libraries.map((l) => ({ server: l.server, id: l.id, kind: l.kind })),
    (library, offset, limit) => unwrap(apiFor(library.server).GET('/api/v1/libraries/{id}/items', { params: { path: { id: library.id }, query: { limit, offset } } })).then((page) => page.items),
  )
