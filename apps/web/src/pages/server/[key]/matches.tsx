import type { Schemas } from '@lithium/api-client'
import { formatEta, plural, unwrap } from '@lithium/core'
import { Check, LoaderCircle, Sparkles } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import FixMatchDialog from '@/components/FixMatchDialog'
import LoadMore from '@/components/LoadMore'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { api } from '@/lib/connection'
import { fixSaved } from '@/lib/fixSaved'
import { useTitle } from '@/lib/head'
import { ServerImg, sizedSrc } from '@/lib/image'
import { useLibraries } from '@/lib/libraries'
import Choice from '@/components/Choice'
import StartsAfter from '@/components/StartsAfter'
import { Link } from '@/lib/nav'
import { serverPath } from '@/lib/serverPaths'
import { useJobs } from '@/lib/jobs'
import { track } from '@/lib/progress'
import { useServerKey } from '@/lib/serverPaths'

type Doubtful = Schemas['DoubtfulMatch']
const PAGE = 50

/** Unmatched and doubtful titles of this server, to confirm or fix quickly. */
export default function Page() {
  useTitle('Matches · Lithium')
  const key = useServerKey()
  const { libraries } = useLibraries()
  const own = libraries.filter((l) => l.server === key)
  const [library, setLibrary] = useState('all')
  const [items, setItems] = useState<Doubtful[] | null>(null)
  const [total, setTotal] = useState(0)
  /** Titles nothing was found for; titles being matched now (new ones, an AI run); matches being judged. */
  const [counts, setCounts] = useState({ unmatched: 0, matching: 0, checking: 0 })
  const jobs = useJobs(key)
  /**
   * How long matching or checking has left: the server's own estimate (the one on the Jobs page),
   * for all libraries; for one library, or when the server has none yet, the pace seen here.
   */
  const left = (which: 'matching' | 'checking') => {
    const local = track(`matches:${key}:${library}:${which}`, counts[which])?.eta
    const server = library === 'all' ? jobs?.jobs.find((j) => j.id === which && j.state === 'running')?.eta_seconds : null
    const eta = server ?? local
    return eta == null ? '' : ` · ${formatEta(eta)}`
  }
  /** Going through the list one by one: the title shown (a fixed one leaves the list, so the next takes its place). */
  const [walkAt, setWalkAt] = useState<number | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const [moreFailed, setMoreFailed] = useState(false)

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

  async function load(append = false) {
    const page = await unwrap(
      api().GET('/api/v1/matches', { params: { query: { library: library === 'all' ? undefined : Number(library), limit: PAGE, offset: append ? (items?.length ?? 0) : 0 } } }),
    )
    setItems((current) => (append && current ? [...current, ...page.items] : page.items))
    setTotal(page.total)
    setCounts({ unmatched: page.unmatched, matching: page.matching, checking: page.checking })
    // Finished runs are forgotten, so the next one keeps its own pace.
    for (const which of ['matching', 'checking'] as const) if (!page[which]) track(`matches:${key}:${library}:${which}`, 0)
  }

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [library])

  /** Takes a row off the list once it's settled. */
  function settled(id: number) {
    if (items?.find((m) => m.id === id)?.status === 'unmatched') setCounts((c) => ({ ...c, unmatched: Math.max(0, c.unmatched - 1) }))
    setItems((current) => current?.filter((m) => m.id !== id) ?? null)
    setTotal((n) => Math.max(0, n - 1))
  }

  async function confirm(item: Doubtful) {
    try {
      const detail = await unwrap(api().POST('/api/v1/items/{id}/metadata/confirm', { params: { path: { id: item.id } } }))
      settled(item.id)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  async function useAlternative(item: Doubtful, alternative: Schemas['MatchCandidate']) {
    try {
      const detail = await unwrap(api().PUT('/api/v1/items/{id}/metadata/match', { params: { path: { id: item.id } }, body: { provider_id: alternative.provider_id } }))
      settled(item.id)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  // The AI models, and the one that helps matching.
  const [models, setModels] = useState<Schemas['AiModel'][]>([])
  const [helper, setHelper] = useState<number | null>(null)
  useEffect(() => {
    // An older server has neither: Matches works without AI help.
    void unwrap(api().GET('/api/v1/models'))
      .then(setModels)
      .catch(() => {})
    void unwrap(api().GET('/api/v1/matches/ai'))
      .then((ai) => setHelper(ai.model_id ?? null))
      .catch(() => {})
  }, [])

  async function chooseHelper(value: string) {
    const model_id = value ? Number(value) : null
    try {
      await unwrap(api().PUT('/api/v1/matches/ai', { body: { model_id } }))
      setHelper(model_id)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  async function matchWithAi() {
    try {
      const { items: queued } = await unwrap(api().POST('/api/v1/matches/ai/run', { params: { query: { library: library === 'all' ? undefined : Number(library) } } }))
      setCounts((c) => ({ ...c, matching: c.matching + queued }))
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  // While titles are being matched or judged, the list follows: found ones leave it, doubtful ones join.
  useEffect(() => {
    if ((!counts.matching && !counts.checking) || walkAt != null) return
    const timer = setTimeout(() => void load().catch(() => {}), 4000)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [counts.matching, counts.checking, items, walkAt])

  async function checkExisting() {
    try {
      const { items: queued } = await unwrap(api().POST('/api/v1/matches/check', { params: { query: { library: library === 'all' ? undefined : Number(library) } } }))
      if (queued) setCounts((c) => ({ ...c, checking: c.checking + queued }))
      else toast('Every match has been checked already.')
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const fileName = (path: string | null | undefined) => path?.split(/[\\/]/).pop() ?? ''
  const reason = (item: Doubtful) =>
    item.status === 'unmatched' ? 'Not matched: no provider entry found for the file’s name.' : item.status === 'failed' ? 'The provider couldn’t be reached last time.' : item.notes.join(' · ')

  // The walk loads more titles before it runs out, and ends after the last one.
  const fixing = walkAt != null ? items?.[walkAt] : undefined
  useEffect(() => {
    if (walkAt == null || !items || loadingMore) return
    const canLoad = items.length < total && !moreFailed
    if (canLoad && items.length - walkAt <= 5) void more()
    // Past the last one: back to the list, where what was skipped is still listed.
    else if (walkAt >= items.length && !canLoad) setWalkAt(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [walkAt, items, total, loadingMore])

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">Matches</h2>
          <p className="mt-2 text-muted-foreground">
            {items === null ? 'Looking…' : total ? `${plural(total, 'title')} to check: not matched, or matched with doubts.` : 'Every match looks right.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {own.length > 1 && (
            <Select value={library} onValueChange={setLibrary}>
              <SelectTrigger className="min-w-48 data-[size=default]:h-11" aria-label="Library">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All libraries</SelectItem>
                {own.map((l) => (
                  <SelectItem key={l.id} value={String(l.id)}>
                    {l.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {counts.checking > 0 ? (
            <div className="flex flex-col gap-1">
              <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
                <LoaderCircle className="size-4 animate-spin text-primary motion-reduce:animate-none" aria-hidden />
                Checking {plural(counts.checking, 'match', 'matches')}…{left('checking')}
              </p>
              <StartsAfter server={key} jobs={['checking']} />
            </div>
          ) : (
            <Button
              variant="secondary"
              size="lg"
              title="Compares each automatic match with the provider’s other results; clearly wrong ones are listed here, unchanged."
              onClick={() => void checkExisting()}
            >
              Look for wrong matches
            </Button>
          )}
          {total > 0 && (
            <Button size="lg" onClick={() => setWalkAt(0)}>
              Fix one by one
            </Button>
          )}
        </div>
      </header>

      {(counts.unmatched > 0 || counts.matching > 0) && (
        <section aria-labelledby="ai-help" className="flex flex-col gap-4 rounded-xl bg-surface p-5 sm:flex-row sm:items-center sm:gap-6">
          <Sparkles className="hidden size-6 flex-none text-primary sm:block" aria-hidden />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <h3 id="ai-help" className="font-semibold">
              Match with AI
            </h3>
            <p className="text-sm text-muted-foreground">
              {counts.unmatched
                ? `${plural(counts.unmatched, 'title')} ${counts.unmatched === 1 ? 'wasn’t' : 'weren’t'} found from the file name. An AI model can read it and tell Lithium what to search; the providers still decide.`
                : 'Every title was found, or is being matched.'}
              {helper != null && ' New titles get this help as they’re added.'}
            </p>
            {counts.matching > 0 && (
              <p className="flex items-center gap-2 text-sm" role="status">
                <LoaderCircle className="size-4 animate-spin text-primary motion-reduce:animate-none" aria-hidden />
                Matching… {plural(counts.matching, 'title')} left{left('matching')}
              </p>
            )}
            <StartsAfter server={key} jobs={['matching']} />
          </div>
          {models.length === 0 ? (
            <Button asChild variant="secondary" size="lg">
              <Link to={serverPath(key, '/settings/models')}>Set up an AI model</Link>
            </Button>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <Choice
                value={helper == null ? '' : String(helper)}
                placeholder="Choose a model"
                options={[{ value: '', label: 'No AI help' }, ...models.map((m) => ({ value: String(m.id), label: m.name }))]}
                onChange={(value) => void chooseHelper(value)}
                aria-label="AI model that helps matching"
              />
              <Button size="lg" disabled={helper == null || counts.unmatched === 0} onClick={() => void matchWithAi()}>
                {counts.unmatched ? `Match ${plural(counts.unmatched, 'title')} with AI` : 'Match with AI'}
              </Button>
            </div>
          )}
        </section>
      )}

      {items === null ? (
        <div className="flex flex-col gap-3">
          {[1, 2, 3].map((n) => (
            <Skeleton key={n} className="h-32 rounded-xl" />
          ))}
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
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
                <p className="mt-1 text-sm">{reason(item)}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {item.status === 'matched' && (
                  <Button variant="secondary" onClick={() => void confirm(item)}>
                    <Check /> Looks right
                  </Button>
                )}
                {item.alternative && (
                  <Button variant="secondary" onClick={() => void useAlternative(item, item.alternative!)} className="max-w-72">
                    {item.alternative.poster_url && <img src={sizedSrc(item.alternative.poster_url, 16)} alt="" referrerPolicy="no-referrer" className="h-6 w-4 rounded-sm object-cover" />}
                    <span className="truncate">
                      Use {item.alternative.title}
                      {item.alternative.year ? ` (${item.alternative.year})` : ''}
                    </span>
                  </Button>
                )}
                <Button variant="secondary" onClick={() => setWalkAt(index)}>
                  Fix match
                </Button>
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
          context={{ file: fixing.file, library: fixing.library, reason: reason(fixing) }}
          walk={{
            position: walkAt! + 1,
            total,
            onSkip: () => setWalkAt(walkAt! + 1),
          }}
          open
          onOpenChange={(open) => !open && setWalkAt(null)}
          onMatched={() => settled(fixing.id)}
        />
      )}
    </div>
  )
}
