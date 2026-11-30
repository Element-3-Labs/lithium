import type { Schemas } from '@lithium/api-client'
import { type ApiError, unwrap } from '@lithium/core'
import { Search } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router'
import FocusBackdrop from '@/components/FocusBackdrop'
import PosterTile from '@/components/PosterTile'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { useFocusArtwork } from '@/hooks/useFocusArtwork'
import { useEvents } from '@/lib/events'
import { useTitle } from '@/lib/head'
import { api } from '@/lib/servers'

const PAGE = 120

export default function Page() {
  const params = useParams()
  const id = Number(params.id)
  const server = decodeURIComponent(params.server ?? '')
  const [library, setLibrary] = useState<Schemas['Library'] | null>(null)
  const [items, setItems] = useState<Schemas['Item'][]>([])
  const [total, setTotal] = useState(0)
  const [query, setQuery] = useState('')
  const [debounced, setDebounced] = useState('')
  const [loading, setLoading] = useState(true)
  const [notFound, setNotFound] = useState(false)
  const { featured, featuredServer, feature } = useFocusArtwork()

  useTitle(`${library?.name ?? 'Library'} · Lithium`)

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query), 250)
    return () => clearTimeout(timer)
  }, [query])

  async function load(append = false) {
    setLoading(true)
    try {
      const page = await unwrap(
        api(server).GET('/api/v1/libraries/{id}/items', {
          params: { path: { id }, query: { q: debounced || undefined, limit: PAGE, offset: append ? items.length : 0 } },
        }),
      )
      setItems((current) => (append ? [...current, ...page.items] : page.items))
      setTotal(page.total)
    } finally {
      setLoading(false)
    }
  }

  async function open() {
    setNotFound(false)
    try {
      setLibrary(await unwrap(api(server).GET('/api/v1/libraries/{id}', { params: { path: { id } } })))
      await load()
    } catch (e) {
      if ((e as ApiError).status === 404) setNotFound(true)
      else throw e
    }
  }

  useEffect(() => {
    void open()
  }, [server, id])

  // A new search reloads; the first load comes from `open`.
  const searched = useRef(debounced)
  useEffect(() => {
    if (debounced === searched.current) return
    searched.current = debounced
    void load()
  }, [debounced])

  useEvents((event) => {
    if (event.type === 'metadata.updated' && event.server === server && event.data.library_id === id && !query) void load()
  })

  if (notFound)
    return (
      <div className="rounded-xl bg-surface p-10">
        <h1 className="text-xl font-semibold">This library isn’t available</h1>
        <p className="mt-2 text-muted-foreground">It may have been removed, or it isn’t shared with you.</p>
      </div>
    )

  return (
    <div className="flex flex-col gap-10">
      <FocusBackdrop item={featured} server={featuredServer} />
      <header className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">{library?.name}</h1>
          <p className="mt-2 text-muted-foreground">
            {total.toLocaleString('en-US')} {query ? 'found' : 'items'}
          </p>
        </div>
        <label className="relative w-full max-w-sm">
          <span className="sr-only">Search {library?.name}</span>
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={(event) => setQuery(event.target.value)} type="search" placeholder={`Search ${library?.name ?? ''}`} className="h-11 pl-10" />
        </label>
      </header>

      <div className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-x-6 gap-y-10">
        {items.map((item) => (
          <PosterTile key={item.id} item={item} server={server} onFeature={feature} />
        ))}
        {loading && !items.length && Array.from({ length: 12 }, (_, n) => <Skeleton key={n} className="aspect-[2/3] rounded-lg" />)}
      </div>
      {!loading && !items.length && (
        <p className="text-muted-foreground">{query ? `Nothing in ${library?.name} matches “${query}”.` : 'Nothing here yet. Lithium adds items as it finds them.'}</p>
      )}
      {items.length < total && (
        <Button variant="outline" size="lg" className="self-center" disabled={loading} onClick={() => void load(true)}>
          Show more
        </Button>
      )}
    </div>
  )
}
