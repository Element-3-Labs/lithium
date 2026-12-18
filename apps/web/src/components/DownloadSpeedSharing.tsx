import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { type FormEvent, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/connection'
import { type Sharing, SHARING, sharingGoal, sharingOf } from '@/lib/sharing'

const pill =
  'cursor-pointer rounded-full border px-4 py-2 text-sm has-[:checked]:border-primary has-[:checked]:bg-surface-raised has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-ring'

const text = (n?: number | null) => (n == null ? '' : String(n))
const limit = (value: string) => (value === '' ? null : Math.round(Number(value)))

/** One download's own speed caps and sharing goal, over its indexer's and the Downloads settings'. */
export default function DownloadSpeedSharing({ download, onClose, onSaved }: { download: Schemas['Download'] | null; onClose: () => void; onSaved: () => void }) {
  return (
    <Dialog open={!!download} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="p-8 sm:max-w-xl">
        {/* Keyed: the form starts from the download each time it opens. */}
        {download && <Form key={download.id} download={download} onClose={onClose} onSaved={onSaved} />}
      </DialogContent>
    </Dialog>
  )
}

function Form({ download, onClose, onSaved }: { download: Schemas['Download']; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState({
    download_limit: text(download.download_limit),
    upload_limit: text(download.upload_limit),
    sharing: sharingOf(download) as Sharing,
    seed_ratio: text(download.seed_ratio),
    seed_hours: download.seed_minutes == null ? '' : String(download.seed_minutes / 60),
  })
  const [saving, setSaving] = useState(false)
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }))
  const path = { params: { path: { id: download.id } } }
  const limits = { download_limit: limit(form.download_limit), upload_limit: limit(form.upload_limit) }
  // New caps restart the download (its files are checked first): only when they change.
  const limitsChanged = limits.download_limit !== (download.download_limit ?? null) || limits.upload_limit !== (download.upload_limit ?? null)

  async function save(event: FormEvent) {
    event.preventDefault()
    setSaving(true)
    try {
      if (limitsChanged) await unwrap(api().PUT('/api/v1/downloads/{id}/limits', { ...path, body: limits }))
      await unwrap(api().PUT('/api/v1/downloads/{id}/sharing', { ...path, body: sharingGoal(form.sharing, form.seed_ratio, form.seed_hours) }))
      onSaved()
      onClose()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="flex flex-col gap-6" onSubmit={(e) => void save(e)}>
      <DialogHeader>
        <DialogTitle>Speed and sharing</DialogTitle>
        <DialogDescription className="break-words">{download.release_title ?? download.name}</DialogDescription>
      </DialogHeader>
      <div className="flex flex-wrap gap-6">
        {(
          [
            ['download_limit', 'Download limit'],
            ['upload_limit', 'Upload limit'],
          ] as const
        ).map(([field, label]) => (
          <div key={field} className="flex flex-col gap-2">
            <Label htmlFor={`download-${field}`}>{label}</Label>
            <div className="flex items-center gap-2">
              <Input id={`download-${field}`} data-arrival={field === 'download_limit' || undefined} value={form[field]} onChange={(e) => set({ [field]: e.target.value })} type="number" min="0" max="1000000" placeholder="None" className="h-11 w-32" />
              <span className="text-sm text-muted-foreground">KB/s</span>
            </div>
          </div>
        ))}
      </div>
      <p className="-mt-3 text-sm text-muted-foreground">
        On top of the Downloads settings’ limits{download.indexer_name ? ` and ${download.indexer_name}’s upload limit` : ''}. A change restarts it: its files are checked first.
      </p>
      <div className="flex flex-col gap-3">
        <p id="download-sharing" className="text-sm font-medium">
          Keep sharing it after it finishes
        </p>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-labelledby="download-sharing">
          {SHARING.map((s) => (
            <label key={s.id} className={pill}>
              <input type="radio" name="download-sharing" value={s.id} checked={form.sharing === s.id} onChange={() => set({ sharing: s.id })} className="sr-only" />
              {s.id === 'global' ? (download.indexer_name ? `Same as ${download.indexer_name}` : s.label) : s.label}
            </label>
          ))}
        </div>
        {form.sharing === 'custom' && (
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <label className="flex items-center gap-2">
              Until shared <Input value={form.seed_ratio} onChange={(e) => set({ seed_ratio: e.target.value })} type="number" min="0" max="100" step="0.1" placeholder="—" className="h-10 w-24" aria-label="Share ratio" /> times its size
            </label>
            <label className="flex items-center gap-2">
              or for <Input value={form.seed_hours} onChange={(e) => set({ seed_hours: e.target.value })} type="number" min="0" max="8760" placeholder="—" className="h-10 w-24" aria-label="Seeding hours" /> hours
            </label>
          </div>
        )}
      </div>
      <DialogFooter>
        <Button type="button" variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={saving}>
          Save
        </Button>
      </DialogFooter>
    </form>
  )
}
