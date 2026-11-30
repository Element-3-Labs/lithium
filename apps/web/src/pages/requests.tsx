import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { Search } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import RequestCover from '@/components/RequestCover'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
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
      toast.success(`Request for ${request.title} withdrawn.`)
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
          Ask for a movie, a show or an album that isn’t here yet.{' '}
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
            aria-label={kind === 'album' ? 'Album or artist' : `${noun} title`}
            placeholder={{ movie: 'A movie’s title', show: 'A show’s name', album: 'An album or an artist' }[kind]}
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
          <ul className="flex max-w-3xl flex-col gap-3">
            {mine.map((r) => (
              <li key={r.id} className="flex items-start gap-4 rounded-xl bg-surface p-4">
                <RequestCover url={r.poster_url} kind={r.kind} className="w-14" />
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <p className="font-medium">
                    {r.title} {r.year && <span className="font-normal text-muted-foreground">{r.year}</span>}
                  </p>
                  {r.artist && <p className="text-sm text-muted-foreground">{r.artist}</p>}
                  <p className={cn('text-sm', REQUEST_STATE[r.state].tone)}>{REQUEST_STATE[r.state].label}</p>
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
          server={key!}
          kind={kind}
          candidate={chosen}
          direct={addsDirectly(server)}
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
  const status = r.item_id ? 'In your library' : r.request_id ? 'Requested' : r.wanted ? 'Coming soon' : null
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
  const box = 'flex h-full w-full items-start gap-4 rounded-lg bg-surface p-3 text-left transition-colors hover:bg-surface-raised'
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

/** Confirms the title and takes an optional message for the admins. */
function RequestDialog({
  server,
  kind,
  candidate,
  direct,
  onClose,
  onSent,
}: {
  server: string
  kind: RequestKind
  candidate: Candidate
  direct: boolean
  onClose: () => void
  onSent: () => void
}) {
  const [message, setMessage] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')

  async function send() {
    setSending(true)
    setError('')
    try {
      const request = await unwrap(
        api(server).POST('/api/v1/requests', { body: { kind, provider_id: candidate.provider_id, message: message.trim() || undefined } }),
      )
      toast.success(
        request.state === 'pending' ? `${request.title} requested. You’ll see the answer here.` : `${request.title} added. Lithium is looking for it.`,
      )
      onSent()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSending(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="p-8 sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="text-xl">{direct ? 'Add' : 'Request'} {candidate.title}</DialogTitle>
          <DialogDescription>{direct ? 'It goes on the wanted list and downloads when found.' : 'An admin of the server sees your request and answers it.'}</DialogDescription>
        </DialogHeader>
        <div className="flex items-start gap-5">
          <RequestCover url={candidate.poster_url} kind={kind} className="w-24" />
          <div className="min-w-0">
            <p className="font-medium">
              {candidate.title} {candidate.year && <span className="font-normal text-muted-foreground">{candidate.year}</span>}
            </p>
            {candidate.artist && <p className="text-sm text-muted-foreground">{candidate.artist}</p>}
            {candidate.overview && <p className="mt-2 line-clamp-4 text-sm text-muted-foreground">{candidate.overview}</p>}
          </div>
        </div>
        <form
          id="request-form"
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            void send()
          }}
        >
          <Label htmlFor="request-message">
            Message <span className="font-normal text-muted-foreground">(optional)</span>
          </Label>
          <textarea
            id="request-message"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            maxLength={1000}
            rows={3}
            placeholder={direct ? 'A note for the record' : 'Why you’d like it, which version…'}
            className="rounded-md border bg-transparent px-3 py-2 text-base md:text-sm"
          />
        </form>
        {error && (
          <p className="text-sm text-danger" role="alert">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="request-form" disabled={sending}>
            {direct ? 'Add' : 'Send request'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
