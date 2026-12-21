import type { Schemas } from '@lithium/api-client'
import { LIGHT_ROW, useProgressive } from '@/hooks/useProgressive'
import { offlineReady } from '@/lib/offline/catalog'
import { keptOffline, offlineSupported } from '@/lib/offline/actions'
import { audioDetails, audioFormat, formatDuration, timeAgo, unwrap } from '@lithium/core'
import { ArrowDown, ArrowUp, Disc3, GripVertical, House, Info, ListEnd, ListPlus, LogOut, Pause, Pencil, Pin, PinOff, Play, Share2, Shuffle, SlidersHorizontal, Trash2, X } from 'lucide-react'
import { showMediaInfo } from '@/components/MediaInfoDialog'
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useParams, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import Choice from '@/components/Choice'
import FocusBackdrop from '@/components/FocusBackdrop'
import { ItemContextMenu, ItemMenuButton, type MenuAction } from '@/components/ItemMenu'
import { linkActions } from '@/components/ShareLinkDialog'
import KindPicker from '@/components/playlists/KindPicker'
import PlaylistCover from '@/components/playlists/PlaylistCover'
import RuleEditor, { ruleChips, type SmartRules } from '@/components/playlists/RuleEditor'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import UserAvatar from '@/components/UserAvatar'
import { GAP_CLASS, useDragReorder } from '@/hooks/useDragReorder'
import { useFocusArtwork } from '@/hooks/useFocusArtwork'
import { useEvents } from '@/lib/events'
import { useTitle } from '@/lib/head'
import { usePhone } from '@/lib/phone'
import { ServerImg } from '@/lib/image'
import { inStreamingLibrary, useLibraries } from '@/lib/libraries'
import TileBadge from '@/components/TileBadge'
import { useNav } from '@/lib/nav'
import { can, KIND_LABELS, loadPlaylists, ROLE_LABELS } from '@/lib/playlists'
import { addToQueue, isCurrent, isMusic, playNext, playNow, queue as playQueue, toEntries } from '@/lib/queue'
import { api, entry, useServers } from '@/lib/servers'
import ActionRow from '@/components/title/ActionRow'
import OfflineToggle from '@/components/OfflineToggle'
import { cn } from '@/lib/utils'

type Playlist = Schemas['Playlist']
type PlaylistEntry = Schemas['PlaylistEntry']
type Playable = Schemas['Playable']

/** A playlist: play or shuffle it, see who added what, and (with the role) reorder, remove, share. */
export default function Page() {
  const { server = '', id: rawId = '' } = useParams()
  const id = Number(rawId)
  const me = useServers().find((s) => s.key === server)?.user
  const navigate = useNav()
  const [playlist, setPlaylist] = useState<Playlist | null | undefined>(undefined)
  const [playable, setPlayable] = useState<Playable[]>([])
  const nowPlaying = playQueue.use()
  // Each entry's song (album, artist) without a search per row: thousands of tracks.
  const songs = useMemo(() => new Map(playable.map((p) => [p.id, p])), [playable])
  // Offline pills follow what this device keeps.
  offlineReady.use()
  const [dialog, setDialog] = useState<'share' | 'edit' | 'rules' | 'leave' | 'delete' | null>(null)
  // A playlist's menu elsewhere (the sidebar, the Playlists page) opens Share or Edit here.
  const [params, setParams] = useSearchParams()
  const phone = usePhone()
  useEffect(() => {
    const asked = params.get('dialog')
    if (asked !== 'share' && asked !== 'edit') return
    setDialog(asked)
    setParams({}, { replace: true })
  }, [params])
  const { libraries } = useLibraries()
  // The row focused or hovered tints the page with its colours, as tiles do elsewhere.
  const { featured, feature } = useFocusArtwork()
  const [said, setSaid] = useState('')
  const list = useRef<HTMLOListElement>(null)
  useTitle(`${playlist?.name ?? 'Playlist'} · Lithium`)

  const client = api(server)
  const path = { params: { path: { id } } }
  const load = useCallback(async () => {
    try {
      const [found, songs] = await Promise.all([unwrap(client.GET('/api/v1/playlists/{id}', path)), unwrap(client.GET('/api/v1/playlists/{id}/playable', path))])
      setPlaylist(found)
      setPlayable(songs)
      return found
    } catch {
      setPlaylist(null)
      return null
    }
  }, [server, id])
  useEffect(() => {
    setPlaylist(undefined)
    // Opening it marks what others added as seen.
    void load().then((found) => {
      // Best effort: leaving the page before it's done just keeps the items new.
      if (found?.unseen) void client.PATCH('/api/v1/playlists/{id}/me', { ...path, body: { seen: true } }).then(() => loadPlaylists(server), () => {})
    })
  }, [load])
  useEvents((event) => {
    if (event.server === server && event.type === 'playlist.changed' && event.data.id === id) void load()
  })

  const entries = playlist?.entries ?? []
  const { shown, sentinel } = useProgressive(entries.length)
  const editable = !!playlist && playlist.kind !== 'smart' && can(playlist.role, 'edit')
  const { drag, dragged, startDrag, gapAt } = useDragReorder(list, (key, to) => void reorder(key, to), editable)
  const queueEntries = () => toEntries(server, playable)

  async function run(work: Promise<unknown>) {
    try {
      await work
    } catch (e) {
      toast.error((e as Error).message)
    }
    void load()
  }
  async function reorder(key: string, to: number) {
    if (!playlist) return
    const order = entries.map((e) => e.entry_id)
    const from = order.indexOf(Number(key))
    order.splice(to, 0, ...order.splice(from, 1))
    // Moved here at once; the server's answer follows.
    setPlaylist({ ...playlist, entries: order.map((entry) => entries.find((e) => e.entry_id === entry)!) })
    setSaid(`${entries[from]?.title} moved to ${to + 1} of ${order.length}.`)
    await run(unwrap(client.PUT('/api/v1/playlists/{id}/order', { ...path, body: { entry_ids: order } })))
  }
  const focusControl = (key: number, act: string) =>
    requestAnimationFrame(() => {
      const row = list.current?.querySelector(`[data-row="${key}"]`)
      ;(row?.querySelector<HTMLElement>(`[data-act="${act}"]:not(:disabled)`) ?? row?.querySelector<HTMLElement>('[data-act]:not(:disabled)'))?.focus()
    })
  function shift(entry: PlaylistEntry, index: number, by: number) {
    const to = index + by
    if (to < 0 || to >= entries.length) return
    void reorder(String(entry.entry_id), to)
    focusControl(entry.entry_id, by < 0 ? 'up' : 'down')
  }
  function removeEntry(entry: PlaylistEntry, index: number) {
    if (!playlist) return
    const neighbour = entries[index + 1] ?? entries[index - 1]
    setPlaylist({ ...playlist, entries: entries.filter((e) => e.entry_id !== entry.entry_id) })
    setSaid(`${entry.title} removed.`)
    if (neighbour) focusControl(neighbour.entry_id, 'remove')
    void run(unwrap(client.DELETE('/api/v1/playlists/{id}/items', { ...path, body: { entry_ids: [entry.entry_id] } })))
  }
  async function shuffle() {
    try {
      playNow(toEntries(server, await unwrap(client.GET('/api/v1/playlists/{id}/playable', { params: { path: { id }, query: { shuffle: true } } }))))
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  if (playlist === undefined)
    return (
      // Laid out as the playlist's header will be: its cover, kind, name, count and buttons.
      <header aria-busy="true" aria-label="Loading" className="grid gap-8 md:grid-cols-[minmax(10rem,14rem)_1fr] md:items-end">
        <Skeleton className="aspect-square w-full rounded-lg" />
        <div className="flex flex-col gap-4">
          <Skeleton className="h-4 w-20" />
          <Skeleton className="h-10 w-3/5 md:h-12" />
          <Skeleton className="h-5 w-24" />
          <div className="flex gap-3 pt-1">
            <Skeleton className="h-10 w-24 max-md:grow" />
            <Skeleton className="h-10 w-28 max-md:grow" />
            <Skeleton className="size-10" />
          </div>
        </div>
      </header>
    )
  if (!playlist)
    return (
      <div className="rounded-xl bg-surface p-10">
        <h1 className="text-xl font-semibold">This playlist isn’t available</h1>
        <p className="mt-2 text-muted-foreground">It may have been deleted, or it isn’t shared with you any more.</p>
      </div>
    )

  const builtin = playlist.kind === 'favorites' || playlist.kind === 'later'
  const owner = playlist.role === 'owner'
  const smart = playlist.kind === 'smart'
  const headerActions: MenuAction[] = [
    { label: 'Add to queue', icon: ListEnd, onSelect: () => addToQueue(queueEntries()) },
    ...(smart && can(playlist.role, 'edit') ? [{ label: 'Edit rules…', icon: SlidersHorizontal, onSelect: () => setDialog('rules'), group: true }] : []),
    ...(can(playlist.role, 'manage') && !builtin
      ? [
          { label: 'Share…', icon: Share2, onSelect: () => setDialog('share'), group: true },
          { label: 'Edit details…', icon: Pencil, onSelect: () => setDialog('edit') },
        ]
      : []),
    {
      label: playlist.on_home ? 'Remove from Home' : 'Show on Home',
      icon: House,
      onSelect: () => void run(unwrap(client.PATCH('/api/v1/playlists/{id}/me', { ...path, body: { on_home: !playlist.on_home } })).then(() => loadPlaylists(server))),
      group: true,
    },
    playlist.pinned
      ? { label: 'Remove from sidebar', icon: PinOff, onSelect: () => void run(unwrap(client.PATCH('/api/v1/playlists/{id}/me', { ...path, body: { pinned: false } })).then(() => loadPlaylists(server))) }
      : { label: 'Pin to sidebar', icon: Pin, onSelect: () => void run(unwrap(client.PATCH('/api/v1/playlists/{id}/me', { ...path, body: { pinned: true } })).then(() => loadPlaylists(server))) },
    ...(builtin ? [] : linkActions(server, `/playlists/${server}/${playlist.id}`, playlist.name)),
    ...(!owner ? [{ label: 'Leave', icon: LogOut, onSelect: () => setDialog('leave'), group: true }] : []),
    ...(owner && !builtin ? [{ label: 'Delete…', icon: Trash2, onSelect: () => setDialog('delete'), group: true }] : []),
  ]
  const rowActions = (entry: PlaylistEntry, index: number): MenuAction[] => {
    const one = playable.filter((p) => p.id === entry.id)
    return [
      { label: 'Play from here', icon: Play, onSelect: () => playNow(queueEntries(), index) },
      { label: 'Play next', icon: ListPlus, onSelect: () => playNext(toEntries(server, one)) },
      { label: 'Add to queue', icon: ListEnd, onSelect: () => addToQueue(toEntries(server, one)) },
      ...(one[0]?.album_id ? [{ label: 'Go to album', icon: Disc3, onSelect: () => navigate(`/title/s-${server}-${one[0]!.album_id}`), group: true }] : []),
      ...(editable
        ? [
            { label: 'Move up', icon: ArrowUp, onSelect: () => shift(entry, index, -1), group: true },
            { label: 'Move down', icon: ArrowDown, onSelect: () => shift(entry, index, 1) },
            { label: 'Remove', icon: Trash2, onSelect: () => removeEntry(entry, index) },
          ]
        : []),
      { label: 'Media info', icon: Info, onSelect: () => showMediaInfo(server, entry.id), group: true },
    ]
  }
  const kinds = playlist.allowed_kinds?.map((k) => KIND_LABELS[k]).join(', ')
  // Behind the page: the row focused or hovered, else the one playing; a song shows its album's cover.
  const behind = featured ?? entries.find((entry) => isCurrent(nowPlaying, { server, item: entry })) ?? null
  const backdrop = behind && { ...behind, poster_url: behind.poster_url ?? (behind.parent_id != null ? `/api/v1/items/${behind.parent_id}/images/poster?v=0` : null) }

  return (
    <article className="flex flex-col gap-10">
      <FocusBackdrop item={backdrop} server={server} />
      <header className="grid gap-8 md:grid-cols-[minmax(10rem,14rem)_1fr] md:items-end">
        <PlaylistCover server={server} covers={playlist.covers} kind={playlist.kind} className="w-full shadow-[0_24px_48px_-16px_rgb(0_0_0/0.7)]" />
        <div className="flex flex-col gap-4">
          <p className="text-sm font-medium tracking-wide text-muted-foreground uppercase">{owner ? 'Playlist' : `${playlist.owner_name}’s playlist`}</p>
          <h1 className="text-4xl font-semibold tracking-tight text-balance md:text-5xl">{playlist.name}</h1>
          {playlist.description && <p className="max-w-[68ch] text-foreground/90">{playlist.description}</p>}
          {smart && playlist.rules && (
            <ul className="flex flex-wrap gap-2" aria-label="Its rules">
              {ruleChips(playlist.rules, (id) => libraries.find((l) => l.server === server && l.id === id)?.name).map((chip) => (
                <li key={chip} className="rounded-full bg-surface-raised px-3 py-1 text-sm text-muted-foreground">
                  {chip}
                </li>
              ))}
            </ul>
          )}
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground">
            <span>
              {playlist.item_count} {playlist.item_count === 1 ? 'item' : 'items'}
            </span>
            {kinds && <span>· {kinds} only</span>}
            {playlist.members.length > 1 && (
              <span className="flex items-center gap-1" aria-label={`Shared with ${playlist.members.length - 1}`}>
                ·
                {playlist.members.map((m) => (
                  <UserAvatar key={m.user_id} name={m.name} seed={m.user_id} url={m.avatar_url} size="xs" server={server} />
                ))}
              </span>
            )}
          </p>
          {/* Keys and remotes start on Play. */}
          <ActionRow
            startHere
            className="pt-1"
            buttons={[
              <Button key="play" size="lg" disabled={!playable.length} onClick={() => playNow(queueEntries())}>
                <Play className="fill-current" /> Play
              </Button>,
              <Button key="shuffle" size="lg" variant="secondary" disabled={!playable.length} onClick={() => void shuffle()}>
                <Shuffle /> Shuffle
              </Button>,
              offlineSupported() && entry(server)?.user?.can_download && playable.length > 0 && (
                <OfflineToggle key="offline" server={server} kind="playlist" id={playlist.id} title={playlist.name} video={playable.some((p) => p.kind !== 'track')} />
              ),
            ]}
            menu={<ItemMenuButton actions={headerActions} label="More actions" size="lg" />}
          />
        </div>
      </header>

      <p className="sr-only" aria-live="polite">
        {said}
      </p>
      {entries.length ? (
        <ol ref={list} className="relative flex flex-col gap-1" aria-label="Playlist">
          {entries.slice(0, shown).map((entry, index) => {
            const key = String(entry.entry_id)
            const floating = drag?.key === key
            const at = gapAt(key, index, entries.length)
            const gap = drag && <li aria-hidden className={GAP_CLASS} style={{ height: drag.height }} />
            const song = songs.get(entry.id)
            const line = [song?.artist, song?.album].filter(Boolean).join(' · ') || entry.year || null
            const by = entry.added_by !== me?.id && entry.added_by_name ? `Added by ${entry.added_by_name} · ${timeAgo(entry.entry_added_at)}` : null
            const length = entry.length ?? 0
            const quality = entry.kind === 'track' ? audioFormat(entry.audio_codec) : null
            const marks = (
              <>
                {entry.watched && !isMusic(entry.kind) && <TileBadge state="watched" inline row />}
                {keptOffline(server, entry.id) && <TileBadge state="offline" inline row />}
                {inStreamingLibrary(libraries, server, entry) && <TileBadge state="stream" inline row />}
              </>
            )
            const isNow = isCurrent(nowPlaying, { server, item: entry })
            const playingNow = isNow && !nowPlaying?.paused
            const RowIcon = playingNow ? Pause : Play
            return (
              <Fragment key={key}>
                {at.before && gap}
                <li
                  data-row={key}
                  onPointerDown={startDrag(key, index)}
                  style={floating ? { top: drag.top, height: drag.height } : undefined}
                  className={cn(
                    // As an album's tracks: one tinted strip per row, the playing one lighter.
                    'group/row relative flex items-center gap-1 rounded-lg pl-1 transition-colors select-none hover:bg-foreground/10',
                    isNow ? 'bg-surface-raised' : 'bg-surface/80',
                    // Its focus ring goes round the whole row (handle and Remove too), as an album track's does.
                    'has-[[data-act=play]:focus-visible]:bg-surface-raised has-[[data-act=play]:focus-visible]:outline-3 has-[[data-act=play]:focus-visible]:outline-offset-2 has-[[data-act=play]:focus-visible]:outline-[var(--ring)] has-[[data-act=play]:focus-visible]:outline-solid',
                    !floating && LIGHT_ROW,
                    floating && 'absolute inset-x-0 z-10 cursor-grabbing bg-surface-raised opacity-80 shadow-[0_12px_32px_-8px_rgb(0_0_0/0.7)] ring-1 ring-primary/50',
                  )}
                >
                  {editable && (
                    <span data-grip aria-hidden className="grid h-12 w-6 flex-none cursor-grab touch-none place-items-center text-muted-foreground active:cursor-grabbing">
                      <GripVertical className="size-4" />
                    </span>
                  )}
                  <ItemContextMenu actions={rowActions(entry, index)}>
                    <button
                      type="button"
                      data-act="play"
                      aria-pressed={isNow}
                      aria-label={`${playingNow ? 'Pause' : 'Play from here'}: ${entry.title}`}
                      onClick={() => !dragged.current && playNow(queueEntries(), index)}
                      onFocus={(e) => e.target.matches(':focus-visible') && feature(entry, server)}
                      onBlur={() => feature(null, server)}
                      // A real move onto it, not the list scrolling under a still pointer (a move of 0).
                      onPointerMove={(event) => (event.movementX || event.movementY) && event.pointerType === 'mouse' && feature(entry, server)}
                      onMouseLeave={() => feature(null, server)}
                      onKeyDown={(event) => {
                        if (!editable || !event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return
                        event.preventDefault()
                        event.stopPropagation()
                        shift(entry, index, event.key === 'ArrowUp' ? -1 : 1)
                      }}
                      className={cn(
                        'group flex min-w-0 flex-1 items-center gap-4 rounded-lg py-2 pr-4 text-left outline-none max-md:gap-2.5 max-md:pr-1',
                        !editable && 'pl-4',
                      )}
                    >
                      {/* The position, a play (or pause) icon on hover, focus and for what plays. */}
                      <span className="grid w-8 flex-none place-items-center text-muted-foreground tabular-nums">
                        <span className={cn(isNow ? 'hidden' : 'group-hover:hidden group-focus-visible:hidden')}>{index + 1}</span>
                        <RowIcon className={cn('size-4 fill-current text-primary', !isNow && 'hidden group-hover:block group-focus-visible:block')} aria-hidden />
                      </span>
                      <span className={cn('flex-none overflow-hidden rounded-md bg-surface-raised', entry.kind === 'track' ? 'size-12' : 'h-12 w-8')}>
                        {(entry.poster_url ?? entry.parent_id) != null && (
                          <ServerImg server={server} src={entry.poster_url ?? `/api/v1/items/${entry.parent_id}/images/poster?v=0`} width={48} alt="" className="size-full object-cover" />
                        )}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{entry.title}</span>
                        {/* On phones the marks and the length sit here: the first line is the title's. */}
                        <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
                          {phone && marks}
                          <span className="truncate">{[[phone && length >= 1 && formatDuration(length), line].filter(Boolean).join(' · '), by].filter(Boolean).join(' — ')}</span>
                        </span>
                      </span>
                      {!phone && marks}
                      {quality && (
                        <span className="hidden flex-none text-sm text-muted-foreground tabular-nums sm:block" title={audioDetails(entry.bitrate, entry.sample_rate, entry.audio_channels) || undefined}>
                          {quality}
                        </span>
                      )}
                      {!phone && length >= 1 && <span className="flex-none text-sm text-muted-foreground tabular-nums">{formatDuration(length)}</span>}
                    </button>
                  </ItemContextMenu>
                  {editable && (
                    <Button variant="ghost" size="icon" className="mr-1 size-8" data-act="remove" aria-label={`Remove ${entry.title}`} onClick={() => removeEntry(entry, index)}>
                      <X className="size-4" />
                    </Button>
                  )}
                </li>
                {at.after && gap}
              </Fragment>
            )
          })}
          {shown < entries.length && <li ref={sentinel} aria-hidden className="h-px" />}
        </ol>
      ) : (
        <p className="text-muted-foreground">{smart ? 'Nothing matches its rules right now.' : can(playlist.role, 'add') ? 'Nothing here yet. Use “Add to playlist…” in any title’s menu.' : 'Nothing here yet.'}</p>
      )}

      {dialog === 'rules' && playlist.rules && <RulesDialog server={server} id={playlist.id} rules={playlist.rules} onClose={() => setDialog(null)} onSaved={() => (setDialog(null), void load(), loadPlaylists(server))} />}
      {dialog === 'share' && <ShareDialog server={server} playlist={playlist} onClose={() => setDialog(null)} onChanged={() => void load()} />}
      {dialog === 'edit' && <EditDialog server={server} playlist={playlist} onClose={() => setDialog(null)} onSaved={() => (setDialog(null), void load(), loadPlaylists(server))} />}
      <AlertDialog open={dialog === 'leave' || dialog === 'delete'} onOpenChange={(open) => !open && setDialog(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{dialog === 'delete' ? `Delete ${playlist.name}?` : `Leave ${playlist.name}?`}</AlertDialogTitle>
            <AlertDialogDescription>
              {dialog === 'delete' ? 'It goes for everyone it’s shared with. The media stays in the libraries.' : `You won’t see it any more unless ${playlist.owner_name} shares it again.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() =>
                void (async () => {
                  try {
                    if (dialog === 'delete') await unwrap(client.DELETE('/api/v1/playlists/{id}', path))
                    else await unwrap(client.DELETE('/api/v1/playlists/{id}/members/{user_id}', { params: { path: { id, user_id: me!.id } } }))
                    loadPlaylists(server)
                    navigate('/playlists')
                  } catch (e) {
                    toast.error((e as Error).message)
                  }
                })()
              }
            >
              {dialog === 'delete' ? 'Delete' : 'Leave'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </article>
  )
}

const ROLE_OPTIONS = (Object.keys(ROLE_LABELS) as (keyof typeof ROLE_LABELS)[]).map((role) => ({ value: role, label: ROLE_LABELS[role] }))

/** Who it's shared with and how far they may change it; add someone from this server. */
function ShareDialog({ server, playlist, onClose, onChanged }: { server: string; playlist: Playlist; onClose: () => void; onChanged: () => void }) {
  const client = api(server)
  const path = { params: { path: { id: playlist.id } } }
  const [candidates, setCandidates] = useState<Schemas['ShareCandidate'][]>([])
  const [person, setPerson] = useState('')
  const [role, setRole] = useState('add')
  const [error, setError] = useState('')
  useEffect(() => {
    void unwrap(client.GET('/api/v1/playlists/{id}/candidates', path))
      .then(setCandidates)
      .catch(() => setCandidates([]))
  }, [playlist.members.length])
  async function act(work: Promise<unknown>) {
    setError('')
    try {
      await work
      onChanged()
    } catch (e) {
      setError((e as Error).message)
    }
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="p-8 sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="text-xl">Share {playlist.name}</DialogTitle>
          <DialogDescription>People on this server see it in their playlists. Each one gets what they may do.</DialogDescription>
        </DialogHeader>
        <ul className="flex flex-col gap-2" aria-label="Shared with">
          {playlist.members.map((m) => (
            <li key={m.user_id} className="flex items-center gap-3">
              <UserAvatar name={m.name} seed={m.user_id} url={m.avatar_url} size="sm" server={server} />
              <span className="min-w-0 flex-1 truncate">{m.name}</span>
              {m.role === 'owner' ? (
                <span className="text-sm text-muted-foreground">Owner</span>
              ) : (
                <>
                  <Choice aria-label={`What ${m.name} may do`} value={m.role} onChange={(value) => void act(unwrap(client.PUT('/api/v1/playlists/{id}/members', { ...path, body: { user_id: m.user_id, role: value } })))} options={ROLE_OPTIONS} />
                  <Button variant="ghost" size="icon" aria-label={`Stop sharing with ${m.name}`} onClick={() => void act(unwrap(client.DELETE('/api/v1/playlists/{id}/members/{user_id}', { params: { path: { id: playlist.id, user_id: m.user_id } } })))}>
                    <X />
                  </Button>
                </>
              )}
            </li>
          ))}
        </ul>
        {candidates.length > 0 ? (
          <form
            className="flex flex-wrap items-end gap-3 border-t border-border pt-5"
            onSubmit={(event) => {
              event.preventDefault()
              if (person) void act(unwrap(client.PUT('/api/v1/playlists/{id}/members', { ...path, body: { user_id: Number(person), role } }))).then(() => setPerson(''))
            }}
          >
            <Choice aria-label="Person" placeholder="Someone" value={person} onChange={setPerson} options={candidates.map((c) => ({ value: String(c.user_id), label: c.name }))} />
            <Choice aria-label="What they may do" value={role} onChange={setRole} options={ROLE_OPTIONS} />
            <Button type="submit" size="lg" disabled={!person}>
              <Share2 /> Share
            </Button>
          </form>
        ) : (
          <p className="border-t border-border pt-5 text-sm text-muted-foreground">Everyone on this server already has it.</p>
        )}
        {error && (
          <p className="text-sm text-danger" role="alert">
            {error}
          </p>
        )}
      </DialogContent>
    </Dialog>
  )
}

/** Name and description (manage); what it takes is the owner's. */
function EditDialog({ server, playlist, onClose, onSaved }: { server: string; playlist: Playlist; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(playlist.name)
  const [description, setDescription] = useState(playlist.description ?? '')
  const [kinds, setKinds] = useState<string[] | null>(playlist.allowed_kinds ?? null)
  const [error, setError] = useState('')
  const owner = playlist.role === 'owner'
  async function save() {
    setError('')
    try {
      await unwrap(
        api(server).PATCH('/api/v1/playlists/{id}', {
          params: { path: { id: playlist.id } },
          body: { name, description, ...(owner && playlist.kind !== 'smart' ? (kinds ? { allowed_kinds: kinds } : { any_kind: true }) : {}) },
        }),
      )
      onSaved()
    } catch (e) {
      setError((e as Error).message)
    }
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="p-8 sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="text-xl">Edit details</DialogTitle>
        </DialogHeader>
        <form
          className="flex flex-col gap-5"
          onSubmit={(event) => {
            event.preventDefault()
            void save()
          }}
        >
          <Input value={name} onChange={(event) => setName(event.target.value)} aria-label="Name" maxLength={100} required className="h-11" />
          <Textarea
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            aria-label="Description"
            placeholder="What it’s for (optional)"
            maxLength={1000}
            rows={3}
          />
          {owner && playlist.kind !== 'smart' && <KindPicker value={kinds} onChange={setKinds} />}
          {error && (
            <p className="text-sm text-danger" role="alert">
              {error}
            </p>
          )}
          <div className="flex gap-3">
            <Button type="submit" size="lg" disabled={!name.trim()}>
              Save
            </Button>
            <Button type="button" variant="ghost" size="lg" onClick={onClose}>
              Cancel
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** A smart playlist's rules, edited with their live answer. */
function RulesDialog({ server, id, rules, onClose, onSaved }: { server: string; id: number; rules: SmartRules; onClose: () => void; onSaved: () => void }) {
  const [value, setValue] = useState(rules)
  const [error, setError] = useState('')
  async function save() {
    setError('')
    try {
      await unwrap(api(server).PATCH('/api/v1/playlists/{id}', { params: { path: { id } }, body: { rules: value } }))
      onSaved()
    } catch (e) {
      setError((e as Error).message)
    }
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="p-8 sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-xl">Its rules</DialogTitle>
          <DialogDescription>What fills this playlist, for everyone it’s shared with, as each of them may see it.</DialogDescription>
        </DialogHeader>
        <RuleEditor server={server} value={value} onChange={setValue} />
        {error && (
          <p className="text-sm text-danger" role="alert">
            {error}
          </p>
        )}
        <div className="flex gap-3">
          <Button size="lg" onClick={() => void save()}>
            Save
          </Button>
          <Button variant="ghost" size="lg" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
