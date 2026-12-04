import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { Check, Search } from 'lucide-react'
import { type KeyboardEvent, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/servers'
import { useAdvanced } from '@/lib/session'
import { cn } from '@/lib/utils'
import { sizedSrc } from '@/lib/image'

const PROVIDER: Record<string, string> = { movie: 'TMDB', show: 'TVmaze', artist: 'MusicBrainz', album: 'MusicBrainz' }
const KIND: Record<string, string> = { movie: 'movie', show: 'show', artist: 'artist', album: 'album' }
/** How long typing pauses before the provider is searched again. */
const TYPING_MS = 400

type Target = { id: number; kind: string; title: string; year?: number | null }
/** Going through a list of titles: where this one is, and how to leave it for the next. */
export type MatchWalk = { position: number; total: number; onSkip: () => void }

/**
 * Fixes an item's match: search the provider by title (and year), then choose the right entry, by
 * mouse or keys (the title field has focus; ↓/↑ pick a result, Enter chooses it). The current entry
 * confirms the match. With `walk`, choosing leaves the dialog open for the next title the parent
 * gives it, and Shift+Enter skips. Entering the provider's id stays available with Advanced on.
 */
export default function FixMatchDialog({
  server,
  item,
  context,
  walk,
  open,
  onOpenChange,
  onMatched,
}: {
  server: string
  item: Target
  /** What tells this title apart: its file, library, and why it's listed. */
  context?: { file?: string | null; library?: string; reason?: string }
  walk?: MatchWalk
  open: boolean
  onOpenChange: (open: boolean) => void
  onMatched: (detail: Schemas['ItemDetail']) => void
}) {
  const [advanced] = useAdvanced()
  const [query, setQuery] = useState(item.title)
  const [year, setYear] = useState(item.year ? String(item.year) : '')
  /** The results, with the title they were searched for: the next title doesn't show the last one's for a moment. */
  const [found, setFound] = useState<{ item: number; list: Schemas['MatchCandidate'][] } | null>(null)
  const results = found?.item === item.id ? found.list : null
  const [highlighted, setHighlighted] = useState(0)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [choosing, setChoosing] = useState(false)
  const [manualId, setManualId] = useState('')
  const field = useRef<HTMLInputElement>(null)
  /** The latest search: an older one answering late is dropped. */
  const latest = useRef(0)
  /** A search waiting for typing to pause. */
  const typing = useRef<ReturnType<typeof setTimeout> | null>(null)

  function stopTyping() {
    if (typing.current) clearTimeout(typing.current)
    typing.current = null
  }

  async function search(q = query, y = year) {
    stopTyping()
    const n = ++latest.current
    setBusy(true)
    setError('')
    try {
      const yearNumber = Number(y)
      const list = await unwrap(
        api(server).GET('/api/v1/items/{id}/metadata/candidates', {
          params: { path: { id: item.id }, query: { q: q.trim() || undefined, year: y && yearNumber > 1800 ? yearNumber : undefined } },
        }),
      )
      if (n !== latest.current) return
      setFound({ item: item.id, list })
      setHighlighted(0)
    } catch (e) {
      if (n !== latest.current) return
      setError((e as Error).message)
      setFound({ item: item.id, list: [] })
    } finally {
      if (n === latest.current) setBusy(false)
    }
  }

  /** Searches again once typing pauses. */
  function later(q: string, y: string) {
    stopTyping()
    typing.current = setTimeout(() => void search(q, y), TYPING_MS)
  }

  // Fresh search each time it opens or moves to another title, with that title and year, and the
  // title field ready to type over.
  useEffect(() => {
    if (!open) return
    const y = item.year ? String(item.year) : ''
    setQuery(item.title)
    setYear(y)
    setManualId('')
    setChoosing(false)
    void search(item.title, y)
    field.current?.focus()
    field.current?.select()
    return stopTyping
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, item.id])

  async function choose(candidate: { provider_id: string; current?: boolean }) {
    if (choosing) return
    setChoosing(true)
    try {
      const detail = candidate.current
        ? await unwrap(api(server).POST('/api/v1/items/{id}/metadata/confirm', { params: { path: { id: item.id } } }))
        : await unwrap(api(server).PUT('/api/v1/items/{id}/metadata/match', { params: { path: { id: item.id } }, body: { provider_id: candidate.provider_id.trim() } }))
      onMatched(detail)
      if (!walk) onOpenChange(false)
    } catch (e) {
      toast.error((e as Error).message)
      setChoosing(false)
    }
  }

  /** The title and year fields: ↓/↑ pick a result, Enter chooses it (or searches what was just typed), Shift+Enter skips. */
  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    const count = results?.length ?? 0
    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && count) {
      event.preventDefault()
      const next = (highlighted + (event.key === 'ArrowDown' ? 1 : count - 1)) % count
      setHighlighted(next)
      document.getElementById(`match-result-${next}`)?.scrollIntoView({ block: 'nearest' })
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (event.shiftKey && walk) walk.onSkip()
      else if (typing.current || !count) void search()
      else if (results?.[highlighted]) void choose(results[highlighted])
    }
  }

  const shown = results && results.length > 0 && !busy
  const reason = [context?.file?.split(/[\\/]/).pop(), context?.library].filter(Boolean).join(' · ')

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85dvh] flex-col gap-5 p-8 sm:max-w-2xl" 
        onOpenAutoFocus={(event) => {
          // The title field, ready to type over, rather than the dialog's first button.
          event.preventDefault()
          field.current?.focus()
          field.current?.select()
        }}
      >
        <DialogHeader>
          <DialogTitle className="text-xl">
            Fix match{walk && <span className="ml-2 text-base font-normal text-muted-foreground tabular-nums">{`${walk.position} of ${walk.total}`}</span>}
          </DialogTitle>
          <DialogDescription>
            Search {PROVIDER[item.kind]} and choose the right {KIND[item.kind] ?? 'title'}: ↓ and ↑ pick, Enter chooses{walk ? ', Shift+Enter skips' : ''}.
          </DialogDescription>
        </DialogHeader>
        {context && (
          <div className="flex flex-col gap-1 rounded-lg bg-surface px-4 py-3 text-sm">
            <span className="font-medium">
              {item.title} {item.year && <span className="font-normal text-muted-foreground">{item.year}</span>}
            </span>
            {reason && (
              <span className="truncate text-muted-foreground" title={context.file ?? undefined}>
                {reason}
              </span>
            )}
            {context.reason && <span>{context.reason}</span>}
          </div>
        )}
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault()
            void search()
          }}
        >
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <Label htmlFor="match-query">Title</Label>
            <Input
              ref={field}
              id="match-query"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value)
                later(event.target.value, year)
              }}
              onKeyDown={onKeyDown}
              role="combobox"
              aria-autocomplete="list"
              aria-expanded={!!shown}
              aria-controls="match-results"
              aria-activedescendant={shown ? `match-result-${highlighted}` : undefined}
              className="h-11"
            />
          </div>
          {(item.kind === 'movie' || item.kind === 'show') && (
            <div className="flex w-24 flex-col gap-2">
              <Label htmlFor="match-year">Year</Label>
              <Input
                id="match-year"
                value={year}
                onChange={(event) => {
                  const y = event.target.value.replace(/\D/g, '').slice(0, 4)
                  setYear(y)
                  later(query, y)
                }}
                onKeyDown={onKeyDown}
                inputMode="numeric"
                className="h-11"
              />
            </div>
          )}
          <Button type="submit" size="lg" disabled={busy}>
            <Search /> Search
          </Button>
        </form>

        <div className="-mx-2 min-h-24 overflow-y-auto px-2" aria-live="polite" aria-busy={busy}>
          {error && (
            <p className="text-sm text-danger" role="alert">
              {error}
            </p>
          )}
          {busy && !results?.length && <p className="text-sm text-muted-foreground">Searching…</p>}
          {results?.length === 0 && !error && !busy && <p className="text-sm text-muted-foreground">Nothing found. Try another title, or no year.</p>}
          {results && results.length > 0 && (
            <ul id="match-results" role="listbox" aria-label="Results" className={cn('flex flex-col gap-2', busy && 'opacity-60')}>
              {results.map((r, index) => (
                <li
                  key={r.provider_id}
                  id={`match-result-${index}`}
                  role="option"
                  aria-selected={index === highlighted}
                  // Before the field loses focus: the click chooses it.
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setHighlighted(index)}
                  onClick={() => void choose(r)}
                  className={cn(
                    'flex w-full cursor-pointer items-start gap-4 rounded-lg bg-surface p-3 text-left transition-colors',
                    // Drawn inside the edge: the scrolling list would cut off an outline.
                    index === highlighted && 'bg-foreground/10 outline-2 -outline-offset-2 outline-primary',
                    r.current && 'ring-2 ring-inset ring-primary',
                  )}
                >
                  {r.poster_url ? (
                    <img src={sizedSrc(r.poster_url, 56)} alt="" referrerPolicy="no-referrer" loading="lazy" className="aspect-[2/3] w-14 shrink-0 rounded object-cover" />
                  ) : (
                    <span className="aspect-[2/3] w-14 shrink-0 rounded bg-surface-raised" />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-2">
                      <span className="truncate font-medium">{r.title}</span>
                      {r.year && <span className="shrink-0 text-muted-foreground">{r.year}</span>}
                      {r.current && (
                        <span className="ml-auto flex shrink-0 items-center gap-1 text-sm text-primary">
                          <Check className="size-4" /> Current, looks right
                        </span>
                      )}
                    </span>
                    {r.overview && <span className="mt-1 line-clamp-2 block text-sm text-muted-foreground">{r.overview}</span>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {walk && (
          <div className="flex justify-end">
            <Button type="button" variant="secondary" onClick={walk.onSkip}>
              Skip <kbd className="text-xs text-muted-foreground">⇧Enter</kbd>
            </Button>
          </div>
        )}

        {advanced && (
          <form
            className="flex items-end gap-3 border-t border-border pt-4"
            onSubmit={(event) => {
              event.preventDefault()
              if (manualId.trim()) void choose({ provider_id: manualId })
            }}
          >
            <div className="flex flex-1 flex-col gap-2">
              <Label htmlFor="match-id">Or enter the {PROVIDER[item.kind]} id</Label>
              <Input id="match-id" value={manualId} onChange={(event) => setManualId(event.target.value)} className="h-11" />
            </div>
            <Button type="submit" variant="secondary" size="lg" disabled={!manualId.trim()}>
              Match
            </Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
