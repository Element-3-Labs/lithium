import { unwrap } from '@lithium/core'
import { configureProviders } from '@lithium/core/src/discover/tmdb'
import { contentLanguage } from '../language'
import { api, inUse, servers } from '../servers'
import { createStore } from '../store'

/** Without a built-in key, the signed-in server that reads TMDB with its own (Settings → Posters and info). */
export const tmdbServer = createStore<string | null>(null)
let checked: { servers: string; done: Promise<boolean> } | null = null

/** Asks the signed-in servers, once per sign-in, which one reads TMDB for the app. */
function serverReady(): Promise<boolean> {
  const signedIn = servers.get().filter(inUse).map((s) => s.key)
  const key = signedIn.join(' ')
  if (checked?.servers !== key) {
    const done = (async () => {
      for (const server of signedIn) {
        const status = await unwrap(api(server).GET('/api/v1/tmdb/status')).catch(() => null)
        if (status?.available) {
          tmdbServer.set(server)
          return true
        }
      }
      tmdbServer.set(null)
      return false
    })()
    checked = { servers: key, done }
  }
  return checked.done
}

/** A TMDB GET through that server, with its key; TMDB's own parameters ride along with `path`. */
async function viaServer(path: string, query: Record<string, string>): Promise<unknown> {
  const server = tmdbServer.get()
  if (!server) throw new Error('no TMDB key')
  const { data, response } = await api(server).GET('/api/v1/tmdb', { params: { query: { path, ...query } } })
  if (response.status === 404) return null
  if (!response.ok) throw new Error(`TMDB answered ${response.status}`)
  return data
}

/** A MusicBrainz GET through the first signed-in server; `undefined` without one, or one too old to offer it. */
async function musicbrainz(path: string, query: Record<string, string>): Promise<unknown> {
  const server = servers.get().find(inUse)?.key
  if (!server) return undefined
  const { data, response } = await api(server).GET('/api/v1/musicbrainz', { params: { query: { path, ...query } } })
  if (response.status === 404) return undefined
  if (!response.ok) throw new Error(`MusicBrainz answered ${response.status}`)
  return data ?? null
}

// The providers' code is shared (@lithium/core); this app gives it its TMDB key, the person's language and its servers.
configureProviders({
  tmdbKey: () => import.meta.env.VITE_TMDB_KEY || undefined,
  language: contentLanguage,
  serverReady,
  hasServer: () => !!tmdbServer.get(),
  viaServer,
  musicbrainz,
})
