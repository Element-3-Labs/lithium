import { type HomeKind, homeSections, type KindsKey, ROW_KINDS, setHomeSections } from '@/lib/homeSections'
import { cn } from '@/lib/utils'

const LABELS: Record<HomeKind, string> = { movie: 'Movies', show: 'TV Shows', music: 'Music' }

/** Movies, TV Shows and Music toggles for a Home row, remembered on this device. */
export default function KindToggles({ setting }: { setting: KindsKey }) {
  const kinds = homeSections.use()[setting]
  return (
    <span role="group" aria-label="Show" className="flex gap-1">
      {ROW_KINDS[setting].map((kind) => {
        const on = kinds.includes(kind)
        // The last kind on stays on: with none, the row would be empty.
        const last = on && kinds.length === 1
        return (
          <button
            key={kind}
            type="button"
            aria-pressed={on}
            aria-disabled={last || undefined}
            onClick={() => !last && setHomeSections({ [setting]: on ? kinds.filter((k) => k !== kind) : ROW_KINDS[setting].filter((k) => k === kind || kinds.includes(k)) })}
            className={cn('rounded-full px-3 py-1 text-sm whitespace-nowrap transition-colors', on ? 'bg-surface-raised font-medium text-foreground' : 'text-muted-foreground hover:text-foreground', last && 'cursor-default')}
          >
            {LABELS[kind]}
          </button>
        )
      })}
    </span>
  )
}
