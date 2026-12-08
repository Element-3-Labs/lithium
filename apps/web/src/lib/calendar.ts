import { unwrap } from '@lithium/core'
import { libraryArtists as artistsOf } from '@lithium/core/src/discover/calendar'
import './discover/configure'
import { api } from './servers'

export * from '@lithium/core/src/discover/calendar'

/** The MusicBrainz ids of the artists in the person's music libraries, on every server (see core). */
export const libraryArtists = (libraries: { server: string; id: number; kind: string }[]) =>
  artistsOf(libraries, (library, offset, limit) =>
    unwrap(api(library.server).GET('/api/v1/libraries/{id}/items', { params: { path: { id: library.id }, query: { limit, offset } } })).then((page) => page.items),
  )
