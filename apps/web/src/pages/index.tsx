import type { Schemas } from '@lithium/api-client'
import { plural, unwrap } from '@lithium/core'
import { SlidersHorizontal } from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'
import FocusBackdrop from '@/components/FocusBackdrop'
import HomeSettings from '@/components/HomeSettings'
import PosterTile from '@/components/PosterTile'
import SetupBanner from '@/components/SetupBanner'
import ViewerBadges from '@/components/ViewerBadges'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useFocusArtwork } from '@/hooks/useFocusArtwork'
import { useTitle } from '@/lib/head'
import { mergeAvailable, mergeNext, mergeRecent, mergeRediscover, mergeTop, type ServerHome } from '@/lib/home'
import { homeSections, PER_ROW } from '@/lib/homeSections'
import { libraryRef, useLibraries } from '@/lib/libraries'
import { Link } from '@/lib/nav'
import { episodeCode } from '@/lib/overview'
import { api, useServers } from '@/lib/servers'
import { continueRows } from '@/lib/sources'
import { childRef, type Source, titleRef } from '@/lib/titles'

type Item = Schemas['Item']
const SECTIONS = ['available', 'top', 'recent', 'next', 'rediscover'] as const
type Section = (typeof SECTIONS)[number]
type Expandable = Section | 'continue'
/** Titles per row asked of each server: the largest "Titles per row" choice, so changing it needs no reload. */
const ROW = Math.max(...PER_ROW)
/** Titles a Home section shows once expanded with "Show all". */
const FULL = 100
const grid = 'grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-x-6 gap-y-8'
const link = 'text-sm text-muted-foreground hover:text-foreground'

/**
 * A titled Home section: one scrolling line of posters, or a grid once expanded. `more` is the
 * "Show all" link or toggle. Hidden by the caller when empty.
 */
function Row({ id, title, tiles, expanded = false, more }: { id: string; title: string; tiles: ReactNode[]; expanded?: boolean; more?: ReactNode }) {
  return (
    <section aria-labelledby={id}>
      <div className="mb-4 flex items-baseline justify-between gap-4">
        <h2 id={id} className="text-2xl font-semibold tracking-tight">
          {title}
        </h2>
        {more}
      </div>
      {expanded ? (
        <div className={grid}>{tiles}</div>
      ) : (
        // Side to side; room above and below for the focus ring and hover zoom.
        <div className="bleed flex gap-6 overflow-x-auto pt-3 pb-4">
          {tiles.map((tile, i) => (
            <div key={i} className="w-40 flex-none">
              {tile}
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

export default function Page() {
  useTitle('Home · Lithium')
  const { libraries, loaded } = useLibraries()
  const signedIn = useServers()
  const sections = homeSections.use()
  const { featured, featuredServer, feature } = useFocusArtwork()
  const [continueItems, setContinueItems] = useState<Source[]>([])
  const [homes, setHomes] = useState<ServerHome[]>([])
  const [shelves, setShelves] = useState<Record<string, Item[]>>({})
  const [settingsOpen, setSettingsOpen] = useState(false)
  /** "Now available" titles dismissed or opened here (`server:request`). */
  const [seen, setSeen] = useState<Set<string>>(new Set())
  /** Rows expanded with "Show all", and the longer lists (per server) of Home sections once loaded. */
  const [expanded, setExpanded] = useState<Set<Expandable>>(new Set())
  const [full, setFull] = useState<Partial<Record<Section, ServerHome[]>>>({})
  const keys = signedIn.map((s) => s.key).join(' ')
  const owned = signedIn.find((s) => s.user?.role === 'owner')
  const enabled = SECTIONS.filter((s) => sections[s]).join(',')

  useEffect(() => {
    // Every server in parallel; one that fails is left out.
    void Promise.all(
      signedIn.map((server) =>
        unwrap(api(server.key).GET('/api/v1/me/continue')).then(
          (items) => items.map((item) => ({ server: server.key, item })),
          () => [],
        ),
      ),
    ).then((lists) => setContinueItems(continueRows(lists.flat())))
  }, [keys])

  useEffect(() => {
    if (!enabled) return setHomes([])
    let live = true
    void Promise.all(
      signedIn.map((server) =>
        unwrap(api(server.key).GET('/api/v1/home', { params: { query: { sections: enabled, limit: ROW } } })).then(
          (home) => [{ server: server.key, home }],
          () => [],
        ),
      ),
    ).then((lists) => live && setHomes(lists.flat()))
    return () => {
      live = false
    }
  }, [keys, enabled])

  useEffect(() => {
    const missing = libraries.filter((library) => !shelves[libraryRef(library)])
    if (!missing.length) return
    void Promise.all(
      missing.map((library) =>
        unwrap(api(library.server).GET('/api/v1/libraries/{id}/items', { params: { path: { id: library.id }, query: { limit: ROW, sort: 'added' } } })).then(
          (page) => page.items,
          () => [],
        ),
      ),
    ).then((pages) => setShelves((current) => ({ ...current, ...Object.fromEntries(missing.map((library, i) => [libraryRef(library), pages[i]!])) })))
    // Only when the list of libraries changes, like the Vue watcher.
  }, [libraries])

  /** Toggles "Show all"; a Home section loads its longer list the first time. */
  function toggle(row: Expandable) {
    const opening = !expanded.has(row)
    setExpanded((current) => {
      const next = new Set(current)
      if (opening) next.add(row)
      else next.delete(row)
      return next
    })
    if (!opening || row === 'continue' || full[row]) return
    void Promise.all(
      signedIn.map((server) =>
        unwrap(api(server.key).GET('/api/v1/home', { params: { query: { sections: row, limit: FULL } } })).then(
          (home) => [{ server: server.key, home }],
          () => [],
        ),
      ),
    ).then((lists) => setFull((current) => ({ ...current, [row]: lists.flat() })))
  }
  /** A section's lists and length: the longer ones once "Show all" loaded them. */
  const source = (row: Section): [ServerHome[], number] => (expanded.has(row) && full[row] ? [full[row], FULL] : [homes, sections.perRow])
  /** "Show all" / "Show less", when the row may hold more than it shows. */
  const more = (row: Expandable, count: number) =>
    expanded.has(row) || count >= sections.perRow ? (
      <button type="button" className={link} aria-expanded={expanded.has(row)} onClick={() => toggle(row)}>
        {expanded.has(row) ? 'Show less' : 'Show all'}
      </button>
    ) : undefined

  const next = sections.next ? mergeNext(...source('next')) : []
  const top = sections.top ? mergeTop(...source('top')) : []
  const recent = sections.recent ? mergeRecent(...source('recent')) : []
  const rediscover = sections.rediscover ? mergeRediscover(...source('rediscover')) : []
  const available = sections.available ? mergeAvailable(...source('available')).filter((a) => !seen.has(`${a.server}:${a.request_id}`)) : []
  /** Hides arrived titles from "Now available" for good (on their server). */
  function markSeen(rows: { server: string; request_id: number }[]) {
    setSeen((current) => new Set([...current, ...rows.map((r) => `${r.server}:${r.request_id}`)]))
    for (const r of rows) void api(r.server).POST('/api/v1/requests/{id}/seen', { params: { path: { id: r.request_id } } })
  }
  const continued = expanded.has('continue') ? continueItems : continueItems.slice(0, sections.perRow)
  const shown = libraries.filter((library) => !sections.hiddenLibraries.includes(libraryRef(library)))

  return (
    <div className="flex flex-col gap-12">
      <FocusBackdrop item={featured} server={featuredServer} />
      <div className="-mb-6 flex justify-end">
        <Button variant="secondary" onClick={() => setSettingsOpen(true)}>
          <SlidersHorizontal /> Home settings
        </Button>
      </div>
      {owned && <SetupBanner server={owned.key} />}

      {available.length > 0 && (
        <Row
          id="available"
          title="Now available"
          expanded={expanded.has('available')}
          more={
            <span className="flex items-baseline gap-5">
              {more('available', available.length)}
              <button type="button" className={link} onClick={() => markSeen(available)}>
                Dismiss
              </button>
            </span>
          }
          tiles={available.map((row) => (
            // Opening a title counts as having seen it arrive.
            <div key={`${row.server}:${row.request_id}`} onClickCapture={() => markSeen([row])}>
              <PosterTile item={row.item} server={row.server} subtitle="You asked for it" onFeature={feature} />
            </div>
          ))}
        />
      )}

      {continued.length > 0 && (
        <Row
          id="continue"
          title="Continue watching"
          expanded={expanded.has('continue')}
          more={continueItems.length > sections.perRow ? more('continue', continueItems.length) : undefined}
          tiles={continued.map(({ server, item }) => (
            <PosterTile key={titleRef(item, server)} item={item} server={server} onFeature={feature} />
          ))}
        />
      )}

      {next.length > 0 && (
        <Row
          id="next"
          title="New episodes for you"
          expanded={expanded.has('next')}
          more={more('next', next.length)}
          tiles={next.map(({ server, item, episode, season }) => (
            <PosterTile
              key={titleRef(item, server)}
              item={item}
              server={server}
              reference={childRef(titleRef(item, server), season, episode.index_number ?? undefined)}
              subtitle={`${episodeCode(season, episode.index_number)} · ${episode.title}`}
              onFeature={feature}
            />
          ))}
        />
      )}

      {top.length > 0 && (
        <Row
          id="top"
          title="Top watched"
          expanded={expanded.has('top')}
          more={more('top', top.length)}
          tiles={top.map(({ server, item, badges, viewers }) => (
            <PosterTile
              key={titleRef(item, server)}
              item={item}
              server={server}
              showProgress={false}
              badges={<ViewerBadges badges={badges} viewers={viewers} />}
              onFeature={feature}
            />
          ))}
        />
      )}

      {recent.length > 0 && (
        <Row
          id="recent"
          title="Recently added"
          expanded={expanded.has('recent')}
          more={more('recent', recent.length)}
          tiles={recent.map(({ server, item, new_episodes }) => (
            <PosterTile key={titleRef(item, server)} item={item} server={server} subtitle={new_episodes ? plural(new_episodes, 'new episode') : undefined} onFeature={feature} />
          ))}
        />
      )}

      {rediscover.length > 0 && (
        <Row
          id="rediscover"
          title="Rediscover"
          expanded={expanded.has('rediscover')}
          more={more('rediscover', rediscover.length)}
          tiles={rediscover.map(({ server, item }) => (
            <PosterTile key={titleRef(item, server)} item={item} server={server} onFeature={feature} />
          ))}
        />
      )}

      {shown.map((library) => {
        const ref = libraryRef(library)
        const shelf = shelves[ref]
        const name = signedIn.length > 1 ? `${library.name} · ${signedIn.find((s) => s.key === library.server)?.name ?? ''}` : library.name
        const all = (
          <Link to={`/libraries/${encodeURIComponent(library.server)}/${library.id}`} className={link}>
            Show all {library.stats.item_count.toLocaleString('en-US')}
          </Link>
        )
        if (shelf && !shelf.length)
          return (
            <section key={ref} aria-labelledby={`shelf-${ref}`}>
              <h2 id={`shelf-${ref}`} className="mb-4 text-2xl font-semibold tracking-tight">
                {name}
              </h2>
              <p className="text-muted-foreground">Nothing here yet. Lithium adds items as it finds them.</p>
            </section>
          )
        return (
          <Row
            key={ref}
            id={`shelf-${ref}`}
            title={name}
            more={all}
            tiles={
              shelf
                ? shelf.slice(0, sections.perRow).map((item) => <PosterTile key={item.id} item={item} server={library.server} onFeature={feature} />)
                : [1, 2, 3, 4, 5, 6].map((n) => <Skeleton key={n} className="aspect-[2/3] rounded-lg" />)
            }
          />
        )
      })}

      {loaded && !libraries.length && (
        <div className="rounded-xl bg-surface p-10">
          <h2 className="text-xl font-semibold">Nothing to watch yet</h2>
          <p className="mt-2 max-w-prose text-muted-foreground">Libraries you can see appear here. Ask the owner of this server to share one with you.</p>
        </div>
      )}

      <HomeSettings open={settingsOpen} onOpenChange={setSettingsOpen} libraries={libraries} several={signedIn.length > 1} />
    </div>
  )
}
