import type { Schemas } from '@lithium/api-client'
import { plural, timeAgo, unwrap } from '@lithium/core'
import { ArrowRight } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { api } from '@/lib/connection'
import { cn } from '@/lib/utils'

type Run = Schemas['OrganizeRun']
type Filter = 'move' | 'skipped' | 'in_place' | 'done' | 'failed'
const SHOWN = 300
const statusTone: Record<string, string> = { skipped: 'text-warning', failed: 'text-danger', done: 'text-success' }

/**
 * Moves a library's files into its naming: a preview first (nothing changes), then the owner
 * applies it, and can undo it (with its own preview).
 */
export default function OrganizeDialog({ library, open, onOpenChange }: { library: Schemas['Library']; open: boolean; onOpenChange: (open: boolean) => void }) {
  const [run, setRun] = useState<Run | null>(null)
  const [lastApplied, setLastApplied] = useState<Run | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState<Filter>('move')
  /** Read by the polling loop, which outlives renders. */
  const isOpen = useRef(open)
  isOpen.current = open

  /** Polls a run until it's applied. */
  async function follow(id: number) {
    let current: Run
    for (;;) {
      current = await unwrap(api().GET('/api/v1/organize/{run}', { params: { path: { run: id } } }))
      setRun(current)
      if (current.state !== 'applying' || !isOpen.current) break
      await new Promise((resolve) => setTimeout(resolve, 1000))
    }
    if (current.state === 'done') {
      setFilter('done')
      if (current.counts.done > 0 && !current.undo_of) setLastApplied(current)
      toast.success(current.undo_of != null ? `Put back ${plural(current.counts.done, 'file')}.` : `Moved ${plural(current.counts.done, 'file')}.`)
    }
  }

  useEffect(() => {
    if (!open) return
    setRun(null)
    setConfirming(false)
    setError('')
    void (async () => {
      const runs = await unwrap(api().GET('/api/v1/libraries/{id}/organize', { params: { path: { id: library.id } } }))
      setLastApplied(runs.find((r) => r.state === 'done' && r.counts.done > 0) ?? null)
      const running = runs.find((r) => r.state === 'applying')
      if (running) await follow(running.id)
    })()
  }, [open, library.id])

  const applying = run?.state === 'applying'
  const finished = run?.state === 'done' || run?.state === 'failed'
  const isUndo = run?.undo_of != null
  const c = run?.counts
  const filters = (
    !c
      ? []
      : finished
        ? [
            { id: 'done', label: isUndo ? 'Put back' : 'Moved', n: c.done },
            { id: 'skipped', label: 'Skipped', n: c.skipped },
            { id: 'failed', label: 'Failed', n: c.failed },
          ]
        : [
            { id: 'move', label: isUndo ? 'To put back' : 'To move', n: c.moves },
            { id: 'skipped', label: 'Skipped', n: c.skipped },
            { id: 'in_place', label: 'Already in place', n: c.in_place },
          ]
  ).filter((f) => f.n > 0 || f.id === 'move' || f.id === 'done') as { id: Filter; label: string; n: number }[]
  const shown = (run?.entries ?? []).filter((e) => e.status === filter)
  /** Entries grouped by movie or show, in order. */
  const groups = new Map<string, Schemas['OrganizeEntry'][]>()
  for (const e of shown.slice(0, SHOWN)) groups.set(e.group, [...(groups.get(e.group) ?? []), e])

  async function preview() {
    setBusy(true)
    setError('')
    try {
      setRun(await unwrap(api().POST('/api/v1/libraries/{id}/organize', { params: { path: { id: library.id } } })))
      setFilter('move')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function apply() {
    if (!run) return
    setConfirming(false)
    setBusy(true)
    try {
      await unwrap(api().POST('/api/v1/organize/{run}/apply', { params: { path: { run: run.id } } }))
      await follow(run.id)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function undo(target: Run) {
    setBusy(true)
    setError('')
    try {
      setRun(await unwrap(api().POST('/api/v1/organize/{run}/undo', { params: { path: { run: target.id } } })))
      setFilter('move')
      setLastApplied(null)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90dvh] flex-col gap-5 p-8 sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="text-xl">{isUndo ? `Put back files in ${library.name}` : `Organize ${library.name}`}</DialogTitle>
          <DialogDescription>
            {!run
              ? 'Moves and renames the files in this library’s folders to match its naming, with their subtitles and artwork. Nothing changes until you apply it, and you can undo it.'
              : applying
                ? 'Moving files… Scans wait until it’s done.'
                : finished
                  ? run.state === 'failed'
                    ? `Stopped: ${run.error}`
                    : 'Done. Lithium’s records followed the files, so watched state and progress are kept.'
                  : 'Preview: nothing has changed yet.'}
          </DialogDescription>
        </DialogHeader>

        {!run ? (
          <div className="flex flex-col gap-4">
            <p className="text-sm text-muted-foreground">
              Files go where {library.rename_imports ? 'this library’s naming' : 'the naming'} puts them
              {(library.episode_template || library.movie_template) && (
                <>
                  : <span className="font-mono">{library.kind === 'movies' ? library.movie_template : library.episode_template}</span>
                </>
              )}
              . Lithium skips files it hasn’t identified, files whose new name is taken, and layouts it wouldn’t recognize.
            </p>
            {lastApplied && (
              <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                Last organized {timeAgo(lastApplied.applied_at ?? lastApplied.created_at)}: {plural(lastApplied.counts.done, 'file')} moved.
                <Button variant="link" size="sm" className="h-auto px-0" disabled={busy} onClick={() => void undo(lastApplied)}>
                  Undo…
                </Button>
              </p>
            )}
          </div>
        ) : (
          <>
            <div className="flex flex-wrap gap-2" role="tablist" aria-label="Show">
              {filters.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  role="tab"
                  aria-selected={filter === f.id}
                  className="rounded-full border px-4 py-1.5 text-sm transition-colors aria-selected:border-primary aria-selected:bg-surface-raised"
                  onClick={() => setFilter(f.id)}
                >
                  {f.label} <span className="text-muted-foreground tabular-nums">{f.n.toLocaleString('en-US')}</span>
                </button>
              ))}
            </div>
            <div className="-mx-2 min-h-0 flex-1 overflow-y-auto px-2" aria-busy={applying}>
              {!shown.length && <p className="py-6 text-sm text-muted-foreground">{filter === 'move' ? 'Everything is already where the naming puts it.' : 'None.'}</p>}
              {[...groups.entries()].map(([group, entries]) => (
                <section key={group} className="mb-4">
                  <h3 className="mb-1 text-sm font-semibold">{group}</h3>
                  <ul className="flex flex-col">
                    {entries.map((e) => (
                      <li key={e.from} className="flex flex-col gap-0.5 border-b py-2 text-sm last:border-0">
                        <span className="font-mono text-xs break-all text-muted-foreground">{e.from}</span>
                        {e.to !== e.from && (
                          <span className="flex items-start gap-1.5 font-mono text-xs break-all">
                            <ArrowRight className="mt-0.5 size-3 shrink-0" aria-label="to" />
                            {e.to}
                          </span>
                        )}
                        {e.reason && <span className={cn('text-xs', statusTone[e.status])}>{e.reason}</span>}
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
              {shown.length > SHOWN && <p className="py-2 text-sm text-muted-foreground">And {(shown.length - SHOWN).toLocaleString('en-US')} more.</p>}
            </div>
          </>
        )}

        {confirming && run && (
          <div className="flex flex-col gap-3 rounded-lg border border-warning/60 bg-surface-raised p-5" role="alert">
            <p className="font-medium">{isUndo ? `Put back ${plural(run.counts.moves, 'file')}?` : `Move and rename ${plural(run.counts.moves, 'file')} in ${library.name}?`}</p>
            <p className="text-sm text-muted-foreground">
              Each file is checked again first: one that changed since this preview, or whose new name is taken, stays where it is. Nothing is overwritten or copied.
            </p>
            <div className="flex gap-2">
              <Button disabled={busy} onClick={() => void apply()}>
                {isUndo ? 'Yes, put them back' : 'Yes, move them'}
              </Button>
              <Button variant="ghost" onClick={() => setConfirming(false)}>
                Not now
              </Button>
            </div>
          </div>
        )}
        {error && (
          <p className="text-sm text-danger" role="alert">
            {error}
          </p>
        )}

        <DialogFooter>
          {!run ? (
            <>
              <Button variant="ghost" onClick={() => onOpenChange(false)}>
                Close
              </Button>
              <Button disabled={busy} onClick={() => void preview()}>
                {busy ? 'Looking…' : 'Preview changes'}
              </Button>
            </>
          ) : finished ? (
            <>
              {run.state === 'done' && run.counts.done > 0 && !isUndo && (
                <Button variant="secondary" disabled={busy} onClick={() => void undo(run)}>
                  Undo…
                </Button>
              )}
              <Button onClick={() => onOpenChange(false)}>Close</Button>
            </>
          ) : (
            !applying && (
              <>
                <Button variant="ghost" onClick={() => onOpenChange(false)}>
                  Cancel
                </Button>
                <Button disabled={busy || !run.counts.moves || confirming} onClick={() => setConfirming(true)}>
                  {isUndo ? `Put back ${plural(run.counts.moves, 'file')}` : `Apply ${plural(run.counts.moves, 'change')}`}
                </Button>
              </>
            )
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
