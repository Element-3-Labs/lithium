import { formatBytes, plural } from '@lithium/core'
import { Ellipsis } from 'lucide-react'
import { libraryIcon } from '@/lib/libraryIcons'
import LibraryStatus from '@/components/LibraryStatus'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { ServerImg } from '@/lib/image'
import type { Library } from '@/lib/libraries'
import { Link } from '@/lib/nav'
import { useAdvanced } from '@/lib/session'
import { cn } from '@/lib/utils'


export default function LibraryCard({
  library,
  onEdit,
  onAccess,
  onRescan,
  onOrganize,
  onRefresh,
  onDelete,
}: {
  library: Library
  onEdit?: () => void
  onAccess?: () => void
  onRescan?: () => void
  onOrganize?: () => void
  onRefresh?: (mode: 'missing' | 'replace') => void
  onDelete?: () => void
}) {
  const [advanced] = useAdvanced()
  const Icon = libraryIcon(library)
  const square = library.kind === 'music' || library.kind === 'radio'
  const firstPoster = library.stats.samples.find((s) => s.poster_url)?.poster_url ?? null
  const n = library.stats.item_count
  const count = { movies: plural(n, 'movie'), shows: plural(n, 'show'), music: plural(n, 'artist'), other: plural(n, 'video'), radio: plural(n, 'station') }[library.kind]

  return (
    <article className={cn('flex flex-col overflow-hidden rounded-xl bg-surface', library.last_scan_error && 'opacity-80')}>
      <Link to={`/libraries/${library.server}/${library.id}`} className="block" aria-label={`Browse ${library.name}`}>
        <div className={cn('relative h-44 overflow-hidden bg-surface-raised', library.last_scan_error && 'grayscale')}>
          {firstPoster && <ServerImg server={library.server} src={firstPoster} width={48} alt="" aria-hidden="true" className="absolute inset-0 size-full scale-110 object-cover opacity-35 blur-2xl" />}
          {library.stats.samples.length ? (
            <div className={cn('relative flex h-full gap-2 p-3', library.stats.samples.length < 4 && 'justify-center')}>
              {library.stats.samples.map((sample) =>
                sample.poster_url ? (
                  <ServerImg
                    server={library.server}
                    key={sample.id}
                    src={sample.poster_url} width={104}
                    alt=""
                    className={cn('h-full flex-none rounded-md object-cover shadow-[0_8px_20px_-8px_rgb(0_0_0/0.6)]', square ? 'aspect-square' : 'aspect-[2/3]')}
                    loading="lazy"
                  />
                ) : (
                  <div
                    key={sample.id}
                    className={cn(
                      'flex h-full flex-none flex-col items-center justify-center gap-2 rounded-md bg-background/70 p-2 text-center text-xs text-muted-foreground shadow-[0_8px_20px_-8px_rgb(0_0_0/0.6)]',
                      square ? 'aspect-square' : 'aspect-[2/3]',
                    )}
                  >
                    <Icon className="size-5 opacity-60" />
                    <span className="line-clamp-3">{sample.title}</span>
                  </div>
                ),
              )}
            </div>
          ) : (
            <div className="flex h-full items-center justify-center gap-3 text-sm text-muted-foreground">
              <Icon className="size-5 opacity-60" /> Nothing found yet
            </div>
          )}
          <div className="pointer-events-none absolute inset-y-0 right-0 w-16 bg-gradient-to-l from-surface-raised to-transparent" />
        </div>
      </Link>
      <div className="flex flex-1 flex-col gap-4 p-6">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="flex items-center gap-2 text-lg font-semibold">
              <Icon className="size-5 text-muted-foreground" />
              <Link to={`/libraries/${library.server}/${library.id}`} className="truncate hover:underline">
                {library.name}
              </Link>
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {count}
              {library.kind === 'radio' ? '' : ` · ${library.source === 'indexers' ? 'Streaming' : formatBytes(library.stats.total_size)}`}
            </p>
            {advanced && <p className="mt-1 truncate text-xs text-muted-foreground">{library.folders.join(' · ')}</p>}
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label={`Options for ${library.name}`}>
                <Ellipsis />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuItem onSelect={onEdit}>{library.source === 'indexers' ? 'Edit' : 'Edit name and folders'}</DropdownMenuItem>
              <DropdownMenuItem onSelect={onAccess}>Who can see it</DropdownMenuItem>
              {library.source !== 'indexers' && <DropdownMenuItem onSelect={onRescan}>Look for new files</DropdownMenuItem>}
              {(library.kind === 'movies' || library.kind === 'shows') && library.source !== 'indexers' && <DropdownMenuItem onSelect={onOrganize}>Organize files…</DropdownMenuItem>}
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Refresh info</DropdownMenuLabel>
              <DropdownMenuItem onSelect={() => onRefresh?.('missing')}>Fill in missing info</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onRefresh?.('replace')}>Replace all info</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem className="text-danger focus:text-danger" onSelect={onDelete}>
                Remove library
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <LibraryStatus library={library} />
      </div>
    </article>
  )
}
