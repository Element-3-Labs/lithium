import type { ApiClient, Schemas } from '@lithium/api-client'
import { RecapButton } from '@/components/assistant/RecapButton'
import {
  audioFormat,
  bestCopy,
  builtinKinds,
  childRef,
  CHILDREN_HEADING,
  coverShape,
  formatBytes,
  formatDuration,
  isMusic,
  isPlayable,
  isQueueable,
  latest,
  type Entry,
  isCurrent,
  type MergedChild,
  mergeChildren,
  needsRecap,
  nextUpLabel,
  parseRef,
  pickEpisode,
  type Ref,
  type Source,
  streamLine,
  titleFacts,
  titleRef,
  toEntries,
  unwrap,
  versionLabel,
  watchedAnywhere,
  watchedLabel,
  SOUND_KINDS,
} from '@lithium/core'
import { type Href, router, useFocusEffect, useLocalSearchParams } from 'expo-router'
import { Check, ChevronDown, Clock, Heart, ListEnd, ListPlus, MicVocal, Play, Radio, Shuffle, UsersRound } from 'lucide-react-native'
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Text, View, type ViewInstance } from 'react-native'
import { AuthImage } from '@/components/AuthImage'
import { CastRow } from '@/components/CastRow'
import { copyActions, CopyToServerButton } from '@/components/CopyToServer'
import { Description } from '@/components/Description'
import { Focusable } from '@/components/Focusable'
import { Grid } from '@/components/Grid'
import { goToLibrary, itemActions, ItemMenuButton, type MenuAction, openMenu, openTitle, playlistActions, queueActions } from '@/components/ItemMenu'
import { UpcomingOf } from '@/components/NextAiring'
import { mediaInfoAction } from '@/components/MediaInfo'
import { linkActions } from '@/components/ShareLink'
import { NotHere } from '@/components/NotHere'
import { Page } from '@/components/Page'
import { PlayOn } from '@/components/PlayOn'
import { type PlayChoices, PlayWithDialog } from '@/components/PlayWithDialog'
import { PosterTile } from '@/components/PosterTile'
import { ScoreChips } from '@/components/ScoreChips'
import { ServerDownState } from '@/components/ServerDown'
import { Reveal, Skeleton } from '@/components/Skeleton'
import { TileBadge } from '@/components/TileBadge'
import { COVER, Facts, TitleHeader } from '@/components/TitleHeader'
import { PartOf } from '@/components/Collections'
import { SeasonList, THUMB } from '@/components/title/SeasonList'
import { TrackList } from '@/components/title/TrackList'
import { SoundsLike } from '@/components/title/SoundsLike'
import { soundActions } from '@/lib/sonic'
import { Button, ErrorText } from '@/components/ui'
import { artOf, Themed, ThemedView, useFocusArtwork, useTheme } from '@/lib/artwork'
import { builtinEntry, builtins, toggleBuiltin } from '@/lib/builtins'
import { addToQueue, copies, notice, playableOf, playNext, playNow, queue as playQueue } from '@/lib/queue'
import { startTogether } from '@/lib/together'
import { playMenu } from '@/lib/playMenu'
import { saving } from '@/lib/saving'
import { useAllLibraries } from '@/lib/libraries'
import { childrenOf, resolve } from '@/lib/series'
import { ServerScope, useServers, useSession } from '@/lib/session'
import { colors, px, radius, space, type } from '@/theme'

type Item = Schemas['Item']
type ItemDetail = Schemas['ItemDetail']
/** A file this title can play from: on one of the person's servers, or a linked one (`file.server`) (web title page `PageCopy`). */
type PageCopy = Source & { file: ItemDetail['files'][number]; linked: boolean; reachable: boolean; width?: number | null; height?: number | null; hdr: boolean; label: string }

/**
 * A title page (web pages/title/[ref].tsx in TV mode): its header (cover, title, facts, scores, the
 * actions in the web's order: Play or Resume, Play on…, From the start, Mark watched, Favorite, Later, ⋯),
 * then a show's seasons, a season's episodes, an album's tracks or an artist's albums, the cast, and
 * the Details. A provider's title no library has shows what it is, to request it.
 * A title is every copy of it on the servers in use: details from the first, children merged; its
 * header's actions and pictures are the first copy's server's (`ServerScope`).
 * shortcut: several copies of one's own play the latest watched, else the first (the web asks which).
 */
export default function Title() {
  const params = useLocalSearchParams<{ ref: string; do?: string; in?: string }>()
  const ref = params.ref ?? ''
  // `s-<anything>-<id>`: a server address from before keys (`-`), read as the primary server's.
  const parsed = parseRef(ref) ?? (/^s-.*-(\d+)$/.exec(ref) ? { by: 'server' as const, server: '', id: Number(/-(\d+)$/.exec(ref)![1]) } : null)
  const { user } = useSession()
  const { inUse, apiFor } = useServers()
  const keys = inUse.map((s) => s.key)
  const serversKey = keys.join(' ')
  const libraries = useAllLibraries()
  builtins.use()
  const playingMusic = playQueue.use()
  /** This title on every server that has it; details come from the first. */
  const [sources, setSources] = useState<Source[]>([])
  const shownCopy = useRef<Source>(undefined)
  const [item, setItem] = useState<ItemDetail | null>(null)
  const [children, setChildren] = useState<MergedChild[]>([])
  const [childrenComing, setChildrenComing] = useState(0)
  const [nextUp, setNextUp] = useState<MergedChild | null>(null)
  const [seasonOf, setSeasonOf] = useState<number | null>(null)
  const [artist, setArtist] = useState<string | null>(null)
  const [notFound, setNotFound] = useState(false)
  const [down, setDown] = useState(false)
  const [error, setError] = useState('')
  // A season or album focused here tints the page; without one, the title's own colours and backdrop.
  /** The server of the copy the details come from: the header's actions and pictures are its. */
  const server = sources[0]?.server ?? (parsed?.by === 'server' && keys.includes(parsed.server) ? parsed.server : (keys[0] ?? ''))
  const api = apiFor(server)
  const serverName = inUse.find((s) => s.key === server)?.name || null
  // Back goes up: an episode to its season, a season to its show, an album to its artist, else the library.
  const { feature } = useFocusArtwork(item && { ...artOf(item), server })

  const load = useCallback(async () => {
    setError('')
    try {
      let found = await resolve(parsed, keys, apiFor)
      // Matched again as something else: this address named its old match, but the copy shown is still there.
      if (!found.length && shownCopy.current) found = await resolve({ by: 'server', server: shownCopy.current.server, id: shownCopy.current.item.id }, keys, apiFor)
      const first = found[0]
      if (!first) return setNotFound(true)
      setNotFound(false)
      setDown(false)
      const loaded = await unwrap(apiFor(first.server).GET('/api/v1/items/{id}', { params: { path: { id: first.item.id } } }))
      // A song has no page of its own: its album's.
      if (loaded.kind === 'track' && loaded.parent_id != null) return router.replace(`/title/s-${first.server}-${loaded.parent_id}` as Href)
      shownCopy.current = first
      setSources(found)
      setItem(loaded)
      const withChildren = found.filter((s) => s.item.child_count)
      setChildrenComing(Math.max(0, ...withChildren.map((s) => s.item.child_count ?? 0)))
      const kids = withChildren.length ? await childrenOf(apiFor, withChildren) : []
      setChildrenComing(0)
      setChildren(kids)
      setNextUp(null)
      if (loaded.kind === 'season') setNextUp(pickEpisode(kids))
      if (loaded.kind === 'show') {
        const unwatched = (season: MergedChild) => season.sources.some((s) => (s.item.unwatched_count ?? 0) > 0)
        const season = kids.find((s) => unwatched(s) && (s.index ?? 0) > 0) ?? kids.find((s) => (s.index ?? 0) > 0) ?? kids[0]
        if (season) {
          setSeasonOf(season.index)
          setNextUp(pickEpisode(await childrenOf(apiFor, season.sources)))
        }
      }
      if (loaded.kind === 'album' && loaded.parent_id != null) void unwrap(apiFor(first.server).GET('/api/v1/items/{id}', { params: { path: { id: loaded.parent_id } } })).then((a) => setArtist(a.title), () => {})
    } catch (e) {
      const status = (e as { status?: number }).status
      if (status === 404) setNotFound(true)
      else if (status === undefined) setDown(true)
      else setError((e as Error).message)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `ref` stands for `parsed`, `serversKey` for `keys`
  }, [ref, serversKey, apiFor])

  // Loaded each time the page shows: back from the player, progress and watched state changed (saved first).
  const latestLoad = useRef(load)
  latestLoad.current = load
  useFocusEffect(
    useCallback(() => {
      void saving.current.then(() => latestLoad.current())
    }, [ref]),
  )

  const isStream = (s: Source) => libraries.find((l) => l.server === s.server && l.id === s.item.library_id)?.source === 'indexers'
  const playable = !!item && isPlayable(item.kind)
  const watched = watchedAnywhere(sources)
  const resumable = latest(sources)

  /** Every file this title plays from: each of the person's own (not streaming) copies, a linked server's files among them. */
  const [playCopies, setPlayCopies] = useState<PageCopy[]>([])
  useEffect(() => {
    if (!item || !playable) return setPlayCopies([])
    let live = true
    const own = sources.filter((s) => !isStream(s))
    void Promise.all(
      own.map((s) => (s.server === server && s.item.id === item.id ? Promise.resolve(item) : unwrap(apiFor(s.server).GET('/api/v1/items/{id}', { params: { path: { id: s.item.id } } })).catch(() => null))),
    ).then((details) => {
      if (!live) return
      setPlayCopies(
        details.flatMap((detail, i) =>
          (detail?.files ?? []).map((file) => ({
            ...own[i]!,
            file,
            linked: !!file.server,
            reachable: file.reachable,
            width: file.width,
            height: file.height,
            hdr: file.hdr,
            label: `${file.server ?? (inUse.find((x) => x.key === own[i]!.server)?.name || 'this server')} · ${versionLabel({ width: file.width, height: file.height, hdr: file.hdr ? 'HDR' : null }, file.size) || 'unknown quality'}`,
          })),
        ),
      )
    })
    return () => {
      live = false
    }
  }, [item, sources, libraries])
  const best = bestCopy(playCopies)
  /** The copy "Play with…" asks about. */
  const [playWith, setPlayWith] = useState<PageCopy | null>(null)
  const [playOnOpen, setPlayOnOpen] = useState(false)
  const [castable, setCastable] = useState(false)
  /** The Play button and its ▾: their menu opens under them. */
  const playAt = useRef<ViewInstance>(null)

  /** Plays a copy: file `fileId`, else its first (the best one the server can reach), from its place unless `fromStart`; `choices` from "Play with…". */
  async function playSource({ server: from, item: target }: Source, fromStart = false, fileId?: number, choices?: PlayChoices) {
    try {
      const detail = await unwrap(apiFor(from).GET('/api/v1/items/{id}', { params: { path: { id: target.id } } }))
      const file = detail.files.find((f) => f.id === fileId) ?? detail.files[0]
      if (!file) return setError('This item has no file to play.')
      const start = fromStart || detail.watched ? 0 : detail.position
      router.push({ pathname: '/play/[file]', params: { file: String(file.id), server: from, item: String(detail.id), start: String(start), title: detail.title, ...choices } })
    } catch (e) {
      setError((e as Error).message)
    }
  }
  /** Plays at once: the best of the person's own copies (core `bestCopy`); a streaming library's title can't play here yet (see `playButtons`). */
  function play(all: Source[], fromStart = false) {
    const own = all.filter((s) => !isStream(s))
    const pick = bestCopy(playCopies.filter((c) => own.some((s) => s.server === c.server && s.item.id === c.item.id)))
    if (pick) return void playSource(pick, fromStart, pick.file.id)
    if (own[0]) void playSource(own[0], fromStart)
  }
  /** Resumes the copy last played, else plays the best one. */
  const resumeOrPlay = (all: Source[], fromStart = false) => {
    const resume = !fromStart && latest(all.filter((s) => !isStream(s)))
    if (resume) void playSource(resume)
    else play(all, fromStart)
  }
  /** An album's tracks as queue entries, each on the album's server when it has a copy there, with the album and its artist for the queue's line. */
  const albumQueue: Entry[] = useMemo(
    () =>
      item?.kind === 'album'
        ? children.flatMap((child) => {
            const copy = child.sources.find((s) => s.server === server) ?? child.sources[0]!
            return toEntries(copy.server, [copy.item], { album: item.title, albumId: copy.server === server ? item.id : null, artist, artistId: item.parent_id, poster: item.poster_url })
          })
        : [],
    [children, item, server, artist],
  )
  const playAlbum = (index: number) => playNow(albumQueue, index)
  /** Everything an artist, album or video holds. */
  const loadPlayable = (shuffle: boolean) => playableOf(api, server, { item: item?.id ?? 0 }, shuffle)
  // The header's Play and Shuffle: same loading as the menu, so an empty result or an error says so.
  const [playAll, shuffleAll] = queueActions(loadPlayable, { shuffle: true })
  /** The header's main button: the album, the title (resumed), or a show's next episode. */
  function primaryPlay() {
    if (item?.kind === 'album' && albumQueue.length) playAlbum(0)
    else if (item?.kind === 'artist') playAll!.onSelect()
    else if (playable) resumeOrPlay(sources)
    else if (nextUp) resumeOrPlay(nextUp.sources)
  }

  // A tile's menu sends its action here (`?do=play|start`) once the title is loaded.
  useEffect(() => {
    if (!params.do || !item) return
    router.setParams({ do: undefined })
    if (params.do === 'play') primaryPlay()
    else if (params.do === 'start') resumeOrPlay(sources, true)
  }, [params.do, item?.id, nextUp])

  /** Marks every copy, on every server. */
  async function setWatched(value: boolean) {
    if (!item) return
    try {
      await Promise.all(
        sources.map(({ server: on, item: copy }) => {
          const path = { params: { path: { id: copy.id } } }
          return unwrap(value ? apiFor(on).PUT('/api/v1/items/{id}/watched', path) : apiFor(on).DELETE('/api/v1/items/{id}/watched', path))
        }),
      )
      await load()
    } catch (e) {
      setError((e as Error).message)
    }
  }

  /** Where a season, episode or other child opens: by number under a provider reference, else by id. */
  function childLink(child: MergedChild): string {
    const { server: on, item: copy } = child.sources[0]!
    const base = ref.split('~')[0]!
    if (parsed?.by === 'provider' && child.index != null) {
      if (item?.kind === 'show') return childRef(base, child.index)
      if (item?.kind === 'season' && parsed.season !== undefined) return childRef(base, parsed.season, child.index)
    }
    return ['season', 'episode', 'track'].includes(copy.kind) ? `s-${on}-${copy.id}` : titleRef(copy, on)
  }

  if (down && !item) return <Page>{<ServerDownState name={serverName} what="This title" onRetry={load} />}</Page>
  if (notFound && parsed?.by === 'provider' && parsed.season === undefined) return <NotHere reference={ref} action={params.do} into={params.in} />
  if (notFound)
    return (
      <Page>
        <ThemedView style={{ borderRadius: radius.xl, padding: space[10] }}>
          <Text accessibilityRole="header" style={[type.titleSm, { fontSize: px(20), color: colors.foreground }]}>
            This isn’t available
          </Text>
          <Text style={[type.body, { marginTop: space[2], color: colors.muted }]}>It may have been removed, or it isn’t shared with you.</Text>
        </ThemedView>
      </Page>
    )
  if (!item)
    return (
      <Page>
        <ErrorText>{error}</ErrorText>
        {!error && (
          <View accessibilityState={{ busy: true }} style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space[10] }}>
            <Skeleton style={{ width: COVER, aspectRatio: 2 / 3, borderRadius: radius.xl }} />
            <Skeleton style={{ flex: 1, height: px(160), borderRadius: radius.xl }} />
          </View>
        )}
      </Page>
    )

  const icon = (Icon: typeof Play, color: string, fill?: boolean) => <Icon size={px(16)} color={color} fill={fill ? color : 'none'} />
  /** Play for the person's own copies (the title opens on it); a streaming library's copy shows its line instead. */
  const playButtons = (copies: Source[], label: string) =>
    copies.some((c) => !isStream(c)) ? (
      // A split button (web PlayMenuButton): one focus stop; select plays at once, holding it opens the other ways to play (its ▾ only shows there are some).
      <View ref={playAt} collapsable={false}>
        <Button
          large
          primary
          autoFocus
          icon={<Themed>{(theme) => icon(Play, theme.accentForeground, true)}</Themed>}
          label={label}
          accessibilityHint={playActions.length ? 'Hold to see other ways to play' : undefined}
          trailing={
            playActions.length > 0 && (
              <Themed>
                {(theme) => (
                  <View style={{ flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch', gap: space[2], marginLeft: space[1] }}>
                    <View style={{ width: 1, alignSelf: 'stretch', marginVertical: space[2], backgroundColor: theme.accentForeground, opacity: 0.3 }} />
                    <ChevronDown size={px(16)} color={theme.accentForeground} />
                  </View>
                )}
              </Themed>
            )
          }
          onPress={() => resumeOrPlay(copies)}
          onLongPress={playActions.length ? () => openMenu(playActions, playAt.current) : undefined}
        />
      </View>
    ) : null
  /** A show's or season's episodes in order: a season's own, else those of `season` (the first regular one by default). */
  async function episodesOf(season?: MergedChild): Promise<MergedChild[]> {
    if (item?.kind === 'season') return children
    const regular = children.filter((c) => (c.index ?? 0) > 0)
    const chosen = season ?? regular[0] ?? children[0]
    return chosen ? childrenOf(apiFor, chosen.sources) : []
  }
  const failed = (e: Error) => setError(`Couldn’t play it: ${e.message}`)
  const show = item.kind === 'show' || item.kind === 'season'
  const pick = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)]
  /** The Play button's ▾: the other ways to play this title (web title page `playActions`). */
  const playActions: MenuAction[] = playMenu({
    fromStart: playable ? (resumable ? () => resumeOrPlay(sources, true) : null) : nextUp && latest(nextUp.sources) ? () => resumeOrPlay(nextUp.sources, true) : null,
    firstEpisode: show && children.length
      ? () =>
          void episodesOf().then((eps) => {
            const first = eps.find((e) => (e.index ?? 0) > 0) ?? eps[0]
            if (first) play(first.sources, true)
          }, failed)
      : null,
    randomEpisode: show && children.length
      ? () => {
          const regular = children.filter((c) => (c.index ?? 0) > 0)
          void episodesOf(item.kind === 'show' ? pick(regular.length ? regular : children) : undefined).then((eps) => {
            const episode = pick(eps)
            if (episode) play(episode.sources, true)
          }, failed)
        }
      : null,
    copies: playCopies.map((c) => ({ label: c.label, best: c === best, reachable: c.reachable, linked: c.linked, play: () => void playSource(c, false, c.file.id) })),
    playWith: playable && best ? () => setPlayWith(best) : null,
    // shortcut: no copies kept on the Apple TV, so no "Play from the server" row.
    playOn: castable ? () => setPlayOnOpen(true) : null,
    trailer: item.trailer ? () => router.push({ pathname: '/trailer/[item]', params: { item: String(item.id), server, title: item.title } }) : null,
  })
  /** The copy a linked server can complete (an admin's server: the item says so). */
  const copyable = sources.find((s) => s.item.can_copy)
  const headerActions: MenuAction[] = [
    ...(isQueueable(item.kind) ? queueActions(loadPlayable).slice(1) : []),
    ...(SOUND_KINDS.includes(item.kind) && item.id > 0 ? soundActions(api, server, item) : []),
    ...(item.kind === 'album' && item.parent_id != null ? [{ label: 'Go to artist', icon: MicVocal, onSelect: () => openTitle(`s-${server}-${item.parent_id}`) }] : []),
    ...goToLibrary(server, item),
    ...playlistActions(api, server, item, { builtin: !builtinKinds.includes(item.kind) || item.kind === 'track' }),
    ...(['movie', 'episode', 'video'].includes(item.kind) && item.files.length > 0 && !isStream({ server, item }) ? [{ label: 'Watch together', icon: UsersRound, onSelect: () => void startTogether(server, apiFor(server), item.id, item.position > 0 && !item.watched ? item.position : 0).then((g) => notice.set({ text: `Watching together: code ${g.code}`, tone: 'success' }), (e: Error) => setError(e.message)), group: true }] : []),
    mediaInfoAction(server, item.id),
    ...(item.id > 0 ? linkActions(server, `/title/s-${server}-${item.id}`, item.title) : []),
  ]
  const trackActions = ({ server: on, item: track }: Source, index: number): MenuAction[] => [
    { label: 'Play', icon: Play, onSelect: () => playAlbum(index) },
    { label: 'Play next', icon: ListPlus, onSelect: () => playNext(copies(albumQueue.slice(index, index + 1))) },
    { label: 'Add to queue', icon: ListEnd, onSelect: () => addToQueue(copies(albumQueue.slice(index, index + 1))) },
    ...(item.parent_id != null ? [{ label: 'Go to artist', icon: MicVocal, onSelect: () => openTitle(`s-${server}-${item.parent_id}`), group: true }] : []),
    ...soundActions(apiFor(on), on, track),
    ...playlistActions(apiFor(on), on, track),
    ...copyActions(on, track),
    mediaInfoAction(on, track.id),
  ]
  const heading = CHILDREN_HEADING[item.kind] ?? 'Contents'

  return (
    <ServerScope server={server}>
      <Page>
        <Reveal style={{ gap: space[14] }}>
          <TitleHeader
            title={item.title}
            shape={coverShape(item.kind)}
            cover={item.poster_url && <AuthImage path={item.poster_url} width={COVER} transition={200} style={{ width: '100%', height: '100%' }} accessibilityLabel={item.title} />}
            meta={
              <View style={{ gap: space[2] }}>
                {/* An album names its artist, linked to their page. */}
                {item.kind === 'album' && artist && item.parent_id != null && (
                  <Focusable accessibilityRole="link" accessibilityLabel={artist} onPress={() => openTitle(`s-${server}-${item.parent_id}`)} style={{ alignSelf: 'flex-start', marginHorizontal: -space[1], paddingHorizontal: space[1] }}>
                    <Text style={[type.titleSm, { fontSize: px(20), fontWeight: '500', color: colors.foreground }]}>{artist}</Text>
                  </Focusable>
                )}
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space[3], rowGap: space[2] }}>
                  {watched && !isMusic(item.kind) && <TileBadge state="watched" />}
                  {sources.every(isStream) && <TileBadge state="stream" />}
                  <Facts facts={titleFacts(item, children.length)} rating={item.content_rating} />
                </View>
              </View>
            }
            actions={
              <>
                {item.kind === 'album' && children.length > 0 ? (
                  <>
                    <Button large primary autoFocus label="Play" icon={<Themed>{(theme) => icon(Play, theme.accentForeground, true)}</Themed>} onPress={primaryPlay} />
                    <Button large label="Shuffle" icon={icon(Shuffle, colors.foreground)} onPress={() => shuffleAll!.onSelect()} />
                  </>
                ) : item.kind === 'artist' ? (
                  <>
                    <Button large primary autoFocus label="Play" icon={<Themed>{(theme) => icon(Play, theme.accentForeground, true)}</Themed>} onPress={primaryPlay} />
                    <Button large label="Shuffle" icon={icon(Shuffle, colors.foreground)} onPress={() => shuffleAll!.onSelect()} />
                  </>
                ) : playable ? (
                  playButtons(sources, resumable ? `Resume from ${formatDuration(resumable.item.position)}` : 'Play')
                ) : nextUp ? (
                  playButtons(nextUp.sources, nextUpLabel(nextUp, item.kind === 'season' ? item.index_number : seasonOf))
                ) : null}
                {item.kind === 'show' && needsRecap(item.last_played_at) && <RecapButton item={item.id} title={item.title} />}
                {!isMusic(item.kind) && <Button large label={watchedLabel(watched, playable)} icon={icon(Check, colors.foreground)} onPress={() => void setWatched(!watched)} />}
                {builtinKinds.includes(item.kind) && item.kind !== 'track' && (
                  <>
                    <BuiltinToggle server={server} item={item.id} kind="favorites" />
                    <BuiltinToggle server={server} item={item.id} kind="later" />
                  </>
                )}
                {copyable && <CopyToServerButton server={copyable.server} item={copyable.item} />}
                <ItemMenuButton actions={headerActions} />
                {playable && item.kind !== 'track' && item.files.length > 0 && (
                  <PlayOn item={item} start={() => (item.position > 0 && !item.watched ? item.position : 0)} open={playOnOpen} onClose={() => setPlayOnOpen(false)} onScreens={setCastable} />
                )}
                <PlayWithDialog
                  api={apiFor(playWith?.server ?? server)}
                  file={playWith?.file.id ?? null}
                  title={item.title}
                  onClose={() => setPlayWith(null)}
                  onPlay={(choices) => {
                    const copy = playWith!
                    setPlayWith(null)
                    void playSource(copy, false, copy.file.id, choices)
                  }}
                />
              </>
            }
          >
            {item.stream && (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
                <Radio size={px(16)} color={item.stream.state === 'available' ? colors.success : colors.muted} />
                <Text style={[type.bodySm, { fontWeight: '500', color: item.stream.state === 'available' ? colors.success : colors.muted }]}>{streamLine(item.stream)}</Text>
              </View>
            )}
            <ScoreChips scores={item.scores} />
            {item.kind === 'show' && <UpcomingOf tvdb={item.external_ids.thetvdb} imdb={item.external_ids.imdb} />}
            {item.tagline ? <Text style={[type.bodyLg, { fontStyle: 'italic', color: 'rgba(236,236,236,0.8)' }]}>{item.tagline}</Text> : null}
            {item.overview ? <Description text={item.overview} /> : null}
            {item.parent_id == null && <PartOf item={item.id} />}
            <ErrorText>{error}</ErrorText>
          </TitleHeader>

          {(children.length > 0 || childrenComing > 0) && (
            <View accessibilityLabel={heading}>
              <Text accessibilityRole="header" style={[type.title, { marginBottom: space[6], color: colors.foreground }]}>
                {heading}
              </Text>
              {children.length === 0 ? (
                <ChildrenSkeleton kind={item.kind} count={childrenComing} />
              ) : item.kind === 'album' ? (
                <TrackList
                  rows={children.map((child) => {
                    const track = child.sources[0]!.item
                    return { key: childLink(child), number: child.index, title: child.title, length: track.length, quality: audioFormat(track.audio_codec) }
                  })}
                  current={(() => {
                    const at = albumQueue.findIndex((track) => isCurrent(playingMusic, track))
                    return at < 0 ? null : at
                  })()}
                  sounding={!playingMusic?.paused}
                  onActivate={playAlbum}
                  onMenu={(index, at) => openMenu(trackActions(children[index]!.sources[0]!, index), at)}
                />
              ) : item.kind === 'season' ? (
                <SeasonList
                  seasons={[{ label: item.title, rows: children.map((child, n) => {
                    const link = childLink(child)
                    const { server: on, item: copy } = child.sources[0]!
                    return {
                      key: link,
                      number: child.index,
                      title: child.title,
                      line: copy.overview,
                      picture: copy.poster_url ? (
                        <ServerScope server={on}>
                          <AuthImage path={copy.poster_url} width={THUMB} style={{ width: THUMB, aspectRatio: 16 / 9, borderRadius: radius.md }} />
                        </ServerScope>
                      ) : null,
                      onOpen: () => openTitle(link),
                      onLongPress: (at) => openMenu(itemActions(apiFor(on), copy, on, link, load), at),
                      first: !nextUp && n === 0,
                      trailing: (
                        <>
                          {child.sources.every(isStream) && <TileBadge state="stream" />}
                          {watchedAnywhere(child.sources) && <Themed>{(theme) => <Check accessibilityLabel="Watched" size={px(20)} color={theme.accent} />}</Themed>}
                          <Button ghost accessibilityLabel={`Play ${child.title}`} icon={icon(Play, colors.foreground, true)} onPress={() => resumeOrPlay(child.sources)} />
                        </>
                      ),
                    }
                  }) }]}
                />
              ) : (
                <Grid rowGap={space[10]}>
                  {children.map((child) => (
                    // An artist's albums: their year, the artist being the page's (web pages/title/[ref].tsx).
                    <PosterTile key={childLink(child)} item={child.sources[0]!.item} server={child.sources[0]!.server} reference={childLink(child)} onFeature={feature} subtitle={child.sources[0]!.item.kind === 'album' ? String(child.sources[0]!.item.year ?? '') : undefined} />
                  ))}
                </Grid>
              )}
            </View>
          )}

          {(item.kind === 'artist' || item.kind === 'album') && item.id > 0 && <SoundsLike server={server} id={item.id} />}

          <CastRow credits={item.credits} serverKey={server} />

          {item.files.length > 0 && <Details item={item} />}
        </Reveal>
      </Page>
    </ServerScope>
  )
}

/** ♥ (Favorites) or Later for a title: its icon lit when it's in it (web BuiltinToggle). */
function BuiltinToggle({ server, item, kind }: { server: string; item: number; kind: 'favorites' | 'later' }) {
  const { apiFor } = useServers()
  const theme = useTheme()
  const on = !!builtinEntry(server, kind, item)
  const [label, Icon] = kind === 'favorites' ? ['Favorite', Heart] : ['Later', Clock]
  const color = on ? theme.accent : colors.foreground
  return (
    <Button
      large
      label={label}
      selected={on}
      accessibilityLabel={kind === 'favorites' ? (on ? 'In your Favorites' : 'Add to Favorites') : on ? 'In your Later' : 'Save for later'}
      icon={<Icon size={px(16)} color={color} fill={on && kind === 'favorites' ? color : 'none'} />}
      onPress={() => void toggleBuiltin(apiFor(server), server, kind, item).catch(() => {})}
    />
  )
}

/** The details (web: "Details"): files, metadata, artwork, rating, provider ids. */
function Details({ item }: { item: ItemDetail }) {
  const theme = useTheme()
  const ratable = ['movie', 'show'].includes(item.kind)
  const rows: [string, ReactNode][] = [
    ...item.files.map((file): [string, string] => ['File', `${file.file_name} · ${formatBytes(file.size)}`]),
    ['Metadata', item.metadata_status],
    ['Poster', item.local_files.poster ? `From your folder: ${item.local_files.poster}` : item.poster_url ? 'Downloaded' : 'None'],
    ...(item.local_files.backdrop ? [['Backdrop', `From your folder: ${item.local_files.backdrop}`] as [string, string]] : []),
    ...(item.local_files.nfo ? [['Info file', `${item.local_files.nfo} (its info comes first)`] as [string, string]] : []),
    ...(ratable
      ? [['Rating', item.content_rating ? `${item.content_rating} · ages ${item.min_age}+ · ${item.rating_source === 'manual' ? 'set by hand' : 'automatic'}` : 'Unrated (hidden from kids profiles)'] as [string, string]]
      : []),
    ...Object.entries(item.external_ids).map(([provider, value]): [string, string] => [provider, String(value)]),
  ]
  return (
    <View accessibilityLabel="Details" style={{ gap: space[6], borderRadius: radius.xl, backgroundColor: theme.surface, padding: space[8] }}>
      <Text accessibilityRole="header" style={[type.titleSm, { color: colors.foreground }]}>
        Details
      </Text>
      {/* Focusable, so the remote reaches it and scrolls it into view. */}
      <Focusable accessibilityLabel="Details" ring={false} style={{ gap: space[3] }}>
        {rows.map(([label, value], i) => (
          <View key={`${label}-${i}`} style={{ flexDirection: 'row', columnGap: space[8] }}>
            <Text style={[type.bodySm, { width: px(160), color: colors.muted }]}>{label}</Text>
            <Text style={[type.bodySm, { flex: 1, color: colors.foreground }]}>{value}</Text>
          </View>
        ))}
      </Focusable>
    </View>
  )
}

/** Placeholders while children load, shaped like them: tracks (rows), albums (square), seasons (posters); a screenful at most. */
function ChildrenSkeleton({ kind, count }: { kind: string; count: number }) {
  const shown = Array.from({ length: Math.min(count, kind === 'album' ? 12 : 10) }, (_, n) => n)
  if (kind === 'album')
    return (
      <View style={{ gap: space[2] }}>
        {shown.map((n) => (
          <Skeleton key={n} style={{ height: px(48), borderRadius: radius.md }} />
        ))}
      </View>
    )
  return (
    <Grid rowGap={space[10]}>
      {shown.map((n) => (
        <View key={n} style={{ gap: space[2] }}>
          <Skeleton style={{ aspectRatio: kind === 'artist' ? 1 : 2 / 3, borderRadius: radius.lg }} />
          <Skeleton style={{ height: px(16), width: '75%', borderRadius: radius.sm }} />
        </View>
      ))}
    </Grid>
  )
}
