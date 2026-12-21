import type { Schemas } from '@lithium/api-client'
import { unwrap } from '../api'
import type { CatalogServer, Command, Ctx, IconName, Target } from './types'

type Item = Schemas['Item']

const KIND_NAME: Record<string, string> = { movie: 'Movie', show: 'Show', season: 'Season', episode: 'Episode', artist: 'Artist', album: 'Album', track: 'Track', video: 'Video' }
const KIND_ICON: Record<string, IconName> = { movie: 'movie', show: 'show', season: 'show', episode: 'show', video: 'movie', artist: 'music', album: 'music', track: 'music' }
/** Kinds that join the music queue. */
const QUEUEABLE = ['track', 'album', 'artist']
const REQUEST_KINDS = ['movie', 'show', 'album'] as const

const needApp = (ctx: Ctx): Target => {
  if (!ctx.app) throw new Error('No Lithium app is open')
  return ctx.app
}

/** A library title as a row; it opens its actions. */
export function titleRow(ctx: Ctx, server: CatalogServer, item: Item, group: string, hint?: string): Command {
  const several = ctx.servers.length > 1
  return {
    id: `title:${server.key}:${item.id}`,
    group,
    label: item.show_title && item.kind === 'episode' ? `${item.show_title} · ${item.title}` : item.title,
    hint: hint ?? [KIND_NAME[item.kind] ?? item.kind, item.kind === 'movie' || item.kind === 'show' ? item.year : null, several ? server.name : null].filter(Boolean).join(' · '),
    icon: KIND_ICON[item.kind] ?? 'movie',
    poster: { server: server.key, url: item.poster_url ?? item.show_poster_url ?? null },
    title: { server: server.key, item },
    open: async () => titleCommands(ctx, server, item),
  }
}

/** What can be done with a library title, labelled as in the app's title menus. */
export function titleCommands(ctx: Ctx, server: CatalogServer, item: Item): Command[] {
  const group = item.title
  const ref = `s-${server.key}-${item.id}`
  const open: Command = { id: 'open', group, label: 'Open in Lithium', icon: 'open', closes: true, run: async () => (await needApp(ctx).send({ type: 'navigate', path: `/title/${ref}` }), item.title) }
  if (QUEUEABLE.includes(item.kind)) {
    const songs = async (shuffle = false) => {
      const found = await unwrap(server.api.GET('/api/v1/items/{id}/playable', { params: { path: { id: item.id }, query: { shuffle } } }))
      if (!found.length) throw new Error('Nothing to play here')
      return found.map((song) => `s-${server.key}-${song.id}`)
    }
    const play = (shuffle: boolean) => async () => needApp(ctx).send({ type: 'play', items: (await songs(shuffle)).slice(0, 500), index: 0 })
    const add = (action: 'next' | 'append') => async () => needApp(ctx).send({ type: 'queue', action, refs: (await songs()).slice(0, 500) })
    // An artist leads to its albums, an album to its tracks: each a title with these same actions.
    const below = item.kind === 'artist' ? 'Albums' : item.kind === 'album' ? 'Tracks' : null
    const browse: Command[] = below
      ? [
          {
            id: 'children',
            group,
            label: below,
            hint: item.child_count ? String(item.child_count) : undefined,
            icon: below === 'Albums' ? 'music' : 'queue',
            open: async () =>
              (await unwrap(server.api.GET('/api/v1/items/{id}/children', { params: { path: { id: item.id } } }))).map((child) =>
                titleRow(ctx, server, child, `${below} · ${item.title}`, child.kind === 'track' ? [child.index_number, child.length ? clock(child.length) : null].filter(Boolean).join(' · ') || undefined : child.year ? String(child.year) : undefined),
              ),
          },
        ]
      : []
    return [
      ...browse,
      { id: 'play', group, label: 'Play', icon: 'play', closes: true, run: play(false) },
      ...(item.kind === 'track' ? [] : [{ id: 'shuffle', group, label: 'Shuffle', icon: 'shuffle' as const, closes: true, run: play(true) }]),
      { id: 'next', group, label: 'Play next', icon: 'top', closes: true, run: add('next') },
      { id: 'append', group, label: 'Add to queue', icon: 'queue', closes: true, run: add('append') },
      open,
    ]
  }
  const go = (what: string) => async () => needApp(ctx).send({ type: 'navigate', path: `/title/${ref}?do=${what}` })
  const resumable = (item.kind === 'movie' || item.kind === 'episode') && item.position > 0 && !item.watched
  const watched = async (on: boolean) => {
    const path = { params: { path: { id: item.id } } }
    await unwrap(on ? server.api.PUT('/api/v1/items/{id}/watched', path) : server.api.DELETE('/api/v1/items/{id}/watched', path))
    return on ? `${item.title}: watched` : `${item.title}: not watched`
  }
  const all = item.kind === 'show' || item.kind === 'season' ? ' all' : ''
  return [
    { id: 'play', group, label: resumable ? 'Resume' : 'Play', icon: 'play', closes: true, run: go('play') },
    ...(resumable ? [{ id: 'start', group, label: 'Play from the beginning', icon: 'previous' as const, closes: true, run: go('start') }] : []),
    item.watched
      ? { id: 'unwatched', group, label: 'Mark unwatched', icon: 'check', run: () => watched(false) }
      : { id: 'watched', group, label: `Mark${all} watched`, icon: 'check', run: () => watched(true) },
    open,
  ]
}

/** 247 → "4:07". */
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`

const groupOf = (kind: string) => (kind === 'album' || kind === 'track' ? 'Albums & tracks' : kind === 'season' || kind === 'episode' ? 'Episodes' : 'Titles')

/** Titles on every server matching `q`; when none, titles to request (or, for admins, to add to wanted). */
export async function findCommands(ctx: Ctx, q: string): Promise<Command[]> {
  const text = q.trim()
  if (text.length < 2) return []
  const answers = await Promise.all(
    ctx.servers.map((server) =>
      unwrap(server.api.GET('/api/v1/search/everything', { params: { query: { q: text, limit: 8 } } })).then(
        (found) => found.items.map((hit) => titleRow(ctx, server, hit.item, groupOf(hit.item.kind), hit.context ?? undefined)),
        () => [] as Command[],
      ),
    ),
  )
  const titles = answers.flat()
  if (titles.length || text.length < 3) return titles
  return (await Promise.all(ctx.servers.map((server) => (server.admin ? wantedCandidates(server, text) : requestCandidates(server, text))))).flat()
}

/** Titles to ask for, on a server where the person isn't an admin. */
async function requestCandidates(server: CatalogServer, q: string): Promise<Command[]> {
  const lists = await Promise.all(
    [...REQUEST_KINDS, 'artist' as const].map((kind) =>
      unwrap(server.api.GET('/api/v1/requests/search', { params: { query: { kind, q } } })).then(
        (found) =>
          found
            .filter((c) => c.item_id == null)
            .slice(0, 3)
            .map(
              (c): Command => ({
                id: `request:${server.key}:${kind}:${c.provider_id}`,
                group: 'Request',
                label: `Request ${c.title}${c.year ? ` (${c.year})` : ''}`,
                hint: c.request_id != null ? 'Already asked' : c.wanted ? 'Coming soon' : KIND_NAME[kind],
                icon: 'request',
                poster: { server: server.key, url: c.poster_url ?? null },
                run:
                  c.request_id != null || c.wanted
                    ? undefined
                    : async () => {
                        await unwrap(server.api.POST('/api/v1/requests', { body: { kind, provider_id: c.provider_id } }))
                        return `Asked for ${c.title}`
                      },
              }),
            ),
        () => [] as Command[],
      ),
    ),
  )
  return lists.flat()
}

/** Titles an admin can add to the wanted list: each opens the libraries it can go in. */
export async function wantedCandidates(server: CatalogServer, q: string): Promise<Command[]> {
  const libraries = await unwrap(server.api.GET('/api/v1/libraries')).catch(() => [])
  const lists = await Promise.all(
    REQUEST_KINDS.map((kind) =>
      unwrap(server.api.GET('/api/v1/discover/search', { params: { query: { kind, q } } })).then(
        (found) =>
          found.slice(0, 4).map((d): Command => {
            const label = `${d.title}${d.year ? ` (${d.year})` : ''}`
            const fits = libraries.filter((l) => l.kind === (kind === 'album' ? 'music' : kind === 'movie' ? 'movies' : 'shows'))
            const add = (library: Schemas['Library']) => async () => {
              await unwrap(server.api.POST('/api/v1/wanted', { body: { kind, provider_id: d.provider_id, library_id: library.id } }))
              return `${d.title} is wanted in ${library.name}`
            }
            return {
              id: `want:${server.key}:${kind}:${d.provider_id}`,
              group: `Add to wanted · ${server.name}`,
              label,
              hint: d.wanted_id != null ? 'Already wanted' : [KIND_NAME[kind], d.artist].filter(Boolean).join(' · '),
              icon: 'wanted',
              poster: { server: server.key, url: d.poster_url ?? null },
              ...(d.wanted_id != null || !fits.length
                ? {}
                : fits.length === 1
                  ? { run: add(fits[0]!) }
                  : { open: async () => fits.map((l): Command => ({ id: `lib:${l.id}`, group: `Add ${d.title} to`, label: l.name, icon: 'library', run: add(l) })) }),
            }
          }),
        () => [] as Command[],
      ),
    ),
  )
  return lists.flat()
}

/** Continue watching and Recently added, on every server. */
export function libraryCommands(ctx: Ctx): Command[] {
  return [
    {
      id: 'library:continue',
      group: 'Library',
      label: 'Continue watching',
      icon: 'continue',
      open: async () =>
        (
          await Promise.all(
            ctx.servers.map((server) =>
              unwrap(server.api.GET('/api/v1/me/continue')).then(
                (items) => items.map((item) => titleRow(ctx, server, item, 'Continue watching')),
                () => [] as Command[],
              ),
            ),
          )
        ).flat(),
    },
    {
      id: 'library:recent',
      group: 'Library',
      label: 'Recently added',
      icon: 'recent',
      open: async () =>
        (
          await Promise.all(
            ctx.servers.map((server) =>
              unwrap(server.api.GET('/api/v1/home', { params: { query: { sections: 'recent', limit: 20 } } })).then(
                (home) => home.recent.map((r) => titleRow(ctx, server, r.item, 'Recently added', r.new_episodes ? `${r.new_episodes} new episodes` : undefined)),
                () => [] as Command[],
              ),
            ),
          )
        ).flat(),
    },
  ]
}
