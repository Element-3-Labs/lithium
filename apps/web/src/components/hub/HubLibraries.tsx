import { libraryCount } from '@lithium/core'
import { ChevronRight, Unplug } from 'lucide-react'
import type { Schemas } from '@lithium/api-client'
import { type Library, useLibraries } from '@/lib/libraries'
import { downText } from '@/components/ServerDown'
import { Skeleton } from '@/components/ui/skeleton'
import { libraryIcon } from '@/lib/libraryIcons'
import { Link } from '@/lib/nav'
import { useDownTest } from '@/lib/reachability'
import { useServers } from '@/lib/servers'
import { arrange, libraryEntry, useSidebar } from '@/lib/sidebar'

/** A phone list row: big enough for a thumb, with a chevron when it opens a page. */
export const hubRow = 'flex min-h-14 items-center gap-4 rounded-lg px-3 py-2 text-base transition-colors hover:bg-foreground/10'

/** The person's libraries of `kinds`, in their sidebar order (the ones they hid left out). */
export function useHubLibraries(kinds: Schemas['LibraryKind'][]): Library[] {
  const { libraries } = useLibraries()
  const [prefs] = useSidebar()
  const entries = libraries.filter((l) => kinds.includes(l.kind)).map((l) => ({ id: libraryEntry(l.server, l.id), library: l }))
  return arrange(entries, prefs).shown.map((e) => e.library)
}

/** The libraries of a hub, as rows; the first is where keys land. */
export default function HubLibraries({ libraries }: { libraries: Library[] }) {
  const servers = useServers()
  const several = servers.length > 1
  const isDown = useDownTest()
  const { loaded } = useLibraries()
  if (!libraries.length)
    return loaded ? null : (
      // Loading: rows as the libraries will show.
      <ul className="flex flex-col gap-1" aria-busy="true" aria-label="Loading">
        {[0, 1].map((n) => (
          <li key={n} className="flex min-h-14 items-center gap-4 px-3 py-2">
            <Skeleton className="size-10 flex-none" />
            <span className="flex flex-1 flex-col gap-2">
              <Skeleton className="h-4 w-1/3" />
              <Skeleton className="h-3.5 w-1/4" />
            </span>
          </li>
        ))}
      </ul>
    )
  return (
    <ul className="flex flex-col gap-1" aria-label="Libraries">
      {libraries.map((library, i) => {
        const Icon = libraryIcon(library)
        const down = isDown(library.server)
        const serverName = servers.find((s) => s.key === library.server)?.name ?? ''
        return (
          <li key={`${library.server}:${library.id}`}>
            <Link to={`/libraries/${library.server}/${library.id}`} className={hubRow} data-arrival={i === 0 || undefined}>
              <span className="grid size-10 flex-none place-items-center rounded-md bg-surface-raised text-muted-foreground">
                <Icon className="size-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{library.name}</span>
                <span className="flex items-center gap-1.5 truncate text-sm text-muted-foreground tabular-nums">
                  {down && <Unplug className="size-3.5 flex-none" aria-hidden />}
                  {down ? downText(serverName, library.server) : libraryCount(library)}
                  {several && !down && ` · ${serverName}`}
                </span>
              </span>
              <ChevronRight className="size-5 flex-none text-muted-foreground" aria-hidden />
            </Link>
          </li>
        )
      })}
    </ul>
  )
}
