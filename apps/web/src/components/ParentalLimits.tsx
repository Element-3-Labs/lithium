import { DAY_NAMES, type LimitsDraft, newWindow, type ViewingWindow } from '@lithium/core'
import { Plus, X } from 'lucide-react'
import { useId } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'

/** Tags to hide or to keep only, and viewing hours: for a person (Users) or a profile. */
export default function ParentalLimits({ value, onChange }: { value: LimitsDraft; onChange: (value: LimitsDraft) => void }) {
  const id = useId()
  const set = (patch: Partial<LimitsDraft>) => onChange({ ...value, ...patch })
  const hours = value.hours ?? []
  const setWindow = (i: number, w: ViewingWindow) => set({ hours: hours.map((x, j) => (j === i ? w : x)) })
  return (
    <>
      <div className="flex flex-col gap-2">
        <label htmlFor={`${id}-blocked`} className="text-sm font-medium">
          Hide titles tagged
        </label>
        <Input id={`${id}-blocked`} value={value.blocked} onChange={(e) => set({ blocked: e.target.value })} placeholder="horror, gore" autoComplete="off" className="h-11" />
        <p className="text-sm text-muted-foreground">Commas between tags. A show’s tags hide its episodes too.</p>
      </div>
      <div className="flex flex-col gap-2">
        <label htmlFor={`${id}-allowed`} className="text-sm font-medium">
          Only show titles tagged
        </label>
        <Input id={`${id}-allowed`} value={value.allowed} onChange={(e) => set({ allowed: e.target.value })} placeholder="Empty: every title" autoComplete="off" className="h-11" />
        <p className="text-sm text-muted-foreground">Movies and shows without one of these stay hidden. Music isn’t affected.</p>
      </div>
      <fieldset className="flex flex-col gap-3">
        <legend className="sr-only">Viewing hours</legend>
        <label className="flex cursor-pointer items-start gap-3">
          <Switch checked={value.hours !== null} onCheckedChange={(on) => set({ hours: on ? [newWindow()] : null })} className="mt-0.5" />
          <span className="text-sm font-medium">Only at set hours</span>
        </label>
        {value.hours !== null && (
          <>
            {hours.map((w, i) => (
              <div key={i} className="flex flex-col gap-3 rounded-lg bg-background px-4 py-3">
                <div role="group" aria-label={`Days of period ${i + 1}`} className="flex flex-wrap gap-1.5">
                  {DAY_NAMES.map((name, d) => {
                    const day = d + 1
                    const on = w.days.includes(day)
                    return (
                      <Button
                        key={name}
                        type="button"
                        variant="secondary"
                        size="sm"
                        aria-pressed={on}
                        className={cn('w-12', on && 'bg-primary text-primary-foreground hover:bg-primary/90')}
                        onClick={() => setWindow(i, { ...w, days: on ? w.days.filter((x) => x !== day) : [...w.days, day].sort() })}
                      >
                        {name}
                      </Button>
                    )
                  })}
                </div>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <label className="flex items-center gap-2">
                    From
                    <Input type="time" required value={w.from} onChange={(e) => setWindow(i, { ...w, from: e.target.value })} className="h-11 w-32" />
                  </label>
                  <label className="flex items-center gap-2">
                    to
                    <Input type="time" required value={w.to} onChange={(e) => setWindow(i, { ...w, to: e.target.value })} className="h-11 w-32" />
                  </label>
                  <Button type="button" variant="ghost" size="icon" aria-label={`Remove period ${i + 1}`} className="ml-auto" onClick={() => set({ hours: hours.filter((_, j) => j !== i) })}>
                    <X />
                  </Button>
                </div>
              </div>
            ))}
            <Button type="button" variant="ghost" size="sm" className="self-start" onClick={() => set({ hours: [...hours, newWindow()] })}>
              <Plus /> Add a period
            </Button>
            <p className="text-sm text-muted-foreground">
              {hours.length ? 'Outside these hours (the server’s time) nothing plays. An end before the start runs past midnight; 00:00 is midnight.' : 'With no period, nothing plays at all.'}
            </p>
          </>
        )}
      </fieldset>
    </>
  )
}
