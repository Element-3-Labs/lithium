import type { Schemas } from '@lithium/api-client'
import { providerImage } from '@lithium/core'
import type { Found } from '@/lib/discover/cache'
import { Disc3, Film, MicVocal, Tv } from 'lucide-react'
import { Link } from '@/lib/nav'
import { cn } from '@/lib/utils'

const FALLBACK = { movie: Film, show: Tv, album: Disc3, artist: MicVocal } as Record<string, typeof Film>

/** A title from a provider, linking to its page: the library's copy when here, else its details to request it. */
export default function DiscoverTile({ title, here, request }: { title: Found; here: boolean; request?: Schemas['RequestState'] }) {
  const square = title.kind === 'album' || title.kind === 'artist'
  const Fallback = FALLBACK[title.kind] ?? Film
  const badge = here ? 'In your library' : request && request !== 'refused' ? 'Requested' : null
  return (
    <Link to={`/title/${title.ref}`} className="group flex flex-col gap-3 rounded-lg outline-none">
      <div
        className={cn(
          'relative overflow-hidden bg-surface-raised shadow-[0_8px_24px_-12px_rgb(0_0_0/0.6)] transition-transform duration-200 group-hover:scale-[1.03] group-focus-visible:scale-[1.05] group-focus-visible:outline-3 group-focus-visible:outline-offset-3 group-focus-visible:outline-[var(--ring)] group-focus-visible:outline-solid',
          square ? 'aspect-square' : 'aspect-[2/3]',
          title.kind === 'artist' ? 'rounded-full' : 'rounded-lg',
        )}
      >
        <span className="absolute inset-0 grid place-items-center text-muted-foreground">
          <Fallback className="size-8 opacity-60" />
        </span>
        {title.poster && (
          <img
            src={providerImage(title.poster, 342)}
            alt=""
            referrerPolicy="no-referrer"
            loading="lazy"
            onError={(e) => (e.currentTarget.style.display = 'none')}
            className="relative size-full object-cover"
          />
        )}
        {badge && (
          <span className={cn('absolute bottom-2 left-2 rounded-full bg-black/75 px-2 py-0.5 text-xs font-medium backdrop-blur-sm', here ? 'text-success' : 'text-info')}>
            {badge}
          </span>
        )}
      </div>
      <div className={cn('min-w-0 px-0.5', title.kind === 'artist' && 'text-center')}>
        <p className="truncate font-medium">{title.title}</p>
        {title.subtitle && <p className="truncate text-sm text-muted-foreground">{title.subtitle}</p>}
      </div>
    </Link>
  )
}
