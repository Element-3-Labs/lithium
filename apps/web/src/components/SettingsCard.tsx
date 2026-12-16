import { ChevronDown } from 'lucide-react'
import { type ReactNode, useId, useState } from 'react'
import { cn } from '@/lib/utils'

/**
 * A settings card: an icon, a name and a one-line status; opens to its settings, across both
 * columns of the grid it sits in, or calls `onOpen` (its settings live in a dialog).
 */
export default function SettingsCard({ icon, title, badge, status, warning, defaultOpen = false, onOpen, children }: { icon: ReactNode; title: string; badge?: ReactNode; status: ReactNode; warning?: boolean; defaultOpen?: boolean; onOpen?: (opener: HTMLElement) => void; children?: ReactNode }) {
  // `defaultOpen` often turns true once the settings load: the card opens then, and never closes by
  // itself (saving a key would otherwise fold it under the person). Their click decides after that.
  const [suggested, setSuggested] = useState(defaultOpen)
  if (defaultOpen && !suggested) setSuggested(true)
  const [choice, setChoice] = useState<boolean | null>(null)
  const open = choice ?? suggested
  const id = useId()
  return (
    <section aria-labelledby={`${id}-name`} className={cn('rounded-xl bg-surface', open && !onOpen && '@2xl:col-span-2')}>
      <button
        type="button"
        aria-expanded={onOpen ? undefined : open}
        aria-controls={onOpen ? undefined : `${id}-body`}
        aria-haspopup={onOpen ? 'dialog' : undefined}
        onClick={(event) => (onOpen ? onOpen(event.currentTarget) : setChoice(!open))}
        className="flex w-full items-center gap-3 rounded-xl p-4 text-left sm:gap-4 sm:p-5 transition-colors hover:bg-foreground/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        {icon}
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span id={`${id}-name`} className="font-semibold">
              {title}
            </span>
            {badge && <span className="max-sm:hidden">{badge}</span>}
          </span>
          {/* Narrow screens: where it applies follows the status, so a long name doesn't wrap around it. */}
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className={cn('max-w-full truncate text-sm empty:hidden', warning ? 'text-warning' : 'text-muted-foreground')} aria-live="polite">
              {status}
            </span>
            {badge && <span className="sm:hidden">{badge}</span>}
          </span>
        </span>
        {!onOpen && <ChevronDown aria-hidden className={cn('size-5 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} />}
      </button>
      {open && !onOpen && (
        <div id={`${id}-body`} className="flex flex-col gap-4 px-4 pt-1 pb-4 sm:px-5 sm:pb-5">
          {children}
        </div>
      )}
    </section>
  )
}

/** A card's icon, for settings without an app logo. */
export function CardIcon({ children }: { children: ReactNode }) {
  return <span className="grid size-9 shrink-0 place-items-center sm:size-10 rounded-lg bg-surface-raised text-foreground [&>svg]:size-5">{children}</span>
}

/** The grid settings cards sit in: one column, two on wide screens. */
export function CardGrid({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-1 items-start gap-3 sm:gap-4 @2xl:grid-cols-2">{children}</div>
}
