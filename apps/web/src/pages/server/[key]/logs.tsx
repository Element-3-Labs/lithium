import { plural, unwrap } from '@lithium/core'
import { Copy, Download } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { copyText } from '@/lib/clipboard'
import { api } from '@/lib/connection'
import { isDesktop } from '@/lib/desktop'
import { useTitle } from '@/lib/head'
import { asText, KEPT, type LevelFilter, type LogLine, shown } from '@/lib/logs'

/** How many matching lines the page draws: the rest is in the download. */
const DRAWN = 1_000

const LEVEL_STYLE: Record<string, string> = {
  ERROR: 'text-destructive',
  WARN: 'text-warning',
  INFO: 'text-muted-foreground',
}

/** A kept day (`YYYY-MM-DD`, the server's local date), as "Thursday 25 December". */
const dayLabel = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })

const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })

/** Server → Logs: the server's recent lines, live, filtered by level, area and words; copied or downloaded for support. */
export default function Page() {
  useTitle('Logs · Lithium')
  const [lines, setLines] = useState<LogLine[] | null>(null)
  const [level, setLevel] = useState<LevelFilter>('all')
  const [area, setArea] = useState('all')
  const [query, setQuery] = useState('')
  /** 'live': the recent lines, polled; else a day kept on disk (`YYYY-MM-DD`), read once. */
  const [day, setDay] = useState('live')
  const [days, setDays] = useState<string[]>([])
  const last = useRef(0)

  useEffect(() => {
    void unwrap(api().GET('/api/v1/server/logs/days')).then((kept) => setDays(kept.map((d) => d.day)), () => {})
  }, [])

  useEffect(() => {
    setLines(null)
    last.current = 0
    if (day !== 'live') {
      let current = true
      void unwrap(api().GET('/api/v1/server/logs', { params: { query: { day } } })).then(
        (read) => current && setLines(read),
        (e: Error) => current && (setLines([]), toast.error(e.message)),
      )
      return () => {
        current = false
      }
    }
    const load = () =>
      unwrap(api().GET('/api/v1/server/logs', { params: { query: { after: last.current } } })).then((fresh) => {
        last.current = fresh.at(-1)?.id ?? last.current
        // This page's own reads would fill it every few seconds.
        const others = fresh.filter((l) => !l.fields.includes('uri=/api/v1/server/logs'))
        setLines((now) => (now && !others.length ? now : [...(now ?? []), ...others].slice(-KEPT)))
      })
    void load().catch((e: Error) => toast.error(e.message))
    const timer = setInterval(() => void load().catch(() => {}), 3_000)
    return () => clearInterval(timer)
  }, [day])

  const areas = useMemo(() => [...new Set((lines ?? []).map((l) => l.target))].sort(), [lines])
  const matching = useMemo(() => (lines ?? []).filter((l) => shown(l, level, area, query.trim())), [lines, level, area, query])
  const newestFirst = matching.slice(-DRAWN).reverse()

  function save() {
    const url = URL.createObjectURL(new Blob([asText(matching)], { type: 'text/plain' }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `lithium-logs-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.txt`
    anchor.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h2 className="text-2xl font-semibold tracking-tight">Logs</h2>
        <p className="mt-2 max-w-3xl text-muted-foreground">
          {day === 'live'
            ? `What the server wrote since it started, newest first and updated live: its last ${KEPT.toLocaleString()} lines.`
            : `What the server wrote on ${dayLabel(day)}, newest first.`}{' '}
          The server keeps each day’s lines for 14 days. Copy or download them to send with a bug report.
        </p>
      </header>

      <div className="flex flex-wrap items-center gap-3">
        <Select value={day} onValueChange={setDay}>
          <SelectTrigger className="min-w-44 data-[size=default]:h-11" aria-label="Day" data-arrival>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="live">Live</SelectItem>
            {days.map((d) => (
              <SelectItem key={d} value={d}>
                {dayLabel(d)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={level} onValueChange={(v) => setLevel(v as LevelFilter)}>
          <SelectTrigger className="min-w-44 data-[size=default]:h-11" aria-label="Level">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Every level</SelectItem>
            <SelectItem value="warn">Warnings and errors</SelectItem>
            <SelectItem value="error">Errors</SelectItem>
          </SelectContent>
        </Select>
        <Select value={area} onValueChange={setArea}>
          <SelectTrigger className="max-w-72 min-w-44 data-[size=default]:h-11" aria-label="Area">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Every area</SelectItem>
            {areas.map((a) => (
              <SelectItem key={a} value={a}>
                {a}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Input className="h-11 w-64" type="search" placeholder="Search the lines" aria-label="Search the lines" value={query} onChange={(e) => setQuery(e.target.value)} />
        <div className="ms-auto flex gap-2">
          <Button
            variant="secondary"
            size="lg"
            disabled={!matching.length}
            onClick={() => void copyText(asText(matching)).then((ok) => (ok ? toast.success(`${plural(matching.length, 'line')} copied`) : toast.error('Copying isn’t allowed here')))}
          >
            <Copy aria-hidden /> Copy
          </Button>
          {/* shortcut: the desktop app's web view can't save a generated file; there, Copy does the job until it gets a save dialog. */}
          {!isDesktop && (
            <Button variant="secondary" size="lg" disabled={!matching.length} onClick={save}>
              <Download aria-hidden /> Download
            </Button>
          )}
        </div>
      </div>

      {lines === null ? (
        <Skeleton className="h-96 rounded-xl" />
      ) : (
        <section aria-label="Log lines" className="flex flex-col gap-2">
          <p className="text-sm text-muted-foreground" role="status">
            {matching.length === lines.length ? plural(lines.length, 'line') : `${plural(matching.length, 'line')} of ${lines.length.toLocaleString()}`}
            {matching.length > DRAWN && ` · the newest ${DRAWN.toLocaleString()} shown; the download has them all`}
          </p>
          {newestFirst.length === 0 ? (
            <p className="rounded-xl border border-border p-6 text-muted-foreground">{lines.length ? 'No line matches these filters.' : day === 'live' ? 'Nothing written yet.' : 'Nothing was written that day.'}</p>
          ) : (
            <ol className="overflow-x-auto rounded-xl border border-border bg-surface font-mono text-xs leading-relaxed">
              {newestFirst.map((l) => (
                <li key={l.id} className="flex gap-3 border-b border-border/60 px-4 py-1.5 last:border-b-0">
                  <time dateTime={l.time} title={l.time} className="shrink-0 text-muted-foreground tabular-nums">
                    {time(l.time)}
                  </time>
                  <span className={`w-11 shrink-0 font-semibold ${LEVEL_STYLE[l.level] ?? 'text-muted-foreground'}`}>{l.level}</span>
                  <span className="min-w-0 break-words">
                    <span className="text-muted-foreground">{l.target} </span>
                    {l.message}
                    {l.fields && <span className="text-muted-foreground"> {l.fields}</span>}
                    {l.request_id && <span className="text-muted-foreground"> request {l.request_id}</span>}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </section>
      )}
    </div>
  )
}
