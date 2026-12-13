import type { ApiClient, Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { useEffect } from 'react'
import { useServers, useSession } from './session'
import { createStore } from './store'

type Library = Schemas['Library']

/** Each server's libraries by its client, read once per session (tiles ask which streaming libraries a title could join). */
const store = createStore<Map<ApiClient, Library[]>>(new Map())

/** The libraries of the screen's server (`useSession`). */
export function useLibraries(): Library[] {
  const { api } = useSession()
  const libraries = store.use().get(api)
  useEffect(() => {
    if (store.get().has(api)) return
    store.set((now) => new Map(now).set(api, []))
    void unwrap(api.GET('/api/v1/libraries')).then((list) => store.set((now) => new Map(now).set(api, list)), () => {})
  }, [api])
  return libraries ?? []
}

/** A library and the server it's on (its key). */
export type ServerLibrary = Library & { server: string }

/** The libraries of every server in use, in server order (the sidebar's); read again when the servers change. */
const everyStore = createStore<{ servers: string; libraries: ServerLibrary[] }>({ servers: '', libraries: [] })

export function useAllLibraries(): ServerLibrary[] {
  const { inUse, apiFor } = useServers()
  const servers = inUse.map((s) => `${s.key}:${s.token}`).join(' ')
  const { servers: loadedFor, libraries } = everyStore.use()
  useEffect(() => {
    if (everyStore.get().servers === servers) return
    everyStore.set({ servers, libraries: [] })
    void allLibraries(inUse.map((s) => s.key), apiFor).then((list) => everyStore.get().servers === servers && everyStore.set({ servers, libraries: list }))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `servers` stands for the servers in use
  }, [servers])
  return loadedFor === servers ? libraries : []
}

/** A library's name, once the sidebar has read every server's libraries. */
export const libraryName = (server: string, id: number) => everyStore.get().libraries.find((l) => l.server === server && l.id === id)?.name

/** The library page in front (`server:id`): its titles' menus don't offer to go to it. */
export const shownLibrary = createStore<string | null>(null)

/** Every server's libraries, in server order; a server that doesn't answer is left out (web lib/libraries.ts). */
export async function allLibraries(keys: string[], apiFor: (key: string) => ApiClient): Promise<ServerLibrary[]> {
  const lists = await Promise.all(
    keys.map((server) =>
      unwrap(apiFor(server).GET('/api/v1/libraries')).then(
        (list) => list.map((library) => ({ ...library, server })),
        () => [],
      ),
    ),
  )
  return lists.flat()
}

/** The streaming libraries a provider title of `kind` could join (web lib/streaming.ts). */
export function streamTargets(libraries: Library[], kind: string): Library[] {
  const want = kind === 'movie' ? 'movies' : kind === 'show' ? 'shows' : null
  return want ? libraries.filter((l) => l.source === 'indexers' && l.kind === want) : []
}
