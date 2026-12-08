import type { ApiClient, Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { useEffect } from 'react'
import { useSession } from './session'
import { createStore } from './store'

type Library = Schemas['Library']

/** This server's libraries, read once per session (tiles ask which streaming libraries a title could join). */
const store = createStore<{ api: ApiClient | null; libraries: Library[] }>({ api: null, libraries: [] })

export function useLibraries(): Library[] {
  const { api } = useSession()
  const { api: loadedFor, libraries } = store.use()
  useEffect(() => {
    if (store.get().api === api) return
    store.set({ api, libraries: [] })
    void unwrap(api.GET('/api/v1/libraries')).then((list) => store.get().api === api && store.set({ api, libraries: list }), () => {})
  }, [api])
  return loadedFor === api ? libraries : []
}

/** The streaming libraries a provider title of `kind` could join (web lib/streaming.ts). */
export function streamTargets(libraries: Library[], kind: string): Library[] {
  const want = kind === 'movie' ? 'movies' : kind === 'show' ? 'shows' : null
  return want ? libraries.filter((l) => l.source === 'indexers' && l.kind === want) : []
}
