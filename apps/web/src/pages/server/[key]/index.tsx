import { cn } from '@/lib/utils'
import type { Schemas } from '@lithium/api-client'
import { formatBytes, formatDuration, plural, unwrap } from '@lithium/core'
import { useEffect, useState } from 'react'
import { BarList, Meter, Panel, PlaysChart } from '@/components/overview/charts'
import ServerAbout from '@/components/overview/ServerAbout'
import LinkedServers from '@/components/overview/LinkedServers'
import ServerHealth from '@/components/overview/ServerHealth'
import { OVERVIEW_TABS, useOverviewTab } from '@/components/ServerLayout'
import { Skeleton } from '@/components/ui/skeleton'
import { api } from '@/lib/connection'
import { useTitle } from '@/lib/head'
import { ServerImg } from '@/lib/image'
import { Link } from '@/lib/nav'
import { episodeCode, formatBitrate, formatLong } from '@/lib/overview'
import { serverPath, useServerKey } from '@/lib/serverPaths'

type Stats = Schemas['Stats']
type Activity = Schemas['Activity']

const KINDS: { kind: string; label: string }[] = [
  { kind: 'movie', label: 'Movies' },
  { kind: 'show', label: 'Shows' },
  { kind: 'episode', label: 'Episodes' },
  { kind: 'artist', label: 'Artists' },
  { kind: 'album', label: 'Albums' },
  { kind: 'track', label: 'Tracks' },
  { kind: 'video', label: 'Videos' },
]

const ATTENTION: Record<string, { label: string; help: string }> = {
  unmatched: { label: 'Not matched', help: 'No posters or info found. Fix the match from the title’s page.' },
  no_poster: { label: 'No poster', help: 'Matched, but the provider has no poster. Add one from the title’s page.' },
  unreadable: { label: 'Can’t be read', help: 'The file may be damaged or not a media file.' },
}

/** A server's homepage, in tabs: its status now, what people watch, what the libraries hold, and the server itself. */
export default function Page() {
  useTitle('Overview · Lithium')
  // The tabs are links in the server's header (ServerLayout), so the arrows move through them like any section.
  const tab = useOverviewTab()
  const [stats, setStats] = useState<Stats | null>(null)
  const [activity, setActivity] = useState<Activity | null>(null)
  const [error, setError] = useState('')
  const live = tab === 'status' || tab === 'activity'

  useEffect(() => {
    unwrap(api().GET('/api/v1/stats')).then(setStats, (e: Error) => setError(e.message))
  }, [])
  useEffect(() => {
    if (!live) return
    let on = true
    const load = () =>
      unwrap(api().GET('/api/v1/stats/activity', { params: { query: { days: 30 } } })).then(
        (a) => on && setActivity(a),
        () => {},
      )
    void load()
    // Now playing moves: refresh while it's on screen.
    const timer = setInterval(load, 10_000)
    return () => {
      on = false
      clearInterval(timer)
    }
  }, [live])

  if (error)
    return (
      <p className="text-danger" role="alert">
        {error}
      </p>
    )
  // The tab names the panels under it, for screen readers (Status has its own heading).
  const heading = tab !== 'status' && <h2 className="sr-only">{OVERVIEW_TABS.find((t) => t.value === tab)?.label}</h2>
  if (tab === 'system')
    return (
      <>
        {heading}
        <ServerAbout />
      </>
    )
  if (tab === 'activity')
    return (
      <>
        {heading}
        <ActivityTab activity={activity} />
      </>
    )
  if (!stats)
    return (
      // Laid out as the panels will be (ServerHealth): CPU, memory, disk and live, then the collection and the server.
      <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading">
        <div className="grid gap-4 @2xl:grid-cols-3 @4xl:grid-cols-4">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-64 rounded-xl" />
          ))}
          <Skeleton className="h-64 rounded-xl @2xl:col-span-3 @4xl:col-span-1" />
        </div>
        <div className="grid gap-4 @2xl:grid-cols-2">
          <Skeleton className="h-52 rounded-xl" />
          <Skeleton className="h-52 rounded-xl" />
        </div>
      </div>
    )
  return tab === 'collection' ? (
    <>
      {heading}
      <CollectionTab stats={stats} />
    </>
  ) : (
    <StatusTab stats={stats} activity={activity} />
  )
}

const titlePath = (key: string, id: number) => `/title/s-${encodeURIComponent(key)}-${id}`

function StatusTab({ stats, activity }: { stats: Stats; activity: Activity | null }) {
  const key = useServerKey()
  const count = (kind: string) => stats.counts.find((c) => c.label === kind)?.count ?? 0
  const tiles = KINDS.filter((k) => count(k.kind) > 0)
  const title = (id: number) => titlePath(key, id)
  return (
    <div className="flex flex-col gap-8">
      <ServerHealth
        disks={stats.disks}
        collection={[
          { label: 'Total size', value: formatBytes(stats.total_size), detail: plural(stats.files, 'file'), lead: true },
          { label: 'To watch it all', value: formatLong(stats.total_seconds), lead: true },
          ...tiles.map((k) => ({ label: k.label, value: count(k.kind).toLocaleString('en-US') })),
        ]}
      />

      {stats.attention.length > 0 && (
        <Panel title="Needs attention">
          <ul className="flex flex-col gap-5">
            {stats.attention.map((a) => (
              <li key={a.kind} className="flex flex-col gap-2">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="font-medium">
                    {ATTENTION[a.kind]?.label ?? a.kind} <span className="text-muted-foreground">· {a.count.toLocaleString('en-US')}</span>
                  </span>
                  <span className="text-sm text-muted-foreground">
                    {ATTENTION[a.kind]?.help}{' '}
                    {a.kind === 'unmatched' && (
                      <Link to={serverPath(key, '/matches')} className="underline">
                        Review in Matches
                      </Link>
                    )}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {a.examples.map((e) => (
                    <Link key={e.item_id} to={title(e.item_id)} className="rounded-full bg-surface-raised px-3 py-1 text-sm hover:text-foreground">
                      {e.title}
                    </Link>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {!!activity?.now_playing.length && (
        <Panel title="Now playing">
          <ul className="grid gap-4 @2xl:grid-cols-2">
            {activity.now_playing.map((p) => (
              <li key={`${p.user_id}-${p.item_id}`} className="flex gap-4 rounded-lg bg-surface-raised p-3">
                {/* A song's album cover is square; posters are 2:3. */}
                {p.poster_url ? (
                  <ServerImg server={key} src={p.poster_url} width={p.kind === 'track' ? 96 : 64} alt="" className={cn('flex-none rounded-md object-cover', p.kind === 'track' ? 'size-24' : 'h-24 w-16')} />
                ) : (
                  <div className={cn('flex-none rounded-md bg-surface', p.kind === 'track' ? 'size-24' : 'h-24 w-16')} />
                )}
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <Link to={title(p.item_id)} className="truncate font-medium hover:underline">
                    {p.show ?? p.title}
                  </Link>
                  <span className="truncate text-sm text-muted-foreground">
                    {p.show ? (
                      `${episodeCode(p.season, p.episode)} · ${p.title}`
                    ) : p.artist || p.album ? (
                      [
                        p.artist && (p.artist_id ? <Link key="artist" to={title(p.artist_id)} className="hover:underline">{p.artist}</Link> : p.artist),
                        p.album && (p.album_id ? <Link key="album" to={title(p.album_id)} className="hover:underline">{p.album}</Link> : p.album),
                      ]
                        .filter(Boolean)
                        .flatMap((part, i) => (i ? [' · ', part] : [part]))
                    ) : (
                      p.kind
                    )}
                  </span>
                  <span className="text-sm">
                    {p.user} · {p.method === 'direct' ? 'Direct play' : p.method === 'remux' ? 'Direct stream' : 'Converting'}
                  </span>
                  <Meter label={`${p.user}’s progress`} value={p.position} max={p.duration} detail={`${formatDuration(p.position)} / ${formatDuration(p.duration)}`} />
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <LinkedServers />

      {stats.recently_added.length > 0 && (
        <Panel title="Recently added">
          <ul className="flex gap-4 overflow-x-auto pb-2">
            {stats.recently_added.map((t) => (
              <li key={t.id} className="w-28 flex-none">
                <Link to={title(t.id)} className="flex flex-col gap-2 rounded-md">
                  {t.poster_url ? <ServerImg server={key} src={t.poster_url} width={112} alt="" className="aspect-[2/3] w-full rounded-md object-cover" /> : <div className="aspect-[2/3] w-full rounded-md bg-surface-raised" />}
                  <span className="truncate text-sm">{t.show ?? t.title}</span>
                  <span className="-mt-2 truncate text-xs text-muted-foreground">{t.show ? t.title : new Date(t.added_at).toLocaleDateString()}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  )
}

function ActivityTab({ activity }: { activity: Activity | null }) {
  const key = useServerKey()
  const title = (id: number) => titlePath(key, id)
  const days = activity?.days ?? []
  return (
    <div className="flex flex-col gap-8">
      <Panel title="Plays over time" note="Last 30 days, counted since this update">
        {activity ? <PlaysChart days={days} /> : <Skeleton className="h-40" />}
      </Panel>

      <div className="grid gap-8 @2xl:grid-cols-2 @4xl:grid-cols-3">
        <Panel title="Most watched" note="Last 30 days">
          {activity?.top_titles.length ? (
            <BarList rows={activity.top_titles.map((t) => ({ label: t.title, count: t.seconds, href: title(t.id) }))} format={formatLong} />
          ) : (
            <p className="text-sm text-muted-foreground">Nothing watched yet.</p>
          )}
        </Panel>
        <Panel title="Most listened" note="Last 30 days">
          {activity?.top_albums.length ? (
            <BarList rows={activity.top_albums.map((a) => ({ label: a.artist ? `${a.title} · ${a.artist}` : a.title, count: a.seconds, href: title(a.id) }))} format={formatLong} />
          ) : (
            <p className="text-sm text-muted-foreground">Nothing listened to yet.</p>
          )}
        </Panel>
        <Panel title="Top viewers" note="Last 30 days">
          {activity?.top_users.length ? (
            <BarList rows={activity.top_users.map((u) => ({ label: u.name, count: u.seconds, href: serverPath(key, `/people/${u.id}`) }))} format={formatLong} />
          ) : (
            <p className="text-sm text-muted-foreground">Nobody has watched anything yet.</p>
          )}
        </Panel>
        <Panel title="Top devices" note="Last 30 days">
          {activity?.top_devices?.length ? (
            <BarList rows={activity.top_devices.map((d) => ({ label: d.name, count: d.seconds }))} format={formatLong} />
          ) : (
            <p className="text-sm text-muted-foreground">No device has played anything yet.</p>
          )}
        </Panel>
      </div>
    </div>
  )
}

function CollectionTab({ stats }: { stats: Stats }) {
  const key = useServerKey()
  const analysedNote = stats.analysed < stats.files ? `${stats.analysed.toLocaleString('en-US')} of ${stats.files.toLocaleString('en-US')} files analysed so far` : undefined
  const videoTotal = stats.resolutions.reduce((n, r) => n + r.count, 0)
  return (
    <div className="flex flex-col gap-8">
      <div className="grid gap-8 @4xl:grid-cols-2">
        <Panel title="Libraries">
          <ul className="flex flex-col gap-4">
            {stats.libraries.map((l) => (
              <li key={l.id}>
                <Meter label={l.name} value={l.size} max={stats.total_size} detail={`${plural(l.items, 'title')} · ${formatBytes(l.size)} · ${formatLong(l.seconds)}`} />
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title="Disks">
          {stats.disks.length === 0 ? (
            <p className="text-sm text-muted-foreground">The library folders can’t be reached right now.</p>
          ) : (
            <ul className="flex flex-col gap-4">
              {stats.disks.map((d) => (
                <li key={d.folders.join('|')}>
                  <Meter label={d.folders.join(', ')} value={d.total - d.available} max={d.total} detail={`${formatBytes(d.available)} free of ${formatBytes(d.total)}`} />
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <div className="grid gap-8 @2xl:grid-cols-2">
        <Panel title="Resolution" note={analysedNote}>
          <BarList rows={stats.resolutions} total={videoTotal} />
        </Panel>
        <Panel title="Video" note={stats.hdr.filter((h) => h.label !== 'SDR').length ? `${stats.hdr.filter((h) => h.label !== 'SDR').reduce((n, h) => n + h.count, 0)} HDR` : undefined}>
          <BarList rows={[...stats.video_codecs, ...stats.hdr.filter((h) => h.label !== 'SDR')]} total={videoTotal} />
        </Panel>
        <Panel title="Audio">
          <BarList rows={stats.audio_formats} total={videoTotal} />
          {stats.channels.length > 0 && (
            <>
              <h4 className="border-t border-border pt-4 text-sm text-muted-foreground">Channels</h4>
              <BarList rows={stats.channels} total={videoTotal} />
            </>
          )}
        </Panel>
        <Panel title="Files" note={stats.bitrate_average ? `Average ${formatBitrate(stats.bitrate_average)}${stats.bitrate_max ? ` · highest ${formatBitrate(stats.bitrate_max)}` : ''}` : undefined}>
          <BarList rows={stats.containers} total={videoTotal} />
        </Panel>
      </div>

      <div className="grid gap-8 @2xl:grid-cols-2">
        <Panel title="Genres">
          <BarList rows={stats.genres} />
        </Panel>
        <Panel title="Decades">
          <BarList rows={stats.decades.map((d) => ({ ...d, label: `${d.label}s` }))} ordered />
        </Panel>
        <Panel title="Actors">
          <BarList rows={stats.actors.map((p) => ({ label: p.name, count: p.count, href: `/people/${encodeURIComponent(key)}/${p.id}` }))} />
        </Panel>
        <Panel title="Directors">
          <BarList rows={stats.directors.map((p) => ({ label: p.name, count: p.count, href: `/people/${encodeURIComponent(key)}/${p.id}` }))} />
        </Panel>
      </div>

      <p className="text-sm text-muted-foreground">
        Manage the libraries in <Link to={serverPath(key, '/libraries')} className="underline">Libraries</Link>.
      </p>
    </div>
  )
}
