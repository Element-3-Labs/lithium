import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { api } from '@/lib/connection'
import { useTitle } from '@/lib/head'
import { Link } from '@/lib/nav'
import { titlePath } from '@/lib/requests'
import { useServerKey } from '@/lib/serverPaths'

type Entry = Schemas['ActivityEntry']
type Kind = Schemas['Kind']

const KINDS: { value: Kind; label: string }[] = [
  { value: 'sign_in', label: 'Sign-ins' },
  { value: 'play', label: 'Plays' },
  { value: 'settings', label: 'Settings' },
  { value: 'people', label: 'People' },
  { value: 'libraries', label: 'Libraries' },
  { value: 'downloads', label: 'Downloads' },
  { value: 'requests', label: 'Requests' },
]

/** One page of the log: the server sends 100 lines at a time. */
const PAGE = 100

const day = (iso: string) => new Date(iso).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })
const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

/** Server → People → Activity log: who signed in, played, and changed what, over the last 90 days. */
export default function Page() {
  useTitle('Activity log · Lithium')
  const key = useServerKey()
  const [kind, setKind] = useState<Kind | 'all'>('all')
  const [person, setPerson] = useState('all')
  const [people, setPeople] = useState<Schemas['User'][]>([])
  const [entries, setEntries] = useState<Entry[] | null>(null)
  const [more, setMore] = useState(false)

  const load = (before?: string) =>
    unwrap(
      api().GET('/api/v1/server/activity-log', {
        params: { query: { kind: kind === 'all' ? undefined : kind, user_id: person === 'all' ? undefined : Number(person), before } },
      }),
    )

  useEffect(() => {
    void unwrap(api().GET('/api/v1/users')).then(setPeople).catch(() => {})
  }, [])
  useEffect(() => {
    setEntries(null)
    load()
      .then((page) => (setEntries(page), setMore(page.length === PAGE)))
      .catch((e: Error) => toast.error(e.message))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, person])

  async function loadMore() {
    try {
      const page = await load(entries?.at(-1)?.at)
      setEntries((now) => [...(now ?? []), ...page])
      setMore(page.length === PAGE)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  // Lines grouped by day, newest first.
  const days: [string, Entry[]][] = []
  for (const entry of entries ?? []) {
    const label = day(entry.at)
    if (days.at(-1)?.[0] === label) days.at(-1)![1].push(entry)
    else days.push([label, [entry]])
  }

  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <header>
        <h2 className="text-2xl font-semibold tracking-tight">Activity log</h2>
        <p className="mt-2 text-muted-foreground">Who signed in, played and changed what on this server, over the last 90 days.</p>
      </header>

      <div className="flex flex-wrap gap-3">
        <Select value={kind} onValueChange={(v) => setKind(v as Kind | 'all')}>
          <SelectTrigger className="min-w-44 data-[size=default]:h-11" aria-label="What" data-arrival>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Everything</SelectItem>
            {KINDS.map((k) => (
              <SelectItem key={k.value} value={k.value}>
                {k.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={person} onValueChange={setPerson}>
          <SelectTrigger className="min-w-44 data-[size=default]:h-11" aria-label="Who">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Everyone</SelectItem>
            {people.map((p) => (
              <SelectItem key={p.id} value={String(p.id)}>
                {p.display_name || p.username}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {entries === null ? (
        <Skeleton className="h-64 rounded-xl" />
      ) : entries.length === 0 ? (
        <p className="rounded-xl border border-border p-6 text-muted-foreground">Nothing in the last 90 days.</p>
      ) : (
        <>
          {days.map(([label, list]) => (
            <section key={label} aria-label={label} className="flex flex-col gap-2">
              <h3 className="font-semibold">{label}</h3>
              <ol className="rounded-xl border border-border">
                {list.map((e, i) => (
                  <li key={`${e.at}-${i}`} className="flex gap-4 border-b border-border/60 px-4 py-2.5 last:border-b-0">
                    <time dateTime={e.at} className="w-20 shrink-0 whitespace-nowrap text-muted-foreground tabular-nums">
                      {time(e.at)}
                    </time>
                    <p className="min-w-0">
                      <span className="font-medium">{e.username}</span> <span className={e.text === 'Failed to sign in' ? 'text-destructive' : undefined}>{e.text.charAt(0).toLowerCase() + e.text.slice(1)}</span>
                      {e.target && ' '}
                      {e.item_id != null && e.target ? (
                        <Link to={titlePath(key, e.item_id)} className="font-medium hover:underline">
                          {e.target}
                        </Link>
                      ) : (
                        e.target && <span className="font-medium">{e.target}</span>
                      )}
                    </p>
                  </li>
                ))}
              </ol>
            </section>
          ))}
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
