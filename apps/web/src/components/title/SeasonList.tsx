import { type ReactNode, useState } from 'react'
import { cn } from '@/lib/utils'

/** One episode row: number, an optional picture, title and a line under it, then what's on its right. */
export type EpisodeRow = { key: string; number: number | null; title: string; line?: ReactNode; picture?: ReactNode; titleLink?: (title: ReactNode) => ReactNode; trailing?: ReactNode }

/**
 * Episodes, the same in a library and on Discover. With several seasons, pills pick one; a season
 * without episodes says why (`empty`).
 */
export default function SeasonList({ seasons }: { seasons: { label: string; rows: EpisodeRow[]; empty?: string }[] }) {
  const [chosen, setChosen] = useState(0)
  const season = seasons[chosen] ?? seasons[0]
  if (!season) return null
  return (
    <div className="flex flex-col gap-6">
      {seasons.length > 1 && (
        <nav aria-label="Season" className="flex flex-wrap gap-2">
          {seasons.map((s, i) => (
            <button
              key={s.label}
              type="button"
              aria-pressed={s === season}
              onClick={() => setChosen(i)}
              className={cn('rounded-full px-4 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground', s === season && 'bg-surface-raised font-medium text-foreground')}
            >
              {s.label}
            </button>
          ))}
        </nav>
      )}
      {season.rows.length ? (
        <ol className="flex flex-col gap-2">
          {season.rows.map((row) => {
            const title = (
              <>
                <p className="truncate font-medium">{row.title}</p>
                {row.line && <p className="truncate text-sm text-muted-foreground">{row.line}</p>}
              </>
            )
            return (
              <li key={row.key}>
                <div className="flex items-center gap-5 rounded-lg bg-surface/80 px-5 py-4 transition-colors hover:bg-surface-raised">
                  <span className="w-8 flex-none text-right text-muted-foreground tabular-nums">{row.number}</span>
                  {row.picture}
                  {row.titleLink ? row.titleLink(title) : <div className="min-w-0 flex-1">{title}</div>}
                  {row.trailing}
                </div>
              </li>
            )
          })}
        </ol>
      ) : (
        <p className="text-muted-foreground">{season.empty}</p>
      )}
    </div>
  )
}
