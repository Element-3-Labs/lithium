import { hasTmdb, tmdbReady } from '@lithium/core/src/discover/tmdb'
import { useEffect } from 'react'
import { tmdbServer } from './configure'

export * from '@lithium/core/src/discover/tmdb'
export { tmdbServer }

/** `hasTmdb()` for components: it updates once the servers answered. */
export function useTmdb(): boolean {
  tmdbServer.use()
  useEffect(() => void tmdbReady(), [])
  return hasTmdb()
}
