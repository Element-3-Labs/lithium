import { Children, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * A page's main buttons and its "⋯" (`menu`). On phones: 3 `buttons` at most (the rest belongs in the
 * menu), filling the width, with the "⋯" at the right of the last one's line, never alone on its own.
 * `children`: the buttons wider screens add before the menu.
 */
export default function ActionRow({ buttons, children, menu, startHere, className }: { buttons: ReactNode; children?: ReactNode; menu: ReactNode; startHere?: boolean; className?: string }) {
  const all = Children.toArray(buttons)
  return (
    <div data-arrival={startHere || undefined} className={cn('flex flex-wrap items-center gap-3 max-md:[&>button]:grow max-md:[&>span]:grow', className)}>
      {all.slice(0, -1)}
      <div className="flex min-w-0 items-center gap-3 max-md:has-[>:nth-child(2)]:grow md:contents max-md:[&>*:not(:last-child)]:min-w-0 max-md:[&>*:not(:last-child)]:grow">
        {all.at(-1)}
        {children}
        {menu}
      </div>
    </div>
  )
}
