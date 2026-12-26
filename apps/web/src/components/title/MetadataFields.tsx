import type { ReactNode } from 'react'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'

type Name = 'title' | 'sort_title' | 'year' | 'air_date' | 'tagline' | 'overview' | 'genres' | 'studios' | 'tags' | 'artist'

/** A title's info as form fields: those `fields` has, in one order everywhere. `id` tells two forms apart. */
export default function MetadataFields<F extends Partial<Record<Name, string>>>({
  id,
  fields,
  set,
  show = false,
  beside,
  autoFocus = false,
}: {
  id: string
  fields: F
  set: (name: keyof F & Name) => (value: string) => void
  /** A show has networks, not studios. */
  show?: boolean
  /** Shown beside a field's label. */
  beside?: (name: keyof F & Name, label: string) => ReactNode
  autoFocus?: boolean
}) {
  const field = (name: Name, label: string, input: (common: { id: string; value: string; onChange: (e: { target: { value: string } }) => void }) => ReactNode, hint?: string) => {
    const value = fields[name]
    if (value === undefined) return null
    const own = name as keyof F & Name
    return (
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-3">
          <label htmlFor={`${id}-${name}`} className="text-sm font-medium">
            {label}
          </label>
          {beside?.(own, label)}
        </div>
        {input({ id: `${id}-${name}`, value, onChange: (e) => set(own)(e.target.value) })}
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
    )
  }
  return (
    <>
      {field('title', 'Title', (c) => <Input {...c} autoFocus={autoFocus} maxLength={500} required className="h-11" />)}
      {field('artist', 'Artist', (c) => <Input {...c} maxLength={500} required className="h-11" />)}
      {field('sort_title', 'Sort as', (c) => <Input {...c} maxLength={500} placeholder="From the title" className="h-11" />, 'Leave empty to sort by the title, without “The” or “A”.')}
      <div className="grid gap-5 sm:grid-cols-2">
        {field('year', 'Year', (c) => <Input {...c} inputMode="numeric" pattern="\d{4}" className="h-11" />)}
        {field('air_date', 'Release date', (c) => <Input {...c} type="date" className="h-11" />)}
      </div>
      {field('tagline', 'Tagline', (c) => <Input {...c} maxLength={500} className="h-11" />)}
      {field('overview', 'Summary', (c) => <Textarea {...c} maxLength={10000} rows={5} />)}
      {field('genres', 'Genres', (c) => <Input {...c} className="h-11" />, 'Separated by commas.')}
      {field('studios', show ? 'Networks' : 'Studios', (c) => <Input {...c} className="h-11" />, 'Separated by commas.')}
      {field('tags', 'Tags', (c) => <Input {...c} className="h-11" />, 'Your own labels, separated by commas. Providers never change them.')}
    </>
  )
}
