import { useEffect, useRef, useState } from 'react'
import { paintHours, type ScheduleMode } from '@/lib/speedSchedule'
import { cn } from '@/lib/utils'

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const MODES: { id: ScheduleMode; label: string; cell: string }[] = [
  { id: 'F', label: 'Full speed', cell: 'bg-success/70' },
  { id: 'L', label: 'Limited', cell: 'bg-warning/80' },
  { id: 'O', label: 'No transfer', cell: 'bg-foreground/10' },
]
const modeOf = (letter: string | undefined) => MODES.find((m) => m.id === letter) ?? MODES[0]!

/**
 * The week, hour by hour: pick a mode, then click or drag over hours to set them (a day's name
 * sets the whole day). Each hour is a button, so it works with a keyboard or a remote too.
 */
export default function SpeedScheduleGrid({ schedule, onChange }: { schedule: string; onChange: (update: (schedule: string) => string) => void }) {
  const [brush, setBrush] = useState<ScheduleMode>('L')
  const painting = useRef(false)
  useEffect(() => {
    const stop = () => (painting.current = false)
    window.addEventListener('pointerup', stop)
    return () => window.removeEventListener('pointerup', stop)
  }, [])
  const paint = (hours: number[]) => onChange((current) => paintHours(current, hours, brush))

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2 text-sm" role="radiogroup" aria-label="Mode to set">
        {MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            role="radio"
            aria-checked={brush === m.id}
            onClick={() => setBrush(m.id)}
            className={cn('flex items-center gap-2 rounded-full px-3 py-1.5 text-muted-foreground hover:bg-foreground/10', brush === m.id && 'bg-surface-raised font-medium text-foreground')}
          >
            <span className={cn('size-3 rounded-sm', m.cell)} aria-hidden="true" />
            {m.label}
          </button>
        ))}
      </div>
      <div className="overflow-x-auto">
        <table className="border-separate border-spacing-0.5 text-xs text-muted-foreground select-none">
          <thead>
            <tr>
              <th />
              {Array.from({ length: 24 }, (_, h) => (
                <th key={h} scope="col" className="w-5 text-center font-normal tabular-nums">
                  {h % 3 === 0 ? h : ''}
                  <span className="sr-only">{h % 3 ? `${h}:00` : ':00'}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {DAYS.map((day, d) => (
              <tr key={day}>
                <th scope="row" className="pr-2 text-left font-normal">
                  <button type="button" className="rounded px-1 hover:text-foreground" onClick={() => paint(Array.from({ length: 24 }, (_, h) => d * 24 + h))} aria-label={`Set all of ${day} to ${modeOf(brush).label.toLowerCase()}`}>
                    {day.slice(0, 3)}
                  </button>
                </th>
                {Array.from({ length: 24 }, (_, h) => {
                  const hour = d * 24 + h
                  const mode = modeOf(schedule[hour])
                  return (
                    <td key={h} className="p-0">
                      <button
                        type="button"
                        aria-label={`${day} ${String(h).padStart(2, '0')}:00, ${mode.label.toLowerCase()}`}
                        title={`${day} ${String(h).padStart(2, '0')}:00 · ${mode.label}`}
                        className={cn('block h-6 w-5 rounded-sm transition-colors hover:ring-2 hover:ring-foreground/40', mode.cell)}
                        onPointerDown={(e) => {
                          e.preventDefault()
                          painting.current = true
                          paint([hour])
                        }}
                        onPointerEnter={() => painting.current && paint([hour])}
                        // Keyboard and remote: Enter or OK sets the hour.
                        onClick={(e) => e.detail === 0 && paint([hour])}
                      />
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
