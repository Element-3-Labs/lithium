import { useEffect, useState } from 'react'
import { useFocusArtwork } from '@/hooks/useFocusArtwork'
import FocusBackdrop from '@/components/FocusBackdrop'
import { useParams, useSearchParams } from 'react-router'
import { TileGrid, Tiles, useMaxAge } from '@/components/DiscoverGrid'
import LoadMore from '@/components/LoadMore'
import type { Found } from '@/lib/discover/cache'
import { minRating as storedMinRating } from '@/lib/discover/minRating'
import { type DiscoverKind, rowPage } from '@/lib/discover/rows'
import { seedsFrom, useTileStatus } from '@/lib/discover/servers'
import { useTitle } from '@/lib/head'
import { useServers } from '@/lib/servers'

const KINDS: DiscoverKind[] = ['movie', 'show', 'music']

/** All of a Discover row: its titles in a grid, with more pages when the provider has them. */
export default function Page() {
  const { row = '' } = useParams()
  const [params] = useSearchParams()
  const kind = KINDS.find((k) => k === params.get('kind')) ?? 'movie'
  const genre = kind !== 'music' && params.get('genre') ? Number(params.get('genre')) : undefined
  const keys = useServers()
    .map((s) => s.key)
    .join(' ')
  const maxAge = useMaxAge()
  const minRating = storedMinRating.use()
  const [title, setTitle] = useState('')
  const [titles, setTitles] = useState<Found[] | null | undefined>(undefined)
  const [page, setPage] = useState(1)
  const [more, setMore] = useState(false)
  const [forYou, setForYou] = useState(false)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  // Asks for the same page again after a failure.
  const [attempt, setAttempt] = useState(0)
  useTitle(`${title || 'Discover'} · Lithium`)

  useEffect(() => {
    let live = true
    setLoading(true)
    setFailed(false)
    void (async () => {
      const seeds = await seedsFrom(keys.split(' ').filter(Boolean))
      const found = await rowPage(kind, row, page, { genre, maxAge, seeds, minRating }).catch(() => null)
      if (!live) return
      setLoading(false)
      if (!found) return page === 1 ? setTitles(null) : setFailed(true)
      setTitle(found.title)
      setMore(found.more)
      setForYou(found.forYou)
      // Pages can repeat a title; keep its first place.
      setTitles((current) => {
        const before = page === 1 ? [] : (current ?? [])
        return [...before, ...found.items.filter((t) => !before.some((b) => b.ref === t.ref))]
      })
    })()
    return () => {
      live = false
    }
  }, [keys, kind, row, genre, maxAge, minRating, page, attempt])

  const { status, missing, checked } = useTileStatus(titles ?? [])
  const { featured, featuredServer, featuredImage, featureTitle } = useFocusArtwork()
  // "For you" leaves out what's here, as on Discover, and waits for the servers' answer.
  const shown = forYou ? titles?.filter(missing) : titles
  const waiting = shown === undefined || (forYou && !checked && !shown?.length)

  if (titles === null)
    return (
      <div className="rounded-xl bg-surface p-10">
        <h1 className="text-xl font-semibold">This list isn’t available</h1>
        <p className="mt-2 text-muted-foreground">Its provider can’t be reached right now, or the list no longer exists.</p>
      </div>
    )
  return (
    <div className="flex flex-col gap-8">
      <FocusBackdrop item={featured} server={featuredServer} image={featuredImage} />
      <h1 className="text-3xl font-semibold tracking-tight">{title || ' '}</h1>
      <div aria-live="polite" aria-busy={loading} className="flex flex-col gap-8">
        {waiting ? <Tiles /> : <TileGrid titles={shown ?? []} status={status} onFeature={featureTitle} />}
        {!waiting && <LoadMore more={more} loading={loading} failed={failed} onMore={() => (failed ? setAttempt((a) => a + 1) : setPage((p) => p + 1))} />}
      </div>
    </div>
  )
}
