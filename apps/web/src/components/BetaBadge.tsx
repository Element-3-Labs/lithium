import { cn } from '@/lib/utils'

/** The small "Beta" tag beside the wordmark. */
export default function BetaBadge({ className }: { className?: string }) {
  return <span className={cn('rounded-full bg-primary/15 px-1.5 py-[3px] font-sans text-[11px] font-semibold uppercase leading-none tracking-wide text-primary', className)}>Beta</span>
}
