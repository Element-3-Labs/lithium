import { Check } from 'lucide-react'
import { sizedSrc } from '@/lib/image'
import { cn } from '@/lib/utils'

export type MatchResult = { provider_id: string; title: string; artist?: string | null; year?: number | null; poster_url?: string | null; overview?: string | null; current?: boolean }

/** The provider's titles found, as the list of a search field (`aria-controls="match-results"`), which keeps the focus and moves `highlighted`. */
export default function MatchResults<R extends MatchResult>({ results, highlighted, busy, note, onHighlight, onChoose }: { results: R[]; highlighted: number; busy?: boolean; note?: (result: R) => string | null; onHighlight: (index: number) => void; onChoose: (result: R) => void }) {
  return (
    <ul id="match-results" role="listbox" aria-label="Results" className={cn('flex flex-col gap-2', busy && 'opacity-60')}>
      {results.map((r, index) => (
        <li
          key={r.provider_id}
          id={`match-result-${index}`}
          role="option"
          aria-selected={index === highlighted}
          // Before the field loses focus: the click chooses it.
          onMouseDown={(event) => event.preventDefault()}
          onMouseEnter={() => onHighlight(index)}
          onClick={() => onChoose(r)}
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
              {note?.(r) && <span className="ml-auto shrink-0 text-sm text-muted-foreground">{note(r)}</span>}
            </span>
            {r.artist && <span className="block text-sm text-muted-foreground">{r.artist}</span>}
            {r.overview && <span className="mt-1 line-clamp-2 block text-sm text-muted-foreground">{r.overview}</span>}
          </span>
        </li>
      ))}
    </ul>
  )
}
