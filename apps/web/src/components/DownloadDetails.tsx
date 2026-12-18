import type { Schemas } from '@lithium/api-client'
import { formatBytes, unwrap } from '@lithium/core'
import { Info } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { api } from '@/lib/connection'

const date = (iso?: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '')

/** A download's files (each can be skipped), trackers, hash, folder and dates, in a popover. */
export default function DownloadDetails({ download }: { download: Schemas['Download'] }) {
  const [details, setDetails] = useState<Schemas['DownloadDetails'] | null>(null)
  const load = () =>
    unwrap(api().GET('/api/v1/downloads/{id}/details', { params: { path: { id: download.id } } }))
      .then(setDetails)
      .catch((e: Error) => toast.error(e.message))

  async function toggle(file: Schemas['DownloadFile']) {
    if (!details) return
    const files = details.files.filter((f) => (f.index === file.index ? !f.wanted : f.wanted)).map((f) => f.index)
    try {
      await unwrap(api().PUT('/api/v1/downloads/{id}/files', { params: { path: { id: download.id } }, body: { files } }))
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const facts = details && [
    ['Added', date(details.added_at)],
    ['Finished', date(details.completed_at)],
    ['Folder', details.folder],
    ['Hash', details.info_hash],
    ['Source', details.source],
  ].filter((f): f is [string, string] => !!f[1])

  return (
    <Popover onOpenChange={(open) => open && void load()}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="size-8" aria-label={`Details of ${download.name}`}>
          <Info />
        </Button>
      </PopoverTrigger>
      <PopoverContent aria-label={`Details of ${download.name}`}>
        {!details ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : (
          <div className="flex flex-col gap-5 text-sm">
            <section className="flex flex-col gap-2">
              <h3 className="font-medium">Files</h3>
              {!details.files.length ? (
                <p className="text-muted-foreground">
                  {download.files_removed ? 'Done sharing: its files left the downloads folder. They’re in the library.' : 'Not known yet: the download is still looking for its details.'}
                </p>
              ) : (
                <ul className="flex flex-col gap-1">
                  {details.files.map((f) => (
                    <li key={f.index}>
                      <label className="flex cursor-pointer items-start gap-3 rounded-md px-2 py-1.5 hover:bg-foreground/10">
                        <input
                          type="checkbox"
                          checked={f.wanted}
                          // The last file kept can't be skipped.
                          disabled={f.wanted && details.files.filter((x) => x.wanted).length === 1}
                          onChange={() => void toggle(f)}
                          className="mt-0.5 size-4 shrink-0 accent-[var(--primary)]"
                        />
                        <span className={f.wanted ? 'min-w-0 flex-1 break-all' : 'min-w-0 flex-1 break-all text-muted-foreground line-through'}>{f.name}</span>
                        <span className="shrink-0 text-muted-foreground tabular-nums">
                          {f.done >= f.size ? formatBytes(f.size) : `${Math.floor((f.done / Math.max(f.size, 1)) * 100)}% of ${formatBytes(f.size)}`}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              )}
              {details.files.length > 1 && <p className="text-muted-foreground">Unchecked files are skipped.</p>}
            </section>
            {!!details.trackers.length && (
              <section className="flex flex-col gap-2">
                <h3 className="font-medium">Trackers</h3>
                <ul className="flex flex-col gap-1 text-muted-foreground">
                  {details.trackers.map((t) => (
                    <li key={t} className="break-all">
                      {t}
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
              {facts?.map(([label, value]) => (
                <div key={label} className="contents">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="min-w-0 break-all">{value}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}
