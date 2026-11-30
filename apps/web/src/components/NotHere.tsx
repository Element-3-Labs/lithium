import type { Schemas } from '@lithium/api-client'
import { formatRuntime, providerImage } from '@lithium/core'
import { Inbox } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import RequestCover from '@/components/RequestCover'
import RequestDialog from '@/components/RequestDialog'
import ScoreChips from '@/components/ScoreChips'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import type { Detail, Found } from '@/lib/discover/cache'
import { titleDetail } from '@/lib/discover/detail'
import { hereOn, requestsOn } from '@/lib/discover/servers'
import { useTitle } from '@/lib/head'
import { Link } from '@/lib/nav'
import { addsDirectly, canRequest, REQUEST_STATE, type RequestKind } from '@/lib/requests'
import { useServers } from '@/lib/servers'
import { cn } from '@/lib/utils'

type TitleRequest = Schemas['TitleRequest']
/** What the request dialog is open for. */
type Asking = { kind: RequestKind; provider_id: string; title: string; year?: number | null; artist?: string | null; overview?: string | null; poster_url?: string | null }

/** A title no server has: its details from the providers, and a Request button for people who may ask. */
export default function NotHere({ reference }: { reference: string }) {
  const servers = useServers()
  // Requests go to the first server that lets the person ask.
  const server = servers.find(canRequest)
  const ages = servers.map((s) => s.user?.max_age).filter((a): a is number => a != null)
  const maxAge = ages.length ? Math.min(...ages) : null
  const [detail, setDetail] = useState<Detail | 'needs-key' | 'unreachable' | null | undefined>(undefined)
  const [requests, setRequests] = useState<Map<string, TitleRequest>>(new Map())
  const [here, setHere] = useState<Set<string>>(new Set())
  const [asking, setAsking] = useState<Asking | null>(null)
  useTitle(`${(typeof detail === 'object' && detail?.title) || 'Not here yet'} · Lithium`)

  const loadRequests = useCallback(async () => {
    if (server) setRequests(await requestsOn(server.key))
  }, [server?.key])
  useEffect(() => {
    let live = true
    setDetail(undefined)
    void titleDetail(reference, maxAge)
      .catch(() => 'unreachable' as const)
      .then(async (found) => {
        if (!live) return
        setDetail(found)
        if (typeof found === 'object' && found?.albums.length) {
          const inLibraries = await hereOn(
            servers.map((s) => s.key),
            found.albums,
          )
          if (live) setHere(inLibraries)
        }
      })
    void loadRequests()
    return () => {
      live = false
    }
  }, [reference, maxAge])
  const heading = useCallback((h: HTMLHeadingElement | null) => h?.focus({ preventScroll: true }), [])

  if (detail === undefined)
    return (
      <div className="grid gap-10 md:grid-cols-[18rem_1fr]">
        <Skeleton className="aspect-[2/3] rounded-xl" />
        <Skeleton className="h-40 rounded-xl" />
      </div>
    )
  if (!detail || typeof detail === 'string')
    return (
      <div className="rounded-xl bg-surface p-10">
        <h1 className="text-xl font-semibold">This isn’t available</h1>
        <p className="mt-2 text-muted-foreground">
          {detail === 'needs-key'
            ? 'Movie details need a TMDB key in this app.'
            : detail === 'unreachable'
              ? 'Its details can’t be reached right now. Try again in a moment.'
              : 'It may have been removed, or it isn’t shared with you.'}
        </p>
      </div>
    )

  const facts = [detail.year, detail.artist, formatRuntime(detail.runtime), ...detail.genres.slice(0, 3)].filter(Boolean)
  const direct = addsDirectly(server)
  const stateOf = (kind: string, providerId: string) => {
    const r = requests.get(`${kind} ${providerId}`)
    return r && r.state !== 'refused' ? r : null
  }
  const request = detail.request && stateOf(detail.request.kind, detail.request.providerId)
  const sent = () => {
    setAsking(null)
    void loadRequests()
  }

  return (
    <article className="flex flex-col gap-14">
      {detail.backdrop && (
        <div aria-hidden className="pointer-events-none fixed inset-0 -z-10">
          <img src={providerImage(detail.backdrop, 1280)} alt="" referrerPolicy="no-referrer" className="size-full object-cover opacity-25" />
          <div className="absolute inset-0 bg-gradient-to-t from-background via-background/80 to-background/30" />
        </div>
      )}
      <header className="grid gap-10 md:grid-cols-[minmax(12rem,18rem)_1fr] md:items-end">
        <RequestCover
          url={detail.poster && providerImage(detail.poster, 500)}
          kind={detail.kind === 'artist' ? 'album' : detail.kind}
          className={cn('w-full rounded-xl shadow-[0_24px_48px_-16px_rgb(0_0_0/0.7)]', detail.kind === 'artist' && 'rounded-full')}
        />
        <div className="flex flex-col gap-5">
          <p className="text-sm font-medium tracking-wide text-muted-foreground uppercase">Not in your libraries yet</p>
          <h1 ref={heading} tabIndex={-1} className="text-4xl font-semibold tracking-tight text-balance outline-none md:text-5xl">
            {detail.title}
          </h1>
          {facts.length > 0 && <p className="text-muted-foreground">{facts.join(' · ')}</p>}
          <ScoreChips scores={detail.scores} />
          {detail.overview && <p className="max-w-[68ch] text-lg leading-relaxed text-foreground/90">{detail.overview}</p>}
          <div className="flex flex-wrap items-center gap-4 pt-2">
            {detail.request && server ? (
              request ? (
                <>
                  <p className={REQUEST_STATE[request.state].tone}>{REQUEST_STATE[request.state].label}</p>
                  <Link to="/requests" className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
                    See your requests
                  </Link>
                </>
              ) : (
                <Button
                  size="lg"
                  onClick={() =>
                    setAsking({
                      kind: detail.request!.kind,
                      provider_id: detail.request!.providerId,
                      title: detail.title,
                      year: detail.year,
                      artist: detail.artist,
                      overview: detail.overview,
                      poster_url: detail.poster,
                    })
                  }
                >
                  <Inbox /> {direct ? 'Add' : 'Request'}
                </Button>
              )
            ) : (
              detail.kind !== 'artist' && <p className="text-muted-foreground">Not on your servers.</p>
            )}
          </div>
        </div>
      </header>

      {detail.cast.length > 0 && (
        <section aria-labelledby="cast">
          <h2 id="cast" className="mb-6 text-2xl font-semibold tracking-tight">
            Cast
          </h2>
          <ul className="bleed flex gap-5 overflow-x-auto pb-2">
            {detail.cast.map((person) => (
              <li key={`${person.name}-${person.character}`} className="flex w-28 flex-none flex-col items-center gap-2 text-center">
                <span className="grid size-24 place-items-center overflow-hidden rounded-full bg-surface-raised text-2xl text-muted-foreground">
                  {person.photo ? <img src={person.photo} alt="" referrerPolicy="no-referrer" loading="lazy" className="size-full object-cover" /> : person.name.slice(0, 1)}
                </span>
                <span className="w-full">
                  <span className="block truncate text-sm font-medium">{person.name}</span>
                  {person.character && <span className="block truncate text-sm text-muted-foreground">{person.character}</span>}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {detail.albums.length > 0 && (
        <section aria-labelledby="albums">
          <h2 id="albums" className="mb-6 text-2xl font-semibold tracking-tight">
            Albums
          </h2>
          <ul className="grid max-w-5xl gap-2 md:grid-cols-2">
            {detail.albums.map((album) => (
              <li key={album.ref}>
                <Album
                  album={album}
                  here={here.has(album.ref)}
                  request={stateOf('album', album.providerId)}
                  canAsk={!!server}
                  direct={direct}
                  onAsk={() => setAsking({ kind: 'album', provider_id: album.providerId, title: album.title, year: Number(album.subtitle) || null, artist: detail.title, poster_url: album.poster })}
                />
              </li>
            ))}
          </ul>
        </section>
      )}

      {asking && server && <RequestDialog server={server.key} kind={asking.kind} candidate={asking} direct={direct} onClose={() => setAsking(null)} onSent={sent} />}
    </article>
  )
}

/** One of an artist's albums: open it, and ask for it when it isn't here. */
function Album({ album, here, request, canAsk, direct, onAsk }: { album: Found; here: boolean; request: TitleRequest | null; canAsk: boolean; direct: boolean; onAsk: () => void }) {
  const state = here ? 'In your library' : request ? REQUEST_STATE[request.state].label : null
  return (
    <div className="flex items-center gap-4 rounded-lg bg-surface p-3">
      <RequestCover url={album.poster} kind="album" className="w-14" />
      <Link to={`/title/${album.ref}`} className="min-w-0 flex-1 rounded-sm">
        <span className="block truncate font-medium">{album.title}</span>
        {album.subtitle && <span className="block text-sm text-muted-foreground">{album.subtitle}</span>}
      </Link>
      {state ? (
        <span className={cn('text-sm', here ? 'text-success' : 'text-info')}>{state}</span>
      ) : (
        canAsk && (
          <Button variant="secondary" onClick={onAsk} aria-label={`${direct ? 'Add' : 'Request'} ${album.title}`}>
            {direct ? 'Add' : 'Request'}
          </Button>
        )
      )}
    </div>
  )
}
