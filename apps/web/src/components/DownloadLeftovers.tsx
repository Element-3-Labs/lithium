import type { Schemas } from '@lithium/api-client'
import { formatBytes, unwrap } from '@lithium/core'
import { HardDrive, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { api } from '@/lib/connection'

const files = (n: number) => `${n} ${n === 1 ? 'file' : 'files'}`
const sizeOf = (list: Schemas['Leftover'][]) => list.reduce((n, f) => n + f.size, 0)

/**
 * Files in the downloads folder that belong to no download and to no library (those in a library
 * are deleted by the server), with a way to review and delete them. Looks again when `changes` does.
 */
export default function DownloadLeftovers({ changes }: { changes: number }) {
  const [leftovers, setLeftovers] = useState<Schemas['Leftover'][]>([])
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const load = () =>
    unwrap(api().GET('/api/v1/downloads/leftovers'))
      .then((l) => setLeftovers(l.files))
      .catch(() => setLeftovers([]))
  useEffect(() => {
    void load()
  }, [changes])

  if (!leftovers.length) return null
  const chosen = leftovers.filter((f) => picked.has(f.path))
  const toggle = (path: string) =>
    setPicked((now) => {
      const next = new Set(now)
      if (!next.delete(path)) next.add(path)
      return next
    })

  async function remove() {
    setBusy(true)
    try {
      const done = await unwrap(api().DELETE('/api/v1/downloads/leftovers', { body: { paths: chosen.map((f) => f.path) } }))
      toast.success(`Deleted ${files(done.deleted)}, ${formatBytes(done.freed)} freed.`)
      setOpen(false)
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-surface px-5 py-3 text-sm">
        <HardDrive className="size-4 text-muted-foreground" aria-hidden="true" />
        <span>
          {files(leftovers.length)} ({formatBytes(sizeOf(leftovers))}) in the downloads folder belong to no download.
        </span>
        <Button
          variant="link"
          size="sm"
          className="h-auto px-0"
          onClick={() => {
            setPicked(new Set(leftovers.map((f) => f.path)))
            setOpen(true)
          }}
        >
          Review…
        </Button>
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Files no download owns</DialogTitle>
            <DialogDescription>Left by downloads removed while keeping their files. None of them is in a library. Delete the ones you don’t need.</DialogDescription>
          </DialogHeader>
          <div className="flex items-center justify-between text-sm text-muted-foreground">
            <span>
              {chosen.length} of {files(leftovers.length)} checked
            </span>
            <Button variant="ghost" size="sm" onClick={() => setPicked(chosen.length ? new Set() : new Set(leftovers.map((f) => f.path)))}>
              {chosen.length ? 'Uncheck all' : 'Check all'}
            </Button>
          </div>
          <ul className="-mx-2 flex max-h-[50vh] flex-col gap-1 overflow-y-auto text-sm" aria-label="Files no download owns">
            {leftovers.map((f) => (
              <li key={f.path}>
                <label className="flex cursor-pointer items-start gap-3 rounded-md px-2 py-1.5 hover:bg-foreground/10">
                  <input type="checkbox" checked={picked.has(f.path)} onChange={() => toggle(f.path)} className="mt-0.5 size-4 shrink-0 accent-[var(--primary)]" data-arrival />
                  <span className="min-w-0 flex-1 break-all">{f.path}</span>
                  <span className="shrink-0 text-muted-foreground tabular-nums">{formatBytes(f.size)}</span>
                </label>
              </li>
            ))}
          </ul>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button variant="destructive" disabled={!chosen.length || busy} onClick={() => void remove()}>
              <Trash2 /> {chosen.length ? `Delete ${files(chosen.length)} (${formatBytes(sizeOf(chosen))})` : 'Delete'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
