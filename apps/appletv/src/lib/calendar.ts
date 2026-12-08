import type { ApiClient, Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { libraryArtists } from '@lithium/core/src/discover/calendar'

/** The MusicBrainz ids of the artists in this server's music libraries: what "only my libraries" keeps albums by. */
export const artistsOn = (api: ApiClient, key: string, libraries: Schemas['Library'][]) =>
  libraryArtists(
    libraries.map((l) => ({ server: key, id: l.id, kind: l.kind })),
    (library, offset, limit) => unwrap(api.GET('/api/v1/libraries/{id}/items', { params: { path: { id: library.id }, query: { limit, offset } } })).then((page) => page.items),
  )
