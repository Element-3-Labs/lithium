import type { ApiClient, Schemas } from '@lithium/api-client'
import { episodeCode, formatRuntime, type MergedChild, mergeChildren, parseRef, providerRef, type Ref, type Source, unwrap } from '@lithium/core'
import { type Href, router } from 'expo-router'

type Item = Schemas['Item']
type ItemDetail = Schemas['ItemDetail']
type ApiFor = (key: string) => ApiClient

/** Kinds a provider id names first: a lookup that also finds other kinds keeps these. */
const TOP_LEVEL = ['movie', 'show', 'artist', 'album', 'video']

/** The children of every copy, merged by number; a server that fails is left out. */
export async function childrenOf(apiFor: ApiFor, sources: Source[]): Promise<MergedChild[]> {
  const lists = await Promise.all(
    sources.map(async ({ server, item }) => ({ server, items: await unwrap(apiFor(server).GET('/api/v1/items/{id}/children', { params: { path: { id: item.id } } })).catch((): Item[] => []) })),
  )
  return mergeChildren(lists)
}

/**
 * The copies of a title on every server in use, in server order (web pages/title/[ref].tsx `resolve`):
 * the item of an `s-` reference (a server this TV doesn't know is the primary one: an address from
 * before servers were named by key), else the items carrying the provider id, then their season and
 * episode by number.
 */
export async function resolve(ref: Ref | null, keys: string[], apiFor: ApiFor): Promise<Source[]> {
  if (!ref) return []
  if (ref.by === 'server') {
    const server = keys.includes(ref.server) ? ref.server : keys[0]!
    return [{ server, item: await unwrap(apiFor(server).GET('/api/v1/items/{id}', { params: { path: { id: ref.id } } })) }]
  }
  const found = (
    await Promise.all(
      keys.map((server) =>
        unwrap(apiFor(server).GET('/api/v1/items/lookup', { params: { query: { [ref.provider]: ref.id } } })).then(
          (items) => items.map((item): Source => ({ server, item })),
          (): Source[] => [],
        ),
      ),
    )
  ).flat()
  const kind = (found.find((s) => TOP_LEVEL.includes(s.item.kind)) ?? found[0])?.item.kind
  let sources = found.filter((s) => s.item.kind === kind)
  if (ref.season !== undefined) sources = (await childrenOf(apiFor, sources)).find((c) => c.index === ref.season)?.sources ?? []
  if (ref.episode !== undefined) sources = (await childrenOf(apiFor, sources)).find((c) => c.index === ref.episode)?.sources ?? []
  return sources
}

/** An episode as the player lists it (web components/player/types.ts PlayerEpisode), and the server of the copy it plays. */
export type PlayerEpisode = { id: number; server: string; label: string; title: string; watched: boolean; progress: number; poster: string | null }

/** What the player shows about a title, and for an episode its season and the episode after it. */
export type PlayerContext = {
  title: string
  subtitle?: string
  poster: string | null
  overview: string | null
  /** The pages the title and the line under it open (the show's, the episode's). */
  to: Href
  subtitleTo?: Href
  episodes?: PlayerEpisode[]
  next?: PlayerEpisode
}

/** A merged episode as the player lists it: its copy on `from` when there is one, else the first. */
function episode(season: number | null | undefined, merged: MergedChild, from: string): PlayerEpisode {
  const { server, item: e } = merged.sources.find((s) => s.server === from) ?? merged.sources[0]!
  return { id: e.id, server, label: episodeCode(season, e.index_number), title: e.title, watched: e.watched, progress: e.duration ? e.position / e.duration : 0, poster: e.poster_url ?? null }
}

/**
 * The player's context for `item` on server `from` (web pages/title/[ref].tsx `seriesOf`): a movie's
 * year and length; an episode's show, code and title, its season merged across the servers that have
 * the show, and the next episode (the next season's first after a finale; specials aren't next).
 */
export async function playerContext(apiFor: ApiFor, keys: string[], from: string, item: ItemDetail): Promise<PlayerContext> {
  const own: Href = `/title/s-${encodeURIComponent(from)}-${item.id}`
  const plain = (): PlayerContext => {
    const subtitle = item.kind === 'episode' ? item.title : [item.year, formatRuntime(item.runtime)].filter(Boolean).join(' · ')
    return { title: item.title, subtitle: subtitle && subtitle !== item.title ? subtitle : undefined, poster: item.poster_url ?? null, overview: item.overview ?? null, to: own }
  }
  if (item.kind !== 'episode' || item.parent_id == null) return plain()
  const get = (id: number) => unwrap(apiFor(from).GET('/api/v1/items/{id}', { params: { path: { id } } }))
  const season = await get(item.parent_id)
  if (season.parent_id == null) return plain()
  const show = await get(season.parent_id)
  const ref = providerRef(show)
  const shows = (ref ? await resolve(parseRef(ref), keys, apiFor).catch((): Source[] => []) : []).filter((s) => s.item.kind === 'show')
  const seasons = await childrenOf(apiFor, shows.length ? shows : [{ server: from, item: show }])
  const at = seasons.findIndex((s) => s.index === season.index_number)
  const episodes = await childrenOf(apiFor, at >= 0 ? seasons[at]!.sources : [{ server: from, item: season }])
  const here = episodes.findIndex((e) => e.index === item.index_number)
  let next = here >= 0 && episodes[here + 1] ? episode(season.index_number, episodes[here + 1]!, from) : undefined
  if (!next && at >= 0) {
    const following = seasons.slice(at + 1).find((s) => (s.index ?? 0) > 0)
    const first = following && (await childrenOf(apiFor, following.sources))[0]
    if (first) next = episode(following.index, first, from)
  }
  return {
    title: show.title,
    subtitle: `${episodeCode(season.index_number, item.index_number)} · ${item.title}`,
    poster: item.poster_url ?? null,
    overview: item.overview ?? null,
    to: `/title/s-${encodeURIComponent(from)}-${show.id}`,
    subtitleTo: own,
    episodes: episodes.map((e) => episode(season.index_number, e, from)),
    next,
  }
}

/** Plays a library item (on `server`) in place of the one playing: its file, from where it was left unless watched. */
export async function playInstead(api: ApiClient, server: string, id: number, more: { fade?: string; quiet?: string } = {}) {
  const detail = await unwrap(api.GET('/api/v1/items/{id}', { params: { path: { id } } }))
  const file = detail.files[0]
  if (!file) throw new Error('This item has no file to play.')
  const start = detail.watched ? 0 : detail.position
  router.replace({ pathname: '/play/[file]', params: { file: String(file.id), server, item: String(detail.id), start: String(start), title: detail.title, ...more } })
}
