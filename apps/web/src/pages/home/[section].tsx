import { unwrap } from '@lithium/core'
import { useEffect, useState } from 'react'
import { useParams } from 'react-router'
import FocusBackdrop from '@/components/FocusBackdrop'
import KindToggles from '@/components/KindToggles'
import LoadMore from '@/components/LoadMore'
import PosterTile, { PosterTileSkeleton } from '@/components/PosterTile'
import { useFocusArtwork } from '@/hooks/useFocusArtwork'
import { useTitle } from '@/lib/head'
import type { ServerHome } from '@/lib/home'
import { type HomeRow, type HomeSection, markSeen, ROW_TITLES, sectionTiles, type SectionTile } from '@/lib/homeRows'
import { homeSections } from '@/lib/homeSections'
import { api, useServers } from '@/lib/servers'
import { continueRows } from '@/lib/sources'
import { titleRef } from '@/lib/titles'
import { watchStates } from '@/lib/watchState'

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

/** All of a Home row (`/home/<row>`), from every server, in a grid that loads more as you scroll. */
export default function Page() {
  const { section: param = '' } = useParams()
  const row = param in ROW_TITLES ? (param as HomeRow) : null
  useTitle(`${row ? ROW_TITLES[row] : 'Not found'} · Lithium`)
  const keys = useServers()
    .map((s) => s.key)
    .join(' ')
  const sections = homeSections.use()
  // Top watched and Recently added show the kinds chosen for them, here as on Home.
  const kinds = { top_kinds: sections.topKinds.join(','), recent_kinds: sections.recentKinds.join(',') }
  const [homes, setHomes] = useState<ServerHome[] | null>(null)
  // The next offset of each server that may have more.
  const [next, setNext] = useState<Record<string, number>>({})
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  /** "Now available" titles opened here (`server:request`). */
  const [seen, setSeen] = useState<Set<string>>(new Set())
  const changedStates = watchStates.use()
  const { featured, featuredServer, featuredImage, feature } = useFocusArtwork()

  /** The next page of section `of` from the servers in `from`; a server failing its first page is left out. */
  async function load(of: HomeSection, from: [string, number][], first: boolean) {
    setLoading(true)
    setFailed(false)
    const pages = await Promise.all(
      from.map(([server, offset]) => unwrap(api(server).GET('/api/v1/home', { params: { query: { sections: of, limit: PAGE, offset, ...kinds } } })).catch(() => null)),
    )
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

  // Continue watching isn't a `/home` section: every server's started titles, all at once.
  const [started, setStarted] = useState<SectionTile[] | null>(null)
  const kindsKey = row === 'top' ? kinds.top_kinds : row === 'recent' ? kinds.recent_kinds : ''
  useEffect(() => {
    const servers = keys.split(' ').filter(Boolean)
    setHomes(null)
    if (row === 'continue')
      void Promise.all(servers.map((server) => unwrap(api(server).GET('/api/v1/me/continue')).then((items) => items.map((item) => ({ server, item })), () => []))).then((lists) =>
        setStarted(continueRows(lists.flat()).map((s) => ({ ...s, tile: {} }))),
      )
    else if (row)
      void load(
        row,
        servers.map((key) => [key, 0]),
        true,
      )
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `kindsKey` stands for the kinds asked
  }, [keys, row, kindsKey])

  if (!row)
    return (
      <div className="rounded-xl bg-surface p-10">
        <h1 className="text-xl font-semibold">This list doesn’t exist</h1>
        <p className="mt-2 text-muted-foreground">Home’s rows each have a page; this address isn’t one of them.</p>
      </div>
    )
  const tiles =
    row === 'continue'
      ? // A title marked watched or unwatched leaves it at once, as on Home.
        started?.filter(({ server, item }) => {
          const now = changedStates[`${server}:${item.id}`]
          return !now || (!now.watched && now.position > 0)
        })
      : homes && sectionTiles(row, homes, Infinity).filter((t) => t.request_id === undefined || !seen.has(`${t.server}:${t.request_id}`))
  const toggles = row === 'top' ? 'topKinds' : row === 'recent' ? 'recentKinds' : null
  return (
    <div className="flex flex-col gap-8">
      <FocusBackdrop item={featured} server={featuredServer} image={featuredImage} />
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-3xl font-semibold tracking-tight">{ROW_TITLES[row]}</h1>
        {toggles && <KindToggles setting={toggles} />}
      </div>
      <div aria-live="polite" aria-busy={loading} className="flex flex-col gap-8">
        <div className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-x-6 gap-y-8">
          {tiles
            ? tiles.map(({ server, item, request_id, tile }) => {
                const poster = <PosterTile key={titleRef(item, server)} item={item} server={server} onFeature={feature} {...tile} />
                if (request_id === undefined) return poster
                // Opening an arrived title counts as having seen it.
                const opened = () => {
                  setSeen((current) => new Set([...current, `${server}:${request_id}`]))
                  markSeen([{ server, request_id }])
                }
                return (
                  <div key={titleRef(item, server)} onClickCapture={opened}>
                    {poster}
                  </div>
                )
              })
            : [1, 2, 3, 4, 5, 6].map((n) => <PosterTileSkeleton key={n} />)}
        </div>
        {tiles && !tiles.length && <p className="text-muted-foreground">{EMPTY[row]}</p>}
        {tiles && row !== 'continue' && <LoadMore more={Object.keys(next).length > 0} loading={loading} failed={failed} onMore={() => void load(row, Object.entries(next), false)} />}
      </div>
    </div>
  )
}
