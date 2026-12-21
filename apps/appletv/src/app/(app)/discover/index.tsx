import type { Found } from '@lithium/core/src/discover/cache'
import { type DiscoverKind, type DiscoverRow, discoverRows, MIN_RATINGS } from '@lithium/core/src/discover/rows'
import { minRating as storedMinRating, setMinRating } from '@/lib/minRating'
import { searchTitles } from '@lithium/core/src/discover/search'
import { genres as tmdbGenres } from '@lithium/core/src/discover/tmdb'
import { type Href, router } from 'expo-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Text, View } from 'react-native'
import { DiscoverTile, TileGrid, Tiles } from '@/components/DiscoverTile'
import { LoadMore } from '@/components/LoadMore'
import { Page, PageTitle, SectionTitle } from '@/components/Page'
import { Row } from '@/components/Row'
import { Skeleton } from '@/components/Skeleton'
import { Notice, Pill, SearchField, TextButton } from '@/components/ui'
import { useFocusArtwork } from '@/lib/artwork'
import { seedsFrom, useProviders, useTileStatus, useTmdb } from '@/lib/discover'
import { useLanding } from '@/lib/landing'
import { useSession } from '@/lib/session'
import { colors, px, space, type } from '@/theme'

type Genre = { id: number; name: string }

const KINDS: { value: DiscoverKind; label: string }[] = [
  { value: 'movie', label: 'Movies' },
  { value: 'show', label: 'Shows' },
  { value: 'music', label: 'Music' },
]
const PLACEHOLDER: Record<DiscoverKind, string> = { movie: 'Search movies', show: 'Search shows', music: 'Search albums and artists' }

/**
 * Discover (web pages/discover.tsx in TV mode): trending, best rated, new and recommended movies, shows
 * and music from the providers, by kind and genre; or a search of them. Focus lands on the first tile.
 */
export default function Discover() {
  const { api } = useSession()
  const { maxAge } = useProviders()
  const minRating = storedMinRating.use()
  const tmdb = useTmdb()
  const { featureTitle } = useFocusArtwork()
  const { landing, arrive } = useLanding()
  const onFeature = useCallback(
    (title: Found, on: boolean) => {
      if (on) arrive()
      featureTitle(title, on)
    },
    [arrive, featureTitle],
  )
  const [kind, setKind] = useState<DiscoverKind>('movie')
  const [genre, setGenre] = useState<number | undefined>(undefined)
  const [typed, setTyped] = useState('')
  const [query, setQuery] = useState('')
  const [result, setResult] = useState<{ rows: DiscoverRow[]; needsKey: boolean } | undefined>(undefined)
  const [found, setFound] = useState<Found[] | undefined>(undefined)
  const [genres, setGenres] = useState<Genre[]>([])

  useEffect(() => {
    if (query) return
    let live = true
    setResult(undefined)
    void (async () => {
      const seeds = await seedsFrom(api)
      const rows = await discoverRows(kind, { genre, maxAge, seeds, minRating })
      if (live) setResult(rows)
    })()
    return () => {
      live = false
    }
  }, [api, kind, genre, maxAge, minRating, query])

  const [more, setMore] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [moreFailed, setMoreFailed] = useState(false)
  // The search the results are for, and its last page loaded.
  const searched = useRef({ key: '', page: 1 })
  useEffect(() => {
    if (!query) return setFound(undefined)
    let live = true
    searched.current = { key: `${kind} ${maxAge} ${query}`, page: 1 }
    setFound(undefined)
    setMore(false)
    setMoreFailed(false)
    searchTitles(kind, query, maxAge)
      .catch(() => ({ items: [], more: false }))
      .then((first) => {
        if (!live) return
        setFound(first.items)
        setMore(first.more)
      })
    return () => {
      live = false
    }
  }, [kind, query, maxAge])

  async function searchMore() {
    const { key, page } = searched.current
    setLoadingMore(true)
    setMoreFailed(false)
    try {
      const next = await searchTitles(kind, query, maxAge, page + 1)
      if (searched.current.key !== key) return
      searched.current.page = page + 1
      // Pages can repeat a title; keep its first place.
      setFound((current) => [...(current ?? []), ...next.items.filter((t) => !current?.some((c) => c.ref === t.ref))])
      setMore(next.more)
    } catch {
      if (searched.current.key === key) setMoreFailed(true)
    } finally {
      setLoadingMore(false)
    }
  }

  useEffect(() => {
    let live = true
    if (kind !== 'music' && tmdb) {
      tmdbGenres(kind === 'movie' ? 'movie' : 'tv')
        .then((g) => live && setGenres(g))
        .catch(() => live && setGenres([]))
    } else setGenres([])
    return () => {
      live = false
    }
  }, [kind, tmdb])

  // Typing searches once the person pauses.
  useEffect(() => {
    if (typed.trim() === query) return
    const timer = setTimeout(() => setQuery(typed.trim()), 400)
    return () => clearTimeout(timer)
  }, [typed, query])

  const titles = query ? (found ?? []) : (result?.rows ?? []).flatMap((r) => r.items)
  const { status, missing, checked } = useTileStatus(titles)
  // "For you" waits for the server's answer rather than briefly showing titles that are here.
  const waiting = result === undefined || (!checked && result.rows.some((r) => r.forYou))
  const rows = (result?.rows ?? []).map((r) => (r.forYou ? { ...r, items: r.items.filter(missing) } : r)).filter((r) => r.items.length)
  const needsKey = !!result?.needsKey
  const muted = [type.body, { color: colors.muted }]

  return (
    <Page>
      <View style={{ gap: space[10] }}>
        <View style={{ gap: space[5] }}>
          <View style={{ gap: space[2] }}>
            <PageTitle>Discover</PageTitle>
            <Text style={[type.body, { maxWidth: px(672), color: colors.muted }]}>What’s popular, best rated and new. Open a title to watch it, or to ask for it when it isn’t here.</Text>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space[6], rowGap: space[3] }}>
            <View accessibilityLabel="Kind" style={{ flexDirection: 'row', gap: space[2] }}>
              {KINDS.map((k) => (
                <Pill
                  key={k.value}
                  label={k.label}
                  on={k.value === kind}
                  onFocus={arrive}
                  onPress={() => {
                    setKind(k.value)
                    setGenre(undefined)
                  }}
                />
              ))}
            </View>
            <SearchField
              value={typed}
              onChangeText={setTyped}
              onSubmitEditing={() => setQuery(typed.trim())}
              placeholder={PLACEHOLDER[kind]}
              width={px(448)}
              onFocus={arrive}
              onClear={() => {
                setTyped('')
                setQuery('')
              }}
            />
          </View>
          {!query && genres.length > 0 && (
            <View accessibilityLabel="Genre" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
              <Pill label="All genres" on={genre === undefined} onFocus={arrive} onPress={() => setGenre(undefined)} />
              {genres.map((g) => (
                <Pill key={g.id} label={g.name} on={g.id === genre} onFocus={arrive} onPress={() => setGenre(g.id)} />
              ))}
            </View>
          )}
          {!query && kind !== 'music' && (
            <View accessibilityLabel="Minimum rating" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
              <Pill label="Any rating" on={minRating === undefined} onFocus={arrive} onPress={() => setMinRating(undefined)} />
              {MIN_RATINGS.map((r) => (
                <Pill key={r} label={`★ ${r}+`} on={r === minRating} onFocus={arrive} onPress={() => setMinRating(r)} />
              ))}
            </View>
          )}
        </View>

        {query ? (
          <View accessibilityState={{ busy: found === undefined }} style={{ gap: space[6] }}>
            <SectionTitle>Results for “{query}”</SectionTitle>
            {found === undefined ? (
              <Tiles />
            ) : found.length ? (
              <>
                <TileGrid titles={found} status={status} onFeature={onFeature} />
                <LoadMore more={more} loading={loadingMore} failed={moreFailed} onMore={() => void searchMore()} />
              </>
            ) : (
              <Text style={muted}>{kind === 'movie' && !tmdb ? 'Searching movies needs a TMDB key: add one in your server’s settings, under Posters and info.' : 'Nothing found. Try the original title, or fewer words.'}</Text>
            )}
          </View>
        ) : (
          <View accessibilityState={{ busy: waiting }} style={{ gap: space[12] }}>
            {waiting ? (
              [1, 2, 3].map((n) => (
                <View key={n} style={{ gap: space[4] }}>
                  <Skeleton style={{ height: px(28), width: px(192) }} />
                  <Tiles row />
                </View>
              ))
            ) : (
              <>
                {needsKey && (
                  <Notice
                    title={kind === 'movie' ? 'Movies need a TMDB key.' : 'More shows need a TMDB key.'}
                    body={`Add a TMDB key in your server’s settings, under Posters and info (or ask the person who runs it)${kind === 'show' ? '. Until then, shows come from TVmaze’s schedule' : ''}.`}
                  />
                )}
                {rows.map((row, r) => (
                  <Row
                    key={`${kind} ${genre} ${minRating} ${row.id}`}
                    title={row.title}
                    tiles={row.items.map((t, i) => (
                      <DiscoverTile key={t.ref} title={t} status={status(t)} onFeature={onFeature} autoFocus={landing && r === 0 && i === 0} />
                    ))}
                    more={<TextButton label="Show all" accessibilityLabel={`Show all: ${row.title}`} onPress={() => router.push({ pathname: '/discover/[row]', params: { row: row.id, kind, ...(genre !== undefined ? { genre: String(genre) } : {}) } } as Href)} />}
                  />
                ))}
                {!rows.length && !(needsKey && kind === 'movie') && <Text style={muted}>{minRating !== undefined && kind !== 'music' ? `Nothing rated ${minRating} or more here. Try a lower minimum.` : 'Nothing to show right now. The providers may be out of reach; try again later.'}</Text>}
              </>
            )}
          </View>
        )}
      </View>
    </Page>
  )
}
