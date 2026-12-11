import type { Schemas } from '@lithium/api-client'
import { providerImage } from '@lithium/core'
import { Disc3, ExternalLink, Film, Inbox, Radio, Tv } from 'lucide-react'
import { toast } from 'sonner'
import { ItemContextMenu, type MenuAction } from '@/components/ItemMenu'
import type { Found } from '@/lib/discover/cache'
import { Link, useNav } from '@/lib/nav'
import { canRequest } from '@/lib/requests'
import { useServers } from '@/lib/servers'
import { addToStreaming, useStreamTargets } from '@/lib/streaming'
import { cn } from '@/lib/utils'

/** A small cover: TMDB's 92 px width, TVmaze's medium image instead of its original. */
const thumb = (poster: string) => providerImage(poster, 92)!.replace('/original_untouched/', '/medium_portrait/')

/** One line of the calendar: the title, what comes out, and whether it's here or asked for. Opens its page; right-click or long press to request it or add it to a streaming library. */
export default function CalendarEntry({
  title,
  here,
  request,
  stream,
  onFeature,
}: {
  title: Found
  here: boolean
  request?: Schemas['RequestState']
  stream?: 'stream' | 'checking'
  onFeature?: (title: Found | null) => void
}) {
  const navigate = useNav()
  const askable = useServers().some(canRequest)
  const page = `/title/${title.ref}`
  const badge = here ? 'Available' : stream ? (stream === 'stream' ? 'Stream' : 'Checking…') : request && request !== 'refused' ? 'Requested' : null
  const streamTargets = useStreamTargets(title.kind)
  const actions: MenuAction[] = [
    { label: 'Open', icon: ExternalLink, onSelect: () => navigate(page) },
    ...(!here && !(request && request !== 'refused') && askable ? [{ label: 'Request to add', icon: Inbox, onSelect: () => navigate(`${page}?do=request`) }] : []),
    ...(!here && !stream
      ? streamTargets.map((library) => ({
          label: `Add to ${library.name}`,
          icon: Radio,
          onSelect: () => navigate(`${page}?do=stream&in=${library.server}:${library.id}`),
        }))
      : []),
  ]
  const Fallback = title.kind === 'movie' ? Film : title.kind === 'album' ? Disc3 : Tv
  return (
    <ItemContextMenu actions={actions}>
      <Link
        data-media
        to={page}
        onFocus={(e) => e.target.matches(':focus-visible') && onFeature?.(title)}
        onMouseEnter={() => onFeature?.(title)}
        onBlur={() => onFeature?.(null)}
        onMouseLeave={() => onFeature?.(null)}
        title={[title.title, title.subtitle].filter(Boolean).join(' — ')}
        className="flex items-center gap-3 rounded-lg px-2 py-2 outline-offset-[-3px] transition-colors hover:bg-foreground/10 focus-visible:bg-foreground/10">
        <span className={cn('relative grid w-9 shrink-0 place-items-center overflow-hidden rounded bg-surface-raised text-muted-foreground', title.kind === 'album' ? 'aspect-square' : 'aspect-[2/3]')}>
          <Fallback className="size-3.5 opacity-60" aria-hidden="true" />
          {title.poster && (
            <img src={thumb(title.poster)} alt="" referrerPolicy="no-referrer" loading="lazy" onError={(e) => (e.currentTarget.style.display = 'none')} className="absolute inset-0 size-full object-cover" />
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{title.title}</span>
          {title.subtitle && <span className="block truncate text-xs text-muted-foreground">{title.subtitle}</span>}
        </span>
        {badge &&
          (stream && !here ? (
            <Radio className={cn('size-3.5 shrink-0', stream === 'stream' ? 'text-primary' : 'text-muted-foreground')} aria-label={badge} />
          ) : (
            <span className={cn('size-2 shrink-0 rounded-full', here ? 'bg-success' : 'bg-info')} title={badge}>
              <span className="sr-only">{badge}</span>
            </span>
          ))}
      </Link>
    </ItemContextMenu>
  )
}
