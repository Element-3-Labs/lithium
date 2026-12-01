// Props: `start?` (folder to open first), `onChoose(path)` (Vue `@choose`), `shares?` (also browse the server's network shares).
import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { ChevronRight, CornerLeftUp, Folder } from 'lucide-react'
import Choice from '@/components/Choice'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/connection'
import { useAdvanced } from '@/lib/session'

const folderName = (path: string) => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path

/** Browses server folders; reports the chosen folder path. Any folder can be chosen without opening it. */
export default function FolderPicker({ start, onChoose, shares }: { start?: string; onChoose?: (path: string) => void; shares?: boolean }) {
  const [advanced] = useAdvanced()
  const [listing, setListing] = useState<Schemas['Listing'] | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  // Where to browse: this server's disks (`local`), or a network share (its id).
  const [networkShares, setNetworkShares] = useState<Schemas['NetworkShare'][]>([])
  const [source, setSource] = useState('local')

  /** Where you are, without the full server path unless Advanced is on: "media / tv". */
  const path = listing?.path
  const where = !path ? '…' : advanced ? path : path.split(/[\\/]/).filter(Boolean).slice(-2).join(' / ') || path

  async function open(path?: string, from = source): Promise<boolean> {
    setLoading(true)
    setError('')
    try {
      if (from === 'local') setListing(await unwrap(api().GET('/api/v1/filesystem', { params: { query: { path } } })))
      else {
        const found = await unwrap(api().GET('/api/v1/network-shares/{id}/folders', { params: { path: { id: Number(from) }, query: { path } } }))
        setListing({ path: found.path, parent: found.parent, directories: found.folders })
      }
      return true
    } catch (e) {
      setError((e as Error).message)
      return false
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (shares) void unwrap(api().GET('/api/v1/network-shares')).then(setNetworkShares, () => {})
    void (async () => {
      // The starting folder may not exist yet (it's created on save): start from home instead.
      if (!(await open(start || undefined)) && start) await open()
    })()
  }, [])

  // Buttons are type="button": the picker sits inside forms and must not submit them.
  return (
    <div className="flex min-w-0 flex-col overflow-hidden rounded-lg border bg-background">
      {networkShares.length > 0 && (
        <div className="border-b px-3 py-2">
          <Choice
            aria-label="Where"
            value={source}
            onChange={(next) => {
              setSource(next)
              // The other place's folders go at once: none of them can be chosen by mistake.
              setListing(null)
              void open(undefined, next)
            }}
            options={[{ value: 'local', label: 'This server’s folders' }, ...networkShares.map((s) => ({ value: String(s.id), label: `${s.name} (network share)` }))]}
          />
        </div>
      )}
      <div className="flex min-w-0 items-center gap-2 border-b px-3 py-2">
        {listing?.parent && (
          <Button type="button" variant="ghost" size="icon-sm" aria-label="Up one folder" onClick={() => void open(listing.parent ?? undefined)}>
            <CornerLeftUp />
          </Button>
        )}
        <span className="min-w-0 flex-1 truncate px-1 text-sm text-muted-foreground" title={listing?.path} data-folder-path={listing?.path}>
          {where}
        </span>
      </div>

      {error && (
        <p className="px-4 py-4 text-sm text-danger" role="alert">
          {error}
        </p>
      )}
      <ul className="max-h-72 overflow-y-auto py-1" aria-busy={loading}>
        {listing?.directories.map((dir) => (
          <li key={dir.path} className="group flex min-w-0 items-center gap-1 pr-2 hover:bg-surface-raised">
            <button type="button" className="flex min-w-0 flex-1 items-center gap-3 px-4 py-2.5 text-left" aria-label={dir.name} onClick={() => void open(dir.path)}>
              <Folder className="size-4 shrink-0 text-muted-foreground" />
              <span className="truncate">{dir.name}</span>
              <ChevronRight className="ml-auto size-4 shrink-0 text-muted-foreground" />
            </button>
            <Button type="button" variant="secondary" size="sm" aria-label={`Choose ${dir.name}`} onClick={() => onChoose?.(dir.path)}>
              Choose
            </Button>
          </li>
        ))}
        {listing && !listing.directories.length && <li className="px-4 py-6 text-center text-sm text-muted-foreground">No folders inside.</li>}
      </ul>

      {listing && (
        <div className="flex min-w-0 items-center gap-3 border-t px-3 py-2">
          <span className="min-w-0 flex-1 truncate px-1 text-sm text-muted-foreground">Or use the folder you’re in</span>
          <Button type="button" size="sm" aria-label="Use this folder" className="max-w-[60%]" onClick={() => onChoose?.(listing.path)}>
            <span className="truncate">Use “{folderName(listing.path)}”</span>
          </Button>
        </div>
      )}
    </div>
  )
}
