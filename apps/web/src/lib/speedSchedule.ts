/** A week of speed modes, an hour per letter from Monday 00:00: F full, L limited, O no transfer. */
export type ScheduleMode = 'F' | 'L' | 'O'

export const WEEK_HOURS = 168
export const FULL_WEEK = 'F'.repeat(WEEK_HOURS)

/** The schedule with `hours` set to `mode`. */
export function paintHours(schedule: string, hours: number[], mode: ScheduleMode): string {
  const week = (schedule.length === WEEK_HOURS ? schedule : FULL_WEEK).split('')
  for (const hour of hours) if (hour >= 0 && hour < WEEK_HOURS) week[hour] = mode
  return week.join('')
}

/** A short description: "Limited 08:00–23:00 every day", or how many hours of each. */
export function describeSchedule(schedule: string): string {
  const count = (mode: ScheduleMode) => schedule.split('').filter((m) => m === mode).length
  const limited = count('L')
  const off = count('O')
  if (!limited && !off) return 'Full speed all week'
  const day = schedule.slice(0, 24)
  // The same every day, with one limited stretch: say its hours.
  if (!off && schedule === day.repeat(7)) {
    const start = day.indexOf('L')
    const end = day.lastIndexOf('L') + 1
    if (day.slice(start, end) === 'L'.repeat(end - start)) return `Limited ${pad(start)}–${pad(end % 24)} every day`
  }
  return [limited && `${limited} h limited`, off && `${off} h without transfer`].filter(Boolean).join(', ') + ' a week'
}

const pad = (hour: number) => `${String(hour).padStart(2, '0')}:00`
