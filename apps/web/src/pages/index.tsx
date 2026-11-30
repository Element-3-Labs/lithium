import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { useEffect, useState } from 'react'
import FocusBackdrop from '@/components/FocusBackdrop'
import PosterTile from '@/components/PosterTile'
import SetupBanner from '@/components/SetupBanner'
import { Skeleton } from '@/components/ui/skeleton'
import { useFocusArtwork } from '@/hooks/useFocusArtwork'
import { useTitle } from '@/lib/head'
import { libraryRef, useLibraries } from '@/lib/libraries'
import { Link } from '@/lib/nav'
import { api, useServers } from '@/lib/servers'
import { continueRows } from '@/lib/sources'
import { type Source, titleRef } from '@/lib/titles'

type Item = Schemas['Item']

export default function Page() {
  useTitle('Home · Lithium')
  const { libraries, loaded } = useLibraries()
  const signedIn = useServers()
  const { featured, featuredServer, feature } = useFocusArtwork()
  const [continueItems, setContinueItems] = useState<Source[]>([])
  const [shelves, setShelves] = useState<Record<string, Item[]>>({})
  const keys = signedIn.map((s) => s.key).join(' ')
  const owned = signedIn.find((s) => s.user?.role === 'owner')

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
    const missing = libraries.filter((library) => !shelves[libraryRef(library)])
    if (!missing.length) return
    void Promise.all(
      missing.map((library) =>
        unwrap(api(library.server).GET('/api/v1/libraries/{id}/items', { params: { path: { id: library.id }, query: { limit: 18 } } })).then(
          (page) => page.items,
          () => [],
        ),
      ),
    ).then((pages) => setShelves((current) => ({ ...current, ...Object.fromEntries(missing.map((library, i) => [libraryRef(library), pages[i]!])) })))
    // Only when the list of libraries changes, like the Vue watcher.
  }, [libraries])

  return (
    <div className="flex flex-col gap-14">
      <FocusBackdrop item={featured} server={featuredServer} />
      {owned && <SetupBanner server={owned.key} />}

      {continueItems.length > 0 && (
        <section aria-labelledby="continue">
          <h2 id="continue" className="mb-6 text-2xl font-semibold tracking-tight">
            Continue watching
          </h2>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-x-6 gap-y-8">
            {continueItems.slice(0, 12).map(({ server, item }) => (
              <PosterTile key={titleRef(item, server)} item={item} server={server} onFeature={feature} />
            ))}
          </div>
        </section>
      )}

      {libraries.map((library) => {
        const ref = libraryRef(library)
        const shelf = shelves[ref]
        const name = signedIn.length > 1 ? `${library.name} · ${signedIn.find((s) => s.key === library.server)?.name ?? ''}` : library.name
        return (
          <section key={ref} aria-labelledby={`shelf-${ref}`}>
            <div className="mb-6 flex items-baseline justify-between gap-4">
              <h2 id={`shelf-${ref}`} className="text-2xl font-semibold tracking-tight">
                {name}
              </h2>
              <Link to={`/libraries/${encodeURIComponent(library.server)}/${library.id}`} className="text-sm text-muted-foreground hover:text-foreground">
                See all {library.stats.item_count.toLocaleString('en-US')}
              </Link>
            </div>
            {shelf?.length ? (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-x-6 gap-y-8">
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
          </section>
        )
      })}

      {loaded && !libraries.length && (
        <div className="rounded-xl bg-surface p-10">
          <h2 className="text-xl font-semibold">Nothing to watch yet</h2>
          <p className="mt-2 max-w-prose text-muted-foreground">Libraries you can see appear here. Ask the owner of this server to share one with you.</p>
        </div>
      )}
    </div>
  )
}
