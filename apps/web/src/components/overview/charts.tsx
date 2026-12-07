import { type ReactNode, useEffect, useState } from 'react'
import { Link } from '@/lib/nav'
import { formatHours, gaugeParts, share } from '@/lib/overview'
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
    <section className={cn('flex min-w-0 flex-col gap-5 rounded-xl bg-surface p-6', className)} aria-label={title}>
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

/** A point on the gauge's half circle (0: left end, 1: right end). */
function onArc(fraction: number, r: number) {
  const angle = Math.PI * (1 - fraction)
  return [100 + r * Math.cos(angle), 100 - r * Math.sin(angle)] as const
}

/** The half-circle band from `from` to `to` (fractions). */
function band(from: number, to: number, r: number) {
  const [x1, y1] = onArc(from, r)
  const [x2, y2] = onArc(to, r)
  return `M ${x1} ${y1} A ${r} ${r} 0 0 1 ${x2} ${y2}`
}

/**
 * A half-circle gauge: a value against its limit, in up to two parts (Lithium, then the rest of the
 * machine), the figure in the middle, a legend with each part's own figure under it.
 */
export function Gauge({
  label,
  value,
  detail,
  parts,
  max,
}: {
  label: string
  /** The figure in the middle. */
  value: string
  detail?: string
  /** In order; the first is the strong one. */
  parts: { name: string; value: number; text: string }[]
  max: number
}) {
  const total = parts.reduce((n, p) => n + p.value, 0)
  const percent = share(total, max)
  const spans = gaugeParts(parts.map((p) => p.value), max)
  const high = percent >= 90
  const [hover, setHover] = useState<number | null>(null)
  // Arrival: the arcs start empty and sweep to their values on the next frame.
  const [entered, setEntered] = useState(false)
  useEffect(() => {
    const frame = requestAnimationFrame(() => setEntered(true))
    return () => cancelAnimationFrame(frame)
  }, [])
  return (
    <section className="flex flex-col items-center gap-3 rounded-xl bg-surface p-6" aria-label={label}>
      <h3 className="self-start text-lg font-semibold">{label}</h3>
      <div
        className="relative w-full max-w-56"
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-valuetext={[value, detail].filter(Boolean).join(', ')}
      >
        <svg viewBox="0 0 200 108" className="block w-full" aria-hidden="true">
          <path d={band(0, 1, 82)} fill="none" stroke="var(--surface-raised)" strokeWidth="14" />
          {spans.map((span, i) => {
            // A thin gap where the next part starts.
            const end = spans[i + 1] && spans[i + 1]!.to > spans[i + 1]!.from ? Math.max(span.from, span.to - 0.008) : span.to
            // Each part is the whole half circle, dashed to its stretch: the dash glides between values
            // (and sweeps up on arrival), where a redrawn path would jump.
            const [from, length] = entered ? [span.from * 100, (end - span.from) * 100] : [0, 0]
            return (
              <path
                key={parts[i]!.name}
                d={band(0, 1, 82)}
                pathLength={100}
                fill="none"
                // The rest of the machine in the same hue, lighter: the legend names both.
                stroke={high ? 'var(--danger)' : i === 0 ? 'var(--primary)' : 'color-mix(in oklab, var(--primary) 45%, var(--surface-raised))'}
                strokeWidth={hover === i ? 18 : 14}
                strokeDasharray={`${length} 100`}
                strokeDashoffset={-from}
                className="transition-[stroke-dasharray,stroke-dashoffset,stroke,stroke-width] duration-700 ease-out motion-reduce:transition-none"
                style={{ pointerEvents: length > 0.2 ? 'stroke' : 'none' }}
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
              >
                <title>{`${parts[i]!.name}: ${parts[i]!.text}`}</title>
              </path>
            )
          })}
        </svg>
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-center">
          <span className="text-3xl font-semibold tracking-tight tabular-nums">{value}</span>
        </div>
      </div>
      {detail && <span className="-mt-1 text-sm text-muted-foreground">{detail}</span>}
      {parts.length > 1 && (
        <ul className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
          {parts.map((p, i) => (
            <li key={p.name} className={cn('flex items-center gap-1.5 tabular-nums', hover === i && 'text-foreground')}>
              <span
                aria-hidden="true"
                className="size-2.5 rounded-sm"
                style={{ background: high ? 'var(--danger)' : i === 0 ? 'var(--primary)' : 'color-mix(in oklab, var(--primary) 45%, var(--surface-raised))' }}
              />
              {p.name} {p.text}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/** A small figure in a group: the value over its label; a link when it leads somewhere; highlighted when it needs someone. */
export function Figure({ label, value, detail, to, attention, lead }: { label: string; value: string; detail?: string; to?: string; attention?: boolean; /** The group's headline figure: larger. */ lead?: boolean }) {
  const body = (
    <>
      <span className={cn('font-semibold tracking-tight tabular-nums', lead ? 'text-4xl' : 'text-2xl', attention && 'text-primary')}>{value}</span>
      <span className="text-sm text-muted-foreground">
        {label}
        {detail && <span className="text-muted-foreground/80"> · {detail}</span>}
      </span>
    </>
  )
  return to ? (
    <Link to={to} className="-m-2 flex flex-col gap-0.5 rounded-lg p-2 outline-none transition-colors hover:bg-surface-raised focus-visible:bg-surface-raised">
      {body}
    </Link>
  ) : (
    <div className="flex flex-col gap-0.5">{body}</div>
  )
}

/** One live number in a list: the label, then the value and a quieter second figure, on one line. */
export function LiveRow({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-border/60 py-2.5 last:border-0">
      <dt className="flex-none text-sm text-muted-foreground">{label}</dt>
      {/* Narrow: the second figure goes under the first rather than cutting the label. */}
      <dd className="flex min-w-0 flex-wrap items-baseline justify-end gap-x-2 text-right tabular-nums">
        <span className="font-semibold whitespace-nowrap">{value}</span>
        {detail && <span className="text-sm whitespace-nowrap text-muted-foreground">{detail}</span>}
      </dd>
    </div>
  )
}
