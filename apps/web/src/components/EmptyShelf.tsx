import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from '@/lib/nav'

/** How many frames fade out after the message: enough to read as a row on a wide screen. */
const GHOSTS = [0.8, 0.6, 0.42, 0.28, 0.16, 0.08]

/**
 * An empty Home row, kept at a row's height: a card with what's missing and the way to widen it, then
 * empty poster frames fading out where posters would be. Tiles for `Row`.
 */
export function emptyShelf({ icon: Icon, title, hint, action, link }: { icon: LucideIcon; title: string; hint: string; action?: { label: string; run: () => void }; link?: { label: string; to: string } }): ReactNode[] {
  return [
    // A wide tile (the row gives it a 16:9 frame's width) leaves the text room to breathe.
    <div key="empty" data-shape="wide" className="flex aspect-video flex-col justify-center gap-4 rounded-lg border border-dashed border-border bg-surface/60 p-7">
      <Icon className="size-7 text-muted-foreground" strokeWidth={1.5} aria-hidden />
      <div className="flex flex-col gap-1">
        <p className="text-lg font-semibold tracking-tight text-foreground">{title}</p>
        <p className="text-sm text-muted-foreground">{hint}</p>
      </div>
      {(action || link) && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {action && (
            <button
              type="button"
              onClick={action.run}
              className="rounded-full bg-surface-raised px-3.5 py-1.5 text-sm font-medium text-foreground outline-none transition-colors hover:bg-foreground/10 focus-visible:ring-2 focus-visible:ring-ring"
            >
              {action.label}
            </button>
          )}
          {link && (
            <Link to={link.to} className="rounded-sm text-sm text-muted-foreground underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring">
              {link.label}
            </Link>
          )}
        </div>
      )}
    </div>,
    ...GHOSTS.map((opacity, i) => (
      <div key={i} aria-hidden className="aspect-[2/3] rounded-lg bg-surface" style={{ opacity }} />
    )),
  ]
}

const NAMES = { movie: 'movies', show: 'TV shows', music: 'music' } as const

/** "movies or TV shows": the kinds a row shows, for its empty line. */
export const kindNames = (kinds: readonly (keyof typeof NAMES)[]) => {
  const names = kinds.map((k) => NAMES[k])
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} or ${names.at(-1)}` : names[0]
}
