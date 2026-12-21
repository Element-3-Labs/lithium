import type { Schemas } from '@lithium/api-client'
import type { Found } from '@/lib/discover/cache'
import { Disc3, ExternalLink, Film, Inbox, MicVocal, Radio, Tv } from 'lucide-react'
import { toast } from 'sonner'
import { ItemContextMenu, type MenuAction } from '@/components/ItemMenu'
import TileBadge, { RatingMark, type TileState, WatchedMark } from '@/components/TileBadge'
import { Link, useNav } from '@/lib/nav'
import { canRequest } from '@/lib/requests'
import { useServers } from '@/lib/servers'
import { addToStreaming, useStreamTargets } from '@/lib/streaming'
import { cn } from '@/lib/utils'
import { sizedSrc } from '@/lib/image'

const FALLBACK = { movie: Film, show: Tv, album: Disc3, artist: MicVocal } as Record<string, typeof Film>

/** A title from a provider, linking to its page: the library's copy when here, else its details to request it. */
export default function DiscoverTile({
  title,
  here,
  watched,
  request,
  stream,
  day,
  onFeature,
}: {
  title: Found
  here: boolean
  /** The person watched it (here, or as a stream): a check instead of a pill. */
  watched?: boolean
  request?: Schemas['RequestState']
  /** A streaming copy: it streams, or is being checked. */
  stream?: 'stream' | 'checking'
  /** The day it comes out ("Today", "Wed"…), marked on the artwork. */
  day?: string
  onFeature?: (title: Found | null) => void
}) {
  const square = title.kind === 'album' || title.kind === 'artist'
  const Fallback = FALLBACK[title.kind] ?? Film
  const badge: TileState | null = watched ? null : here ? 'available' : stream ?? (request && request !== 'refused' ? 'requested' : null)
  const navigate = useNav()
  const askable = useServers().some(canRequest)
  const page = `/title/${title.ref}`
  const streamTargets = useStreamTargets(title.kind)
  const actions: MenuAction[] = [
    { label: 'Open', icon: ExternalLink, onSelect: () => navigate(page) },
    // A stream doesn't stop asking for a copy of one's own.
    ...(!here && !(request && request !== 'refused') && askable ? [{ label: 'Request to add', icon: Inbox, onSelect: () => navigate(`${page}?do=request`) }] : []),
    ...(!here && !stream
      ? streamTargets.map((library) => ({
          label: `Add to ${library.name}`,
          icon: Radio,
          onSelect: () => navigate(`${page}?do=stream&in=${library.server}:${library.id}`),
        }))
      : []),
  ]
  return (
    // The shape, for rows that size tiles to one height (Row).
    <div className="group/tile relative" data-shape={square ? 'square' : 'poster'}>
    <ItemContextMenu actions={actions}>
    <Link
      to={`/title/${title.ref}`}
      // The page's loading header shapes its cover as this.
      state={{ kind: title.kind }}
      data-media
      className="group flex flex-col gap-3 rounded-lg outline-none"
      onFocus={(e) => e.target.matches(':focus-visible') && onFeature?.(title)}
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
            src={sizedSrc(title.poster, 160)}
            alt=""
            referrerPolicy="no-referrer"
            loading="lazy"
            onError={(e) => (e.currentTarget.style.display = 'none')}
            className="relative size-full object-cover"
          />
        )}
        {day && <span data-day className="absolute top-2 left-2 rounded-full bg-black/55 px-2 py-0.5 text-[0.7rem] font-medium tracking-wide text-white/90 ring-1 ring-white/10">{day}</span>}
        {watched && <WatchedMark />}
        {badge && <TileBadge state={badge} />}
        <RatingMark rating={title.rating} />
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
