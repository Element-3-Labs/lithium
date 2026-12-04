import type { Schemas } from '@lithium/api-client'
import { plural, unwrap } from '@lithium/core'
import { Check } from 'lucide-react'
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
import { Link } from '@/lib/nav'
import { serverPath } from '@/lib/serverPaths'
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
  }

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [library])

  /** Takes a row off the list once it's settled. */
  function settled(id: number) {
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
      toast(queued ? `Matching ${plural(queued, 'unmatched title')} with AI in the background. Found ones leave this list.` : 'No unmatched title to match.')
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  async function checkExisting() {
    try {
      const { items: queued } = await unwrap(api().POST('/api/v1/matches/check', { params: { query: { library: library === 'all' ? undefined : Number(library) } } }))
      toast(queued ? `Checking ${plural(queued, 'title')} in the background. Doubtful ones appear here as they’re judged.` : 'Every match has been judged already.')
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
        {total > 0 && (
          <Button size="lg" onClick={() => setWalkAt(0)}>
            Fix one by one
          </Button>
        )}
        {models.length > 0 ? (
          <Choice
            value={helper == null ? '' : String(helper)}
            options={[{ value: '', label: 'No AI help' }, ...models.map((m) => ({ value: String(m.id), label: `AI: ${m.name}` }))]}
            onChange={(value) => void chooseHelper(value)}
            aria-label="AI model that helps matching"
          />
        ) : (
          <Link to={serverPath(key, '/settings/models')} className="text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground">
            Let an AI model help
          </Link>
        )}
        {helper != null && (
          <Button variant="secondary" size="lg" onClick={() => void matchWithAi()}>
            Match the unmatched with AI
          </Button>
        )}
        <Button variant="secondary" size="lg" onClick={() => void checkExisting()}>
          Check existing matches
        </Button>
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
        </div>
      </header>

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
                  Fix…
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
