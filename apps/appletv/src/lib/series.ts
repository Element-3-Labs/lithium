import type { Schemas } from '@lithium/api-client'
import { type createClient, episodeCode, formatRuntime, unwrap } from '@lithium/core'
import { type Href, router } from 'expo-router'

type Api = ReturnType<typeof createClient>
type Item = Schemas['Item']
type ItemDetail = Schemas['ItemDetail']

/** An episode as the player lists it (web components/player/types.ts PlayerEpisode). */
export type PlayerEpisode = { id: number; label: string; title: string; watched: boolean; progress: number; poster: string | null }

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

const episode = (season: number | null | undefined, e: Item): PlayerEpisode => ({
  id: e.id,
  label: episodeCode(season, e.index_number),
  title: e.title,
  watched: e.watched,
  progress: e.duration ? e.position / e.duration : 0,
  poster: e.poster_url ?? null,
})

/**
 * The player's context for `item` (web pages/title/[ref].tsx playerContext): a movie's year and
 * length; an episode's show, code and title, its season, and the next episode (the next season's
 * first after a finale; specials aren't next).
 * shortcut: one server, so its own seasons only (the web merges copies across servers).
 */
export async function playerContext(api: Api, key: string, item: ItemDetail): Promise<PlayerContext> {
  const own: Href = `/title/s-${encodeURIComponent(key || '-')}-${item.id}`
  const plain = (): PlayerContext => {
    const subtitle = item.kind === 'episode' ? item.title : [item.year, formatRuntime(item.runtime)].filter(Boolean).join(' · ')
    return { title: item.title, subtitle: subtitle && subtitle !== item.title ? subtitle : undefined, poster: item.poster_url ?? null, overview: item.overview ?? null, to: own }
  }
  if (item.kind !== 'episode' || item.parent_id == null) return plain()
  const get = (id: number) => unwrap(api.GET('/api/v1/items/{id}', { params: { path: { id } } }))
  const children = (id: number) => unwrap(api.GET('/api/v1/items/{id}/children', { params: { path: { id } } }))
  const season = await get(item.parent_id)
  if (season.parent_id == null) return plain()
  const [show, seasons, episodes] = await Promise.all([get(season.parent_id), children(season.parent_id), children(season.id)])
  const at = episodes.findIndex((e) => e.id === item.id)
  let next = at >= 0 && episodes[at + 1] ? episode(season.index_number, episodes[at + 1]!) : undefined
  if (!next) {
    const following = seasons.filter((s) => (s.index_number ?? 0) > (season.index_number ?? 0)).sort((a, b) => (a.index_number ?? 0) - (b.index_number ?? 0))[0]
    const first = following && (await children(following.id).catch((): Item[] => []))[0]
    if (first) next = episode(following.index_number, first)
  }
  return {
    title: show.title,
    subtitle: `${episodeCode(season.index_number, item.index_number)} · ${item.title}`,
    poster: item.poster_url ?? null,
    overview: item.overview ?? null,
    to: `/title/s-${encodeURIComponent(key || '-')}-${show.id}`,
    subtitleTo: own,
    episodes: episodes.map((e) => episode(season.index_number, e)),
    next,
  }
}

/** Plays a library item in place of the one playing: its file, from where it was left unless watched. */
export async function playInstead(api: Api, id: number) {
  const detail = await unwrap(api.GET('/api/v1/items/{id}', { params: { path: { id } } }))
  const file = detail.files[0]
  if (!file) throw new Error('This item has no file to play.')
  const start = detail.watched ? 0 : detail.position
  router.replace({ pathname: '/play/[file]', params: { file: String(file.id), item: String(detail.id), start: String(start), title: detail.title } })
}
