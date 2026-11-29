import type { Schemas } from '@lithium/api-client'

type Library = Schemas['Library']

/** Libraries the user can see, shared across pages and refreshed by server events. */
export function useLibraries() {
  const libraries = useState<Library[]>('libraries', () => [])
  const loaded = useState('libraries-loaded', () => false)
  /** Live scan counts per library id, from `library.scan` progress events. */
  const progress = useState<Record<number, { found: number; processed: number }>>('scan-progress', () => ({}))
  const api = useApi()

  async function refresh() {
    libraries.value = await unwrap(api.GET('/api/v1/libraries'))
    loaded.value = true
  }

  let timer: ReturnType<typeof setTimeout> | undefined
  /** Refreshes on scan and metadata events (debounced), so cards stay live. */
  function follow() {
    useEvents((event) => {
      if (!['library.scan', 'metadata.updated', 'metadata.progress', 'artwork.progress'].includes(event.type)) return
      const id = event.data.library_id as number
      if (event.type === 'artwork.progress') {
        const library = libraries.value.find((l) => l.id === id)
        if (library) library.stats.artwork_moving = event.data.remaining as number
        if (event.data.remaining) return
      }
      if (event.type === 'metadata.progress') {
        // Live count; the card refreshes when the refresh is done.
        const library = libraries.value.find((l) => l.id === id)
        if (library) library.stats.metadata_refreshing = event.data.remaining as number
        if (event.data.remaining) return
      }
      if (event.type === 'library.scan') {
        const library = libraries.value.find((l) => l.id === id)
        if (event.data.state === 'started' || event.data.state === 'progress') {
          if (library) library.scanning = true
        }
        if (event.data.state === 'progress') {
          progress.value = { ...progress.value, [id]: { found: event.data.found as number, processed: event.data.processed as number } }
          return // counts update live; the card refreshes when the scan finishes
        }
        if (event.data.state === 'finished' || event.data.state === 'failed') {
          const { [id]: _done, ...rest } = progress.value
          progress.value = rest
        }
      }
      clearTimeout(timer)
      timer = setTimeout(refresh, 500)
    })
  }

  return { libraries, loaded, progress, refresh, follow }
}
