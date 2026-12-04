import type { Schemas } from '@lithium/api-client'
import { plural, unwrap } from '@lithium/core'
import { Check, Sparkles } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import Choice from '@/components/Choice'
import FixMatchDialog from '@/components/FixMatchDialog'
import LoadMore from '@/components/LoadMore'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { api } from '@/lib/connection'
import { useTitle } from '@/lib/head'
import { ServerImg } from '@/lib/image'
import { useLibraries } from '@/lib/libraries'
import { Link } from '@/lib/nav'
import { useServerKey } from '@/lib/serverPaths'
import { cn } from '@/lib/utils'

type Match = Schemas['DoubtfulMatch']
const PAGE = 50
const THRESHOLDS = [99, 95, 90, 85, 80, 75, 70, 60, 50, 0]
const fileName = (path: string | null | undefined) => path?.split(/[\\/]/).pop() ?? ''
/** How a confidence reads at a glance: sure, fair, or a guess. */
const tone = (confidence: number) => (confidence >= 85 ? 'text-success' : confidence >= 60 ? 'text-warning' : 'text-danger')

/** Titles an AI model matched, most confident first: validate the sure ones at once, check the others by hand. */
export default function Page() {
  useTitle('AI matches · Lithium')
  const key = useServerKey()
  const { libraries } = useLibraries()
  const own = libraries.filter((l) => l.server === key)
  const [library, setLibrary] = useState('')
  const [items, setItems] = useState<Match[] | null>(null)
  const [confidences, setConfidences] = useState<number[]>([])
  const [atLeast, setAtLeast] = useState('90')
  const [validating, setValidating] = useState(false)
  const [walkAt, setWalkAt] = useState<number | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const [moreFailed, setMoreFailed] = useState(false)
  const total = confidences.length
  const libraryId = library ? Number(library) : undefined

  async function load(append = false) {
    const page = await unwrap(api().GET('/api/v1/matches/ai/review', { params: { query: { library: libraryId, limit: PAGE, offset: append ? (items?.length ?? 0) : 0 } } }))
    setItems((current) => (append && current ? [...current, ...page.items] : page.items))
    setConfidences(page.confidences)
  }

  async function more() {
    setLoadingMore(true)
    setMoreFailed(false)
    try {
      await load(true)
    } catch {
      setMoreFailed(true)
    } finally {
      setLoadingMore(false)
    }
  }

  useEffect(() => {
    void load().catch((e: Error) => toast.error(e.message))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [library])

  /** Takes a row off the list once it's settled. */
  function settled(id: number) {
    const gone = items?.find((m) => m.id === id)
    setItems((current) => current?.filter((m) => m.id !== id) ?? null)
    if (gone?.confidence != null) setConfidences((all) => all.filter((c, i) => c !== gone.confidence || all.indexOf(c) !== i))
  }

  async function confirm(item: Match) {
    try {
      await unwrap(api().POST('/api/v1/items/{id}/metadata/confirm', { params: { path: { id: item.id } } }))
      settled(item.id)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const covered = confidences.filter((c) => c >= Number(atLeast)).length
  async function validateAll() {
    setValidating(true)
    try {
      const done = await unwrap(api().POST('/api/v1/matches/ai/validate', { body: { at_least: Number(atLeast), library: libraryId } }))
      toast.success(`${plural(done.items, 'match', 'matches')} validated`)
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setValidating(false)
    }
  }

  // The walk loads more titles before it runs out, and ends after the last one.
  const fixing = walkAt != null ? items?.[walkAt] : undefined
  useEffect(() => {
    if (walkAt == null || !items || loadingMore) return
    const canLoad = items.length < total && !moreFailed
    if (canLoad && items.length - walkAt <= 5) void more()
    else if (walkAt >= items.length && !canLoad) setWalkAt(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [walkAt, items, total, loadingMore])

  const why = (item: Match) => [`${item.confidence}% sure, says the model`, ...item.notes.filter((n) => !n.startsWith('Found by AI'))].join(' · ')

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">AI matches</h2>
          <p className="mt-2 text-muted-foreground">
            {items === null ? 'Looking…' : total ? `${plural(total, 'title')} an AI model matched, to check. The surest come first.` : 'No AI match left to check.'}
          </p>
        </div>
        {own.length > 1 && (
          <Choice value={library} onChange={setLibrary} options={[{ value: '', label: 'All libraries' }, ...own.map((l) => ({ value: String(l.id), label: l.name }))]} aria-label="Library" />
        )}
      </header>

      {total > 0 && (
        <section aria-labelledby="validate-sure" className="flex flex-col gap-4 rounded-xl bg-surface p-5 sm:flex-row sm:items-center sm:gap-6">
          <Sparkles className="hidden size-6 flex-none text-primary sm:block" aria-hidden />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <h3 id="validate-sure" className="font-semibold">
              Validate the sure ones
            </h3>
            <p className="text-sm text-muted-foreground">Marks every match from this confidence up as right. The others stay below, to check one by one.</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Choice
              value={atLeast}
              onChange={setAtLeast}
              options={THRESHOLDS.map((t) => ({ value: String(t), label: t ? `${t}% and more · ${confidences.filter((c) => c >= t).length}` : `All · ${total}` }))}
              aria-label="From this confidence up"
            />
            <Button size="lg" disabled={!covered || validating} onClick={() => void validateAll()}>
              <Check /> {covered ? `Validate ${plural(covered, 'match', 'matches')}` : 'None that sure'}
            </Button>
          </div>
        </section>
      )}

      {items === null ? (
        <div className="flex flex-col gap-3">
          {[1, 2, 3].map((n) => (
            <Skeleton key={n} className="h-32 rounded-xl" />
          ))}
        </div>
      ) : (
        <ul className="flex flex-col gap-3" data-arrival>
          {items.map((item, index) => (
            <li key={item.id} className="flex flex-wrap items-start gap-5 rounded-xl bg-surface p-5">
              {item.poster_url ? (
                <ServerImg server={key} src={item.poster_url} width={64} alt="" className="aspect-[2/3] w-16 shrink-0 rounded-md object-cover" />
              ) : (
                <span className="aspect-[2/3] w-16 shrink-0 rounded-md bg-surface-raised" />
              )}
              <div className="flex min-w-60 flex-1 flex-col gap-1">
                <Link to={`/title/s-${encodeURIComponent(key)}-${item.id}`} className="font-medium hover:underline">
                  {item.title} {item.year && <span className="font-normal text-muted-foreground">{item.year}</span>}
                </Link>
                <span className="truncate text-sm text-muted-foreground" title={item.file ?? undefined}>
                  {fileName(item.file)} · {item.library}
                </span>
                <p className="mt-1 text-sm">{why(item)}</p>
              </div>
              <div className="flex flex-col items-end gap-3">
                <span className={cn('text-2xl leading-none font-semibold tabular-nums', tone(item.confidence ?? 0))} aria-hidden>
                  {item.confidence}%
                </span>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <Button variant="secondary" onClick={() => void confirm(item)}>
                    <Check /> Looks right
                  </Button>
                  <Button variant="secondary" onClick={() => setWalkAt(index)}>
                    Fix match
                  </Button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      {items && <LoadMore more={items.length < total} loading={loadingMore} failed={moreFailed} onMore={() => void more()} />}

      {fixing && (
        <FixMatchDialog
          server={key}
          item={{ id: fixing.id, kind: fixing.kind, title: fixing.title, year: fixing.year }}
          context={{ file: fixing.file, library: fixing.library, reason: why(fixing) }}
          walk={{ position: walkAt! + 1, total, onSkip: () => setWalkAt(walkAt! + 1) }}
          open
          onOpenChange={(open) => !open && setWalkAt(null)}
          onMatched={() => settled(fixing.id)}
        />
      )}
    </div>
  )
}
