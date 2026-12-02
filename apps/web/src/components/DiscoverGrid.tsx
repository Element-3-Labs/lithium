import DiscoverTile from '@/components/DiscoverTile'
import { Skeleton } from '@/components/ui/skeleton'
import type { Found } from '@/lib/discover/cache'
import type { useTileStatus } from '@/lib/discover/servers'
import { useServers } from '@/lib/servers'
import { cn } from '@/lib/utils'

/** The youngest age limit among the person's profiles, which Discover keeps to. */
export function useMaxAge() {
  const ages = useServers()
    .map((s) => s.user?.max_age)
    .filter((a): a is number => a != null)
  return ages.length ? Math.min(...ages) : null
}

/** A grid of tiles, for search results and row pages. */
export function TileGrid({ titles, status, onFeature }: { titles: Found[]; status: ReturnType<typeof useTileStatus>['status']; onFeature?: (title: Found | null) => void }) {
  return (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-x-6 gap-y-8">
      {titles.map((t) => (
        <li key={t.ref}>
          <DiscoverTile title={t} {...status(t)} onFeature={onFeature} />
        </li>
      ))}
    </ul>
  )
}

/** Placeholder tiles while titles load. */
export function Tiles({ row = false }: { row?: boolean }) {
  return (
    <div className={row ? 'flex gap-6 overflow-hidden' : 'grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-x-6 gap-y-8'}>
      {[1, 2, 3, 4, 5, 6].map((m) => (
        <Skeleton key={m} className={cn('aspect-[2/3] rounded-lg', row && 'w-40 flex-none')} />
      ))}
    </div>
  )
}
