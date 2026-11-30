import type { Schemas } from '@lithium/api-client'
import { providerImage, unwrap } from '@lithium/core'
import { Check, Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { fixSaved } from '@/lib/fixSaved'
import { api } from '@/lib/servers'
import { useAdvanced } from '@/lib/session'
import { cn } from '@/lib/utils'

const PROVIDER: Record<string, string> = { movie: 'TMDB', show: 'TVmaze', artist: 'MusicBrainz', album: 'MusicBrainz' }
const KIND: Record<string, string> = { movie: 'movie', show: 'show', artist: 'artist', album: 'album' }

type Target = { id: number; kind: string; title: string; year?: number | null }

/**
 * Fixes an item's match: search the provider by title (and year), then choose the right entry.
 * Entering the provider's id stays available with Advanced on.
 */
export default function FixMatchDialog({
  server,
  item,
  open,
  onOpenChange,
  onMatched,
}: {
  server: string
  item: Target
  open: boolean
  onOpenChange: (open: boolean) => void
  onMatched: (detail: Schemas['ItemDetail']) => void
}) {
  const [advanced] = useAdvanced()
  const [query, setQuery] = useState(item.title)
  const [year, setYear] = useState(item.year ? String(item.year) : '')
  const [results, setResults] = useState<Schemas['MatchCandidate'][] | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [manualId, setManualId] = useState('')

  async function search() {
    setBusy(true)
    setError('')
    try {
      const yearNumber = Number(year)
      setResults(
        await unwrap(
          api(server).GET('/api/v1/items/{id}/metadata/candidates', {
            params: { path: { id: item.id }, query: { q: query.trim() || undefined, year: year && yearNumber > 1800 ? yearNumber : undefined } },
          }),
        ),
      )
    } catch (e) {
      setError((e as Error).message)
      setResults([])
    } finally {
      setBusy(false)
    }
  }

  // Fresh search each time it opens, with the item's own title and year.
  useEffect(() => {
    if (!open) return
    setQuery(item.title)
    setYear(item.year ? String(item.year) : '')
    setManualId('')
    setResults(null)
    void search()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, item.id])

  async function choose(providerId: string) {
    try {
      const detail = await unwrap(api(server).PUT('/api/v1/items/{id}/metadata/match', { params: { path: { id: item.id } }, body: { provider_id: providerId.trim() } }))
      toast.success(`Matched to ${detail.title}.`, { description: fixSaved(detail) })
      onMatched(detail)
      onOpenChange(false)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85dvh] flex-col gap-5 p-8 sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-xl">Fix match</DialogTitle>
          <DialogDescription>
            Search {PROVIDER[item.kind]} and choose the right {KIND[item.kind] ?? 'title'}.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault()
            void search()
          }}
        >
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <Label htmlFor="match-query">Title</Label>
            <Input id="match-query" value={query} onChange={(event) => setQuery(event.target.value)} className="h-11" />
          </div>
          {(item.kind === 'movie' || item.kind === 'show') && (
            <div className="flex w-24 flex-col gap-2">
              <Label htmlFor="match-year">Year</Label>
              <Input id="match-year" value={year} onChange={(event) => setYear(event.target.value.replace(/\D/g, '').slice(0, 4))} inputMode="numeric" className="h-11" />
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
          {results?.length === 0 && !error && <p className="text-sm text-muted-foreground">Nothing found. Try another title, or no year.</p>}
          {results && results.length > 0 && (
            <ul className="flex flex-col gap-2">
              {results.map((r) => (
                <li key={r.provider_id}>
                  <button
                    type="button"
                    className={cn(
                      'flex w-full items-start gap-4 rounded-lg bg-surface p-3 text-left transition-colors hover:bg-surface-raised',
                      r.current && 'ring-2 ring-primary',
                    )}
                    onClick={() => void choose(r.provider_id)}
                  >
                    {r.poster_url ? (
                      <img src={providerImage(r.poster_url, 92)} alt="" referrerPolicy="no-referrer" loading="lazy" className="aspect-[2/3] w-14 shrink-0 rounded object-cover" />
                    ) : (
                      <span className="aspect-[2/3] w-14 shrink-0 rounded bg-surface-raised" />
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline gap-2">
                        <span className="truncate font-medium">{r.title}</span>
                        {r.year && <span className="shrink-0 text-muted-foreground">{r.year}</span>}
                        {r.current && (
                          <span className="ml-auto flex shrink-0 items-center gap-1 text-sm text-primary">
                            <Check className="size-4" /> Current
                          </span>
                        )}
                      </span>
                      {r.overview && <span className="mt-1 line-clamp-2 block text-sm text-muted-foreground">{r.overview}</span>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {advanced && (
          <form
            className="flex items-end gap-3 border-t border-border pt-4"
            onSubmit={(event) => {
              event.preventDefault()
              if (manualId.trim()) void choose(manualId)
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
