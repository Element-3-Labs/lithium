import type { ApiClient, Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import type { Found } from '@lithium/core/src/discover/cache'
import { type Presence, PRESENT_BATCH, presenceQuery, requestKey, tileStatus } from '@lithium/core/src/discover/presence'
import { type Seeds, seedsOf, watchedOn } from '@lithium/core/src/discover/rows'
import { configureProviders, hasTmdb, tmdbReady } from '@lithium/core/src/discover/tmdb'
import { useEffect, useState } from 'react'
import { canRequest } from './requests'
import { useSession } from './session'

type Item = Schemas['Item']

/** The person's content language, which the providers answer in. */
let language = 'en-US'
/** The signed-in server, which reads TMDB with its own key when this build has none. */
let server: ApiClient | null = null
let checked: { api: ApiClient; done: Promise<boolean> } | null = null
let serverHas = false

/** Asks the server once per sign-in whether it reads TMDB for the app (web lib/discover/configure.ts). */
function serverReady(): Promise<boolean> {
  const api = server
  if (!api) return Promise.resolve(false)
  if (checked?.api !== api) {
    const done = unwrap(api.GET('/api/v1/tmdb/status')).then(
      (status) => (serverHas = status.available),
      () => (serverHas = false),
    )
    checked = { api, done }
  }
  return checked.done
}

/** A TMDB GET through the server, with its key; TMDB's own parameters ride along with `path`. */
async function viaServer(path: string, query: Record<string, string>): Promise<unknown> {
  if (!server) throw new Error('no TMDB key')
  const { data, response } = await server.GET('/api/v1/tmdb', { params: { query: { path, ...query } } })
  if (response.status === 404) return null
  if (!response.ok) throw new Error(`TMDB answered ${response.status}`)
  return data
}

/** A MusicBrainz GET through the server; `undefined` without one, or one too old to offer it (web lib/discover/configure.ts). */
async function musicbrainz(path: string, query: Record<string, string>): Promise<unknown> {
  if (!server) return undefined
  const { data, response } = await server.GET('/api/v1/musicbrainz', { params: { query: { path, ...query } } })
  if (response.status === 404) return undefined
  if (!response.ok) throw new Error(`MusicBrainz answered ${response.status}`)
  return data ?? null
}

// The providers' code is shared (@lithium/core); this app gives it its TMDB key, the person's language and its server.
configureProviders({
  tmdbKey: () => process.env.EXPO_PUBLIC_TMDB_KEY || undefined,
  language: () => language,
  serverReady,
  hasServer: () => serverHas,
  viaServer,
  musicbrainz,
})

/** The providers set for the signed-in person; their age limit, which Discover, Search and the Calendar keep to. */
export function useProviders() {
  const { api, user } = useSession()
  language = user?.content_language || 'en-US'
  server = user ? api : null
  return { maxAge: user?.max_age ?? null }
}

/** Whether Discover can read TMDB (the built-in key, else the server's); it updates once the server answered. */
export function useTmdb(): boolean {
  const { api } = useSession()
  const [, answered] = useState(0)
  useEffect(() => {
    let live = true
    void tmdbReady().then(() => live && answered((n) => n + 1))
    return () => {
      live = false
    }
  }, [api])
  return hasTmdb()
}

/** How the person has each title on this server (by reference; absent: not here), in batches. */
async function presenceOn(api: ApiClient, titles: Found[]): Promise<Map<string, Presence>> {
  const asked = [...new Map(titles.map((t) => [t.ref, t])).values()].flatMap((t) => {
    const query = presenceQuery(t)
    return query ? [{ ref: t.ref, query }] : []
  })
  const found = new Map<string, Presence>()
  for (let at = 0; at < asked.length; at += PRESENT_BATCH) {
    const batch = asked.slice(at, at + PRESENT_BATCH)
    // A failure counts as not having them.
    const answers = await unwrap(api.POST('/api/v1/items/presence', { body: { titles: batch.map((b) => b.query) } })).catch(() => [])
    answers.forEach((answer, i) => answer !== 'none' && found.set(batch[i]!.ref, answer))
  }
  return found
}

/** The person's requests, by `kind providerId` (newest first wins). */
export async function requestsOn(api: ApiClient): Promise<Map<string, Schemas['TitleRequest']>> {
  const mine = await unwrap(api.GET('/api/v1/requests')).catch((): Schemas['TitleRequest'][] => [])
  return new Map([...mine].reverse().map((r) => [`${r.kind} ${r.provider_id}`, r]))
}

/** Whether each title is here and the state of the person's request for it: what tiles show (web lib/discover/servers.ts). */
export function useTileStatus(titles: Found[]) {
  const { api, user } = useSession()
  const [presence, setPresence] = useState<Map<string, Presence>>(new Map())
  const [requests, setRequests] = useState<Map<string, Schemas['TitleRequest']>>(new Map())
  // The titles `presence` was checked for: the others may be here or not yet.
  const [known, setKnown] = useState<Set<string>>(new Set())
  const askable = canRequest(user)
  const refs = titles.map((t) => t.ref).join(' ')
  useEffect(() => {
    let live = true
    void Promise.all([presenceOn(api, titles), askable ? requestsOn(api) : new Map<string, Schemas['TitleRequest']>()]).then(([found, asked]) => {
      if (!live) return
      setPresence(found)
      setKnown(new Set(titles.map((t) => t.ref)))
      setRequests(asked)
    })
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `refs` stands for the titles
  }, [api, askable, refs])
  const status = (t: Found) => {
    const key = requestKey(t)
    return tileStatus(presence.get(t.ref), key ? requests.get(key)?.state : undefined)
  }
  /** Titles known to have no copy of the person's own: what "For you" may show. */
  const missing = (t: Found) => known.has(t.ref) && presence.get(t.ref) !== 'here' && presence.get(t.ref) !== 'watched'
  return { status, missing, checked: titles.every((t) => known.has(t.ref)) }
}

const copies = new Map<string, Promise<Item | null>>()
/** This server's copy of a provider title (cached per title), or null. */
export function libraryCopy(api: ApiClient, title: Found): Promise<Item | null> {
  let copy = copies.get(title.ref)
  if (!copy) {
    const query = presenceQuery(title)
    copy = query ? unwrap(api.GET('/api/v1/items/lookup', { params: { query } })).then((items) => items[0] ?? null, () => null) : Promise.resolve(null)
    copies.set(title.ref, copy)
  }
  return copy
}

/** What the person watched lately here: what Discover's "Because you watched…" rows start from. */
export const seedsFrom = async (api: ApiClient): Promise<Seeds> => seedsOf(await watchedOn(api).catch((): Item[] => []))
