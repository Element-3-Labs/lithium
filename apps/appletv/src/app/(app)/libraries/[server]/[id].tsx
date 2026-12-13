import type { Schemas } from '@lithium/api-client'
import { type Group, groupAt, type LibraryView, marks, naturalOrder, parseView, RATING_SOURCES, type Sort, SORTS, toEntries, unwrap, viewQuery } from '@lithium/core'
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router'
import { ArrowDownWideNarrow, ArrowUpNarrowWide, Play, Search, Shuffle } from 'lucide-react-native'
import { useCallback, useEffect, useRef, useState } from 'react'
import { FlatList, Platform, Text, TVFocusGuideView, View, type ViewToken } from 'react-native'
import { TileWidth } from '@/components/Grid'
import { JumpBar } from '@/components/JumpBar'
import { BackButton, Main, PageTitle, useMainSize, useToTop } from '@/components/Page'
import { ItemMenuButton, queueActions } from '@/components/ItemMenu'
import { PosterTile } from '@/components/PosterTile'
import { MadeForYou } from '@/components/radio/MadeForYou'
import { Skeleton } from '@/components/Skeleton'
import { Button, ErrorText, Input, Select, styles } from '@/components/ui'
import { Themed, ThemedView, useFocusArtwork } from '@/lib/artwork'
import { libraryChanged, useReloadOn } from '@/lib/events'
import { failed, playableOf, playNow, queue, startRadio } from '@/lib/queue'
import { shownLibrary } from '@/lib/libraries'
import { libraryCount, stationCaption } from '@/lib/radio'
import { ratingSource } from '@/lib/ratings'
import { useSettled } from '@/lib/scene'
import { ServerScope, useSession } from '@/lib/session'
import { storage } from '@/lib/storage'
import { colors, layout, px, radius, space, type } from '@/theme'
import { noteScroll } from '@/lib/scrolling'

type Item = Schemas['Item']
const PAGE = 120
/** No address bar here: no view in it. */
const NO_PARAMS = { has: () => false, get: () => null }
/** The view last used for a library on this device (web lib/librarySort.ts savedView). */
const viewKey = (id: number) => `libraryView-${id}`

/**
 * A library (web pages/libraries/[server]/[id].tsx): its name and count, Play and Shuffle for music
 * and videos, a radio library's "Made for you" and station tiles (web StationTile: selecting one plays it), the toolbar (Sort, order, Unwatched, Fresh only, Genre, Search), the `minmax(9.5rem, 1fr)`
 * grid (a page of 120 loads as its cells come near), and the letter column to jump with.
 * New posters and info, or a finished scan, reload the pages already loaded (the web's events).
 * Inside, `useSession()` is the library's own server: its tiles, pictures and actions are that server's.
 * shortcut: no streaming-library languages or "Not available" (server administration).
 */
export default function Screen() {
  const { server } = useLocalSearchParams<{ server: string }>()
  return (
    <ServerScope server={server}>
      <Library />
    </ServerScope>
  )
}

function Library() {
  const params = useLocalSearchParams<{ server: string; id: string }>()
  const id = Number(params.id)
  const { api, key: serverKey } = useSession()
  useFocusEffect(
    useCallback(() => {
      shownLibrary.set(`${serverKey}:${id}`)
      return () => shownLibrary.set(null)
    }, [serverKey, id]),
  )
  // With music playing, the grid ends clear of the bar (web `lg:pb-32`).
  const playing = !!queue.use()
  const { feature } = useFocusArtwork()
  const main = useMainSize()
  const [library, setLibrary] = useState<Schemas['Library'] | null>(null)
  const source = ratingSource.use()
  const [notFound, setNotFound] = useState(false)
  const [error, setError] = useState('')
  /** One entry per title in the list; `undefined` until its page has loaded. */
  const [items, setItems] = useState<(Item | undefined)[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  /** The grid mounts once the page's cross-fade is over, not in its frames. */
  const settled = useSettled()
  const [query, setQuery] = useState('')
  const [debounced, setDebounced] = useState('')
  const [genres, setGenres] = useState<Schemas['Count'][]>([])
  /** The saved view; `undefined` until read. */
  const [saved, setSaved] = useState<Partial<LibraryView> | null | undefined>(undefined)
  const [index, setIndex] = useState<Group[]>([])
  const [current, setCurrent] = useState<string | null>(null)
  /** A jump waiting for its title: the position to focus once it's there. */
  const [pendingFocus, setPendingFocus] = useState<number | null>(null)
  const [headerHeight, setHeaderHeight] = useState(0)
  /** Keys land on content once: the first title, until a title has had the focus. */
  const [arrived, setArrived] = useState(false)
  /** Whether a radio library's "Made for you" row has radios (null: not known yet): its first one takes the focus, not the grid's. */
  const [madeForYou, setMadeForYou] = useState<boolean | null>(null)
  const list = useRef<FlatList<Item | undefined>>(null)
  const [lastTile, setLastTile] = useState<View | null>(null)
  useToTop(() => list.current?.scrollToOffset({ offset: 0, animated: true }))

  // Music and radio aren't "watched": no Unwatched filter there. Rotten Tomatoes scores movies and shows only.
  const radio = library?.kind === 'radio'
  const music = library?.kind === 'music' || radio
  const scored = library?.kind === 'movies' || library?.kind === 'shows'
  const asked = parseView(NO_PARAMS, saved)
  const view: LibraryView = {
    ...asked,
    ...(music && { unwatched: false }),
    ...(!scored && { fresh: false, ...(asked.sort === 'rotten_tomatoes' && { sort: 'title' as const, order: 'asc' as const }) }),
  }
  const filtered = view.unwatched || view.fresh || !!view.genre
  const key = JSON.stringify(view)

  function setView(change: Partial<LibraryView>) {
    const next = { ...view, ...change }
    setSaved(next)
    // Storage off: the view lasts while the page is open.
    void storage.set(viewKey(id), JSON.stringify(next)).catch(() => {})
  }

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query), 250)
    return () => clearTimeout(timer)
  }, [query])

  // The grid: the web's columns across the main column, and cells all of one height (a tile's shape, its gap and two lines of text).
  const inner = main.width - 2 * main.pad
  const gap = space[6]
  // Clips are wide: the web gives them minmax(14.25rem, 1fr) columns.
  const columns = Math.max(1, Math.floor((inner + gap) / ((library?.kind === 'other' ? px(228) : layout.gridTile) + gap)))
  const tile = (inner - (columns - 1) * gap) / columns
  const aspect = music ? 1 : library?.kind === 'other' ? 16 / 9 : 2 / 3
  const cell = tile / aspect + space[3] + px(44)
  const rowGap = space[10]

  /** Bumped by every fresh load, so a page that arrives for an older view or search is dropped. */
  const generation = useRef(0)
  /** Pages asked for in the current generation. */
  const requested = useRef(new Set<number>())

  /** Loads page `n` of the current list into its place; `fresh` replaces the whole list. */
  const loadPage = useCallback(
    async (n: number, mine = generation.current, fresh = false) => {
      if (requested.current.has(n)) return
      requested.current.add(n)
      try {
        const page = await unwrap(api.GET('/api/v1/libraries/{id}/items', { params: { path: { id }, query: { q: debounced || undefined, limit: PAGE, offset: n * PAGE, ...viewQuery(view, source) } } }))
        if (mine !== generation.current) return
        setTotal(page.total)
        setItems((list) => {
          const next = !fresh && list.length === page.total ? [...list] : Array.from({ length: page.total }, (_, i) => (fresh ? undefined : list[i]))
          page.items.forEach((item, i) => (next[n * PAGE + i] = item))
          return next
        })
      } catch (e) {
        requested.current.delete(n)
        setError((e as Error).message)
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` stands for the view
    [api, id, debounced, key, source],
  )

  // Starts the list over (new library, view or search): its first page and its jump groups.
  useEffect(() => {
    if (saved === undefined || !library) return
    const mine = ++generation.current
    requested.current = new Set()
    setLoading(true)
    setError('')
    void unwrap(api.GET('/api/v1/libraries/{id}/items/index', { params: { path: { id }, query: { q: debounced || undefined, ...viewQuery(view, source) } } })).then(
      (groups) => mine === generation.current && setIndex(groups),
      () => setIndex([]),
    )
    void loadPage(0, mine, true).finally(() => mine === generation.current && setLoading(false))
    list.current?.scrollToOffset({ offset: 0, animated: false })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `loadPage` changes with the view and search
  }, [loadPage, saved === undefined, library?.id])

  // Updates arrive in bursts (a new library sends hundreds): once they settle, the pages loaded so far
  // load again in place, so the focus and scroll stay where they are.
  useReloadOn(
    (event) => libraryChanged(event, id) && !query,
    () => {
      const mine = ++generation.current
      requested.current = new Set()
      const pages = new Set(items.flatMap((item, i) => (item ? [Math.floor(i / PAGE)] : [])))
      for (const n of pages.size ? pages : [0]) void loadPage(n, mine)
    },
    1500,
    serverKey,
  )

  useEffect(() => {
    setNotFound(false)
    void storage.get(viewKey(id)).then(
      (raw) => setSaved(raw ? (JSON.parse(raw) as Partial<LibraryView>) : null),
      () => setSaved(null),
    )
    unwrap(api.GET('/api/v1/libraries/{id}', { params: { path: { id } } })).then(setLibrary, (e: { status?: number; message: string }) => (e.status === 404 ? setNotFound(true) : setError(e.message)))
    void unwrap(api.GET('/api/v1/libraries/{id}/genres', { params: { path: { id } } })).then(setGenres, () => setGenres([]))
  }, [api, id])

  // Pages load as their cells come near the screen (scrolling, the remote, or a jump); the letter column follows the top row.
  const viewed = useRef((_: ViewToken<Item | undefined>[]) => {})
  viewed.current = (tokens) => {
    const shown = tokens.flatMap((t) => (t.index === null ? [] : [t.index]))
    if (!shown.length) return
    const [low, high] = [Math.min(...shown), Math.max(...shown)]
    // About 800 px ahead, as the web's rootMargin.
    for (let n = Math.floor(low / PAGE); n <= Math.floor(Math.min(items.length - 1, high + columns * 3) / PAGE); n++) void loadPage(n)
    setCurrent(groupAt(index, Math.min(items.length - 1, low - (low % columns) + columns - 1)))
  }
  const onViewable = useRef(({ viewableItems }: { viewableItems: ViewToken<Item | undefined>[] }) => viewed.current(viewableItems)).current

  /** Brings the title at `offset` into view, loads its page if needed, and focuses it. */
  function jump(offset: number) {
    list.current?.scrollToOffset({ offset: headerHeight + rowGap + Math.floor(offset / columns) * (cell + rowGap), animated: false })
    void loadPage(Math.floor(offset / PAGE))
    setPendingFocus(offset)
  }

  if (notFound)
    return (
      <View style={{ flex: 1, paddingHorizontal: main.pad, paddingVertical: layout.mainPadY }}>
        {router.canGoBack() && <BackButton />}
        <ThemedView style={{ borderRadius: radius.xl, padding: space[10] }}>
          <Text accessibilityRole="header" style={[type.titleSm, { fontSize: px(20), color: colors.foreground }]}>
            This library isn’t available
          </Text>
          <Text style={[type.body, { marginTop: space[2], color: colors.muted }]}>It may have been removed, or it isn’t shared with you.</Text>
        </ThemedView>
      </View>
    )

  const name = library?.name ?? ''
  const loaded = items.filter((item): item is Item => !!item)
  const stations = loaded.filter((item) => item.kind === 'station')
  /** Plays a station, the loaded stations around it (Next and Previous station move between them), or a radio. */
  const playTile = (item: Item) => (item.kind === 'mix' ? startRadio(api, serverKey, { mix: item.id }, item.title) : playNow(toEntries(serverKey, stations), stations.indexOf(item)))
  const sortLabel = (s: (typeof SORTS)[number]) => (music && s.value === 'played' ? 'Recently played' : s.value === 'rating' && source !== 'best' ? `Rating (${RATING_SOURCES.find((r) => r.value === source)?.label})` : s.label)
  const header = (
    <View onLayout={(e) => setHeaderHeight(e.nativeEvent.layout.height)}>
      {router.canGoBack() && <BackButton />}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', columnGap: space[6], rowGap: space[4] }}>
        <View>
          <PageTitle>{name}</PageTitle>
          <Text style={[type.body, { marginTop: space[2], color: colors.muted }]}>
            {[libraryCount({ radio, narrowed: !!query || filtered, total, stations: stations.length, mixes: loaded.length - stations.length }), view.genre, view.unwatched && 'Unwatched', view.fresh && 'Fresh'].filter(Boolean).join(' · ')}
          </Text>
          {(library?.kind === 'music' || library?.kind === 'other') && total > 0 && (
            <View style={{ marginTop: space[5], flexDirection: 'row', gap: space[3] }}>
              <Button large primary label="Play" icon={<Themed>{(theme) => <Play size={px(16)} color={theme.accentForeground} fill={theme.accentForeground} />}</Themed>} onPress={() => void playableOf(api, serverKey, { library: id }).then((entries) => playNow(entries), (e: Error) => failed(e))} />
              <Button large label="Shuffle" icon={<Shuffle size={px(16)} color={colors.foreground} />} onPress={() => void playableOf(api, serverKey, { library: id }, true).then((entries) => playNow(entries), (e: Error) => failed(e))} />
              <ItemMenuButton label={`More for ${name}`} actions={queueActions((shuffle) => playableOf(api, serverKey, { library: id }, shuffle)).slice(1)} />
            </View>
          )}
        </View>
        {/* One line, as the web's (beside the title when it fits, else on its own row): a tight one narrows the search. */}
        <View style={{ maxWidth: '100%', flexGrow: 1, flexShrink: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: space[3] }}>
          <Select
            label="Sort by"
            minWidth={px(176)}
            value={view.sort}
            options={SORTS.filter((s) => scored || s.value !== 'rotten_tomatoes').map((s) => ({ value: s.value, label: sortLabel(s) }))}
            onChange={(sort: Sort) => setView({ sort, order: naturalOrder(sort) })}
          />
          <Button
            height={px(44)}
            accessibilityLabel={view.order === 'asc' ? 'Ascending' : 'Descending'}
            icon={view.order === 'asc' ? <ArrowUpNarrowWide size={px(16)} color={colors.foreground} /> : <ArrowDownWideNarrow size={px(16)} color={colors.foreground} />}
            onPress={() => setView({ order: view.order === 'asc' ? 'desc' : 'asc' })}
          />
          {!music && <Button large height={px(44)} label="Unwatched" pressed={view.unwatched} onPress={() => setView({ unwatched: !view.unwatched })} />}
          {scored && <Button large height={px(44)} label="Fresh only" pressed={view.fresh} onPress={() => setView({ fresh: !view.fresh })} />}
          {genres.length > 0 && (
            <Select
              label="Genre"
              minWidth={px(160)}
              value={view.genre || 'all'}
              options={[{ value: 'all', label: 'All genres' }, ...genres.map((g) => ({ value: g.label, label: `${g.label} (${g.count})` }))]}
              onChange={(genre) => setView({ genre: genre === 'all' ? '' : genre })}
            />
          )}
          <View style={{ width: px(256), flexShrink: 1, minWidth: px(160), height: px(44), flexDirection: 'row', alignItems: 'center' }}>
            <Search size={px(16)} color={colors.muted} style={{ position: 'absolute', left: px(14) }} />
            <Input
              value={query}
              onChangeText={setQuery}
              placeholder={`Search ${name}`}
              accessibilityLabel={`Search ${name}`}
              returnKeyType="search"
              style={[styles.input, { paddingLeft: px(40), flex: 1, minWidth: 0 }]}
            />
          </View>
        </View>
      </View>
      <ErrorText>{error}</ErrorText>
      {radio && (
        <View style={{ marginTop: rowGap }}>
          <MadeForYou
            autoFocus={!arrived}
            onFeature={(it, on) => {
              if (on) setArrived(true)
              feature(it, on)
            }}
            onShown={setMadeForYou}
          />
        </View>
      )}
    </View>
  )

  return (
    <Main.Provider value={main}>
      <TileWidth.Provider value={tile}>
        <View style={{ flex: 1 }}>
          <FlatList
            ref={list}
            key={columns}
            data={settled ? items : []}
            // Three rows to start, three screens either side: enough ahead of the remote, not hundreds of tiles mounted in batches.
            onScroll={noteScroll}
            initialNumToRender={3}
            windowSize={7}
            extraData={`${pendingFocus} ${arrived}`}
            numColumns={columns}
            keyExtractor={(item, i) => (item ? String(item.id) : `cell-${i}`)}
            onViewableItemsChanged={onViewable}
            columnWrapperStyle={columns > 1 ? { gap } : undefined}
            contentContainerStyle={{ paddingHorizontal: main.pad, paddingVertical: layout.mainPadY, paddingBottom: playing ? px(128) : layout.mainPadY, rowGap }}
            ListHeaderComponent={header}
            // Down from a column the short last row lacks lands on its last tile (tvOS only looks straight down).
            ListFooterComponent={items.length % columns ? <TVFocusGuideView destinations={lastTile ? [lastTile] : []} style={{ height: px(8) }} /> : null}
            ListEmptyComponent={
              loading || !settled ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap }}>
                  {Array.from({ length: 12 }, (_, n) => (
                    <Skeleton key={n} style={{ width: tile, aspectRatio: 2 / 3, borderRadius: radius.lg }} />
                  ))}
                </View>
              ) : (
                <View style={{ alignItems: 'flex-start', gap: space[4] }}>
                  <Text style={[type.body, { color: colors.muted }]}>
                    {query ? `Nothing in ${name} matches “${query}”.` : filtered ? 'Nothing here matches these filters.' : radio ? 'No stations yet.' : 'Nothing here yet. Lithium adds items as it finds them.'}
                  </Text>
                  {filtered && <Button label="Clear filters" onPress={() => setView({ unwatched: false, fresh: false, genre: '' })} />}
                </View>
              )
            }
            renderItem={({ item, index: i }) => (
              <View ref={i === items.length - 1 ? setLastTile : undefined} collapsable={false} style={{ width: tile, height: cell }}>
                {item ? (
                  <PosterTile
                    item={item}
                    {...(radio && { onPress: () => playTile(item), subtitle: stationCaption(item), accessibilityLabel: `Play ${item.title}` })}
                    autoFocus={pendingFocus === i || (!arrived && (!radio || madeForYou === false) && i === 0)}
                    onFeature={(it, on) => {
                      if (on && !arrived) setArrived(true)
                      if (on && pendingFocus === i) setPendingFocus(null)
                      feature(it, on)
                    }}
                  />
                ) : (
                  <Skeleton style={{ width: tile, aspectRatio: aspect, borderRadius: radius.lg }} />
                )}
              </View>
            )}
          />
          <JumpBar marks={marks(index, view.sort, view.order)} current={current} onJump={jump} />
        </View>
      </TileWidth.Provider>
    </Main.Provider>
  )
}
