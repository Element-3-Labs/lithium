import type { Mark } from '@/lib/jumpBar'
import { cn } from '@/lib/utils'

/**
 * The column of group markers beside a library grid (letters, decades, scores…). Empty letters
 * stay visible but dimmed, as on Plex; `current` is the group in view.
 */
export default function JumpBar({ marks, current, onJump }: { marks: Mark[]; current: string | null; onJump: (offset: number) => void }) {
  if (marks.filter((m) => m.offset !== null).length < 2) return null
  return (
    <nav
      aria-label="Jump to"
      className="fixed top-1/2 right-2 z-10 hidden max-h-[calc(100dvh-6rem)] -translate-y-1/2 flex-col items-end overflow-y-auto rounded-xl bg-background/70 px-1 py-2 backdrop-blur md:flex"
    >
      {marks.map((mark) => (
        <button
          key={mark.label}
          type="button"
          disabled={mark.offset === null}
          aria-label={mark.offset === null ? `${mark.label}: no titles` : `Jump to ${mark.label}, ${mark.count} ${mark.count === 1 ? 'title' : 'titles'}`}
          aria-current={mark.label === current ? 'true' : undefined}
          className={cn(
            'min-w-7 rounded-md px-1.5 py-0.5 text-center text-xs font-medium text-muted-foreground transition-colors hover:bg-surface-raised hover:text-foreground disabled:pointer-events-none disabled:opacity-35',
            mark.label === current && 'bg-surface-raised text-primary',
          )}
          onClick={() => mark.offset !== null && onJump(mark.offset)}
        >
          {mark.label}
        </button>
      ))}
    </nav>
  )
}
