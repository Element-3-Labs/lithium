import type { Schemas } from '@lithium/api-client'
import { SOUND_KINDS, unwrap } from '@lithium/core'
import { ArrowDownToLine, Check, ChevronDown, Clock, Disc3, Download, Ellipsis, Eye, EyeOff, FolderInput, HardDriveDownload, Heart, Info, Library as LibraryIcon, ListEnd, ListMusic, ListPlus, type LucideIcon, MicVocal, Play, Radio, RotateCcw, Shuffle, Trash2, Tv, Wrench } from 'lucide-react'
import { keepOffline, offlinePrefs, offlineSupported, removeOffline } from '@/lib/offline/actions'
import { catalog, rootKey } from '@/lib/offline/catalog'
import { Fragment, type ReactElement, useRef } from 'react'
import { useLocation } from 'react-router'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from '@/components/ui/context-menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { askCopy } from '@/components/CopyToServerDialog'
import { askMove } from '@/components/MoveDialog'
import { showMediaInfo } from '@/components/MediaInfoDialog'
import { linkActions } from '@/components/ShareLinkDialog'
import { libraries } from '@/lib/libraries'
import { moveTargets } from '@/lib/moveTitles'
import { useLongPress } from '@/lib/longPress'
import { canDownload, download } from '@/lib/mediaDownloads'
import { useNav } from '@/lib/nav'
import { askPlaylist, builtinEntry, builtinKinds, builtins, mediaKind, toggleBuiltin } from '@/lib/playlists'
import { addToQueue, type Entry, isMusic, isQueueable, playableOf, playNext, playNow, startRadio } from '@/lib/queue'
import { isAdminOf, servers, useServers, api } from '@/lib/servers'
import { noteWatchState } from '@/lib/watchState'
import { soundActions } from '@/lib/sonic'
import { monitorChanges, monitoredNow, setMonitored } from '@/lib/monitoring'

type Item = Schemas['Item']

/** One action of an item's menu; `group` starts a new section. */
export type MenuAction = { label: string; icon?: LucideIcon; onSelect: () => void; group?: boolean; /** Says something (a state) rather than doing it. */ disabled?: boolean }

/** The actions, as the right-click menu or the "⋯" menu draws them. */
function Items({ actions, Item, Separator }: { actions: MenuAction[]; Item: typeof ContextMenuItem | typeof DropdownMenuItem; Separator: typeof ContextMenuSeparator }) {
  return actions.map(({ label, icon: Icon, onSelect, group, disabled }, i) => (
    <Fragment key={label}>
      {group && i > 0 && <Separator />}
      <Item onSelect={onSelect} disabled={disabled}>
        {Icon && <Icon />}
        {label}
      </Item>
    </Fragment>
  ))
}

/**
 * Gives `children` (one focusable element) its menu: right-click, a long press (finger, or Enter
 * or a remote's OK held), the ContextMenu key or Shift+F10. Esc gives focus back to it.
 */
export function ItemContextMenu({ actions, children }: { actions: MenuAction[]; children: ReactElement }) {
  const press = useLongPress()
  const trigger = useRef<HTMLElement | null>(null)
  if (!actions.length) return children
  return (
    <ContextMenu modal>
      <ContextMenuTrigger
        asChild
        {...press}
        ref={trigger}
        className="select-none [-webkit-touch-callout:none]"
      >
        {children}
      </ContextMenuTrigger>
      <ContextMenuContent
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          trigger.current?.focus({ preventScroll: true })
        }}
      >
        <Items actions={actions} Item={ContextMenuItem} Separator={ContextMenuSeparator} />
      </ContextMenuContent>
    </ContextMenu>
  )
}

/** The same actions behind a visible "⋯" button. */
export function ItemMenuButton({ actions, label, text, className, size = 'icon', tabIndex }: { actions: MenuAction[]; label: string; /** Shown beside the "⋯" (it then names the button). */ text?: string; className?: string; size?: 'icon' | 'lg'; tabIndex?: number }) {
  if (!actions.length) return null
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant={size === 'lg' ? 'secondary' : 'ghost'} size={size === 'lg' ? 'lg' : 'icon'} aria-label={label} className={className} tabIndex={tabIndex}>
          <Ellipsis /> {text}
        </Button>
      </DropdownMenuTrigger>
      {/* In a header the menu opens under the button, from its left edge; in a row, from its right. */}
      <DropdownMenuContent align={size === 'lg' ? 'start' : 'end'} className="min-w-60">
        <Items actions={actions} Item={DropdownMenuItem} Separator={DropdownMenuSeparator} />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * A title's Play: one press plays; its ▾ (and a long press, a right-click or the Menu key on Play
 * itself) opens the other ways to play.
 */
export function PlayMenuButton({ label, onPlay, actions }: { label: string; onPlay: () => void; actions: MenuAction[] }) {
  return (
    <span className="focus-group inline-flex">
      <ItemContextMenu actions={actions}>
        <Button size="lg" onClick={onPlay} className={cn('grow', actions.length && 'rounded-r-none')}>
          <Play className="fill-current" /> {label}
        </Button>
      </ItemContextMenu>
      {actions.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            {/* Pointer only: keys and remotes stop on Play alone, and hold it for this menu. */}
            <Button size="lg" tabIndex={-1} aria-label="More ways to play" className="rounded-l-none border-l border-primary-foreground/25 px-3">
              <ChevronDown />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-72">
            <Items actions={actions} Item={DropdownMenuItem} Separator={DropdownMenuSeparator} />
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </span>
  )
}

/** Play, Shuffle, Play next and Add to queue for `load`ed entries (a container's songs, or one track). */
export function queueActions(load: (shuffle: boolean) => Promise<Entry[]>, { shuffle = false } = {}): MenuAction[] {
  const run = (shuffle: boolean, then: (entries: Entry[]) => void) => () =>
    void load(shuffle)
      .then((entries) => {
        if (!entries.length) return void toast('Nothing to play here.')
        then(entries)
      })
      .catch((e: Error) => toast.error(e.message))
  return [
    { label: 'Play', icon: Play, onSelect: run(false, (e) => playNow(e)) },
    ...(shuffle ? [{ label: 'Shuffle', icon: Shuffle, onSelect: run(true, (e) => playNow(e)) }] : []),
    { label: 'Play next', icon: ListPlus, onSelect: run(false, playNext) },
    { label: 'Add to queue', icon: ListEnd, onSelect: run(false, addToQueue) },
  ]
}

/** Favorites, Later and "Add to playlist…" for an item that plays or holds media; none for others. */
export function playlistActions(item: Pick<Item, 'id' | 'kind' | 'title'>, server: string, { builtin = true } = {}): MenuAction[] {
  if (!mediaKind(item.kind)) return []
  const toggle = (kind: 'favorites' | 'later') => () => void toggleBuiltin(server, kind, item.id).catch((e: Error) => toast.error(e.message))
  const leaf = builtin && builtinKinds.includes(item.kind)
  return [
    ...(leaf
      ? [
          { label: builtinEntry(server, 'favorites', item.id) ? 'Remove from Favorites' : 'Add to Favorites', icon: Heart, onSelect: toggle('favorites'), group: true },
          { label: builtinEntry(server, 'later', item.id) ? 'Remove from Later' : 'Save for later', icon: Clock, onSelect: toggle('later') },
        ]
      : []),
    { label: 'Add to playlist…', icon: ListMusic, onSelect: () => askPlaylist({ server, items: [item] }), group: !leaf },
  ]
}

/**
 * What can be done with a library item from a tile: queue music and videos; play, resume, mark
 * watched, go up, fix the match for films and shows (on its title page, through `?do=`).
 */
export function useItemActions(item: Item, server: string, ref: string): MenuAction[] {
  const navigate = useNav()
  // Favorites and Later labels follow what's in them, Monitor what was just changed.
  builtins.use()
  monitorChanges.use()
  const admin = isAdminOf(useServers().find((s) => s.key === server))
  // "Go to" names the library once the list is in, and isn't offered on the library's own page.
  libraries.list.use()
  const here = useLocation().pathname
  return itemActions(item, server, ref, { navigate, admin, here })
}

/** "Download to Claudy…": what a linked server has of it and this one doesn't (admins). */
export const copyActions = (server: string, item: Item, group = true): MenuAction[] =>
  item.can_copy ? [{ label: `Download to ${servers.get().find((s) => s.key === server)?.name || 'this server'}…`, icon: HardDriveDownload, onSelect: () => askCopy(server, item), group }] : []

/** What a radio can start from. */
const RADIO_SEEDS = SOUND_KINDS

const OFFLINE_KINDS = ['movie', 'episode', 'video', 'track', 'show', 'season', 'artist', 'album']

/** `useItemActions` outside React (the command palette's actions on a result). */
export function itemActions(item: Item, server: string, ref: string, { navigate, admin, here }: { navigate: (to: string) => unknown; admin: boolean; here?: string }): MenuAction[] {
  const save: MenuAction[] = canDownload(server) && item.can_download ? [{ label: 'Download', icon: Download, onSelect: () => void download(server, item.id).catch((e: Error) => toast.error(`Couldn’t download: ${e.message}`)), group: true }] : []
  // Kept on this device to play without a network (videos in the device's chosen quality).
  if (item.can_download && offlineSupported() && OFFLINE_KINDS.includes(item.kind)) {
    const key = rootKey(server, 'item', item.id)
    save.push(
      catalog.get().roots.some((r) => r.key === key)
        ? { label: 'Remove from this device', icon: Trash2, onSelect: () => void removeOffline(key), group: !save.length }
        : { label: 'Keep offline', icon: ArrowDownToLine, onSelect: () => void keepOffline(server, 'item', item.id, item.title, offlinePrefs.get().quality ?? 'original'), group: !save.length },
    )
  }
  save.push(...copyActions(server, item, !save.length))
  const open = (id: number | null | undefined) => (id == null ? undefined : () => navigate(`/title/s-${server}-${id}`))
  /** Two levels up (an episode's show, a track's artist): items know only their parent, so it's read first. */
  const grandparent = (label: string, icon: LucideIcon): MenuAction[] =>
    item.parent_id == null
      ? []
      : [
          {
            label,
            icon,
            onSelect: () =>
              void unwrap(api(server).GET('/api/v1/items/{id}', { params: { path: { id: item.parent_id! } } }))
                .then((parent) => (parent.parent_id == null ? toast.error(`Couldn’t find it: ${parent.title} has none`) : navigate(`/title/s-${server}-${parent.parent_id}`)))
                .catch((e: Error) => toast.error(e.message)),
          },
        ]
  /** What it is and what its files hold (resolution, codecs, bitrate…). */
  const info: MenuAction = { label: 'Media info', icon: Info, onSelect: () => showMediaInfo(server, item.id), group: true }
  const libraryPath = `/libraries/${server}/${item.library_id}`
  const library = libraries.list.get().find((l) => l.server === server && l.id === item.library_id)
  const toLibrary: MenuAction[] = here === libraryPath ? [] : [{ label: `Go to ${library?.name ?? 'library'}`, icon: LibraryIcon, onSelect: () => navigate(libraryPath) }]
  /** Move to library… (admins): a movie, show or album, to another library of its kind. */
  const move: MenuAction[] = admin && moveTargets(libraries.list.get(), server, [item]).length ? [{ label: 'Move to library…', icon: FolderInput, onSelect: () => askMove(server, [item]), group: true }] : []
  async function setWatched(watched: boolean) {
    const path = { params: { path: { id: item.id } } }
    try {
      noteWatchState(server, await unwrap(watched ? api(server).PUT('/api/v1/items/{id}/watched', path) : api(server).DELETE('/api/v1/items/{id}/watched', path)))
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  /** Monitor or Unmonitor (admins): a title's missing parts and better quality searched, an artist's new albums wanted. */
  const monitored = admin ? monitoredNow(server, item) : null
  const monitor: MenuAction[] =
    monitored === null
      ? []
      : [
          {
            label: monitored ? 'Unmonitor' : 'Monitor',
            icon: monitored ? EyeOff : Eye,
            group: true,
            onSelect: () =>
              void setMonitored(server, item.id, !monitored)
                .then((now) => toast.success(now ? `Monitoring ${item.title}` : `${item.title} is no longer monitored`))
                .catch((e: Error) => toast.error(e.message)),
          },
        ]
  const all = item.kind === 'show' || item.kind === 'season' ? ' all' : ''
  /** Mark watched until watched; Mark unwatched once watched or started (the resume position goes too). Never on music. */
  const watchedActions = (group = false): MenuAction[] => [
    ...(!item.watched ? [{ label: `Mark${all} watched`, icon: Check, onSelect: () => void setWatched(true), group }] : []),
    ...(item.watched || item.position > 0 ? [{ label: 'Mark unwatched', icon: RotateCcw, onSelect: () => void setWatched(false), group: group && !!item.watched }] : []),
  ]
  if (isQueueable(item.kind)) {
    const up = item.kind === 'track' ? { label: 'Go to album', icon: Disc3, onSelect: open(item.parent_id) } : item.kind === 'album' ? { label: 'Go to artist', icon: MicVocal, onSelect: open(item.parent_id) } : null
    return [
      ...queueActions((shuffle) => playableOf(server, { item: item.id }, shuffle), { shuffle: item.kind === 'artist' || item.kind === 'album' }),
      ...(RADIO_SEEDS.includes(item.kind) ? [{ label: 'Start radio', icon: Radio, onSelect: () => startRadio(server, { seed: item.id }, item.title) }] : []),
      ...(RADIO_SEEDS.includes(item.kind) ? soundActions(server, item) : []),
      ...(item.kind === 'video' ? watchedActions(true) : []),
      ...[...(up?.onSelect ? [{ ...up, onSelect: up.onSelect }] : []), ...(item.kind === 'track' ? grandparent('Go to artist', MicVocal) : []), ...toLibrary].map((a, i) => ({ ...a, group: i === 0 })),
      ...playlistActions(item, server),
      ...save,
      ...monitor,
      info,
      ...linkActions(server, `/title/s-${server}-${item.id}`, item.title),
      ...move,
    ]
  }
  if (isMusic(item.kind)) return []
  const go = (what: string) => () => navigate(`/title/${ref}?do=${what}`)
  const resumable = (item.kind === 'movie' || item.kind === 'episode') && item.position > 0 && !item.watched
  const actions: MenuAction[] = [{ label: resumable ? 'Resume' : 'Play', icon: Play, onSelect: go('play') }]
  if (resumable) actions.push({ label: 'Play from the beginning', icon: RotateCcw, onSelect: go('start') })
  actions.push(...watchedActions())
  const parent = open(item.parent_id)
  const goTo: MenuAction[] = [
    ...(parent && item.kind === 'episode' ? [{ label: 'Go to season', icon: Tv, onSelect: parent }, ...grandparent('Go to show', Tv)] : []),
    ...(parent && item.kind === 'season' ? [{ label: 'Go to show', icon: Tv, onSelect: parent }] : []),
    ...toLibrary,
  ]
  actions.push(...goTo.map((a, i) => ({ ...a, group: i === 0 })))
  actions.push(...playlistActions(item, server))
  actions.push(...save)
  actions.push(...monitor)
  actions.push(info)
  actions.push(...linkActions(server, `/title/s-${server}-${item.id}`, item.title))
  if (admin && (item.kind === 'movie' || item.kind === 'show')) actions.push({ label: 'Fix match…', icon: Wrench, onSelect: go('fix'), group: true })
  actions.push(...move.map((a) => ({ ...a, group: !(admin && (item.kind === 'movie' || item.kind === 'show')) })))
  return actions
}


