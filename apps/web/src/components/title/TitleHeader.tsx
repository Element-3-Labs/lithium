import { forwardRef, type CSSProperties, type ReactNode } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

export type Shape = 'poster' | 'square' | 'round' | 'video'
const SHAPES: Record<Shape, string> = { poster: 'aspect-[2/3] rounded-xl', square: 'aspect-square rounded-xl', round: 'aspect-square rounded-full', video: 'aspect-video rounded-xl' }

/** The header's grid: on phones a small cover beside the title; from `md`, a large one to the left of everything. */
const GRID = 'grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-5 md:grid-cols-[minmax(12rem,18rem)_1fr] md:grid-rows-[1fr_auto] md:gap-x-10'

/** On phones the cover sits beside the title, this wide. */
const PHONE_WIDTH: Record<Shape, string> = { poster: 'w-24', square: 'w-28', round: 'w-28', video: 'w-36' }

/**
 * A title's header, the same in a library and on Discover: its cover, an optional kicker, the
 * title (focused on arrival through `ref`) and `meta` (the facts line), then `children` (scores,
 * overview) and `actions` (the main buttons and the one "⋯"). On phones, a small cover sits beside
 * the title and its facts; from `md`, a large one stands to the left of everything. `startHere` makes
 * the first action where keys and remotes start (`data-arrival`).
 */
export default forwardRef<
  HTMLHeadingElement,
  { cover: ReactNode; shape: Shape; coverStyle?: CSSProperties; kicker?: string; title: string; meta?: ReactNode; children?: ReactNode; actions: ReactNode; after?: ReactNode; startHere?: boolean }
>(function TitleHeader({ cover, shape, coverStyle, kicker, title, meta, children, actions, after, startHere }, ref) {
  return (
    <header className={GRID}>
      <div
        className={cn('overflow-hidden bg-surface-raised shadow-[0_24px_48px_-16px_rgb(0_0_0/0.7)] md:row-span-2 md:w-auto md:self-end', SHAPES[shape], PHONE_WIDTH[shape])}
        style={coverStyle}
      >
        {cover}
      </div>
      <div className="flex min-w-0 flex-col gap-2 md:gap-5 md:self-end">
        {kicker && <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase md:text-sm">{kicker}</p>}
        <h1 ref={ref} tabIndex={-1} className="text-2xl font-semibold tracking-tight text-balance outline-none sm:text-4xl md:text-5xl">
          {title}
        </h1>
        {meta}
      </div>
      <div className="col-span-2 flex flex-col gap-5 md:col-span-1 md:col-start-2">
        {children}
        {/* On phones, each row of buttons fills the width; the menus (⋯) and the Favorites/Later toggles keep their size. */}
        <div data-arrival={startHere || undefined} className="flex flex-wrap items-center gap-3 pt-2 max-sm:[&>*:not([aria-haspopup]):not([aria-pressed])]:grow">{actions}</div>
        {after}
      </div>
    </header>
  )
})

/**
 * The header while its title loads, laid out as it will be: the cover (shaped as the title's, when the
 * tile that opened it said), the title and its facts, the overview's lines and the main buttons.
 */
export function TitleHeaderSkeleton({ shape = 'poster' }: { shape?: Shape }) {
  return (
    <header aria-busy="true" aria-label="Loading" className={GRID}>
      <Skeleton className={cn('md:row-span-2 md:w-auto md:self-end', SHAPES[shape], PHONE_WIDTH[shape])} />
      <div className="flex min-w-0 flex-col gap-3 md:gap-5 md:self-end">
        <Skeleton className="h-7 w-4/5 sm:h-9 md:h-12" />
        <Skeleton className="h-4 w-1/2 sm:h-5" />
      </div>
      <div className="col-span-2 flex flex-col gap-5 md:col-span-1 md:col-start-2">
        <div className="flex max-w-[68ch] flex-col gap-2.5">
          <Skeleton className="h-4 sm:h-5" />
          <Skeleton className="h-4 sm:h-5" />
          <Skeleton className="h-4 w-2/3 md:hidden" />
        </div>
        <div className="flex gap-3 pt-2">
          <Skeleton className="h-10 w-32 max-sm:grow" />
          <Skeleton className="size-10" />
        </div>
      </div>
    </header>
  )
}

/** The facts line under a title: an optional rating badge, then the facts. */
export function Facts({ facts, rating, ratingTitle }: { facts: (string | number | null | undefined | false)[]; rating?: string | null; ratingTitle?: string }) {
  const shown = facts.filter(Boolean)
  if (!shown.length && !rating) return null
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground sm:text-base">
      {rating && (
        <span className="rounded-sm border border-current px-1.5 text-sm leading-6" title={ratingTitle}>
          {rating}
        </span>
      )}
      {shown.length > 0 && <span>{shown.join(' · ')}</span>}
    </p>
  )
}
