import type { Schemas } from '@lithium/api-client'

type Library = Schemas['Library']

/** Libraries the user can see, shared across pages and refreshed by server events. */
export function useLibraries() {
  const libraries = useState<Library[]>('libraries', () => [])
  const loaded = useState('libraries-loaded', () => false)
  const api = useApi()

  async function refresh() {
    libraries.value = await unwrap(api.GET('/api/v1/libraries'))
    loaded.value = true
  }

  let timer: ReturnType<typeof setTimeout> | undefined
  /** Refreshes on scan and metadata events (debounced), so cards stay live. */
  function follow() {
    useEvents((event) => {
      if (event.type !== 'library.scan' && event.type !== 'metadata.updated') return
      if (event.type === 'library.scan' && event.data.state === 'started') {
        const library = libraries.value.find((l) => l.id === event.data.library_id)
        if (library) library.scanning = true
      }
      clearTimeout(timer)
      timer = setTimeout(refresh, 500)
    })
  }

  return { libraries, loaded, refresh, follow }
}
