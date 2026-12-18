import type { Schemas } from '@lithium/api-client'
import RecapButton from '@/components/assistant/RecapButton'
import { Description } from '@/components/Description'
import { offlineReady } from '@/lib/offline/catalog'
import { unreachable } from '@/lib/offline/progress'
import { useComeback, useReachable } from '@/lib/reachability'
import { keptOffline } from '@/lib/offline/actions'
import { type ApiError, bestCopy, CHILDREN_HEADING, coverShape, episodeCode, formatBytes, formatDuration, formatRuntime, isPlayable, nextUpLabel as nextUpText, needsRecap, pickEpisode, SOUND_KINDS, titleFacts, unwrap, versionLabel, watchedLabel } from '@lithium/core'
import { Cast, Check, Clock, Download, FolderInput, Gauge, HardDriveDownload, Heart, Info, Layers, ListChecks, ListEnd, ListPlus, MicVocal, Pencil, Play, Radio, RefreshCw, RotateCcw, ShieldCheck, Shuffle, SlidersHorizontal, TriangleAlert, UsersRound, Wrench } from 'lucide-react'
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useParams, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import CastRow from '@/components/CastRow'
import AlbumGrid from '@/components/title/AlbumGrid'
import SelectionBar from '@/components/SelectionBar'
import { SelectionContext, useSelection } from '@/lib/selection'
import SeasonList from '@/components/title/SeasonList'
import TileBadge from '@/components/TileBadge'
import EditMetadataDialog from '@/components/title/EditMetadataDialog'
import TitleHeader, { Facts, TitleHeaderSkeleton } from '@/components/title/TitleHeader'
import TrackList, { audioDetails, audioFormat } from '@/components/title/TrackList'
import SoundsLike from '@/components/title/SoundsLike'
import { soundActions } from '@/lib/sonic'
import { copyActions, ItemMenuButton, type MenuAction, PlayMenuButton, playlistActions, queueActions } from '@/components/ItemMenu'
import { playMenu } from '@/lib/playMenu'
import FixMatchDialog from '@/components/FixMatchDialog'
import { askMove } from '@/components/MoveDialog'
import FocusBackdrop from '@/components/FocusBackdrop'
import CastButton, { castPickerOpen } from '@/components/CastButton'
import { CopyToServerButton } from '@/components/CopyToServerDialog'
import DownloadButton from '@/components/DownloadButton'
import { useOfflineToggle } from '@/components/OfflineToggle'
import KeepCopyDialog from '@/components/KeepCopyDialog'
import MediaPlayer from '@/components/MediaPlayer'
import { type PaletteItem, rememberTitle, usePaletteCommands } from '@/lib/commandPalette'
import { useLibraries } from '@/lib/libraries'
import { moveTargets } from '@/lib/moveTitles'
import AddToCollectionDialog from '@/components/collections/AddToCollectionDialog'
import PartOf from '@/components/collections/PartOf'
import { canDownload, download } from '@/lib/mediaDownloads'
import NotHere from '@/components/NotHere'
import { ServerDownState } from '@/components/ServerDown'
import StreamButton from '@/components/StreamButton'
import type { PlayerEpisodes, PlayerMeta, PlayerNext } from '@/components/player/types'
import PosterTile from '@/components/PosterTile'
import { UpcomingOf } from '@/components/NextAiring'
import ScoreChips from '@/components/ScoreChips'
import PlayWithDialog, { type PlayChoices } from '@/components/PlayWithDialog'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { useArtworkTheme } from '@/hooks/useArtworkTheme'
import { useFocusArtwork } from '@/hooks/useFocusArtwork'
import { useEvents } from '@/lib/events'
import { useTitle } from '@/lib/head'
import { jobOff } from '@/lib/jobs'
import { useKeep, useSaved } from '@/lib/pageMemory'
import { ServerImg } from '@/lib/image'
import { showMediaInfo } from '@/components/MediaInfoDialog'
import { linkActions } from '@/components/ShareLinkDialog'
import TogetherButton from '@/components/TogetherButton'
import { startTogether, together, togetherOpen } from '@/lib/together'
import { addToQueue, type Entry, isCurrent, isMusic, isQueueable, playableOf, playNext, playNow, queue as playQueue, toEntries } from '@/lib/queue'
import { Link, useNav } from '@/lib/nav'
import { builtinEntry, builtinKinds, builtins, toggleBuiltin } from '@/lib/playlists'
import MonitorSwitch from '@/components/MonitorSwitch'
import { absolute, api, isAdminOf, inUse, servers, useServers } from '@/lib/servers'
import TrailerPlayer from '@/components/TrailerPlayer'
import { assistantInfo, assistantReady } from '@/lib/assistant'
import { usePhone } from '@/lib/phone'
import { streamLine } from '@/lib/stream'
import { childRef, latest, type MergedChild, mergeChildren, parseRef, providerRef, type Source, titleRef, watchedAnywhere } from '@/lib/titles'
import { keyboardOrTv } from '@/lib/focusFirstMedia'
import { cn } from '@/lib/utils'
import { noteWatchState } from '@/lib/watchState'

type Item = Schemas['Item']
type ItemDetail = Schemas['ItemDetail']
/** A file this title can play from: on one of the person's servers, or a linked one (`file.server`). */
type PageCopy = Source & { file: ItemDetail['files'][number]; linked: boolean; reachable: boolean; width?: number | null; height?: number | null; hdr: boolean; label: string }
/** What the player starts with when chosen before playing (see MediaPlayer `initial`). */
type Initial = Partial<PlayChoices> & { fromServer?: boolean }

// One page instance per title, so moving between titles (show → season) transitions too.
export const keyByFullPath = true

/** How the Details name the fields an admin set by hand. */
const LOCKED_NAMES: Record<string, string> = { title: 'title', sort_title: 'sort order', year: 'year', air_date: 'release date', overview: 'summary', tagline: 'tagline', genres: 'genres', studios: 'studios' }

/** Kinds a provider id names first: a lookup that also finds other kinds keeps these. */
const TOP_LEVEL = ['movie', 'show', 'artist', 'album', 'video']

/** The children of every source, merged by number; a server that fails is left out. */
async function childrenOf(sources: Source[]): Promise<MergedChild[]> {
  const lists = await Promise.all(
    sources.map(async ({ server, item }) => ({
      server,
      items: await unwrap(api(server).GET('/api/v1/items/{id}/children', { params: { path: { id: item.id } } })).catch((): Item[] => []),
    })),
  )
  return mergeChildren(lists)
}

/**
 * The copies of a title on every signed-in server, in server order: the item of an `s-` reference,
 * else the items carrying the provider id, then their season and episode by number.
 */
async function resolve(ref: string): Promise<Source[]> {
  const parsed = parseRef(ref)
  if (!parsed) return []
  if (parsed.by === 'server') {
    try {
      return [{ server: parsed.server, item: await unwrap(api(parsed.server).GET('/api/v1/items/{id}', { params: { path: { id: parsed.id } } })) }]
    } catch (e) {
      if ((e as ApiError).status === 404) return []
      throw e
    }
  }
  const keys = servers.get().filter(inUse).map((s) => s.key)
  const found = await Promise.all(
    keys.map((server) =>
      unwrap(api(server).GET('/api/v1/items/lookup', { params: { query: { [parsed.provider]: parsed.id } } })).then(
        (items) => items.map((item): Source => ({ server, item })),
        (): Source[] => [],
      ),
    ),
  )
  // shortcut: TMDB numbers movies and shows separately, so one id can name both; the first top-level
  // kind wins. Carrying the kind in the reference would settle it.
  const kind = (found.flat().find((s) => TOP_LEVEL.includes(s.item.kind)) ?? found.flat()[0])?.item.kind
  let sources = found.flat().filter((s) => s.item.kind === kind)
  if (parsed.season !== undefined) sources = (await childrenOf(sources)).find((c) => c.index === parsed.season)?.sources ?? []
  if (parsed.episode !== undefined) sources = (await childrenOf(sources)).find((c) => c.index === parsed.episode)?.sources ?? []
  return sources
}

/** An episode's place in its show: the merged season, and the episode after it (the next season's first after a finale). */
type Series = { show: string; showTo: string; season: number | null; episodes: MergedChild[]; next: MergedChild | null; nextSeason: number | null }

async function seriesOf(from: string, episode: ItemDetail): Promise<Series | null> {
  const get = (id: number) => unwrap(api(from).GET('/api/v1/items/{id}', { params: { path: { id } } }))
  if (episode.kind !== 'episode' || episode.parent_id == null) return null
  const season = await get(episode.parent_id)
  if (season.parent_id == null) return null
  const show = await get(season.parent_id)
  const ref = providerRef(show)
  const shows = (ref ? await resolve(ref) : []).filter((s) => s.item.kind === 'show')
  const seasons = await childrenOf(shows.length ? shows : [{ server: from, item: show }])
  const at = seasons.findIndex((s) => s.index === season.index_number)
  const episodes = await childrenOf(at >= 0 ? seasons[at]!.sources : [{ server: from, item: season }])
  let next = episodes[episodes.findIndex((e) => e.index === episode.index_number) + 1] ?? null
  let nextSeason = season.index_number ?? null
  if (!next && at >= 0) {
    // After a finale: the next season's first episode (specials, season 0, aren't next).
    const following = seasons.slice(at + 1).find((s) => (s.index ?? 0) > 0)
    if (following) {
      next = (await childrenOf(following.sources))[0] ?? null
      nextSeason = following.index
    }
  }
  return { show: show.title, showTo: `/title/s-${encodeURIComponent(from)}-${show.id}`, season: season.index_number ?? null, episodes, next, nextSeason }
}

/** What can be downloaded: titles (their file) and collections (a ZIP). */
type TitleMemory = { sources: Source[]; item: ItemDetail | null; children: MergedChild[]; nextUp: MergedChild | null; seasonOf: number | null; artist: string | null }

const downloadable = ['movie', 'episode', 'video', 'track', 'show', 'season', 'artist', 'album']

export default function Page() {
  const ref = useParams().ref ?? ''
  const parsed = parseRef(ref)
  /** What the tile that opened the page showed (PosterTile): its cover is shaped as that while it loads. */
  const openedAs = (useLocation().state as { kind?: string } | null)?.kind
  const navigate = useNav()
  // A title of one server: when that server doesn't answer, the page says so, and loads once it's back.
  const refServer = parsed?.by === 'server' ? parsed.server : null
  const refServerUp = useReachable(refServer ?? '')
  const back = useComeback(refServer ? [refServer] : [])
  // The ♥ and Later buttons, and the menus' labels, follow what's in Favorites and Later.
  builtins.use()
  const playingMusic = playQueue.use()
  const [params, setParams] = useSearchParams()
  const signedIn = useServers()
  /** Episode thumbnails by reference, so opening a row moves its picture. */
  // Back to a title: as it was, then refreshed in place (a season's next episode may have changed).
  const saved = useSaved<TitleMemory>('title')
  /** This title on every server that has it; details come from the first. */
  const [sources, setSources] = useState<Source[]>(saved?.sources ?? [])
  const [item, setItem] = useState<ItemDetail | null>(saved?.item ?? null)
  /** Edits made here: a load that was on its way during one holds what the title was before it, and asks again. */
  const edits = useRef(0)
  const editItem: typeof setItem = (next) => {
    edits.current++
    setItem(next)
  }
  const [children, setChildren] = useState<MergedChild[]>(saved?.children ?? [])
  /** How many children are on their way (an artist's albums, a show's seasons), for placeholders. */
  const [childrenComing, setChildrenComing] = useState(0)
  const [playing, setPlaying] = useState<{ item: ItemDetail; fileId?: number; streams?: boolean; server: string; series?: Series | null; initial?: Initial; paused?: boolean; quiet?: boolean } | null>(null)
  // The next episode, from "Up next" or the end screen: its player opens with the controls hidden.
  const quietNext = useRef(false)
  const [keeping, setKeeping] = useState(false)
  /** The copy whose tracks "Play with…" asks about. */
  const [playWith, setPlayWith] = useState<PageCopy | null>(null)
  const [notFound, setNotFound] = useState(false)
  const [rating, setRating] = useState({ content_rating: '', min_age: '' })
  const [matchOpen, setMatchOpen] = useState(false)
  const [trailer, setTrailer] = useState(false)
  const [ratingOpen, setRatingOpen] = useState(false)
  const [editing, setEditing] = useState(false)
  const [collecting, setCollecting] = useState(false)
  const [collectionsVersion, setCollectionsVersion] = useState(0)
  /** For shows and seasons: the episode to play next (in progress, else first unwatched, else first). */
  const [nextUp, setNextUp] = useState<MergedChild | null>(saved?.nextUp ?? null)
  const [seasonOf, setSeasonOf] = useState<number | null>(saved?.seasonOf ?? null)
  const server = sources[0]?.server ?? ''
  const id = item?.id ?? 0
  /** Item management acts on the first copy: only its server's admins see it. */
  const isAdmin = isAdminOf(signedIn.find((s) => s.key === server))
  const watched = watchedAnywhere(sources)
  // Phones keep the main buttons in view; the others go to the ⋯ menu.
  const phone = usePhone()
  assistantInfo.use()
  const resumable = latest(sources)

  useTitle(`${item?.title ?? 'Item'} · Lithium`)
  useArtworkTheme(item?.colors)
  // An album or season focused here tints the page with its colours (its backdrop stays the page's).
  const { feature } = useFocusArtwork()
  // The palette's Recent.
  useEffect(() => {
    if (!item || !server) return
    const kind = item.kind.charAt(0).toUpperCase() + item.kind.slice(1)
    rememberTitle({ ref, title: item.title, hint: [kind, item.year].filter(Boolean).join(' · '), poster: item.poster_url, server, id: item.id, kind: item.kind })
  }, [item?.id, server])

  const playable = !!item && isPlayable(item.kind)
  // A group joined elsewhere (a code, an invite) opened this title: it plays where the group is.
  const joinedHere = togetherOpen.use()
  useEffect(() => {
    if (!item || !joinedHere) return
    const copy = sources.find((s) => s.server === joinedHere.server && s.item.id === joinedHere.itemId)
    const group = together.get()?.group
    if (!copy || !group) return
    togetherOpen.set(null)
    void playSource(copy, false, undefined, undefined, group).catch(failed)
  }, [item?.id, joinedHere])
  const { libraries: allLibraries } = useLibraries()
  // Offline pills follow what this device keeps.
  offlineReady.use()
  /** A copy in a streaming library. */
  const isStream = (s: Source) => allLibraries.find((l) => l.server === s.server && l.id === s.item.library_id)?.source === 'indexers'
  /** Every file this title plays from: each of the person's own (not streaming) copies, a linked server's files among them. */
  const [copies, setCopies] = useState<PageCopy[]>([])
  useEffect(() => {
    if (!item || !playable) return setCopies([])
    let live = true
    const own = sources.filter((s) => !isStream(s))
    void Promise.all(
      own.map((s) => (s.server === server && s.item.id === item.id ? Promise.resolve(item) : unwrap(api(s.server).GET('/api/v1/items/{id}', { params: { path: { id: s.item.id } } })).catch(() => null))),
    ).then((details) => {
      if (!live) return
      setCopies(
        details.flatMap((detail, i) =>
          (detail?.files ?? []).map((file) => ({
            ...own[i]!,
            file,
            linked: !!file.server,
            reachable: file.reachable,
            width: file.width,
            height: file.height,
            hdr: file.hdr,
            label: `${file.server ?? (signedIn.find((x) => x.key === own[i]!.server)?.name || 'this server')} · ${versionLabel({ width: file.width, height: file.height, hdr: file.hdr ? 'HDR' : null }, file.size) || 'unknown quality'}`,
          })),
        ),
      )
    })
    return () => {
      live = false
    }
  }, [item, sources, allLibraries])
  const best = bestCopy(copies)
  const ratable = !!item && ['movie', 'show'].includes(item.kind)
  // A title here only through a linked server takes its info from there: fixed on that server.
  const matchable = !!item && ['movie', 'show', 'artist', 'album'].includes(item.kind) && item.metadata_status !== 'linked'
  const facts = item ? titleFacts(item, children.length) : []
  const childrenHeading = CHILDREN_HEADING[item?.kind ?? ''] ?? 'Contents'
  // An artist's albums, a show's seasons: tiles that can be selected (an album's songs and a season's episodes are rows).
  const tiles = children.length > 0 && item?.kind !== 'album' && item?.kind !== 'season'
  const selection = useSelection(tiles ? children.map((child) => child.sources[0]!) : [])
  /** An album's tracks, each on the album's server when it has a copy there. */
  /** An album's artist: under its title, and for the queue's "Artist · Album" line. */
  const [artist, setArtist] = useState<string | null>(saved?.artist ?? null)
  useKeep<TitleMemory>('title', { sources, item, children, nextUp, seasonOf, artist })
  useEffect(() => {
    if (item?.kind !== 'album' || item.parent_id == null) return
    void unwrap(api(server).GET('/api/v1/items/{id}', { params: { path: { id: item.parent_id } } })).then((found) => setArtist(found.title), () => {})
  }, [item?.id, server])
  /** An album's tracks, each on the album's server when it has a copy there. */
  const queue: Entry[] = useMemo(
    () =>
      item?.kind === 'album'
        ? children.flatMap((child) => {
            const copy = child.sources.find((s) => s.server === server) ?? child.sources[0]!
            return toEntries(copy.server, [copy.item], { album: item.title, albumId: copy.server === server ? item.id : null, artist, artistId: item.parent_id, poster: item.poster_url })
          })
        : [],
    [children, item, server, artist],
  )
  const playAlbum = (index: number) => playNow(queue, index)
  /** Everything an artist, album or video holds, from the first server that has it. */
  const loadPlayable = (shuffle: boolean) => playableOf(server, { item: id }, shuffle)
  // The header's Play and Shuffle: same loading as the menu, so an empty result or an error says so.
  const [playAll, shuffleAll] = queueActions(loadPlayable, { shuffle: true })
  /** Saves a title's file (or a collection's ZIP) through the browser. */
  const startDownload = (on: string, itemId: number) => download(on, itemId).catch((e: Error) => toast.error(`Couldn’t download: ${e.message}`))
  const trackActions = (entry: Entry, index: number): MenuAction[] => [
    { label: 'Play', icon: Play, onSelect: () => playAlbum(index) },
    { label: 'Play next', icon: ListPlus, onSelect: () => playNext([{ ...entry, key: `${entry.key}+${Date.now()}` }]) },
    { label: 'Add to queue', icon: ListEnd, onSelect: () => addToQueue([{ ...entry, key: `${entry.key}+${Date.now()}` }]) },
    ...(item?.parent_id != null ? [{ label: 'Go to artist', icon: MicVocal, onSelect: () => navigate(`/title/s-${server}-${item.parent_id}`), group: true }] : []),
    ...soundActions(entry.server, entry.item),
    ...playlistActions(entry.item, entry.server),
    ...(canDownload(entry.server) && entry.item.can_download ? [{ label: 'Download', icon: Download, onSelect: () => void startDownload(entry.server, entry.item.id), group: true }] : []),
    ...copyActions(entry.server, entry.item),
    { label: 'Media info', icon: Info, onSelect: () => showMediaInfo(entry.server, entry.item.id), group: true },
  ]
  // A stream has no file to send to another screen (yet).
  const castable = !!item && playable && item.kind !== 'track' && item.files.length > 0
  /** The copy a linked server can complete (an admin's server: the item says so). */
  const copyable = sources.find((s) => s.item.can_copy)
  const keepable = !!item && downloadable.includes(item.kind) && item.can_download
  const offline = useOfflineToggle({ server, kind: 'item', id: item?.id ?? 0, title: item?.title ?? '', video: !!item && !isMusic(item.kind) })
  const itemLibrary = item ? allLibraries.find((l) => l.server === server && l.id === item.library_id) : undefined
  // Collections hold a movie, show or video library's own titles.
  const collectable = !!item && item.parent_id == null && ['movies', 'shows', 'other'].includes(itemLibrary?.kind ?? '')
  /** The header's one "⋯": queueing for music and videos, then the admin's info tools. */
  const headerActions: MenuAction[] = !item
    ? []
    : [
        ...(isQueueable(item.kind) ? queueActions(loadPlayable).slice(1) : []),
        ...(SOUND_KINDS.includes(item.kind) && item.id > 0 ? soundActions(server, item) : []),
        // On phones these leave the button row for the menu (see the header's actions).
        ...(phone && !isMusic(item.kind) ? [{ label: watchedLabel(watched, playable), icon: Check, onSelect: () => void setWatched(!watched), group: true }] : []),
        ...(phone && downloadable.includes(item.kind) && item.can_download ? [{ label: 'Download', icon: Download, onSelect: () => void startDownload(server, item.id), group: true }] : []),
        ...(phone && keepable ? offline.actions : []),
        ...(phone && copyable ? copyActions(copyable.server, copyable.item) : []),
        ...(item.kind === 'album' && item.parent_id != null ? [{ label: 'Go to artist', icon: MicVocal, onSelect: () => navigate(`/title/s-${server}-${item.parent_id}`) }] : []),
        ...playlistActions(item, server, { builtin: phone || !builtinKinds.includes(item.kind) || item.kind === 'track' }),
        ...(isAdmin && matchable
          ? [
              { label: 'Fill in missing info', icon: RefreshCw, onSelect: () => void refreshMetadata('missing'), group: true },
              { label: 'Replace all info', icon: RefreshCw, onSelect: () => void refreshMetadata('replace') },
              { label: 'Fix match…', icon: Wrench, onSelect: () => setMatchOpen(true), group: true },
              ...(ratable ? [{ label: 'Change rating…', icon: ShieldCheck, onSelect: () => setRatingOpen(true) }] : []),
            ]
          : []),
        ...(isAdmin && !['station', 'mix'].includes(item.kind) ? [{ label: 'Edit info…', icon: Pencil, onSelect: () => setEditing(true), group: !matchable }] : []),
        ...(isAdmin && collectable ? [{ label: 'Add to collection…', icon: Layers, onSelect: () => setCollecting(true), group: true }] : []),
        ...(isAdmin && moveTargets(allLibraries, server, [item]).length ? [{ label: 'Move to library…', icon: FolderInput, onSelect: () => askMove(server, [item]), group: !collectable }] : []),
        ...(isAdmin && !item.stream && item.id > 0 && ['movie', 'show', 'season', 'episode'].includes(item.kind)
          ? [
              { label: 'Optimize for phones', icon: Gauge, onSelect: () => void optimize('phone'), group: true },
              { label: 'Optimize for TVs', icon: Gauge, onSelect: () => void optimize('tv') },
            ]
          : []),
        ...(!item.stream && ['movie', 'episode', 'video'].includes(item.kind) && item.files.length > 0 ? [{ label: 'Watch together', icon: UsersRound, onSelect: () => void watchTogether(), group: true }] : []),
        ...(isAdmin && item.stream && ['movie', 'episode'].includes(item.kind) ? [{ label: 'Keep a copy…', icon: HardDriveDownload, onSelect: () => setKeeping(true), group: true }] : []),
        { label: 'Media info', icon: Info, onSelect: () => showMediaInfo(server, item.id), group: true },
        ...(item.id > 0 ? linkActions(server, `/title/s-${server}-${item.id}`, item.title) : []),
      ]
  /** Play (the person's own copies), and "Stream from…" for the streaming ones (the main button only without an own copy). */
  function playButtons(copies: Source[], label: string) {
    const own = copies.filter((c) => !isStream(c))
    const streams = copies.filter(isStream)
    return [
      own.length > 0 && <PlayMenuButton key="play" label={label} onPlay={() => resumeOrPlay(own)} actions={playActions} />,
      streams.length > 0 && <StreamButton key="stream" copies={streams} primary={!own.length} onPick={(copy) => resumeOrPlay([copy])} />,
    ]
  }

  /** A show's or season's episodes in order: a season's own, else those of `season` (the first regular one by default). */
  async function episodesOf(season?: MergedChild): Promise<MergedChild[]> {
    if (item?.kind === 'season') return children
    const regular = children.filter((c) => (c.index ?? 0) > 0)
    const chosen = season ?? regular[0] ?? children[0]
    return chosen ? childrenOf(chosen.sources) : []
  }
  const failed = (e: Error) => void toast.error(`Couldn’t play it: ${e.message}`)
  const show = item?.kind === 'show' || item?.kind === 'season'
  const kept = playable ? sources.find((s) => keptOffline(s.server, s.item.id)) : undefined
  /** The Play button's ▾: the other ways to play this title. */
  const playActions: MenuAction[] = !item
    ? []
    : playMenu({
        fromStart: playable ? (resumable ? () => play(sources, true) : null) : nextUp && latest(nextUp.sources) ? () => play(nextUp.sources, true) : null,
        firstEpisode: show && children.length ? () => void episodesOf().then((eps) => { const first = eps.find((e) => (e.index ?? 0) > 0) ?? eps[0]; if (first) play(first.sources, true) }, failed) : null,
        randomEpisode: show && children.length
          ? () => {
              const regular = children.filter((c) => (c.index ?? 0) > 0)
              const pick = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)]
              void episodesOf(item.kind === 'show' ? pick(regular.length ? regular : children) : undefined).then((eps) => { const episode = pick(eps); if (episode) play(episode.sources, true) }, failed)
            }
          : null,
        copies: copies.map((c) => ({ label: c.label, best: c === best, reachable: c.reachable, linked: c.linked, play: () => void playSource(c, false, c.file.id) })),
        playWith: playable && best ? () => setPlayWith(best) : null,
        fromServer: kept ? () => void playSource(kept, false, undefined, { fromServer: true }) : null,
        playOn: castable ? () => castPickerOpen.set('page') : null,
        trailer: item.trailer ? () => setTrailer(true) : null,
      })

  /** The header's main button: the album, the title (resumed), or a show's next episode. */
  function primaryPlay() {
    if (item?.kind === 'album' && queue.length) playAlbum(0)
    else if (item?.kind === 'artist') playAll!.onSelect()
    else if (playable) resumeOrPlay(sources)
    else if (nextUp) resumeOrPlay(nextUp.sources)
  }

  // A tile's menu sends its action here (`?do=play|start|fix`) once the title is loaded.
  const action = params.get('do')
  useEffect(() => {
    if (!action || !item) return
    setParams((current) => {
      const next = new URLSearchParams(current)
      next.delete('do')
      return next
    }, { replace: true })
    if (action === 'play') primaryPlay()
    else if (action === 'start') play(sources, true)
    else if (action === 'fix' && isAdmin) setMatchOpen(true)
  }, [action, item?.id, nextUp])
  const nextUpLabel = nextUp ? nextUpText(nextUp, item?.kind === 'season' ? item.index_number : seasonOf) : ''
  const resumeLabel = resumable ? `Resume from ${formatDuration(resumable.item.position)}` : 'Play'

  // The command palette's "what's open": this title's commands, named after it.
  const paletteItems: PaletteItem[] = []
  if (item) {
    const t = item.title
    const cmd = (key: string, label: string, icon: PaletteItem['icon'], run: () => unknown): PaletteItem => ({ id: `page:${key}`, group: t, label, icon, run })
    if (item.kind === 'artist' || (item.kind === 'album' && queue.length)) {
      paletteItems.push(cmd('play', `Play ${t}`, Play, primaryPlay))
      if (shuffleAll) paletteItems.push(cmd('shuffle', `Shuffle ${t}`, Shuffle, shuffleAll.onSelect))
    } else if (playable) {
      paletteItems.push(cmd('play', resumable ? `Resume ${t} from ${formatDuration(resumable.item.position)}` : `Play ${t}`, Play, () => resumeOrPlay(sources)))
      if (resumable) paletteItems.push(cmd('start', `Play ${t} from the beginning`, RotateCcw, () => play(sources, true)))
      if (best) paletteItems.push(cmd('play-with', `Play ${t} with…`, SlidersHorizontal, () => setPlayWith(best)))
    } else if (nextUp) {
      paletteItems.push(cmd('next-up', nextUpLabel, Play, () => resumeOrPlay(nextUp.sources)))
    }
    // The header's menu: queueing, Favorites and Later, playlists, and the admin's info tools.
    paletteItems.push(...headerActions.map((a) => cmd(a.label, a.label, a.icon, a.onSelect)))
    if (!isMusic(item.kind)) paletteItems.push(cmd('watched', watchedLabel(watched, playable), Check, () => void setWatched(!watched)))
    if (playable && item.kind !== 'track') paletteItems.push(cmd('cast', 'Play on…', Cast, () => castPickerOpen.set('page')))
    const library = allLibraries.find((l) => l.server === server && l.id === item.library_id)
    if (isAdmin && library) {
      paletteItems.push(
        cmd('scan', `Scan ${library.name}`, RefreshCw, () =>
          unwrap(api(server).POST('/api/v1/libraries/{id}/scan', { params: { path: { id: library.id } } })).then(() => toast(`Scanning ${library.name}.`)),
        ),
      )
    }
  }
  usePaletteCommands('title', item?.title ?? '', paletteItems)

  // Set once known, not cleared first: a page shown again keeps its button until the new one is there.
  async function findNextUp(kind: Item['kind'], kids: MergedChild[]) {
    if (kind === 'season') return setNextUp(pickEpisode(kids))
    if (kind !== 'show') return
    const unwatched = (season: MergedChild) => season.sources.some((s) => (s.item.unwatched_count ?? 0) > 0)
    const season = kids.find((s) => unwatched(s) && (s.index ?? 0) > 0) ?? kids.find((s) => (s.index ?? 0) > 0) ?? kids[0]
    if (!season) return setNextUp(null)
    const episodes = await childrenOf(season.sources)
    setSeasonOf(season.index)
    setNextUp(pickEpisode(episodes))
  }

  async function load(): Promise<void> {
    const before = edits.current
    try {
      let found = await resolve(ref)
      // Matched again as something else: this address named its old match, but the copy shown is still there.
      if (!found.length && sources[0]) found = await resolve(`s-${sources[0].server}-${sources[0].item.id}`)
      const first = found[0]
      if (!first) return setNotFound(true)
      setNotFound(false)
      const loaded = await unwrap(api(first.server).GET('/api/v1/items/{id}', { params: { path: { id: first.item.id } } }))
      if (edits.current !== before) return load()
      // A song has no page of its own: its album's.
      if (loaded.kind === 'track' && loaded.parent_id != null) return void navigate(`/title/s-${first.server}-${loaded.parent_id}`, { replace: true })
      setSources(found)
      setItem(loaded)
      const withChildren = found.filter((s) => s.item.child_count)
      // Placeholders only on a page that has none of them yet: one shown again keeps its own until replaced.
      if (!children.length) setChildrenComing(Math.max(0, ...withChildren.map((s) => s.item.child_count ?? 0)))
      const kids = withChildren.length ? await childrenOf(withChildren).finally(() => setChildrenComing(0)) : []
      setChildren(kids)
      await findNextUp(loaded.kind, kids)
    } catch (e) {
      if ((e as ApiError).status === 404) setNotFound(true)
      else if (!unreachable(e)) throw e
    }
  }

  /**
   * Plays one copy: file `fileId`, else its first (the best one the server can reach), from its
   * resume position unless `fromStart`; a watch-together group's title from where the group is.
   */
  async function playSource({ server: from, item: target }: Source, fromStart = false, fileId?: number, initial?: Initial, group?: { position: number; playing: boolean }) {
    const detail = await unwrap(api(from).GET('/api/v1/items/{id}', { params: { path: { id: target.id } } }))
    const file = detail.files.find((f) => f.id === fileId) ?? detail.files[0]
    // A streaming library's title has no file: it streams (see MediaPlayer `streams`).
    if (!file && !detail.stream) return void toast.error('This item has no file to play.')
    const position = group ? group.position : fromStart ? 0 : detail.position
    setPlaying({ item: { ...detail, position }, fileId: file?.id, streams: !file, server: from, initial, paused: group && !group.playing, quiet: quietNext.current })
    quietNext.current = false
    if (detail.kind !== 'episode') return
    const series = await seriesOf(from, detail).catch(() => null)
    setPlaying((current) => (current?.item.id === detail.id && current.server === from ? { ...current, series } : current))
  }

  /** Another episode from the player: this server's copy when it has one, else the usual choice. */
  function playEpisode(child: MergedChild, quiet = false) {
    quietNext.current = quiet
    const here = child.sources.find((s) => s.server === playing?.server)
    if (here) void playSource(here)
    else play(child.sources)
  }

  /** Plays at once: the best of the person's own copies (see `bestCopy`), a stream only without one. */
  function play(all: Source[], fromStart = false) {
    const own = all.filter((s) => !isStream(s))
    const pick = bestCopy(copies.filter((c) => own.some((s) => s.server === c.server && s.item.id === c.item.id)))
    if (pick) return void playSource(pick, fromStart, pick.file.id)
    const first = own[0] ?? all[0]
    if (first) void playSource(first, fromStart)
  }

  /** Resumes the copy last played, else plays (asking which copy when there are several). */
  function resumeOrPlay(all: Source[]) {
    const resume = latest(all)
    if (resume) void playSource(resume)
    else play(all)
  }

  /** Watched (or not) on every server that has it. */
  async function setWatched(value: boolean) {
    await Promise.all(
      sources.map(({ server: on, item: copy }) => {
        const path = { params: { path: { id: copy.id } } }
        return unwrap(value ? api(on).PUT('/api/v1/items/{id}/watched', path) : api(on).DELETE('/api/v1/items/{id}/watched', path)).then((changed) => noteWatchState(on, changed))
      }),
    )
    await load()
  }

  /** Where a season, episode or other child opens: merged by number under a provider reference, else on its server. */
  function childLink(child: MergedChild): string {
    const { server: on, item: copy } = child.sources[0]!
    const base = ref.split('~')[0]!
    if (parsed?.by === 'provider' && child.index != null) {
      if (item?.kind === 'show') return childRef(base, child.index)
      if (item?.kind === 'season' && parsed.season !== undefined) return childRef(base, parsed.season, child.index)
    }
    return ['season', 'episode', 'track'].includes(copy.kind) ? `s-${on}-${copy.id}` : titleRef(copy, on)
  }

  /** Starts a group on this title (from where the person left it) and plays it. */
  async function watchTogether() {
    if (!item) return
    const own = sources.find((s) => s.server === server && s.item.id === item.id) ?? sources[0]
    if (!own) return
    try {
      const { group } = await startTogether(own.server, own.item.id, item.position > 0 && !item.watched ? item.position : 0)
      toast.success(`Watching together: code ${group.code}`, { description: 'Others join with this code, or invite them from the player.' })
      await playSource(own, false, undefined, undefined, group)
    } catch (e) {
      failed(e as Error)
    }
  }

  async function optimize(target: 'phone' | 'tv') {
    const label = target === 'phone' ? 'phones' : 'TVs'
    try {
      const { queued } = await unwrap(api(server).POST('/api/v1/optimized', { body: { item_id: id, target } }))
      const versions = `${queued === 1 ? 'A version' : `${queued} versions`} for ${label}`
      if (!queued) toast(`Already optimized for ${label}.`)
      else if (await jobOff(server, 'optimize')) toast(`${versions} will wait: making optimized versions is turned off on this server.`, { description: 'Turn it on in the server’s Jobs page.' })
      else toast(`${versions} will be made in the background.`)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  async function refreshMetadata(mode: 'missing' | 'replace') {
    const { items } = await unwrap(api(server).POST('/api/v1/items/{id}/metadata/refresh', { params: { path: { id }, query: { mode } } }))
    if (!items) toast('Nothing is missing here.')
  }

  async function confirmMatch() {
    try {
      const detail = await unwrap(api(server).POST('/api/v1/items/{id}/metadata/confirm', { params: { path: { id } } }))
      editItem(detail)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  async function saveRating() {
    try {
      const body = { content_rating: rating.content_rating.trim(), min_age: rating.min_age === '' ? undefined : Number(rating.min_age) }
      const updated = await unwrap(api(server).PUT('/api/v1/items/{id}/rating', { params: { path: { id } }, body }))
      editItem((current) => (current ? { ...current, ...updated } : current))
      setRating({ content_rating: '', min_age: '' })
      setRatingOpen(false)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  async function resetRating() {
    const updated = await unwrap(api(server).DELETE('/api/v1/items/{id}/rating', { params: { path: { id } } }))
    editItem((current) => (current ? { ...current, ...updated } : current))
    setRatingOpen(false)
  }

  /** The streaming copy this title was just given ("server library" key, its item): the page turns into it once matched. */
  const [waitingIn, setWaitingIn] = useState<{ key: string; server: string; item: number } | null>(null)
  /** The last Stream now found no release: said under the title. */
  const [noRelease, setNoRelease] = useState(false)
  useEvents((event) => {
    if (event.type !== 'metadata.updated') return
    if (sources.some((s) => s.server === event.server && s.item.library_id === event.data.library_id)) void load()
    if (waitingIn?.key === `${event.server} ${event.data.library_id}`) void stillWaiting(waitingIn)
  })
  /** The added copy: listed once matched (the page loads it); gone when its check found no release. */
  async function stillWaiting(waiting: { server: string; item: number }) {
    const copy = await unwrap(api(waiting.server).GET('/api/v1/items/{id}', { params: { path: { id: waiting.item } } })).catch(() => null)
    if (copy && copy.stream?.state !== 'unavailable') return void load()
    setWaitingIn(null)
    setNoRelease(true)
  }

  useEffect(() => {
    void load()
  }, [back])

  // Screen readers land on the page's title; keyboard and D-pad users on Play (or the first album), see `focusFirstMedia`.
  const heading = useCallback((h: HTMLHeadingElement | null) => void (!keyboardOrTv() && h?.focus({ preventScroll: true })), [])

  if (refServer && !refServerUp && !item) return <ServerDownState server={refServer} what="This title" />
  // A provider's title that no server has: its details, to request it.
  if (notFound && parsed?.by === 'provider' && parsed.season === undefined)
    return (
      <NotHere
        reference={ref}
        checking={!!waitingIn}
        noRelease={noRelease}
        onAdded={(library, added) => {
          setNoRelease(false)
          const waiting = { key: `${library.server} ${library.id}`, server: library.server, item: added }
          setWaitingIn(waiting)
          // Already in the library: it may be shown (being checked) or known to have no release.
          void stillWaiting(waiting)
        }}
      />
    )
  if (notFound)
    return (
      <div className="rounded-xl bg-surface p-10">
        <h1 className="text-xl font-semibold">This isn’t available</h1>
        <p className="mt-2 text-muted-foreground">It may have been removed, or it isn’t shared with you.</p>
      </div>
    )

  if (!item)
    return (
      <article className="flex flex-col gap-14">
        <TitleHeaderSkeleton shape={coverShape(openedAs ?? '')} />
      </article>
    )

  return (
    <article className="flex flex-col gap-14">
      <FocusBackdrop item={item} server={server} />
      <TitleHeader
        ref={heading}
        // An album starts on Play; an artist on its first album; the rest on their Play button, else their first season or episode.
        startHere={item.kind === 'album' ? queue.length > 0 : item.kind !== 'artist' && (playable || !!nextUp)}
        title={item.title}
        shape={coverShape(item.kind)}
        cover={item.poster_url && <ServerImg server={server} src={item.poster_url} width="fill" alt={item.title} className="size-full object-cover" />}
        meta={
          <div className="flex flex-col gap-2">
            {/* An album names its artist, linked to their page. */}
            {item.kind === 'album' && artist && item.parent_id != null && (
              <Link to={`/title/s-${server}-${item.parent_id}`} className="-mx-1 w-fit rounded-sm px-1 text-lg font-medium outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring sm:text-xl">
                {artist}
              </Link>
            )}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              {watched && !isMusic(item.kind) && <TileBadge state="watched" inline />}
              {sources.some((s) => keptOffline(s.server, s.item.id)) && <TileBadge state="offline" inline />}
              {sources.length > 0 && sources.every(isStream) && <TileBadge state="stream" inline />}
              <Facts facts={facts} rating={item.content_rating} ratingTitle={item.min_age != null ? `Ages ${item.min_age} and up` : undefined} />
            </div>
          </div>
        }
        actions={[
          ...((item.kind === 'album' && queue.length > 0) || item.kind === 'artist'
            ? [
                <Button key="play" size="lg" onClick={primaryPlay}>
                  <Play className="fill-current" /> Play
                </Button>,
                <Button key="shuffle" size="lg" variant="secondary" onClick={() => shuffleAll!.onSelect()}>
                  <Shuffle /> Shuffle
                </Button>,
              ]
            : playable
              ? playButtons(sources, resumeLabel)
              : nextUp
                ? playButtons(nextUp.sources, nextUpLabel)
                : []),
          item.kind === 'show' && assistantReady() && needsRecap(item.last_played_at) && <RecapButton key="recap" server={server} item={item.id} title={item.title} />,
        ]}
        // On phones these are in the menu.
        more={
          <>
            {!phone && downloadable.includes(item.kind) && <DownloadButton server={server} itemId={item.id} can={item.can_download} />}
            {!phone && copyable && <CopyToServerButton server={copyable.server} item={copyable.item} />}
            {keepable && (
              <>
                {!phone && offline.button}
                {offline.dialogs}
              </>
            )}
            {castable && (
              <CastButton buttonless pickerKey="page" server={server} item={item} fileId={item.files[0]?.id} options={() => ({ start: item.position > 0 && !item.watched ? item.position : 0 })} />
            )}
            {!phone && !isMusic(item.kind) && (
              <Button size="lg" variant="secondary" onClick={() => void setWatched(!watched)}>
                <Check /> {watchedLabel(watched, playable)}
              </Button>
            )}
            {!phone && builtinKinds.includes(item.kind) && item.kind !== 'track' && (
              <>
                <BuiltinToggle server={server} item={item.id} kind="favorites" />
                <BuiltinToggle server={server} item={item.id} kind="later" />
              </>
            )}
          </>
        }
        menu={<ItemMenuButton size="lg" label="More actions" actions={headerActions} />}
      >
        {item.stream && (
          <p className={cn('flex items-center gap-2 text-sm font-medium', item.stream.state === 'available' ? 'text-success' : 'text-muted-foreground')}>
            <Radio className="size-4" aria-hidden="true" />
            {streamLine(item.stream)}
          </p>
        )}
        <ScoreChips scores={item.scores} />
        {/* Monitoring searches by a provider id: TMDB for movies; TVmaze for shows, else found from their TVDB or IMDb id (`monitoring::provider_id`); MusicBrainz for an artist followed for new albums. */}
        {isAdmin && !phone && ((((item.kind === 'movie' && item.external_ids.tmdb) || (item.kind === 'show' && (item.external_ids.tvmaze || item.external_ids.thetvdb || item.external_ids.imdb))) && sources[0] && !isStream(sources[0])) || (item.kind === 'artist' && item.external_ids.musicbrainz)) && (
          <MonitorSwitch server={server} id={item.id} kind={item.kind} />
        )}
        {item.kind === 'show' && <UpcomingOf tvdb={item.external_ids.thetvdb} imdb={item.external_ids.imdb} />}
        {item.tagline && <p className="text-lg text-foreground/80 italic">{item.tagline}</p>}
        {item.overview && <Description text={item.overview} />}
        {collectable && <PartOf server={server} item={item.id} version={collectionsVersion} />}
      </TitleHeader>

      {isAdmin && matchable && !item.match_checked && (item.match_notes.length > 0 || item.metadata_status === 'unmatched') && (
        <div className="flex flex-wrap items-center gap-4 rounded-xl border border-warning/40 bg-surface px-5 py-4" role="note">
          <TriangleAlert className="size-5 shrink-0 text-warning" />
          <p className="min-w-0 flex-1 text-sm">
            <span className="font-medium">{item.metadata_status === 'unmatched' ? 'Not matched yet.' : 'This match may be wrong.'}</span>{' '}
            <span className="text-muted-foreground">{item.match_notes.join(' · ')}</span>
          </p>
          {item.metadata_status !== 'unmatched' && (
            <Button variant="secondary" onClick={() => void confirmMatch()}>
              Looks right
            </Button>
          )}
          <Button variant="secondary" onClick={() => setMatchOpen(true)}>
            Fix match…
          </Button>
        </div>
      )}

      {(children.length > 0 || childrenComing > 0) && (
        <section aria-labelledby="children" aria-busy={children.length === 0 || undefined}>
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
            <h2 id="children" className="text-2xl font-semibold tracking-tight">
              {childrenHeading}
            </h2>
            {tiles && (
              <Button variant="secondary" size="sm" aria-pressed={selection.selecting} onClick={selection.selecting ? selection.stop : selection.start}>
                <ListChecks /> {selection.selecting ? 'Done' : 'Select'}
              </Button>
            )}
          </div>
          {children.length === 0 ? (
            <ChildrenSkeleton kind={item.kind} count={childrenComing} />
          ) : item.kind === 'album' ? (
            <TrackList
              rows={children.map((child, index) => ({ key: childLink(child), number: child.index, title: child.title, length: queue[index]?.item.length, quality: audioFormat(queue[index]?.item.audio_codec), details: audioDetails(queue[index]?.item.bitrate, queue[index]?.item.sample_rate, queue[index]?.item.audio_channels), offline: !!queue[index] && keptOffline(queue[index]!.server, queue[index]!.item.id) }))}
              current={(() => {
                const at = queue.findIndex((track) => isCurrent(playingMusic, track))
                return at < 0 ? null : at
              })()}
              sounding={!playingMusic?.paused}
              onActivate={playAlbum}
              actions={(index) => trackActions(queue[index]!, index)}
            />
          ) : item.kind === 'season' ? (
            <SeasonList
              seasons={[
                {
                  label: item.title,
                  rows: children.map((child) => {
                    const link = childLink(child)
                    const { server: on, item: copy } = child.sources[0]!
                    return {
                      key: link,
                      number: child.index,
                      title: child.title,
                      line: copy.overview,
                      picture: copy.poster_url && (
                        <ServerImg server={on} src={copy.poster_url} width={160} alt="" className="hidden aspect-video w-40 rounded-md object-cover sm:block" loading="lazy" />
                      ),
                      titleLink: (title) => (
                        <Link to={`/title/${link}`} className="min-w-0 flex-1">
                          {title}
                        </Link>
                      ),
                      trailing: (
                        <>
                          {child.sources.some((s) => keptOffline(s.server, s.item.id)) && <TileBadge state="offline" inline row />}
                          {child.sources.every(isStream) && <TileBadge state="stream" inline row />}
                          {watchedAnywhere(child.sources) && <Check className="size-5 text-primary" aria-label="Watched" />}
                          {canDownload(on) && copy.can_download && (
                            <Button variant="ghost" size="icon" aria-label={`Download ${child.title}`} onClick={() => void startDownload(on, copy.id)}>
                              <Download />
                            </Button>
                          )}
                          <Button variant="ghost" size="icon" aria-label={`Play ${child.title}`} onClick={() => resumeOrPlay(child.sources)}>
                            <Play className="fill-current" />
                          </Button>
                        </>
                      ),
                    }
                  }),
                },
              ]}
            />
          ) : (
            <SelectionContext.Provider value={selection}>
            <AlbumGrid>
              {children.map((child) => {
                const link = childLink(child)
                // An artist's albums: their year, the artist being the page's.
                return <PosterTile key={link} item={child.sources[0]!.item} server={child.sources[0]!.server} reference={link} onFeature={feature} subtitle={child.sources[0]!.item.kind === 'album' ? String(child.sources[0]!.item.year ?? '') : undefined} />
              })}
            </AlbumGrid>
            <SelectionBar selection={selection} />
            </SelectionContext.Provider>
          )}
        </section>
      )}

      {(item.kind === 'artist' || item.kind === 'album') && item.id > 0 && <SoundsLike server={server} id={item.id} />}

      <CastRow credits={item.credits} server={server} />

      {(item.files.length > 0 || (isAdmin && matchable)) && (
        <section className="flex flex-col gap-6 rounded-xl bg-surface p-8" aria-labelledby="details">
          <h2 id="details" className="text-lg font-semibold">
            Details
          </h2>
          <dl className="grid gap-x-8 gap-y-3 text-sm sm:grid-cols-[10rem_1fr]">
            {item.files.map((file) => (
              <Fragment key={file.id}>
                <dt className="text-muted-foreground">File</dt>
                <dd className="break-all">
                  {file.file_name} · {formatBytes(file.size)}
                </dd>
              </Fragment>
            ))}
            <dt className="text-muted-foreground">Metadata</dt>
            <dd>{item.metadata_status}</dd>
            <dt className="text-muted-foreground">Poster</dt>
            <dd>{item.local_files.poster ? `From your folder: ${item.local_files.poster}` : item.poster_url ? 'Downloaded' : 'None'}</dd>
            {item.local_files.backdrop && (
              <>
                <dt className="text-muted-foreground">Backdrop</dt>
                <dd>From your folder: {item.local_files.backdrop}</dd>
              </>
            )}
            {item.local_files.nfo && (
              <>
                <dt className="text-muted-foreground">Info file</dt>
                <dd>{item.local_files.nfo} (its info comes first)</dd>
              </>
            )}
            {ratable && (
              <>
                <dt className="text-muted-foreground">Rating</dt>
                <dd>
                  {item.content_rating
                    ? `${item.content_rating} · ages ${item.min_age}+ · ${item.rating_source === 'manual' ? 'set by hand' : 'automatic'}`
                    : 'Unrated (hidden from kids profiles)'}
                </dd>
              </>
            )}
            {/* A server before 0.8 sends no tags, locks or sort title. */}
            {item.tags?.length > 0 && (
              <>
                <dt className="text-muted-foreground">Tags</dt>
                <dd>{item.tags.join(', ')}</dd>
              </>
            )}
            {item.locked?.length > 0 && (
              <>
                <dt className="text-muted-foreground">Set by hand</dt>
                <dd>{item.locked.map((f) => LOCKED_NAMES[f] ?? f).join(', ')}</dd>
              </>
            )}
            {Object.entries(item.external_ids).map(([provider, value]) => (
              <Fragment key={provider}>
                <dt className="text-muted-foreground">{provider}</dt>
                <dd>{value}</dd>
              </Fragment>
            ))}
          </dl>
        </section>
      )}

      {isAdmin && editing && (
        <EditMetadataDialog server={server} item={item} open onOpenChange={setEditing} onSaved={(saved) => editItem((current) => (current ? { ...current, ...saved } : current))} />
      )}
      {isAdmin && matchable && (
        <FixMatchDialog server={server} item={item} open={matchOpen} onOpenChange={setMatchOpen} onMatched={(detail) => editItem(detail)} />
      )}
      {trailer && item.trailer && (
        <TrailerPlayer
          title={item.title}
          // A trailer file plays from the server; else TMDB's YouTube one.
          videoId={item.trailer.local ? undefined : (item.trailer.youtube ?? undefined)}
          file={item.trailer.local ? () => unwrap(api(server).POST('/api/v1/items/{id}/trailer', { params: { path: { id: item.id } } })).then((r) => absolute(r.url, server)) : undefined}
          onClose={() => setTrailer(false)}
        />
      )}
      {isAdmin && item.stream && <KeepCopyDialog item={item} server={server} open={keeping} onOpenChange={setKeeping} />}
      {isAdmin && collectable && itemLibrary && (
        <AddToCollectionDialog server={server} item={item} libraryKind={itemLibrary.kind} open={collecting} onOpenChange={setCollecting} onChanged={() => setCollectionsVersion((v) => v + 1)} />
      )}

      <Dialog open={ratingOpen} onOpenChange={setRatingOpen}>
        <DialogContent className="p-8 sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-xl">Change rating</DialogTitle>
            <DialogDescription>
              {item.content_rating
                ? `Now ${item.content_rating}, ages ${item.min_age}+ (${item.rating_source === 'manual' ? 'set by hand' : 'automatic: from your .nfo file or TMDB'}).`
                : 'Unrated: hidden from kids profiles.'}{' '}
              A rating set here is never replaced by a refresh.
            </DialogDescription>
          </DialogHeader>
          <form
            id="rating-form"
            className="flex flex-wrap items-end gap-3 py-2"
            onSubmit={(event) => {
              event.preventDefault()
              void saveRating()
            }}
          >
            <div className="flex flex-col gap-2">
              <Label htmlFor="rating">Rating</Label>
              <Input
                id="rating"
                value={rating.content_rating}
                onChange={(event) => setRating({ ...rating, content_rating: event.target.value })}
                required
                maxLength={20}
                placeholder="PG-13, 12, TV-Y7…"
                className="h-11 w-44"
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="rating-age">
                Ages <span className="font-normal text-muted-foreground">(if not standard)</span>
              </Label>
              <Input id="rating-age" value={rating.min_age} onChange={(event) => setRating({ ...rating, min_age: event.target.value })} type="number" min="0" max="21" className="h-11 w-28" />
            </div>
          </form>
          <DialogFooter className="sm:justify-between">
            {item.rating_source === 'manual' ? (
              <Button variant="ghost" onClick={() => void resetRating()}>
                Use the provider’s rating
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => setRatingOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" form="rating-form">
                Save rating
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <PlayWithDialog
        file={playWith && { server: playWith.server, id: playWith.file.id }}
        title={item.title}
        onClose={() => setPlayWith(null)}
        onPlay={(choices) => {
          const copy = playWith!
          setPlayWith(null)
          void playSource(copy, false, copy.file.id, choices)
        }}
      />

      {playing && (
        <MediaPlayer
          // A new episode is a new player (it keeps full screen: the page is what goes full screen).
          key={`${playing.server}-${playing.item.id}`}
          item={playing.item}
          fileId={playing.fileId}
          streams={playing.streams}
          initial={playing.initial}
          startPaused={playing.paused}
          quiet={playing.quiet}
          server={playing.server}
          {...playerContext(playing.item, playing.server, playing.series, playEpisode)}
          actions={
            <>
              <TogetherButton server={playing.server} itemId={playing.item.id} />
              {playing.item.kind === 'episode' && playing.series && <RecapButton size="default" server={playing.server} item={playing.item.id} title={playing.series.show} />}
            </>
          }
          onClose={() => {
            setPlaying(null)
            void load()
          }}
        />
      )}
    </article>
  )
}

const episodeRef = (child: MergedChild) => String(child.index ?? child.title)

/** What the player shows about the title, and for an episode its season and the next one. */
function playerContext(item: ItemDetail, server: string, series: Series | null | undefined, playEpisode: (child: MergedChild, quiet?: boolean) => void): { meta: PlayerMeta; episodes?: PlayerEpisodes; next?: PlayerNext } {
  const copy = (child: MergedChild) => child.sources.find((s) => s.server === server) ?? child.sources[0]!
  if (item.kind !== 'episode' || !series) {
    const subtitle = item.kind === 'episode' ? item.title : [item.year, formatRuntime(item.runtime)].filter(Boolean).join(' · ')
    return { meta: { title: item.title, subtitle: subtitle === item.title ? undefined : subtitle, poster: item.poster_url, overview: item.overview } }
  }
  const { next } = series
  return {
    meta: { title: series.show, to: series.showTo, subtitle: `${episodeCode(series.season, item.index_number)} · ${item.title}`, subtitleTo: `/title/s-${encodeURIComponent(server)}-${item.id}`, poster: item.poster_url, overview: item.overview },
    episodes: {
      items: series.episodes.map((child) => {
        const { server: on, item: episode } = latest(child.sources) ?? copy(child)
        return {
          ref: episodeRef(child),
          label: episodeCode(series.season, child.index),
          title: child.title,
          watched: watchedAnywhere(child.sources),
          progress: episode.duration ? episode.position / episode.duration : 0,
          poster: episode.poster_url,
          server: on,
        }
      }),
      current: String(item.index_number ?? item.title),
      onPlay: (ref: string) => {
        const child = series.episodes.find((e) => episodeRef(e) === ref)
        if (child) playEpisode(child)
      },
    },
    next: next
      ? {
          label: episodeCode(series.nextSeason, next.index),
          title: next.title,
          poster: copy(next).item.poster_url,
          server: copy(next).server,
          play: () => playEpisode(next, true),
        }
      : undefined,
  }
}

/** ♥ (Favorites) or Later for a title: pressed when it's in it. */
function BuiltinToggle({ server, item, kind }: { server: string; item: number; kind: 'favorites' | 'later' }) {
  const on = !!builtinEntry(server, kind, item)
  const [label, Icon] = kind === 'favorites' ? ['Favorite', Heart] : ['Later', Clock]
  return (
    <Button
      size="lg"
      variant="secondary"
      aria-pressed={on}
      aria-label={kind === 'favorites' ? (on ? 'In your Favorites' : 'Add to Favorites') : on ? 'In your Later' : 'Save for later'}
      onClick={() => void toggleBuiltin(server, kind, item).catch((e: Error) => toast.error(e.message))}
    >
      <Icon className={cn(on && kind === 'favorites' && 'fill-current text-primary', on && kind === 'later' && 'text-primary')} /> {label}
    </Button>
  )
}

/** Placeholders while an item's children load, shaped like them: an artist's albums (square), a
 * show's seasons (posters), an album's tracks (rows). At most a screenful. */
function ChildrenSkeleton({ kind, count }: { kind: string; count: number }) {
  const shown = Array.from({ length: Math.min(count, kind === 'album' ? 12 : 10) }, (_, n) => n)
  if (kind === 'album')
    return (
      <div className="flex flex-col gap-2">
        {shown.map((n) => (
          <Skeleton key={n} className="h-12 rounded-md" />
        ))}
      </div>
    )
  return (
    <AlbumGrid>
      {shown.map((n) => (
        <div key={n} className="flex flex-col gap-2">
          <Skeleton className={cn('rounded-lg', kind === 'artist' ? 'aspect-square' : 'aspect-[2/3]')} />
          <Skeleton className="h-4 w-3/4 rounded" />
        </div>
      ))}
    </AlbumGrid>
  )
}
