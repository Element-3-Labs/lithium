import { forwardRef, type CSSProperties, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

type Shape = 'poster' | 'square' | 'round' | 'video'
const SHAPES: Record<Shape, string> = { poster: 'aspect-[2/3] rounded-xl', square: 'aspect-square rounded-xl', round: 'aspect-square rounded-full', video: 'aspect-video rounded-xl' }

/**
 * A title's header, the same in a library and on Discover: its cover, an optional kicker, the
 * title (focused on arrival through `ref`), then `children` (facts, scores, overview) and `actions`
 * (the main buttons and the one "⋯").
 */
export default forwardRef<HTMLHeadingElement, { cover: ReactNode; shape: Shape; coverStyle?: CSSProperties; kicker?: string; title: string; children?: ReactNode; actions: ReactNode; after?: ReactNode }>(function TitleHeader(
  { cover, shape, coverStyle, kicker, title, children, actions, after },
  ref,
) {
  return (
    <header className="grid gap-10 md:grid-cols-[minmax(12rem,18rem)_1fr] md:items-end">
      <div className={cn('overflow-hidden bg-surface-raised shadow-[0_24px_48px_-16px_rgb(0_0_0/0.7)]', SHAPES[shape])} style={coverStyle}>
        {cover}
      </div>
      <div className="flex flex-col gap-5">
        {kicker && <p className="text-sm font-medium tracking-wide text-muted-foreground uppercase">{kicker}</p>}
        <h1 ref={ref} tabIndex={-1} className="text-4xl font-semibold tracking-tight text-balance outline-none md:text-5xl">
          {title}
        </h1>
        {children}
        <div className="flex flex-wrap items-center gap-3 pt-2">{actions}</div>
        {after}
      </div>
    </header>
  )
})

/** The facts line under a title: an optional rating badge, then the facts. */
export function Facts({ facts, rating, ratingTitle }: { facts: (string | number | null | undefined | false)[]; rating?: string | null; ratingTitle?: string }) {
  const shown = facts.filter(Boolean)
  if (!shown.length && !rating) return null
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground">
      {rating && (
        <span className="rounded-sm border border-current px-1.5 text-sm leading-6" title={ratingTitle}>
          {rating}
        </span>
      )}
      {shown.length > 0 && <span>{shown.join(' · ')}</span>}
    </p>
  )
}
