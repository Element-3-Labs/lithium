import { type ReactNode, useState } from 'react'
import { Link } from '@/lib/nav'
import { formatHours, share } from '@/lib/overview'
import { cn } from '@/lib/utils'

/** A headline number: label, value, and an optional line under it. */
export function StatTile({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-xl bg-surface px-5 py-4">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="text-3xl font-semibold tracking-tight">{value}</span>
      {detail && <span className="text-sm text-muted-foreground">{detail}</span>}
    </div>
  )
}

/** A titled panel of the overview. */
export function Panel({ title, note, children, className }: { title: string; note?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn('flex flex-col gap-5 rounded-xl bg-surface p-6', className)} aria-label={title}>
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-lg font-semibold">{title}</h3>
        {note && <span className="text-sm text-muted-foreground">{note}</span>}
      </header>
      {children}
    </section>
  )
}

type Row = { label: string; count: number; href?: string }

/**
 * Ranked horizontal bars in one hue, largest first unless `ordered` keeps the given order
 * (decades). Each row prints its value, so nothing depends on reading the bar.
 */
export function BarList({ rows, format = (n) => n.toLocaleString('en-US'), ordered, total }: { rows: Row[]; format?: (n: number) => string; ordered?: boolean; total?: number }) {
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">Nothing yet.</p>
  const list = ordered ? rows : [...rows].sort((a, b) => b.count - a.count)
  const max = Math.max(...list.map((r) => r.count), 1)
  return (
    <ul className="flex flex-col gap-3">
      {list.map((row) => {
        const name = row.href ? (
          <Link to={row.href} className="truncate hover:underline">
            {row.label}
          </Link>
        ) : (
          <span className="truncate">{row.label}</span>
        )
        return (
          <li key={row.label} className="grid grid-cols-[minmax(6rem,10rem)_1fr_auto] items-center gap-3 text-sm">
            {name}
            <span className="h-2 rounded-r-[4px] bg-primary" style={{ width: `${Math.max(1, (row.count / max) * 100)}%` }} aria-hidden="true" />
            <span className="text-right tabular-nums text-muted-foreground">
              {format(row.count)}
              {total ? ` · ${share(row.count, total)}%` : ''}
            </span>
          </li>
        )
      })}
    </ul>
  )
}

/** One ratio against its limit: a filled track and the figures under it. */
export function Meter({ label, value, max, detail }: { label: string; value: number; max: number; detail: string }) {
  const percent = share(value, max)
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="min-w-0 truncate">{label}</span>
        <span className="flex-none tabular-nums text-muted-foreground">{detail}</span>
      </div>
      <div
        className="h-2 overflow-hidden rounded-full bg-surface-raised"
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-valuetext={detail}
      >
        <div className={cn('h-full rounded-full', percent >= 90 ? 'bg-danger' : 'bg-primary')} style={{ width: `${percent}%` }} />
      </div>
    </div>
  )
}

type Day = { date: string; plays: number; seconds: number }

const dayLabel = (date: string) => new Date(`${date}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

/**
 * Plays or hours per day: one column per day, one hue. Hovering or focusing a column shows its
 * day and value; the table view lists every day.
 */
export function PlaysChart({ days }: { days: Day[] }) {
  const [measure, setMeasure] = useState<'hours' | 'plays'>('hours')
  const [asTable, setAsTable] = useState(false)
  const [active, setActive] = useState<number | null>(null)
  const value = (d: Day) => (measure === 'hours' ? d.seconds : d.plays)
  const show = (n: number) => (measure === 'hours' ? formatHours(n) : n.toLocaleString('en-US'))
  const max = Math.max(...days.map(value), 0)
  const toggle = 'rounded-full px-3 py-1 text-sm text-muted-foreground transition-colors hover:text-foreground'

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1" role="group" aria-label="Measure">
          {(['hours', 'plays'] as const).map((m) => (
            <button key={m} type="button" className={cn(toggle, measure === m && 'bg-surface-raised font-medium text-foreground')} aria-pressed={measure === m} onClick={() => setMeasure(m)}>
              {m === 'hours' ? 'Hours' : 'Plays'}
            </button>
          ))}
        </div>
        <button type="button" className={toggle} onClick={() => setAsTable((t) => !t)}>
          {asTable ? 'Show chart' : 'Show table'}
        </button>
      </div>

      {asTable ? (
        <div className="max-h-72 overflow-y-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground">
              <tr>
                <th className="py-1 font-normal">Day</th>
                <th className="py-1 text-right font-normal">Plays</th>
                <th className="py-1 text-right font-normal">Hours</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {[...days].reverse().map((d) => (
                <tr key={d.date} className="border-t border-border">
                  <td className="py-1">{dayLabel(d.date)}</td>
                  <td className="py-1 text-right">{d.plays}</td>
                  <td className="py-1 text-right">{formatHours(d.seconds)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <div className="relative flex h-40 items-end gap-[2px] border-b border-border" onPointerLeave={() => setActive(null)}>
            <span className="pointer-events-none absolute top-0 left-0 border-t border-border pt-1 pr-2 text-xs text-muted-foreground tabular-nums">{show(max)}</span>
            {days.map((d, i) => (
              <button
                key={d.date}
                type="button"
                className="group relative flex h-full flex-1 items-end justify-center focus-visible:outline-none"
                aria-label={`${dayLabel(d.date)}: ${d.plays} plays, ${formatHours(d.seconds)}`}
                onPointerEnter={() => setActive(i)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
              >
                <span
                  className={cn('block w-full max-w-6 rounded-t-[4px] bg-primary group-focus-visible:ring-2 group-focus-visible:ring-ring', active != null && active !== i && 'opacity-60')}
                  style={{ height: max > 0 ? `${Math.max(value(d) > 0 ? 2 : 0, (value(d) / max) * 100)}%` : 0 }}
                />
              </button>
            ))}
            {active != null && days[active] && (
              <span
                className="pointer-events-none absolute -top-2 -translate-x-1/2 -translate-y-full rounded-md bg-popover px-2 py-1 text-xs whitespace-nowrap shadow-lg"
                style={{ left: `clamp(3rem, ${((active + 0.5) / days.length) * 100}%, calc(100% - 3rem))` }}
                role="status"
              >
                {dayLabel(days[active].date)} · {days[active].plays} plays · {formatHours(days[active].seconds)}
              </span>
            )}
          </div>
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>{days[0] && dayLabel(days[0].date)}</span>
            <span>Today</span>
          </div>
        </div>
      )}
    </div>
  )
}
