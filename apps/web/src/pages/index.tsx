import type { Schemas } from '@lithium/api-client'
import { plural, unwrap } from '@lithium/core'
import { SlidersHorizontal } from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'
import CustomizeHome from '@/components/CustomizeHome'
import FocusBackdrop from '@/components/FocusBackdrop'
import PosterTile from '@/components/PosterTile'
import SetupBanner from '@/components/SetupBanner'
import ViewerBadges from '@/components/ViewerBadges'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useFocusArtwork } from '@/hooks/useFocusArtwork'
import { useTitle } from '@/lib/head'
import { mergeNext, mergeRecent, mergeRediscover, mergeTop, type ServerHome } from '@/lib/home'
import { homeSections } from '@/lib/homeSections'
import { libraryRef, useLibraries } from '@/lib/libraries'
import { Link } from '@/lib/nav'
import { episodeCode } from '@/lib/overview'
import { api, useServers } from '@/lib/servers'
import { continueRows } from '@/lib/sources'
import { childRef, type Source, titleRef } from '@/lib/titles'

type Item = Schemas['Item']
const SECTIONS = ['top', 'recent', 'next', 'rediscover'] as const
const grid = 'grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-x-6 gap-y-8'

/** A titled Home row of posters; hidden by the caller when empty. */
function Row({ id, title, action, children }: { id: string; title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={id}>
      <div className="mb-6 flex items-baseline justify-between gap-4">
        <h2 id={id} className="text-2xl font-semibold tracking-tight">
          {title}
        </h2>
        {action}
      </div>
      {children}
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
  const [customizing, setCustomizing] = useState(false)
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
        unwrap(api(server.key).GET('/api/v1/home', { params: { query: { sections: enabled } } })).then(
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
        unwrap(api(library.server).GET('/api/v1/libraries/{id}/items', { params: { path: { id: library.id }, query: { limit: 18, sort: 'added' } } })).then(
          (page) => page.items,
          () => [],
        ),
      ),
    ).then((pages) => setShelves((current) => ({ ...current, ...Object.fromEntries(missing.map((library, i) => [libraryRef(library), pages[i]!])) })))
    // Only when the list of libraries changes, like the Vue watcher.
  }, [libraries])

  const next = sections.next ? mergeNext(homes) : []
  const top = sections.top ? mergeTop(homes) : []
  const recent = sections.recent ? mergeRecent(homes) : []
  const rediscover = sections.rediscover ? mergeRediscover(homes) : []
  const shown = libraries.filter((library) => !sections.hiddenLibraries.includes(libraryRef(library)))

  return (
    <div className="flex flex-col gap-14">
      <FocusBackdrop item={featured} server={featuredServer} />
      {owned && <SetupBanner server={owned.key} />}

      {continueItems.length > 0 && (
        <Row id="continue" title="Continue watching">
          <div className={grid}>
            {continueItems.slice(0, 12).map(({ server, item }) => (
              <PosterTile key={titleRef(item, server)} item={item} server={server} onFeature={feature} />
            ))}
          </div>
        </Row>
      )}

      {next.length > 0 && (
        <Row id="next" title="New episodes for you">
          <div className={grid}>
            {next.map(({ server, item, episode, season }) => (
              <PosterTile
                key={titleRef(item, server)}
                item={item}
                server={server}
                reference={childRef(titleRef(item, server), season, episode.index_number ?? undefined)}
                subtitle={`${episodeCode(season, episode.index_number)} · ${episode.title}`}
                onFeature={feature}
              />
            ))}
          </div>
        </Row>
      )}

      {top.length > 0 && (
        <Row id="top" title="Top watched">
          <div className={grid}>
            {top.map(({ server, item, badges, viewers }) => (
              <PosterTile key={titleRef(item, server)} item={item} server={server} badges={<ViewerBadges badges={badges} viewers={viewers} />} onFeature={feature} />
            ))}
          </div>
        </Row>
      )}

      {recent.length > 0 && (
        <Row id="recent" title="Recently added">
          <div className={grid}>
            {recent.map(({ server, item, new_episodes }) => (
              <PosterTile
                key={titleRef(item, server)}
                item={item}
                server={server}
                subtitle={new_episodes ? plural(new_episodes, 'new episode') : undefined}
                onFeature={feature}
              />
            ))}
          </div>
        </Row>
      )}

      {rediscover.length > 0 && (
        <Row id="rediscover" title="Rediscover">
          <div className={grid}>
            {rediscover.map(({ server, item }) => (
              <PosterTile key={titleRef(item, server)} item={item} server={server} onFeature={feature} />
            ))}
          </div>
        </Row>
      )}

      {shown.map((library) => {
        const ref = libraryRef(library)
        const shelf = shelves[ref]
        const name = signedIn.length > 1 ? `${library.name} · ${signedIn.find((s) => s.key === library.server)?.name ?? ''}` : library.name
        return (
          <Row
            key={ref}
            id={`shelf-${ref}`}
            title={name}
            action={
              <Link to={`/libraries/${encodeURIComponent(library.server)}/${library.id}`} className="text-sm text-muted-foreground hover:text-foreground">
                See all {library.stats.item_count.toLocaleString('en-US')}
              </Link>
            }
          >
            {shelf?.length ? (
              <div className={grid}>
                {shelf.map((item) => (
                  <PosterTile key={item.id} item={item} server={library.server} onFeature={feature} />
                ))}
              </div>
            ) : shelf ? (
              <p className="text-muted-foreground">Nothing here yet. Lithium adds items as it finds them.</p>
            ) : (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-6">
                {[1, 2, 3, 4, 5, 6].map((n) => (
                  <Skeleton key={n} className="aspect-[2/3] rounded-lg" />
                ))}
              </div>
            )}
          </Row>
        )
      })}

      {loaded && !libraries.length && (
        <div className="rounded-xl bg-surface p-10">
          <h2 className="text-xl font-semibold">Nothing to watch yet</h2>
          <p className="mt-2 max-w-prose text-muted-foreground">Libraries you can see appear here. Ask the owner of this server to share one with you.</p>
        </div>
      )}

      <div>
        <Button variant="secondary" onClick={() => setCustomizing(true)}>
          <SlidersHorizontal /> Customize home
        </Button>
      </div>
      <CustomizeHome open={customizing} onOpenChange={setCustomizing} libraries={libraries} several={signedIn.length > 1} />
    </div>
  )
}
