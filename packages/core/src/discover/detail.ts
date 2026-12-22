import { parseRef } from '../titles'
import type { Detail } from './cache'
import { albumOrArtist } from './musicbrainz'
import { ageOf, locale, movie, showExtras, hasTmdb, tmdbReady, tmdbShow } from './tmdb'
import { lookup, show } from './tvmaze'

/**
 * A title no server has, from the providers: a TMDB movie, a show (TheTVDB, IMDb or TVmaze id,
 * requested by its TVmaze id), or a MusicBrainz album or artist. `needs-key` for a movie without
 * Lithium's TMDB key; `null` when unknown, or above a kids profile's age (unrated counts as above).
 */
export async function titleDetail(reference: string, maxAge: number | null): Promise<Detail | 'needs-key' | null> {
  const ref = parseRef(reference)
  if (ref?.by !== 'provider' || ref.season !== undefined) return null
  await tmdbReady()
  let detail: Detail | null
  if (ref.provider === 'tmdb') {
    if (!hasTmdb()) return 'needs-key'
    detail = await movie(ref.id)
  } else if (ref.provider === 'thetvdb' || ref.provider === 'imdb' || ref.provider === 'tvmaze') {
    const id = ref.provider === 'tvmaze' ? ref.id : await lookup(ref.provider, ref.id)
    const found = id ? await show(id) : null
    const extras = found && hasTmdb() ? await showExtras(found.tvdb, found.imdb).catch(() => null) : null
    // TVmaze doesn't list every show yet (a new one): TMDB has it, though it can't be requested.
    if (!found && ref.provider !== 'tvmaze' && hasTmdb()) detail = await tmdbShow(ref.provider === 'thetvdb' ? ref.id : null, ref.provider === 'imdb' ? ref.id : null).catch(() => null)
    else detail = found && {
      ...found,
      backdrop: extras?.backdrop ?? null,
      scores: [...found.scores, ...(extras?.scores ?? [])],
      cast: extras?.cast?.length ? extras.cast : found.cast,
      ratings: extras?.ratings ?? [],
      trailer: extras?.trailer ?? null,
    }
  } else if (ref.provider === 'musicbrainz') {
    detail = await albumOrArtist(ref.id)
  } else return null
  if (!detail) return null
  if (maxAge !== null && (detail.kind === 'movie' || detail.kind === 'show')) {
    const age = ageOf(detail.ratings, locale().region)
    if (age === null || age > maxAge) return null
  }
  return detail
}
