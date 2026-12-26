import type { Schemas } from '@lithium/api-client'
import { memo, type ReactNode, useContext } from 'react'
import { episodeCode, plural, rtCaption } from '@lithium/core'
import { Check, Clapperboard, Film, Music, Radio, Tv } from 'lucide-react'
import { useFeatureEvents } from '@/hooks/useFeatureEvents'
import { ServerImg } from '@/lib/image'
import { ItemContextMenu, useItemActions } from '@/components/ItemMenu'
import { downText } from '@/components/ServerDown'
import TileBadge, { streamState, UnplugMark, WatchedMark } from '@/components/TileBadge'
import { keptOffline } from '@/lib/offline/actions'
import { offlineReady } from '@/lib/offline/catalog'
import { useStreamOnly } from '@/lib/libraries'
import { isMusic, playNow, startRadio, toEntries } from '@/lib/queue'
import { useReachable } from '@/lib/reachability'
import { servers } from '@/lib/servers'
import { Skeleton } from '@/components/ui/skeleton'
import { Link } from '@/lib/nav'
import StationTile from '@/components/radio/StationTile'
import { SelectionContext } from '@/lib/selection'
import { titleRef } from '@/lib/titles'
import { cn } from '@/lib/utils'
import { useWatchState } from '@/lib/watchState'

type Item = Schemas['Item']

const FALLBACK = { movie: Film, show: Tv, season: Tv, episode: Tv, artist: Music, album: Music, track: Music, video: Clapperboard, station: Radio, mix: Radio } as const

type Props = {
  item: Item
  server: string
  reference?: string
  subtitle?: string
  /** Drawn over the poster's bottom-left corner (viewer avatars). */
  badges?: ReactNode
  /** Off where the person's own progress isn't the point (Top watched). */
  showProgress?: boolean
  onFeature?: (item: Item | null, server: string) => void
}

/**
 * A focusable artwork tile linking to a title page, with progress and watched marks. `server` is the
 * key of the server the item comes from; `reference` replaces the title reference (seasons, episodes).
 * A station or a radio plays instead (its page has nothing to do), as in its library.
 */
export default memo(function PosterTile(props: Props) {
  const { item, server, onFeature } = props
  if (item.kind === 'station') return <StationTile station={item} server={server} onFeature={onFeature} onPlay={() => playNow(toEntries(server, [item]))} />
  if (item.kind === 'mix') return <StationTile station={item} server={server} onFeature={onFeature} onPlay={() => startRadio(server, { mix: item.id }, item.title)} />
  return <MediaTile {...props} />
})

function MediaTile({
  item: loaded,
  server,
  reference,
  subtitle,
  badges,
  showProgress = true,
  onFeature,
}: Props) {
  const item = useWatchState(loaded, server)
  // A song has no page of its own: its tile opens the album.
  const ref = reference ?? (item.kind === 'track' && item.parent_id != null ? `s-${server}-${item.parent_id}` : titleRef(item, server))
  // An episode shows as its show: the season's poster (else the show's), the show's name, and
  // which episode underneath.
  const asShow = item.kind === 'episode' && !!item.show_title
  // It opens its season, whose Play starts the next episode not seen (its menu still acts on the episode).
  const toSeason = asShow && !reference && item.parent_id != null
  const to = toSeason ? `s-${server}-${item.parent_id}` : ref
  const poster = asShow ? item.show_poster_url : item.poster_url
  const name = asShow ? item.show_title! : item.title
  const shape = ['artist', 'album', 'track', 'station', 'mix'].includes(item.kind) ? 'aspect-square' : !asShow && ['episode', 'video'].includes(item.kind) ? 'aspect-video' : 'aspect-[2/3]'
  const Fallback = FALLBACK[item.kind]
  /** Resume progress 0–100, when a player reported the duration. */
  const { position, duration, watched } = item
  // Music isn't "watched": no marks or counts on it.
  const marks = !isMusic(item.kind)
  const progress = marks && showProgress && !watched && position > 0 && duration ? Math.min(100, (position / duration) * 100) : null
  const caption =
    subtitle ??
    (asShow
      ? [episodeCode(item.season_number, item.index_number), item.title].filter(Boolean).join(' · ')
      : item.up_next
        ? // A show in Continue watching: the episode it's at.
          `Next: ${[episodeCode(item.up_next.season, item.up_next.episode), item.up_next.title].filter(Boolean).join(' · ')}`
      : item.kind === 'album' && item.artist_name
        ? [item.artist_name, item.year].filter(Boolean).join(' · ')
        : item.year
        ? String(item.year)
        : item.child_count
          ? plural(item.child_count, item.kind === 'show' ? 'season' : 'item')
          : '')
  const rt = !subtitle && !asShow && !item.up_next ? rtCaption(item.scores) : null
  const captionLine = [caption, rt].filter(Boolean).join(' · ')
  const actions = useItemActions(item, server, ref)
  const streamOnly = useStreamOnly()
  // A streaming library's title, unless the person has their own copy (the server says, by its
  // stream_state); its seasons and episodes, which have no state of their own: from torrents only.
  const stream = streamState(item) ?? (item.parent_id != null && streamOnly(server, item) ? 'stream' : null)
  // On this device, ready to play without a network.
  offlineReady.use()
  const offline = keptOffline(server, item.id)
  // Its server doesn't answer: dimmed and marked, unless it plays from this device.
  const down = !useReachable(server) && !offline
  const serverName = servers.use().find((s) => s.key === server)?.name
  const featureEvents = useFeatureEvents(onFeature && ((on) => onFeature(on ? item : null, server)))
  // In a list that selects: while selecting, pressing it ticks it (Shift: a range); ⌘/Ctrl-click starts.
  const selection = useContext(SelectionContext)
  const selecting = !!selection?.selecting
  const picked = { server, item: loaded }
  const selected = selecting && selection!.has(picked)

  return (
    // The shape, for rows that size tiles to one height (Row).
    <div className="group/tile relative" data-shape={shape === 'aspect-video' ? 'wide' : shape === 'aspect-square' ? 'square' : 'poster'}>
    <ItemContextMenu actions={actions}>
    <Link
      to={`/title/${to}`}
      // The page's loading header shapes its cover as this (a song opens its album, an episode its season).
      state={{ kind: item.kind === 'track' ? 'album' : toSeason ? 'season' : item.kind }}
      data-media
      className="group flex flex-col gap-3 rounded-lg outline-none"
      {...featureEvents}
      {...(selecting && { role: 'checkbox', 'aria-checked': selected })}
      onClick={(event) => {
        if (!selection || (!selecting && !event.metaKey && !event.ctrlKey)) return
        event.preventDefault()
        if (!selecting) selection.start()
        selection.toggle(picked, event.shiftKey)
      }}
      // A check box ticks with Space too (a link only clicks on Enter).
      onKeyDown={selecting ? (event) => event.key === ' ' && (event.preventDefault(), selection!.toggle(picked, event.shiftKey)) : undefined}
    >
      <div
        className={cn(
          'relative overflow-hidden rounded-lg bg-surface-raised shadow-[0_8px_24px_-12px_rgb(0_0_0/0.6)] transition-transform duration-200 group-hover:scale-[1.03] group-focus-visible:scale-[1.05] group-focus-visible:outline-3 group-focus-visible:outline-offset-3 group-focus-visible:outline-[var(--ring)] group-focus-visible:outline-solid',
          shape,
          selected && 'outline-3 outline-offset-3 outline-primary outline-solid',
        )}
      >
        {poster ? (
          <ServerImg server={server} src={poster} width="fill" alt={name} className={cn('size-full object-cover', down && 'opacity-50 grayscale')} loading="lazy" />
        ) : (
          <div className={cn('grid size-full place-items-center p-4 text-center text-sm text-muted-foreground', down && 'opacity-50')}>
            <span className="flex flex-col items-center gap-3">
              <Fallback className="size-8 opacity-60" />
              {name}
            </span>
          </div>
        )}
        {down && <UnplugMark label={downText(serverName, server)} />}
        {selecting && (
          <span
            aria-hidden
            className={cn(
              'absolute top-2 left-2 grid size-7 place-items-center rounded-full ring-2 ring-white/90 shadow-md',
              selected ? 'bg-primary text-primary-foreground' : 'bg-black/50',
            )}
          >
            {selected && <Check className="size-4" strokeWidth={3} />}
          </span>
        )}
        {!marks ? null : item.watched ? (
          <WatchedMark />
        ) : item.unwatched_count ? (
          <span className="absolute top-2 right-2 rounded-full bg-black/70 px-2 py-0.5 text-xs font-semibold text-white" aria-label={`${item.unwatched_count} unwatched`}>
            {item.unwatched_count}
          </span>
        ) : null}
        {(badges || stream || offline) && (
          <div className="absolute bottom-2 left-2 flex items-center gap-1.5">
            {offline && <TileBadge state="offline" inline />}
            {stream && <TileBadge state={stream} inline />}
            {badges}
          </div>
        )}
        {progress !== null && (
          <div className="absolute inset-x-0 bottom-0 h-1 bg-black/50" role="progressbar" aria-valuenow={Math.round(progress)} aria-valuemin={0} aria-valuemax={100} aria-label="Watched so far">
            <div className="h-full bg-primary" style={{ width: `${progress}%` }} />
          </div>
        )}
      </div>
      <div className="min-w-0 px-0.5">
        <p className="truncate font-medium">{name}</p>
        {captionLine && <p className="truncate text-sm text-muted-foreground">{captionLine}</p>}
      </div>
    </Link>
    </ItemContextMenu>
    </div>
  )
}

/** A tile while it loads, as tall as one: its cover's shape, then its name and caption lines. */
export function PosterTileSkeleton({ shape = 'aspect-[2/3]', className }: { shape?: string; className?: string }) {
  return (
    <div className={cn('flex flex-col gap-3', className)} aria-hidden="true">
      <Skeleton className={cn('rounded-lg', shape)} />
      <div className="flex flex-col gap-2 px-0.5 py-1">
        <Skeleton className="h-4 w-3/4" />
        <Skeleton className="h-3.5 w-1/3" />
      </div>
    </div>
  )
}
