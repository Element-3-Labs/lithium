import type { Schemas } from '@lithium/api-client'
import { copyLabel, copyPlanLine, copyStatus, unwrap } from '@lithium/core'
import { HardDriveDownload, Pause, Play, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import Choice from '@/components/Choice'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { useEvents } from '@/lib/events'
import { Link } from '@/lib/nav'
import { serverPath } from '@/lib/serverPaths'
import { api, useServers } from '@/lib/servers'
import { createStore } from '@/lib/store'

type Copy = Schemas['LinkedCopy']
type Which = { server: string; item: Pick<Schemas['Item'], 'id' | 'kind' | 'title'> }

/** The title asked about, from any menu (`itemActions` runs outside React too). */
const asked = createStore<Which | null>(null)
export const askCopy = (server: string, item: Which['item']) => asked.set({ server, item })

const RUNS: Copy['state'][] = ['queued', 'running', 'waiting']

/** What linked servers give of an item and this one lacks, kept up to date while it downloads. */
function useCopyPlan(server: string, id: number, wanted: boolean) {
  const [plan, setPlan] = useState<Schemas['CopyPlan'] | null>(null)
  const [error, setError] = useState('')
  const latest = useRef(0)
  const load = useCallback(async () => {
    const call = ++latest.current
    try {
      const found = await unwrap(api(server).GET('/api/v1/items/{id}/copy', { params: { path: { id } } }))
      if (call === latest.current) setPlan(found)
    } catch (e) {
      if (call === latest.current) setError((e as Error).message)
    }
  }, [server, id])
  useEffect(() => {
    setPlan(null)
    setError('')
    if (wanted) void load()
    return () => void latest.current++
  }, [load, wanted])
  useEvents((event) => {
    if (wanted && event.server === server && event.type === 'download.linked') void load()
  })
  return { plan, error, load }
}

/** Pause or go on, and cancel (a finished one: off the list), for a download from a linked server. */
export function CopyControls({ server, copy, onChange }: { server: string; copy: Copy; onChange: () => void }) {
  const at = { params: { path: { id: copy.id } } }
  const run = (call: () => Promise<unknown>) => () => void call().then(onChange, (e: Error) => toast.error(e.message))
  const remove = copy.state === 'done' ? 'Remove from the list' : 'Cancel'
  return (
    <>
      {RUNS.includes(copy.state) && (
        <Button variant="ghost" size="icon" className="size-8" aria-label={`Pause ${copy.title}`} title="Pause" onClick={run(() => unwrap(api(server).POST('/api/v1/linked-copies/{id}/pause', at)))}>
          <Pause />
        </Button>
      )}
      {['paused', 'failed', 'waiting'].includes(copy.state) && (
        <Button
          variant="ghost"
          size="icon"
          className="size-8"
          aria-label={`${copy.state === 'paused' ? 'Resume' : 'Retry'} ${copy.title}`}
          title={copy.state === 'paused' ? 'Resume' : 'Retry'}
          onClick={run(() => unwrap(api(server).POST('/api/v1/linked-copies/{id}/resume', at)))}
        >
          <Play />
        </Button>
      )}
      <Button variant="ghost" size="icon" className="size-8" aria-label={`${remove}: ${copy.title}`} title={remove} onClick={run(() => unwrap(api(server).DELETE('/api/v1/linked-copies/{id}', at)))}>
        <X />
      </Button>
    </>
  )
}

export function CopyBar({ copy }: { copy: Copy }) {
  return (
    <progress
      className="h-1 w-full appearance-none overflow-hidden rounded-full bg-foreground/10 [&::-moz-progress-bar]:bg-primary [&::-webkit-progress-bar]:bg-transparent [&::-webkit-progress-value]:bg-primary"
      value={copy.received}
      max={copy.size || 1}
      aria-label={`${copy.title}, downloaded`}
    />
  )
}

/** "Download to Claudy" on a title page (its item says whether: `can_copy`), then its progress. */
export function CopyToServerButton({ server, item }: Which) {
  const name = useServers().find((s) => s.key === server)?.name || 'this server'
  const { plan } = useCopyPlan(server, item.id, true)
  return (
    <Button size="lg" variant="secondary" onClick={() => askCopy(server, item)}>
      <HardDriveDownload /> {copyLabel(name, plan?.current)}
    </Button>
  )
}

/** Downloads what a title lacks here from the linked servers that have it (admins; mounted once, in the layout). */
export default function CopyToServerDialog() {
  const which = asked.use()
  const name = useServers().find((s) => s.key === which?.server)?.name || 'this server'
  const { plan, error: unread, load } = useCopyPlan(which?.server ?? '', which?.item.id ?? 0, !!which)
  const [library, setLibrary] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  useEffect(() => (setLibrary(''), setError('')), [which])
  const target = plan?.libraries.find((l) => String(l.id) === library) ?? plan?.libraries[0]
  const ready = !!plan && plan.files > 0 && !!target

  async function start() {
    if (!which || !target) return
    setSaving(true)
    setError('')
    try {
      await unwrap(api(which.server).POST('/api/v1/items/{id}/copy', { params: { path: { id: which.item.id } }, body: { library_id: target.id } }))
      asked.set(null)
      toast(`${which.item.title} is downloading to ${name}.`)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={!!which} onOpenChange={(open) => !open && asked.set(null)}>
      <DialogContent className="p-8 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-xl">Download to {name}</DialogTitle>
          <DialogDescription>{which?.item.title} then plays from {name}, even when the other server is off or no longer linked.</DialogDescription>
        </DialogHeader>
        {!plan && !unread && (
          <p className="text-sm text-muted-foreground" role="status">
            Looking at what’s missing…
          </p>
        )}
        {plan?.current && (
          <div className="flex flex-col gap-2 rounded-lg bg-background px-5 py-4">
            <div className="flex items-center gap-1">
              <p className="min-w-0 flex-1 truncate font-medium">{plan.current.title}</p>
              <CopyControls server={which!.server} copy={plan.current} onChange={() => void load()} />
            </div>
            {plan.current.state !== 'failed' && <CopyBar copy={plan.current} />}
            <p className={plan.current.state === 'failed' ? 'text-sm break-words text-danger' : 'text-sm text-muted-foreground'} role="status">
              {copyStatus(plan.current)}
            </p>
            <Link to={serverPath(which!.server, '/downloads')} onClick={() => asked.set(null)} className="w-fit text-sm underline underline-offset-4">
              See all downloads
            </Link>
          </div>
        )}
        {plan && plan.files > 0 && (
          <div className="flex flex-col gap-5 py-2">
            <p>{copyPlanLine(plan, which!.item.kind)}</p>
            {plan.libraries.length > 1 && (
              <div className="flex flex-col gap-2">
                <Label htmlFor="copy-library">Library</Label>
                <Choice id="copy-library" value={String(target!.id)} onChange={setLibrary} options={plan.libraries.map((l) => ({ value: String(l.id), label: l.name }))} />
              </div>
            )}
            {target ? (
              <p className="text-sm break-words text-muted-foreground">
                Goes to {target.name}
                {target.folder && <span className="font-mono text-xs"> / {target.folder}</span>}, named like your other downloads.
              </p>
            ) : (
              <p className="text-sm text-muted-foreground">Add a library of this kind with a folder first: that’s where the files go.</p>
            )}
          </div>
        )}
        {plan && !plan.files && !plan.current && <p className="text-sm text-muted-foreground">Nothing is missing here.</p>}
        {(error || unread) && (
          <p className="text-sm text-danger" role="alert">
            {error || unread}
          </p>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={() => asked.set(null)}>
            Close
          </Button>
          {ready && (
            <Button onClick={() => void start()} disabled={saving}>
              Download
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
