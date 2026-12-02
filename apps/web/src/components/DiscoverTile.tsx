import type { Schemas } from '@lithium/api-client'
import { providerImage } from '@lithium/core'
import type { Found } from '@/lib/discover/cache'
import { Disc3, ExternalLink, Film, Inbox, MicVocal, Radio, Tv } from 'lucide-react'
import { toast } from 'sonner'
import { ItemContextMenu, type MenuAction } from '@/components/ItemMenu'
import { Link, useNav } from '@/lib/nav'
import { canRequest } from '@/lib/requests'
import { useServers } from '@/lib/servers'
import { addToStreaming, useStreamTargets } from '@/lib/streaming'
import { cn } from '@/lib/utils'

const FALLBACK = { movie: Film, show: Tv, album: Disc3, artist: MicVocal } as Record<string, typeof Film>

/** A title from a provider, linking to its page: the library's copy when here, else its details to request it. */
export default function DiscoverTile({ title, here, request, onFeature }: { title: Found; here: boolean; request?: Schemas['RequestState']; onFeature?: (title: Found | null) => void }) {
  const square = title.kind === 'album' || title.kind === 'artist'
  const Fallback = FALLBACK[title.kind] ?? Film
  const badge = here ? 'Available' : request && request !== 'refused' ? 'Requested' : null
  const navigate = useNav()
  const askable = useServers().some(canRequest)
  const page = `/title/${title.ref}`
  const streamTargets = useStreamTargets(title.kind)
  const actions: MenuAction[] = [
    { label: 'Open', icon: ExternalLink, onSelect: () => navigate(page) },
    ...(!badge && askable && title.kind !== 'artist' ? [{ label: 'Request to add', icon: Inbox, onSelect: () => navigate(`${page}?do=request`) }] : []),
    ...(!here
      ? streamTargets.map((library) => ({
          label: `Add to ${library.name}`,
          icon: Radio,
          onSelect: () => void addToStreaming(library, title.ref).then(navigate, (e: Error) => toast.error(e.message)),
        }))
      : []),
  ]
  return (
    <div className="group/tile relative">
    <ItemContextMenu actions={actions}>
    <Link
      to={`/title/${title.ref}`}
      className="group flex flex-col gap-3 rounded-lg outline-none"
      onFocus={() => onFeature?.(title)}
      onMouseEnter={() => onFeature?.(title)}
      onBlur={() => onFeature?.(null)}
      onMouseLeave={() => onFeature?.(null)}
    >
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
          <span className="absolute bottom-2 left-2 inline-flex items-center gap-1.5 rounded-full bg-black/55 px-2 py-0.5 text-[0.7rem] font-medium tracking-wide text-white/90 ring-1 ring-white/10 backdrop-blur-md">
            <span className={cn('size-1.5 rounded-full', here ? 'bg-success' : 'bg-info')} aria-hidden />
            {badge}
          </span>
        )}
      </div>
      <div className={cn('min-w-0 px-0.5', title.kind === 'artist' && 'text-center')}>
        <p className="truncate font-medium">{title.title}</p>
        {title.subtitle && <p className="truncate text-sm text-muted-foreground">{title.subtitle}</p>}
      </div>
    </Link>
    </ItemContextMenu>
    </div>
  )
}
