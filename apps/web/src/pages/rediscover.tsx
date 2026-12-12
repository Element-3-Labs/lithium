import { unwrap } from '@lithium/core'
import { useEffect, useState } from 'react'
import FocusBackdrop from '@/components/FocusBackdrop'
import LoadMore from '@/components/LoadMore'
import PosterTile from '@/components/PosterTile'
import { Skeleton } from '@/components/ui/skeleton'
import { useFocusArtwork } from '@/hooks/useFocusArtwork'
import { useTitle } from '@/lib/head'
import { mergeRediscover, type ServerHome } from '@/lib/home'
import { api, useServers } from '@/lib/servers'
import { titleRef } from '@/lib/titles'

/** Titles asked of each server per page. */
const PAGE = 40
/** The server's largest offset (`/home` refuses more). */
const MAX_OFFSET = 900

/** All of Home's Rediscover row: well-rated titles not started yet, from every server, in a grid that loads more as you scroll. */
export default function Page() {
  useTitle('Rediscover · Lithium')
  const keys = useServers()
    .map((s) => s.key)
    .join(' ')
  const [homes, setHomes] = useState<ServerHome[] | null>(null)
  // The next offset of each server that may have more.
  const [next, setNext] = useState<Record<string, number>>({})
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const { featured, featuredServer, featuredImage, feature } = useFocusArtwork()

  /** The next page from the servers in `from`; a server failing its first page is left out. */
  async function load(from: [string, number][], first: boolean) {
    setLoading(true)
    setFailed(false)
    const pages = await Promise.all(
      from.map(([server, offset]) => unwrap(api(server).GET('/api/v1/home', { params: { query: { sections: 'rediscover', limit: PAGE, offset } } })).catch(() => null)),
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
        else lists[at] = { server, home: { ...lists[at]!.home, rediscover: [...lists[at]!.home.rediscover, ...page.rediscover] } }
      })
      return lists
    })
    setNext(Object.fromEntries(from.flatMap(([server, offset], i) => (pages[i]?.rediscover.length === PAGE && offset + PAGE <= MAX_OFFSET ? [[server, offset + PAGE]] : []))))
  }

  useEffect(() => {
    void load(
      keys.split(' ').filter(Boolean).map((key) => [key, 0]),
      true,
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the servers change
  }, [keys])

  const titles = homes ? mergeRediscover(homes, Infinity) : null
  return (
    <div className="flex flex-col gap-8">
      <FocusBackdrop item={featured} server={featuredServer} image={featuredImage} />
      <h1 className="text-3xl font-semibold tracking-tight">Rediscover</h1>
      <div aria-live="polite" aria-busy={loading} className="flex flex-col gap-8">
        <div className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-x-6 gap-y-8">
          {titles
            ? titles.map(({ server, item }) => <PosterTile key={titleRef(item, server)} item={item} server={server} onFeature={feature} />)
            : [1, 2, 3, 4, 5, 6].map((n) => <Skeleton key={n} className="aspect-[2/3] rounded-lg" />)}
        </div>
        {titles && !titles.length && <p className="text-muted-foreground">Nothing to rediscover right now: well-rated titles you haven’t started show up here.</p>}
        {titles && <LoadMore more={Object.keys(next).length > 0} loading={loading} failed={failed} onMore={() => void load(Object.entries(next), false)} />}
      </div>
    </div>
  )
}
