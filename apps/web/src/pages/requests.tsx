import type { Schemas } from '@lithium/api-client'
import { formatDateTime, unwrap } from '@lithium/core'
import { Search } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import RequestCover from '@/components/RequestCover'
import RequestDialog from '@/components/RequestDialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { useEvents } from '@/lib/events'
import { useTitle } from '@/lib/head'
import { Link } from '@/lib/nav'
import { addsDirectly, canRequest, REQUEST_KINDS, REQUEST_STATE, type RequestKind, titlePath } from '@/lib/requests'
import { api, useServers } from '@/lib/servers'
import { cn } from '@/lib/utils'

type Candidate = Schemas['RequestCandidate']
type TitleRequest = Schemas['TitleRequest']

const pill = 'rounded-full px-4 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground'
const pillOn = 'bg-surface-raised font-medium text-foreground'

/** Ask a server for a movie, show or album, and follow what was asked. */
export default function Page() {
  useTitle('Requests · Lithium')
  const servers = useServers().filter(canRequest)
  const [serverKey, setServerKey] = useState<string | null>(null)
  const server = servers.find((s) => s.key === serverKey) ?? servers[0]
  const key = server?.key
  const [kind, setKind] = useState<RequestKind>('movie')
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Candidate[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [error, setError] = useState('')
  const [chosen, setChosen] = useState<Candidate | null>(null)
  const [mine, setMine] = useState<TitleRequest[] | null>(null)

  async function loadMine() {
    if (!key) return
    try {
      setMine(await unwrap(api(key).GET('/api/v1/requests')))
    } catch {
      setMine([])
    }
  }
  useEffect(() => {
    setMine(null)
    setResults(null)
    void loadMine()
  }, [key])
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  useEvents((event) => {
    if (event.server !== key || !(event.type === 'request.changed' || event.type === 'wanted.changed' || event.type.startsWith('download.') || event.type === 'library.scan')) return
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void loadMine(), 800)
  })

  async function search() {
    if (!key || !query.trim()) return
    setSearching(true)
    setError('')
    try {
      setResults(await unwrap(api(key).GET('/api/v1/requests/search', { params: { query: { kind, q: query.trim() } } })))
    } catch (e) {
      setError((e as Error).message)
      setResults([])
    } finally {
      setSearching(false)
    }
  }

  async function cancel(request: TitleRequest) {
    if (!key) return
    try {
      await unwrap(api(key).DELETE('/api/v1/requests/{id}', { params: { path: { id: request.id } } }))
      void loadMine()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  if (!server) {
    return (
      <div className="flex max-w-xl flex-col gap-3">
        <h1 className="text-3xl font-semibold tracking-tight">Requests</h1>
        <p className="text-muted-foreground">None of your servers lets you ask for titles. Ask the person who runs it to allow requests for you.</p>
      </div>
    )
  }
  const noun = REQUEST_KINDS.find((k) => k.value === kind)!.noun

  return (
    <div className="flex flex-col gap-10">
      <header className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">Requests</h1>
        <p className="max-w-2xl text-muted-foreground">
          Ask for a movie, a show, an album or an artist that isn’t here yet.{' '}
          {addsDirectly(server) ? 'What you ask for is added and downloaded right away.' : 'An admin of the server accepts it, then it’s downloaded for you.'}
        </p>
      </header>

      <section aria-labelledby="ask" className="flex flex-col gap-5">
        <h2 id="ask" className="sr-only">
          Ask for a title
        </h2>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          {servers.length > 1 && (
            <nav aria-label="Server" className="flex flex-wrap gap-2">
              {servers.map((s) => (
                <button key={s.key} type="button" className={cn(pill, s.key === key && pillOn)} aria-pressed={s.key === key} onClick={() => setServerKey(s.key)}>
                  {s.name || 'Unnamed server'}
                </button>
              ))}
            </nav>
          )}
          <nav aria-label="Kind" className="flex flex-wrap gap-2">
            {REQUEST_KINDS.map((k) => (
              <button
                key={k.value}
                type="button"
                className={cn(pill, k.value === kind && pillOn)}
                aria-pressed={k.value === kind}
                onClick={() => {
                  setKind(k.value)
                  setResults(null)
                }}
              >
                {k.label}
              </button>
            ))}
          </nav>
        </div>
        <form
          className="flex max-w-2xl gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            void search()
          }}
        >
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            required
            aria-label={kind === 'album' ? 'Album or artist' : kind === 'artist' ? 'Artist’s name' : `${noun} title`}
            placeholder={{ movie: 'A movie’s title', show: 'A show’s name', album: 'An album or an artist', artist: 'An artist or a band' }[kind]}
            className="h-11"
          />
          <Button type="submit" size="lg" disabled={searching}>
            <Search /> Search
          </Button>
        </form>
        <div aria-live="polite" aria-busy={searching}>
          {error && (
            <p className="text-sm text-danger" role="alert">
              {error}
            </p>
          )}
          {results?.length === 0 && !error && <p className="text-muted-foreground">Nothing found. Try the original title, or fewer words.</p>}
          {results && results.length > 0 && (
            <ul className="grid max-w-5xl gap-2 md:grid-cols-2">
              {results.map((r) => (
                <li key={r.provider_id}>
                  <Candidate candidate={r} kind={kind} server={key!} onChoose={() => setChosen(r)} />
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section aria-labelledby="mine" className="flex flex-col gap-4">
        <h2 id="mine" className="text-xl font-semibold">
          What you asked for
        </h2>
        {mine === null ? (
          <div className="flex flex-col gap-3">
            {[1, 2].map((n) => (
              <Skeleton key={n} className="h-24 max-w-3xl rounded-xl" />
            ))}
          </div>
        ) : !mine.length ? (
          <p className="text-muted-foreground">Nothing yet. Search above, choose the right title, and send your request.</p>
        ) : (
          <ul data-arrival className="flex max-w-3xl flex-col gap-3">
            {mine.map((r) => (
              <li key={r.id} className="flex items-start gap-4 rounded-xl bg-surface p-4">
                <RequestCover url={r.poster_url} kind={r.kind} className="w-14" />
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <p className="font-medium">
                    {r.title} {r.year && <span className="font-normal text-muted-foreground">{r.year}</span>}
                  </p>
                  {r.artist && <p className="text-sm text-muted-foreground">{r.artist}</p>}
                  <p className={cn('text-sm', REQUEST_STATE[r.state].tone)}>{REQUEST_STATE[r.state].label}</p>
                  <p className="text-sm text-muted-foreground">
                    Requested <time dateTime={r.created_at}>{formatDateTime(r.created_at)}</time>
                  </p>
                  {r.state === 'refused' && r.reason && <p className="text-sm text-muted-foreground">“{r.reason}”</p>}
                </div>
                {r.item_id ? (
                  <Button asChild variant="secondary">
                    <Link to={titlePath(key!, r.item_id)}>Open</Link>
                  </Button>
                ) : r.state === 'pending' ? (
                  <Button variant="ghost" onClick={() => void cancel(r)}>
                    Withdraw
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      {chosen && (
        <RequestDialog
          servers={[server]}
          kind={kind}
          candidate={chosen}
          onClose={() => setChosen(null)}
          onSent={() => {
            setChosen(null)
            void search()
            void loadMine()
          }}
        />
      )}
    </div>
  )
}

/** One search result: open it to ask, or see that it's here, coming or asked for already. */
function Candidate({ candidate: r, kind, server, onChoose }: { candidate: Candidate; kind: RequestKind; server: string; onChoose: () => void }) {
  const status = r.item_id ? 'Available' : r.request_id ? 'Requested' : r.wanted ? 'Coming soon' : null
  const body = (
    <>
      <RequestCover url={r.poster_url} kind={kind} className="w-14" />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">
          {r.title} {r.year && <span className="font-normal text-muted-foreground">{r.year}</span>}
        </span>
        {r.artist && <span className="block truncate text-sm text-muted-foreground">{r.artist}</span>}
        {status ? (
          <span className={cn('mt-1 block text-sm', r.item_id ? 'text-success' : 'text-info')}>{status}</span>
        ) : (
          r.overview && <span className="mt-1 line-clamp-2 text-sm text-muted-foreground">{r.overview}</span>
        )}
      </span>
    </>
  )
  const box = 'flex h-full w-full items-start gap-4 rounded-lg bg-surface p-3 text-left transition-colors hover:bg-foreground/10'
  if (r.item_id) {
    return (
      <Link to={titlePath(server, r.item_id)} className={box}>
        {body}
      </Link>
    )
  }
  return (
    <button type="button" className={cn(box, 'disabled:opacity-60')} disabled={!!r.request_id} onClick={onChoose}>
      {body}
    </button>
  )
}
