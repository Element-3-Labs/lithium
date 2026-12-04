import { ChevronDown } from 'lucide-react'
import { type ReactNode, useId, useState } from 'react'
import { cn } from '@/lib/utils'

/**
 * A settings card: an icon, a name and a one-line status; opens to its settings, across both
 * columns of the grid it sits in.
 */
export default function SettingsCard({ icon, title, status, warning, defaultOpen = false, children }: { icon: ReactNode; title: string; status: ReactNode; warning?: boolean; defaultOpen?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen)
  const id = useId()
  return (
    <section aria-labelledby={`${id}-name`} className={cn('rounded-xl bg-surface', open && 'lg:col-span-2')}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={`${id}-body`}
        onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-4 rounded-xl p-5 text-left transition-colors hover:bg-foreground/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        {icon}
        <span className="flex min-w-0 flex-1 flex-col">
          <span id={`${id}-name`} className="font-semibold">
            {title}
          </span>
          <span className={cn('truncate text-sm', warning ? 'text-warning' : 'text-muted-foreground')} aria-live="polite">
            {status}
          </span>
        </span>
        <ChevronDown aria-hidden className={cn('size-5 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div id={`${id}-body`} className="flex flex-col gap-4 px-5 pt-1 pb-5">
          {children}
        </div>
      )}
    </section>
  )
}

/** A card's icon, for settings without an app logo. */
export function CardIcon({ children }: { children: ReactNode }) {
  return <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-surface-raised text-foreground [&>svg]:size-5">{children}</span>
}
