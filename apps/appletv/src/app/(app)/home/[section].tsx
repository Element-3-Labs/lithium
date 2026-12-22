import { continueRows, type ServerHome, titleRef, unwrap } from '@lithium/core'
import { useLocalSearchParams } from 'expo-router'
import { useCallback, useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { Grid } from '@/components/Grid'
import { openTitle } from '@/components/ItemMenu'
import { KindToggles } from '@/components/KindToggles'
import { LoadMore } from '@/components/LoadMore'
import { Page, PageTitle } from '@/components/Page'
import { PosterTile } from '@/components/PosterTile'
import { Skeleton } from '@/components/Skeleton'
import { useFocusArtwork } from '@/lib/artwork'
import { type HomeRow, type HomeSection, ROW_TITLES, sectionTiles, type SectionTile } from '@/lib/homeRows'
import { useHomeSections } from '@/lib/homeSections'
import { useLanding } from '@/lib/landing'
import { useServers } from '@/lib/session'
import { colors, radius, space, type } from '@/theme'

/** Titles asked of each server per page. */
const PAGE = 40
/** The server's largest offset (`/home` refuses more). */
const MAX_OFFSET = 900
const EMPTY: Record<HomeRow, string> = {
  available: 'Nothing new right now: titles you asked for show up here once they arrive.',
  continue: 'Nothing started right now: what you stop in the middle shows up here.',
  next: 'No new episodes right now: the next ones of the shows you watch show up here.',
  top: 'Nothing watched yet: what people watch most shows up here.',
  listened: 'Nothing played yet: the music people play most shows up here.',
  recent: 'Nothing added yet: new titles show up here.',
  rediscover: 'Nothing to rediscover right now: well-rated titles you haven’t started show up here.',
}

/** All of a Home row (web pages/home/[section].tsx), from every server in use, in a grid that loads more as the remote nears its end. */
export default function HomeRowPage() {
  const params = useLocalSearchParams<{ section: string }>()
  const row = (params.section ?? '') in ROW_TITLES ? (params.section as HomeRow) : null
  const { inUse, apiFor } = useServers()
  const keys = inUse.map((s) => s.key).join(' ')
  const sections = useHomeSections()
  // Top watched and Recently added show the kinds chosen for them, here as on Home.
  const kinds = { top_kinds: sections.topKinds.join(','), recent_kinds: sections.recentKinds.join(',') }
  const [homes, setHomes] = useState<ServerHome[] | null>(null)
  const [started, setStarted] = useState<SectionTile[] | null>(null)
  // The next offset of each server that may have more.
  const [next, setNext] = useState<Record<string, number>>({})
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  /** "Now available" titles opened here (`server:request`). */
  const [seen, setSeen] = useState<Set<string>>(new Set())
  const { feature } = useFocusArtwork()
  const { landing, arrive } = useLanding()
  const onFeature = useCallback((item: Parameters<typeof feature>[0], on: boolean, server: string) => (on && arrive(), feature(item, on, server)), [arrive, feature])

  /** The next page of section `of` from the servers in `from`; a server failing its first page is left out. */
  async function load(of: HomeSection, from: [string, number][], first: boolean) {
    setLoading(true)
    setFailed(false)
    const pages = await Promise.all(from.map(([server, offset]) => unwrap(apiFor(server).GET('/api/v1/home', { params: { query: { sections: of, limit: PAGE, offset, ...kinds } } })).catch(() => null)))
    setLoading(false)
    if (!first && pages.some((p) => !p)) return setFailed(true)
    setHomes((current) => {
      const lists = first ? [] : [...(current ?? [])]
      from.forEach(([server], i) => {
        const page = pages[i]
        if (!page) return
        const at = lists.findIndex((h) => h.server === server)
        if (at < 0) lists.push({ server, home: page })
        else lists[at] = { server, home: { ...lists[at]!.home, [of]: [...(lists[at]!.home[of] ?? []), ...(page[of] ?? [])] } }
      })
      return lists
    })
    setNext(Object.fromEntries(from.flatMap(([server, offset], i) => (pages[i]?.[of]?.length === PAGE && offset + PAGE <= MAX_OFFSET ? [[server, offset + PAGE]] : []))))
  }

  const kindsKey = row === 'top' ? kinds.top_kinds : row === 'recent' ? kinds.recent_kinds : ''
  useEffect(() => {
    const servers = keys.split(' ').filter(Boolean)
    setHomes(null)
    // Continue watching isn't a `/home` section: every server's started titles, all at once.
    if (row === 'continue')
      void Promise.all(servers.map((server) => unwrap(apiFor(server).GET('/api/v1/me/continue')).then((items) => items.map((item) => ({ server, item })), () => []))).then((lists) =>
        setStarted(continueRows(lists.flat()).map((s) => ({ ...s, tile: {} }))),
      )
    else if (row)
      void load(
        row,
        servers.map((key) => [key, 0]),
        true,
      )
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `keys` and `kindsKey` stand for the servers and kinds asked
  }, [keys, row, kindsKey])

  if (!row)
    return (
      <Page>
        <PageTitle>This list doesn’t exist</PageTitle>
      </Page>
    )
  const tiles = row === 'continue' ? started : homes && sectionTiles(row, homes, Infinity).filter((t) => t.request_id === undefined || !seen.has(`${t.server}:${t.request_id}`))
  const toggles = row === 'top' ? 'topKinds' : row === 'recent' ? 'recentKinds' : null
  return (
    <Page>
      <View style={{ gap: space[8] }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space[4] }}>
          <PageTitle>{ROW_TITLES[row]}</PageTitle>
          {toggles && <KindToggles setting={toggles} />}
        </View>
        <View accessibilityState={{ busy: loading }} style={{ gap: space[8] }}>
          <Grid>
            {tiles
              ? tiles.map(({ server, item, request_id, tile }, i) => (
                  <PosterTile
                    key={`${server}:${titleRef(item, server)}`}
                    item={item}
                    server={server}
                    onFeature={onFeature}
                    autoFocus={i === 0 && landing}
                    {...tile}
                    // Opening an arrived title counts as having seen it.
                    onPress={
                      request_id === undefined
                        ? undefined
                        : () => {
                            setSeen((current) => new Set([...current, `${server}:${request_id}`]))
                            void apiFor(server).POST('/api/v1/requests/{id}/seen', { params: { path: { id: request_id } } }).catch(() => {})
                            openTitle(titleRef(item, server))
                          }
                    }
                  />
                ))
              : [1, 2, 3, 4, 5, 6].map((n) => <Skeleton key={n} style={{ aspectRatio: 2 / 3, borderRadius: radius.lg }} />)}
          </Grid>
          {tiles && !tiles.length && <Text style={[type.body, { color: colors.muted }]}>{EMPTY[row]}</Text>}
          {tiles && row !== 'continue' && <LoadMore more={Object.keys(next).length > 0} loading={loading} failed={failed} onMore={() => void load(row, Object.entries(next), false)} />}
        </View>
      </View>
    </Page>
  )
}
