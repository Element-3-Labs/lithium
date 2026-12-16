import { type ReactNode, useId, useLayoutEffect, useRef } from 'react'
import { useLocation, useNavigationType } from 'react-router'
import { keyboardOrTv } from '@/lib/focusFirstMedia'
import { Link } from '@/lib/nav'
import { RING, revealIn } from '@/lib/spatialNav'
import { cn } from '@/lib/utils'

export type SideNavGroup = { /** None: the rows stand on their own, on top. */ label?: string; pages: { to: string; label: string; here: boolean; /** A count waiting there. */ badge?: number }[] }

/** A page opened from the list: focus stays on its row (Right enters the page), instead of going to the page's content. */
export const fromSideNav = (state: unknown) => !!(state as { sideNav?: boolean } | null)?.sideNav

/**
 * A section's pages as a list on the left, in groups, all open, with the page shown beside it.
 * Arrow keys: see `data-nav-pages` in `spatialNav`.
 */
export default function SideNav({ label, groups, children }: { label: string; groups: SideNavGroup[]; children: ReactNode }) {
  const nav = useRef<HTMLElement>(null)
  const id = useId()
  const location = useLocation()
  const navigation = useNavigationType()
  useLayoutEffect(() => {
    const row = nav.current?.querySelector<HTMLElement>('[aria-current="page"]')
    if (!row) return
    revealIn(row, nav.current!, RING)
    if (fromSideNav(location.state) && navigation !== 'POP' && keyboardOrTv()) row.focus({ preventScroll: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per page, as it arrives
  }, [location.key])

  return (
    <div className="grid grid-cols-[11.5rem_minmax(0,1fr)] items-start gap-6 lg:gap-10">
      {/* As tall as fits under the page's title, so its last row is in the window before the page scrolls.
          The padding leaves room for the focus ring, which the scrolling box would cut. */}
      <nav
        ref={nav}
        data-nav-pages
        aria-label={label}
        className="sticky top-20 -m-2 flex max-h-[calc(100dvh-15.5rem-var(--bar,0px))] flex-col gap-5 overflow-y-auto p-2 lg:top-12 lg:max-h-[calc(100dvh-11.5rem-var(--bar,0px))]"
      >
        {groups.map((group, i) => (
          <div key={group.label ?? ''} role={group.label ? 'group' : undefined} aria-labelledby={group.label ? `${id}${i}` : undefined} className="flex flex-col gap-0.5">
            {group.label && (
              <p id={`${id}${i}`} className="px-3 pb-1 text-xs font-medium text-muted-foreground">
                {group.label}
              </p>
            )}
            {group.pages.map((page) => (
              <Link
                key={page.to}
                to={page.to}
                state={{ sideNav: true }}
                aria-current={page.here ? 'page' : undefined}
                className={cn(
                  'flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-surface-raised hover:text-foreground',
                  page.here && 'bg-surface-raised font-medium text-foreground',
                )}
              >
                {page.label}
                {!!page.badge && (
                  <span className="rounded-full bg-primary px-1.5 py-0.5 text-xs font-semibold text-primary-foreground tabular-nums">
                    {page.badge}
                    <span className="sr-only"> waiting</span>
                  </span>
                )}
              </Link>
            ))}
          </div>
        ))}
      </nav>
      {/* Its grids follow this column's width, not the window's. */}
      <div className="@container min-w-0">{children}</div>
    </div>
  )
}
