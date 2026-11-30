import { plural, unwrap } from '@lithium/core'
import { Search } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import FocusBackdrop from '@/components/FocusBackdrop'
import PosterTile from '@/components/PosterTile'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { useFocusArtwork } from '@/hooks/useFocusArtwork'
import { useTitle } from '@/lib/head'
import { api, useServers } from '@/lib/servers'
import { mergeTitles, type Source, titleRef } from '@/lib/titles'

export default function Page() {
  useTitle('Search · Lithium')
  const [params, setParams] = useSearchParams()
  const signedIn = useServers()
  const { featured, featuredServer, feature } = useFocusArtwork()
  const [query, setQuery] = useState(params.get('q') ?? '')
  const [searched, setSearched] = useState(query.trim())
  const [results, setResults] = useState<Source[][] | null>(null)
  /** Servers that didn't answer the last search. */
  const [failed, setFailed] = useState<string[]>([])
  const run = useRef(0)

  useEffect(() => {
    const timer = setTimeout(() => setSearched(query.trim()), 300)
    return () => clearTimeout(timer)
  }, [query])

  useEffect(() => {
    setParams(searched ? { q: searched } : {}, { replace: true })
    const current = ++run.current
    if (!searched) return setResults(null)
    setResults(null)
    // Every server in parallel; one that fails is left out and named below.
    void Promise.all(
      signedIn.map((server) =>
        unwrap(api(server.key).GET('/api/v1/search', { params: { query: { q: searched } } })).then(
          (items) => items.map((item): Source => ({ server: server.key, item })),
          () => null,
        ),
      ),
    ).then((lists) => {
      if (current !== run.current) return
      setFailed(signedIn.filter((_, i) => !lists[i]).map((s) => s.name || 'A server'))
      setResults(mergeTitles(lists.flatMap((list) => list ?? [])))
    })
  }, [searched])

  const allFailed = results !== null && failed.length === signedIn.length

  return (
    <div className="flex flex-col gap-10">
      <FocusBackdrop item={featured} server={featuredServer} />
      <header className="flex flex-col gap-6">
        <h1 className="text-3xl font-semibold tracking-tight">Search</h1>
        <form
          role="search"
          onSubmit={(event) => {
            event.preventDefault()
            setSearched(query.trim())
          }}
        >
          <label className="relative block w-full max-w-xl">
            <span className="sr-only">Search every library</span>
            <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={query} onChange={(event) => setQuery(event.target.value)} type="search" placeholder="Movies, shows, artists…" autoFocus enterKeyHint="search" className="h-11 pl-10" />
          </label>
        </form>
      </header>

      {allFailed ? (
        <p className="text-danger" role="alert">
          Search didn’t work: {signedIn.length > 1 ? 'no server answered' : 'the server didn’t answer'}. Try again in a moment.
        </p>
      ) : (
        <>
          {failed.length > 0 && <p className="text-sm text-muted-foreground">Not searched: {failed.join(', ')} didn’t answer.</p>}
          {searched && !results && (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-x-6 gap-y-10" aria-busy="true">
              {Array.from({ length: 12 }, (_, n) => (
                <Skeleton key={n} className="aspect-[2/3] rounded-lg" />
              ))}
            </div>
          )}
          {results && results.length > 0 && (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-x-6 gap-y-10">
              {results.map((group) => {
                const { server, item } = group[0]!
                const caption = [item.year, group.length > 1 ? plural(group.length, 'source') : null].filter(Boolean).join(' · ')
                return <PosterTile key={titleRef(item, server)} item={item} server={server} subtitle={caption || undefined} onFeature={feature} />
              })}
            </div>
          )}
          {results && !results.length && <p className="text-muted-foreground">Nothing matches “{searched}”.</p>}
          {!searched && <p className="text-muted-foreground">Search the libraries of {signedIn.length > 1 ? 'all your servers' : 'your server'}.</p>}
        </>
      )}
    </div>
  )
}
