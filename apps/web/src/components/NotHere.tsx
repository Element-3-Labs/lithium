import type { Schemas } from '@lithium/api-client'
import { Description } from '@/components/Description'
import { coverShape, formatRuntime, isoDay, mergeScores, unwrap } from '@lithium/core'
import { Inbox, ListEnd, ListPlus, Play, Radio, RadioTower, Shuffle } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLocation, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import CastRow from '@/components/CastRow'
import DiscoverTile from '@/components/DiscoverTile'
import { ItemMenuButton, type MenuAction } from '@/components/ItemMenu'
import NextAiring, { airDay } from '@/components/NextAiring'
import RequestCover from '@/components/RequestCover'
import RequestDialog from '@/components/RequestDialog'
import ScoreChips from '@/components/ScoreChips'
import AlbumGrid from '@/components/title/AlbumGrid'
import SeasonList from '@/components/title/SeasonList'
import TitleHeader, { Facts, TitleHeaderSkeleton } from '@/components/title/TitleHeader'
import TrackList from '@/components/title/TrackList'
import TrailerPlayer from '@/components/TrailerPlayer'
import { Button } from '@/components/ui/button'
import type { Detail } from '@/lib/discover/cache'
import { titleDetail } from '@/lib/discover/detail'
import { requestsOn, useTileStatus } from '@/lib/discover/servers'
import { useTitle } from '@/lib/head'
import { Link } from '@/lib/nav'
import { addToQueue, isCurrent, playNext, playNow, previewEntry, queue as playQueue, shuffled } from '@/lib/queue'
import { canRequest, REQUEST_STATE, type RequestKind } from '@/lib/requests'
import { api, useServers } from '@/lib/servers'
import { addToStreaming, useStreamTargets } from '@/lib/streaming'
import { keyboardOrTv } from '@/lib/focusFirstMedia'
import { cn } from '@/lib/utils'
import { sizedSrc } from '@/lib/image'

type TitleRequest = Schemas['TitleRequest']
/** What the request dialog is open for. */
type Asking = { kind: RequestKind; provider_id: string; title: string; year?: number | null; artist?: string | null; overview?: string | null; poster_url?: string | null }

/** The request dialog's candidate for a title with a request kind. */
const askingFor = (detail: Detail): Asking => ({
  kind: detail.request!.kind,
  provider_id: detail.request!.providerId,
  title: detail.title,
  year: detail.year,
  artist: detail.artist,
  overview: detail.overview,
  poster_url: detail.poster,
})

/**
 * A title no server has, drawn with the same blocks as a library title: its header (Request to add
 * as the main action), an album's tracks playing their previews in the bar, an artist's albums as
 * tiles, a show's seasons, the cast.
 */
/**
 * `onAdded`: the title joined a streaming library as item `item` (the page waits for it there);
 * `checking`: it did, and waits; `noRelease`: its check found nothing to stream.
 */
export default function NotHere({
  reference,
  onAdded,
  checking = false,
  noRelease = false,
}: {
  reference: string
  onAdded?: (library: { server: string; id: number }, item: number) => void
  checking?: boolean
  noRelease?: boolean
}) {
  const servers = useServers()
  /** What the tile that opened the page showed (DiscoverTile): its cover is shaped as that while it loads. */
  const openedAs = (useLocation().state as { kind?: string } | null)?.kind
  // Requests go to a server that lets the person ask; they choose when there are several.
  const askable = servers.filter(canRequest)
  const server = askable[0]
  const ages = servers.map((s) => s.user?.max_age).filter((a): a is number => a != null)
  const maxAge = ages.length ? Math.min(...ages) : null
  const [detail, setDetail] = useState<Detail | 'needs-key' | 'unreachable' | null | undefined>(undefined)
  const [requests, setRequests] = useState<Map<string, TitleRequest>>(new Map())
  const [asking, setAsking] = useState<Asking | null>(null)
  const [trailer, setTrailer] = useState(false)
  /** Bumped by "Try again". */
  const [attempt, setAttempt] = useState(0)
  const playing = playQueue.use()
  const found = typeof detail === 'object' && detail ? detail : null
  // IMDb, Rotten Tomatoes and Metacritic, from a server's OMDb key (cached there).
  const [omdb, setOmdb] = useState<Detail['scores']>([])
  const scoresFrom = servers[0]?.key
  useEffect(() => {
    setOmdb([])
    if (!found?.imdb || !scoresFrom) return
    let live = true
    void unwrap(api(scoresFrom).GET('/api/v1/scores', { params: { query: { imdb: found.imdb } } }))
      .then((scores) => live && setOmdb(scores))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [found?.imdb, scoresFrom])
  const { status } = useTileStatus(found?.albums ?? [])
  // Streaming libraries this title could join (movies and shows).
  const streamTargets = useStreamTargets(found?.kind ?? '')
  useTitle(`${found?.title || 'Not here yet'} · Lithium`)
  // A Discover tile's "Request to add" lands here with `?do=request`.
  const [params, setParams] = useSearchParams()
  useEffect(() => {
    // A tile's "Add to …" lands here with `?do=stream&in=<server>:<library id>`.
    const action = params.get('do')
    if ((action !== 'request' && action !== 'stream') || !found) return
    const into = params.get('in')
    setParams((current) => {
      const next = new URLSearchParams(current)
      next.delete('do')
      next.delete('in')
      return next
    }, { replace: true })
    if (action === 'request' && found.request && askable.length) setAsking(askingFor(found))
    const library = streamTargets.find((l) => `${l.server}:${l.id}` === into)
    if (action === 'stream' && library) stream(library)
  }, [params, found])

  const askableKeys = askable.map((s) => s.key).join(' ')
  // A request on any of these servers counts.
  const loadRequests = useCallback(async () => {
    const all = await Promise.all(askableKeys.split(' ').filter(Boolean).map(requestsOn))
    setRequests(new Map(all.flatMap((m) => [...m])))
  }, [askableKeys])
  useEffect(() => {
    let live = true
    setDetail(undefined)
    void titleDetail(reference, maxAge)
      .catch(() => 'unreachable' as const)
      .then((loaded) => live && setDetail(loaded))
    void loadRequests()
    return () => {
      live = false
    }
  }, [reference, maxAge, attempt])
  // Screen readers land on the title; keyboard and D-pad users on its main button (`data-arrival`).
  const heading = useCallback((h: HTMLHeadingElement | null) => void (!keyboardOrTv() && h?.focus({ preventScroll: true })), [])
  /** The album's previews as queue entries, by track; null where a track has none. */
  const previews = useMemo(
    () => found?.tracks.map((t) => (t.preview ? previewEntry({ ...t, preview: t.preview }, { album: found.title, artist: found.artist, poster: found.poster && sizedSrc(found.poster, 48), ref: reference }) : null)) ?? [],
    [found, reference],
  )

  if (detail === undefined)
    return (
      <TitleHeaderSkeleton shape={coverShape(openedAs ?? '')} />
    )
  if (detail === 'unreachable')
    return (
      <div className="flex flex-col items-start gap-4 rounded-xl bg-surface p-10">
        <h1 className="text-xl font-semibold">Its details can’t be reached right now</h1>
        <p className="text-muted-foreground">The service that has them is busy. Try again in a moment.</p>
        <Button variant="secondary" onClick={() => setAttempt((n) => n + 1)}>
          Try again
        </Button>
      </div>
    )
  if (!found)
    return (
      <div className="rounded-xl bg-surface p-10">
        <h1 className="text-xl font-semibold">This isn’t available</h1>
        <p className="mt-2 text-muted-foreground">
          {detail === 'needs-key' ? 'Movie details need a TMDB key: add one in your server’s settings, under Posters and info.' : 'It may have been removed, or it isn’t shared with you.'}
        </p>
      </div>
    )

  const facts = [found.year, found.artist, formatRuntime(found.runtime), ...found.genres.slice(0, 3)]
  const request = found.request && requests.get(`${found.request.kind} ${found.request.providerId}`)
  const asked = request && request.state !== 'refused' ? request : null
  const canAsk = !!found.request && !!server && !asked
  const sent = () => {
    setAsking(null)
    void loadRequests()
  }
  const entries = previews.filter((e) => e !== null)
  const ask: MenuAction[] = canAsk ? [{ label: 'Request to add', icon: Inbox, onSelect: () => setAsking(askingFor(found)), group: true }] : []
  const stream = (library: (typeof streamTargets)[number]) => void addToStreaming(library, reference).then((item) => onAdded?.(library, item), (e: Error) => toast.error(e.message))
  const menu: MenuAction[] = [
    ...(entries.length
      ? [
          { label: 'Play previews', icon: Play, onSelect: () => playNow(entries) },
          { label: 'Shuffle previews', icon: Shuffle, onSelect: () => playNow(shuffled(entries)) },
          { label: 'Play next', icon: ListPlus, onSelect: () => playNext(entries.map((e) => ({ ...e, key: `${e.key}+${Date.now()}` }))) },
          { label: 'Add to queue', icon: ListEnd, onSelect: () => addToQueue(entries.map((e) => ({ ...e, key: `${e.key}+${Date.now()}` }))) },
        ]
      : []),
    ...(found.trailer ? [{ label: 'Play trailer', icon: Play, onSelect: () => setTrailer(true) }] : []),
    ...ask,
    ...streamTargets.map((library) => ({ label: `Add to ${library.name}`, icon: Radio, onSelect: () => stream(library) })),
  ]
  /** Plays the album's previews from the track at `index` (the current one toggles pause). */
  const playFrom = (index: number) => {
    const entry = previews[index]
    if (entry) playNow(entries, entries.indexOf(entry))
  }
  const current = previews.findIndex((e) => e && isCurrent(playing, e))
  const today = isoDay(new Date())
  const seasons = found.seasons.some((s) => s.number > 0) ? found.seasons.filter((s) => s.number > 0) : found.seasons

  return (
    <article className="flex flex-col gap-14">
      {found.backdrop && (
        <div aria-hidden className="pointer-events-none fixed inset-0 -z-10">
          <img src={sizedSrc(found.backdrop, 640)} alt="" referrerPolicy="no-referrer" className="size-full object-cover opacity-25" />
          <div className="absolute inset-0 bg-gradient-to-t from-background via-background/80 to-background/30" />
        </div>
      )}
      <TitleHeader
        ref={heading}
        startHere={found.kind !== 'artist'}
        title={found.title}
        kicker="Not in your libraries yet"
        shape={found.kind === 'artist' ? 'round' : found.kind === 'album' ? 'square' : 'poster'}
        cover={
          found.poster ? (
            <img src={sizedSrc(found.poster, 288)} alt={found.title} referrerPolicy="no-referrer" onError={(e) => (e.currentTarget.style.display = 'none')} className="size-full object-cover" />
          ) : (
            <RequestCover kind={found.kind} className="size-full rounded-none" />
          )
        }
        actions={[
          // Under the buttons, on its own line.
          noRelease && (
            <p key="none" role="status" className="order-last mt-3 flex basis-full max-w-[68ch] items-start gap-3 rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-warning">
              <RadioTower className="mt-0.5 size-5 flex-none" aria-hidden />
              <span>
                <span className="font-medium">No release to stream right now.</span> Lithium looks again later.
              </span>
            </p>
          ),
          !canAsk && asked && (
            <p key="asked" className={REQUEST_STATE[asked.state].tone}>
              {REQUEST_STATE[asked.state].label}
            </p>
          ),
          !canAsk && !asked && found.kind !== 'artist' && !streamTargets.length && (
            <p key="nowhere" className="text-muted-foreground">
              {/* A show TVmaze doesn't list yet: the server follows shows through it. */}
              {found.kind === 'show' && !found.request ? 'Not on your servers. It can be requested once TVmaze lists it.' : 'Not on your servers.'}
            </p>
          ),
          canAsk && (
            <Button key="ask" size="lg" onClick={() => setAsking(askingFor(found))}>
              <Inbox /> Request to add
            </Button>
          ),
          !canAsk && asked && (
            <Link key="requests" to="/requests" className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
              See your requests
            </Link>
          ),
          // Streams now from the first streaming library; the menu adds it to another.
          streamTargets[0] && (
            <Button key="stream" size="lg" variant={canAsk ? 'secondary' : 'default'} disabled={checking} onClick={() => stream(streamTargets[0]!)}>
              <Radio /> {checking ? 'Checking sources…' : 'Stream now'}
            </Button>
          ),
          entries.length > 0 && (
            <Button key="previews" size="lg" variant="secondary" onClick={() => playNow(entries)}>
              <Play className="fill-current" /> Play previews
            </Button>
          ),
          found.trailer && (
            <Button key="trailer" size="lg" variant="secondary" onClick={() => setTrailer(true)}>
              <Play /> Play trailer
            </Button>
          ),
        ]}
        menu={<ItemMenuButton size="lg" label="More actions" actions={menu} />}
        after={found.next && <NextAiring next={found.next} />}
        meta={<Facts facts={facts} />}
      >
        <ScoreChips scores={mergeScores(found.scores, omdb)} />
        {found.overview && <Description text={found.overview} />}
      </TitleHeader>

      {found.tracks.length > 0 && (
        <section aria-labelledby="tracks">
          <h2 id="tracks" className="mb-6 text-2xl font-semibold tracking-tight">
            Tracks
          </h2>
          <TrackList
            rows={found.tracks.map((t) => ({ key: String(t.n), number: t.n, title: t.title, length: t.length, preview: !!t.preview, playable: !!t.preview }))}
            current={current < 0 ? null : current}
            sounding={!playing?.paused}
            onActivate={playFrom}
            actions={(index) => {
              const entry = previews[index]
              if (!entry) return []
              const copy = () => [{ ...entry, key: `${entry.key}+${Date.now()}` }]
              return [
                { label: 'Play preview', icon: Play, onSelect: () => playFrom(index) },
                { label: 'Play next', icon: ListPlus, onSelect: () => playNext(copy()) },
                { label: 'Add to queue', icon: ListEnd, onSelect: () => addToQueue(copy()) },
                ...ask,
              ]
            }}
          />
        </section>
      )}

      {found.albums.length > 0 && (
        <section aria-labelledby="albums">
          <h2 id="albums" className="mb-6 text-2xl font-semibold tracking-tight">
            Albums
          </h2>
          <AlbumGrid>
            {found.albums.map((album) => (
              <DiscoverTile key={album.ref} title={album} {...status(album)} />
            ))}
          </AlbumGrid>
        </section>
      )}

      {seasons.length > 0 && (
        <section aria-labelledby="seasons" className="flex flex-col gap-6">
          <h2 id="seasons" className="text-2xl font-semibold tracking-tight">
            Seasons
          </h2>
          <SeasonList
            seasons={seasons.map((s) => ({
              label: `Season ${s.number}`,
              empty: s.premiere ? `Premieres ${airDay(s.premiere)}.` : 'No episodes announced yet.',
              rows: s.episodes.map((e) => ({
                key: `${e.season}-${e.number}`,
                number: e.number,
                title: e.title || `Episode ${e.number}`,
                line: e.airdate && <span className={cn(e.airdate > today && 'text-info')}>{`${e.airdate > today ? 'Upcoming · ' : ''}${airDay(e.airdate)}`}</span>,
              })),
            }))}
          />
        </section>
      )}

      <CastRow people={found.cast} />

      {asking && server && <RequestDialog servers={askable} kind={asking.kind} candidate={asking} onClose={() => setAsking(null)} onSent={sent} />}
      {trailer && found.trailer && <TrailerPlayer videoId={found.trailer} title={found.title} onClose={() => setTrailer(false)} />}
    </article>
  )
}
