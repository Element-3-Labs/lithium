import { useEffect, useState } from 'react'
import { useLocation, useNavigationType } from 'react-router'

/**
 * Pages' data as they were left, per history entry: Back (or Forward) shows a page at once as it was,
 * as the phone's kept pages do, rather than skeletons, a reload and pictures popping in. Wider windows
 * render one page at a time, so this is how they keep context. The last `LIMIT` entries.
 */
const memory = new Map<string, unknown>()
const LIMIT = 30

const useEntry = (page: string) => `${page} ${useLocation().key}`

/** What `page` kept for this history entry, when it shows again by Back or Forward; else `undefined`. */
export function useSaved<T>(page: string): T | undefined {
  const id = useEntry(page)
  const pop = useNavigationType() === 'POP'
  // Read once, as the page mounts: its own state takes over from there.
  const [saved] = useState(() => (pop ? (memory.get(id) as T | undefined) : undefined))
  return saved
}

/** Keeps `page`'s data for this history entry (after every render: cheap, it's a reference). */
export function useKeep<T>(page: string, data: T) {
  const id = useEntry(page)
  useEffect(() => {
    memory.delete(id)
    memory.set(id, data)
    if (memory.size > LIMIT) memory.delete(memory.keys().next().value!)
  })
}

/** Whether `deps` are still what they were when the page mounted restored: its first load can be skipped. */
export function useStillRestored(saved: unknown, ...deps: unknown[]): boolean {
  const [first] = useState(() => JSON.stringify(deps))
  return saved !== undefined && JSON.stringify(deps) === first
}
