import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { useEffect, useState } from 'react'
import { useParams } from 'react-router'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { api } from '@/lib/connection'
import { useTitle } from '@/lib/head'
import { Link } from '@/lib/nav'
import { formatLong } from '@/lib/overview'
import { titlePath } from '@/lib/requests'
import { useServerKey } from '@/lib/serverPaths'

type Entry = Schemas['HistoryEntry']

/** One page of history: the server sends 100 plays at a time. */
const PAGE = 100

const METHOD: Record<string, string> = { direct: 'Played as is', remux: 'Repackaged', transcode: 'Converted' }

const when = (iso: string) => new Date(iso).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

/** Server → a person's history: what they played, when, on which device, and whether it was converted. */
export default function Page() {
  const key = useServerKey()
  const { id = '' } = useParams()
  const [name, setName] = useState('')
  const [plays, setPlays] = useState<Entry[] | null>(null)
  const [more, setMore] = useState(false)
  useTitle(name ? `${name}’s history · Lithium` : 'History · Lithium')

  const load = (before?: string) => unwrap(api().GET('/api/v1/stats/people/{id}', { params: { path: { id: Number(id) }, query: { before } } }))

  useEffect(() => {
    load()
      .then((history) => (setName(history.name), setPlays(history.plays), setMore(history.plays.length === PAGE)))
      .catch((e: Error) => toast.error(e.message))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  async function loadMore() {
    try {
      const history = await load(plays?.at(-1)?.started_at)
      setPlays((now) => [...(now ?? []), ...history.plays])
      setMore(history.plays.length === PAGE)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <header>
        <h2 className="text-2xl font-semibold tracking-tight">{name ? `${name}’s history` : 'History'}</h2>
        <p className="mt-2 text-muted-foreground">Everything they played, newest first: when, for how long, on which device, and whether the server converted it.</p>
      </header>

      {plays === null ? (
        <Skeleton className="h-64 rounded-xl" />
      ) : plays.length === 0 ? (
        <p className="rounded-xl border border-border p-6 text-muted-foreground">Nothing played yet.</p>
      ) : (
        <>
          <ol className="rounded-xl border border-border" aria-label="Plays" data-arrival>
            {plays.map((p, i) => (
              <li key={`${p.started_at}-${i}`} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-b border-border/60 px-4 py-3 last:border-b-0">
                <time dateTime={p.started_at} className="w-40 shrink-0 text-sm text-muted-foreground tabular-nums">
                  {when(p.started_at)}
                </time>
                <span className="min-w-0 flex-1">
                  <Link to={titlePath(key, p.item_id)} className="font-medium hover:underline">
                    {p.title}
                  </Link>
                  {p.parent && p.parent_id != null && (
                    <>
                      <span className="text-muted-foreground"> · </span>
                      <Link to={titlePath(key, p.parent_id)} className="text-muted-foreground hover:underline">
                        {p.parent}
                      </Link>
                    </>
                  )}
                </span>
                <span className="text-sm text-muted-foreground">
                  {[formatLong(p.seconds), p.device, p.method && METHOD[p.method]].filter(Boolean).join(' · ')}
                </span>
              </li>
            ))}
          </ol>
          {more && (
            <Button variant="secondary" size="lg" className="self-start" onClick={() => void loadMore()}>
              Show older
            </Button>
          )}
        </>
      )}
    </div>
  )
}
