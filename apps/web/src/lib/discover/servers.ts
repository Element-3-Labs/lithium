import type { Schemas } from '@lithium/api-client'
import { ApiError, unwrap } from '@lithium/core'
import { useEffect, useState } from 'react'
import { canRequest } from '@/lib/requests'
import { api, useServers } from '@/lib/servers'
import { parseRef } from '@/lib/titles'
import type { Found } from './cache'
import type { Seeds } from './rows'

type Item = Schemas['Item']

/** Titles `POST /items/present` checks at once. */
const PRESENT_BATCH = 1000

/** How a title is on the person's servers: their own copy wins over a stream, a stream over one being checked. */
/** `watched`: the person has it (their copy or a stream) and has watched it. */
export type Presence = 'here' | 'stream' | 'checking' | 'watched'
const RANK: Record<Presence, number> = { checking: 1, stream: 2, here: 3, watched: 4 }

/** What a title is across servers, given what one more server says. */
export function betterPresence(was: Presence | undefined, answer: Presence | 'none'): Presence | undefined {
  return answer !== 'none' && (!was || RANK[answer] > RANK[was]) ? answer : was
}

/** How the person has each title on their servers (by reference; absent: on none), one batch check per server. */
export async function presenceOn(servers: string[], titles: Found[]): Promise<Map<string, Presence>> {
  const asked = [...new Map(titles.map((t) => [t.ref, t])).values()].flatMap((t) => {
    const ref = parseRef(t.ref)
    return ref?.by === 'provider' ? [{ ref: t.ref, query: { kind: t.kind, ...t.ids, [ref.provider]: ref.id } }] : []
  })
  const found = new Map<string, Presence>()
  const old = (e: unknown) => e instanceof ApiError && (e.status === 404 || e.status === 405)
  await Promise.all(
    servers.map(async (server) => {
      for (let at = 0; at < asked.length; at += PRESENT_BATCH) {
        const batch = asked.slice(at, at + PRESENT_BATCH)
        const body = { titles: batch.map((b) => b.query) }
        const answers: (Presence | 'none')[] = await unwrap(api(server).POST('/api/v1/items/presence', { body })).catch((e: unknown) => {
          if (!old(e)) return []
          // Older servers say yes or no (by batch, or one lookup per title before that). Any other failure counts as not having them.
          return unwrap(api(server).POST('/api/v1/items/present', { body }))
            .catch((e2: unknown) => (old(e2) ? lookUpEach(server, body.titles) : []))
            .then((yes) => yes.map((y): Presence | 'none' => (y ? 'here' : 'none')))
        })
        answers.forEach((answer, i) => {
          const ref = batch[i]!.ref
          const best = betterPresence(found.get(ref), answer)
          if (best) found.set(ref, best)
        })
      }
    }),
  )
  return found
}

/** Whether `server` has each title, by `GET /items/lookup`, 6 at a time: for servers without `POST /items/present`. */
async function lookUpEach(server: string, queries: Record<string, string>[]): Promise<boolean[]> {
  const out = queries.map(() => false)
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(6, queries.length) }, async () => {
      while (next < queries.length) {
        const i = next++
        const found = await unwrap(api(server).GET('/api/v1/items/lookup', { params: { query: queries[i]! } })).catch((): Item[] => [])
        out[i] = found.length > 0
      }
    }),
  )
  return out
}

const copies = new Map<string, Promise<{ server: string; item: Item } | null>>()

/** The first library copy of a provider title on `servers` (cached per title), or null. */
export function libraryCopy(servers: string[], title: Found): Promise<{ server: string; item: Item } | null> {
  const key = `${servers.join(' ')} ${title.ref}`
  let copy = copies.get(key)
  if (!copy) {
    const ref = parseRef(title.ref)
    const query = ref?.by === 'provider' ? { kind: title.kind, ...title.ids, [ref.provider]: ref.id } : null
    copy = (async () => {
      if (!query) return null
      for (const server of servers) {
        const [item] = await unwrap(api(server).GET('/api/v1/items/lookup', { params: { query } })).catch((): Item[] => [])
        if (item) return { server, item }
      }
      return null
    })()
    copies.set(key, copy)
  }
  return copy
}

/** The person's requests on a server, by `kind providerId`. */
export async function requestsOn(server: string): Promise<Map<string, Schemas['TitleRequest']>> {
  const mine = await unwrap(api(server).GET('/api/v1/requests')).catch((): Schemas['TitleRequest'][] => [])
  // Newest first wins.
  return new Map([...mine].reverse().map((r) => [`${r.kind} ${r.provider_id}`, r]))
}

/** The request a tile stands for, when its id is the one requests use (not TMDB shows: TVmaze). */
export const requestKey = (t: Found) => (t.ref.startsWith('thetvdb-') || t.kind === 'artist' ? null : `${t.kind} ${t.providerId}`)

/** What the person watched lately on their servers, most recent first: in progress, and shows they follow. */
export async function seedsFrom(servers: string[]): Promise<Seeds> {
  const items = (
    await Promise.all(
      servers.map(async (server) => {
        const [watching, home] = await Promise.all([
          unwrap(api(server).GET('/api/v1/me/continue')).catch((): Item[] => []),
          unwrap(api(server).GET('/api/v1/home')).catch(() => null),
        ])
        return [...watching, ...(home?.next.map((n) => ({ ...n.show, last_played_at: n.episode.last_played_at ?? n.show.last_played_at })) ?? []), ...(home?.rediscover ?? [])]
      }),
    )
  )
    .flat()
    .sort((a, b) => (b.last_played_at ?? '').localeCompare(a.last_played_at ?? ''))
  const movies: Seeds['movies'] = []
  const shows: Seeds['shows'] = []
  for (const item of items) {
    const ids = item.external_ids
    if (item.kind === 'movie' && ids.tmdb && !movies.some((m) => m.tmdb === ids.tmdb)) movies.push({ tmdb: ids.tmdb, title: item.title })
    if (item.kind === 'show' && (ids.thetvdb || ids.imdb) && !shows.some((s) => s.title === item.title))
      shows.push({ tvdb: ids.thetvdb ?? null, imdb: ids.imdb ?? null, title: item.title })
  }
  // shortcut: servers don't say which artist a person plays most, so music has no "For you" row;
  // an endpoint for the person's top artists would give it its seed.
  return { movies, shows, artist: null }
}

/**
 * Whether each title is here on one of the person's servers, and the state of their request for it
 * on any server that lets them ask: what tiles show.
 */
export function useTileStatus(titles: Found[]) {
  const servers = useServers()
  const [presence, setPresence] = useState<Map<string, Presence>>(new Map())
  const [requests, setRequests] = useState<Map<string, Schemas['TitleRequest']>>(new Map())
  // The titles `here` was checked for: the others may be here or not yet.
  const [known, setKnown] = useState<Set<string>>(new Set())
  const keys = servers.map((s) => s.key).join(' ')
  const askable = servers.filter(canRequest).map((s) => s.key).join(' ')
  const refs = titles.map((t) => t.ref).join(' ')
  useEffect(() => {
    let live = true
    const split = (list: string) => list.split(' ').filter(Boolean)
    void Promise.all([presenceOn(split(keys), titles), Promise.all(split(askable).map(requestsOn))]).then(([found, asked]) => {
      if (!live) return
      setPresence(found)
      setKnown(new Set(titles.map((t) => t.ref)))
      setRequests(new Map(asked.flatMap((m) => [...m])))
    })
    return () => {
      live = false
    }
  }, [keys, askable, refs])
  const status = (t: Found) => {
    const key = requestKey(t)
    const has = presence.get(t.ref)
    // `here`: the person's own copy; a streaming copy is `stream` (streams or is being checked).
    // Watched: they have it, either way.
    return { here: has === 'here' || has === 'watched', watched: has === 'watched', request: key ? requests.get(key)?.state : undefined, stream: has === 'stream' || has === 'checking' ? has : undefined }
  }
  /** Titles known to have no copy of the person's own: what "For you" may show (streamable ones flagged). */
  const missing = (t: Found) => known.has(t.ref) && presence.get(t.ref) !== 'here' && presence.get(t.ref) !== 'watched'
  return { status, missing, checked: titles.every((t) => known.has(t.ref)) }
}
