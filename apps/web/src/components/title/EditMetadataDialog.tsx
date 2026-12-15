import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { Lock } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { api } from '@/lib/servers'

type Item = Schemas['Item']
type Edit = Schemas['MetadataEdit']

const list = (value: string) =>
  value
    .split(',')
    .map((w) => w.trim())
    .filter(Boolean)
const joined = (words: string[]) => words.join(', ')

/** The form's text for each field of `item`. */
function fieldsOf(item: Item) {
  return {
    title: item.title,
    // Shown once set by hand; otherwise it follows the title.
    sort_title: item.locked?.includes('sort_title') ? item.sort_title : '',
    year: item.year?.toString() ?? '',
    air_date: item.air_date ?? '',
    tagline: item.tagline ?? '',
    overview: item.overview ?? '',
    genres: joined(item.genres),
    studios: joined(item.studios),
    tags: joined(item.tags ?? []),
  }
}
type Fields = ReturnType<typeof fieldsOf>

/**
 * Edits a title's info by hand (admins): each field changed is locked, so refreshes keep it; a
 * locked field's lock gives it back to the providers. Calls `onSaved` with the title as saved.
 */
export default function EditMetadataDialog({ server, item, open, onOpenChange, onSaved }: { server: string; item: Item; open: boolean; onOpenChange: (open: boolean) => void; onSaved: (item: Item) => void }) {
  const [fields, setFields] = useState<Fields>(() => fieldsOf(item))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const start = fieldsOf(item)
  const set = (name: keyof Fields) => (e: { target: { value: string } }) => setFields((f) => ({ ...f, [name]: e.target.value }))

  async function send(body: Edit) {
    setBusy(true)
    setError('')
    try {
      const saved = await unwrap(api(server).PATCH('/api/v1/items/{id}/metadata', { params: { path: { id: item.id } }, body }))
      onSaved(saved)
      return saved
    } catch (e) {
      setError((e as Error).message)
      return null
    } finally {
      setBusy(false)
    }
  }

  async function save() {
    const changed = (name: keyof Fields) => fields[name].trim() !== start[name].trim()
    const body: Edit = {
      ...(changed('title') && { title: fields.title }),
      ...(changed('sort_title') && fields.sort_title.trim() && { sort_title: fields.sort_title }),
      // Emptied: it follows the title again.
      ...(changed('sort_title') && !fields.sort_title.trim() && { unlock: ['sort_title'] }),
      ...(changed('year') && { year: fields.year.trim() ? Number(fields.year) : null }),
      ...(changed('air_date') && { air_date: fields.air_date.trim() || null }),
      ...(changed('tagline') && { tagline: fields.tagline }),
      ...(changed('overview') && { overview: fields.overview }),
      ...(changed('genres') && { genres: list(fields.genres) }),
      ...(changed('studios') && { studios: list(fields.studios) }),
      ...(changed('tags') && { tags: list(fields.tags) }),
    }
    if (!Object.keys(body).length) return onOpenChange(false)
    if (await send(body)) onOpenChange(false)
  }

  async function unlock(name: string, label: string) {
    const saved = await send({ unlock: [name] })
    if (!saved) return
    toast.success(`${label} unlocked: it comes back from the providers`)
    setFields(fieldsOf(saved))
  }

  /** A field, its label, and its lock when an admin set it by hand. */
  const field = (name: keyof Fields, label: string, input: ReactNode, hint?: string) => {
    const locked = !!item.locked?.includes(name)
    return (
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-3">
          <label htmlFor={`edit-${name}`} className="text-sm font-medium">
            {label}
          </label>
          {locked && (
            <Button type="button" variant="ghost" size="sm" className="-my-1 text-muted-foreground" disabled={busy} onClick={() => void unlock(name, label)} aria-label={`Unlock ${label}`} title="Set by hand: refreshes keep it. Unlock to take the providers’ again.">
              <Lock /> Set by hand · Unlock
            </Button>
          )}
        </div>
        {input}
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto p-8 sm:max-w-2xl">
        <form
          className="flex flex-col gap-5"
          onSubmit={(event) => {
            event.preventDefault()
            void save()
          }}
        >
          <DialogHeader>
            <DialogTitle className="text-xl">Edit info</DialogTitle>
            <DialogDescription>What you change here is kept: refreshing the info leaves it alone.</DialogDescription>
          </DialogHeader>
          {field('title', 'Title', <Input id="edit-title" autoFocus value={fields.title} onChange={set('title')} maxLength={500} required className="h-11" />)}
          {field('sort_title', 'Sort as', <Input id="edit-sort_title" value={fields.sort_title} onChange={set('sort_title')} maxLength={500} placeholder="From the title" className="h-11" />, 'Leave empty to sort by the title, without “The” or “A”.')}
          <div className="grid gap-5 sm:grid-cols-2">
            {field('year', 'Year', <Input id="edit-year" inputMode="numeric" pattern="\d{4}" value={fields.year} onChange={set('year')} className="h-11" />)}
            {field('air_date', 'Release date', <Input id="edit-air_date" type="date" value={fields.air_date} onChange={set('air_date')} className="h-11" />)}
          </div>
          {field('tagline', 'Tagline', <Input id="edit-tagline" value={fields.tagline} onChange={set('tagline')} maxLength={500} className="h-11" />)}
          {field('overview', 'Summary', <Textarea id="edit-overview" value={fields.overview} onChange={set('overview')} maxLength={10000} rows={5} />)}
          {field('genres', 'Genres', <Input id="edit-genres" value={fields.genres} onChange={set('genres')} className="h-11" />, 'Separated by commas.')}
          {field('studios', item.kind === 'show' ? 'Networks' : 'Studios', <Input id="edit-studios" value={fields.studios} onChange={set('studios')} className="h-11" />, 'Separated by commas.')}
          {field('tags', 'Tags', <Input id="edit-tags" value={fields.tags} onChange={set('tags')} className="h-11" />, 'Your own labels, separated by commas. Providers never change them.')}
          {error && (
            <p className="text-sm text-danger" role="alert">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" size="lg" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" size="lg" disabled={busy || !fields.title.trim()}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
