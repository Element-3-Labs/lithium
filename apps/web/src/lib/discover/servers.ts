import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { useEffect, useState } from 'react'
import { canRequest } from '@/lib/requests'
import { api, useServers } from '@/lib/servers'
import { parseRef } from '@/lib/titles'
import type { Found } from './cache'
import type { Seeds } from './rows'

type Item = Schemas['Item']

/** Runs `work` on every item, `limit` at a time. */
async function pool<T>(items: T[], limit: number, work: (item: T) => Promise<void>) {
  let next = 0
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) await work(items[next++]!)
  }))
}

/** The references of the titles some server has (`GET /items/lookup`, the title page's own lookup). */
export async function hereOn(servers: string[], titles: Found[]): Promise<Set<string>> {
  const here = new Set<string>()
  const unique = [...new Map(titles.map((t) => [t.ref, t])).values()]
  await pool(unique, 6, async (title) => {
    const ref = parseRef(title.ref)
    if (ref?.by !== 'provider') return
    for (const server of servers) {
      const found = await unwrap(api(server).GET('/api/v1/items/lookup', { params: { query: { [ref.provider]: ref.id, kind: title.kind } } })).catch((): Item[] => [])
      if (found.length) return void here.add(title.ref)
    }
  })
  return here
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
  const [here, setHere] = useState<Set<string>>(new Set())
  const [requests, setRequests] = useState<Map<string, Schemas['TitleRequest']>>(new Map())
  // The titles `here` was checked for: the others may be here or not yet.
  const [known, setKnown] = useState<Set<string>>(new Set())
  const keys = servers.map((s) => s.key).join(' ')
  const askable = servers.filter(canRequest).map((s) => s.key).join(' ')
  const refs = titles.map((t) => t.ref).join(' ')
  useEffect(() => {
    let live = true
    const split = (list: string) => list.split(' ').filter(Boolean)
    void Promise.all([hereOn(split(keys), titles), Promise.all(split(askable).map(requestsOn))]).then(([inLibraries, asked]) => {
      if (!live) return
      setHere(inLibraries)
      setKnown(new Set(titles.map((t) => t.ref)))
      setRequests(new Map(asked.flatMap((m) => [...m])))
    })
    return () => {
      live = false
    }
  }, [keys, askable, refs])
  const status = (t: Found) => {
    const key = requestKey(t)
    return { here: here.has(t.ref), request: key ? requests.get(key)?.state : undefined }
  }
  /** Titles known not to be on any server: what "For you" may show. */
  const missing = (t: Found) => known.has(t.ref) && !here.has(t.ref)
  return { status, missing, checked: titles.every((t) => known.has(t.ref)) }
}
