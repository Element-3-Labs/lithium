import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { Lock } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import MetadataFields from '@/components/title/MetadataFields'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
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
  const set = (name: keyof Fields) => (value: string) => setFields((f) => ({ ...f, [name]: value }))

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

  /** The lock of a field an admin set by hand, which gives it back to the providers. */
  const lock = (name: keyof Fields, label: string) =>
    item.locked?.includes(name) && (
      <Button type="button" variant="ghost" size="sm" className="-my-1 text-muted-foreground" disabled={busy} onClick={() => void unlock(name, label)} aria-label={`Unlock ${label}`} title="Set by hand: refreshes keep it. Unlock to take the providers’ again.">
        <Lock /> Set by hand · Unlock
      </Button>
    )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="p-8 sm:max-w-2xl">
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
          <MetadataFields id="edit" fields={fields} set={set} show={item.kind === 'show'} beside={lock} autoFocus />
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
