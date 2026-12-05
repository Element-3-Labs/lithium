import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { FolderTree } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { api } from '@/lib/connection'

type Plan = Schemas['ImportPlan']
type Download = Schemas['Download']

/** Plans asked for, by what they depend on: the list refreshes often, the plan seldom changes. */
const asked = new Map<string, Promise<Plan>>()

/** Where a download's files will go in its library (null: not known yet, or nowhere to go). */
export function usePlan(d: Download): { plan: Plan | null; error: string } {
  const [state, setState] = useState<{ plan: Plan | null; error: string }>({ plan: null, error: '' })
  const wanted = !!d.wanted_id && !d.imported_at
  // What the plan depends on: its title and library, its episodes, and its files once known.
  const key = [d.id, d.wanted_id, d.library_id, d.library_name, d.season, d.episodes.join(','), d.size].join('|')
  useEffect(() => {
    if (!wanted) return setState({ plan: null, error: '' })
    let promise = asked.get(key)
    if (!promise) {
      promise = unwrap(api().GET('/api/v1/downloads/{id}/destination', { params: { path: { id: d.id } } }))
      asked.set(key, promise)
      promise.catch(() => asked.delete(key))
    }
    let live = true
    promise.then((plan) => live && setState({ plan, error: '' })).catch((e: Error) => live && setState({ plan: null, error: e.message }))
    return () => {
      live = false
    }
  }, [key, wanted])
  return state
}

/** The folder all of a plan's files share, below the library folder ('' when at its top). */
export function sharedFolder(files: string[]): string {
  const folders = files.map((f) => f.split('/').slice(0, -1))
  if (!folders.length) return ''
  let shared = folders[0]!
  for (const parts of folders.slice(1)) {
    let n = 0
    while (n < shared.length && shared[n] === parts[n]) n++
    shared = shared.slice(0, n)
  }
  return shared.join('/')
}

/** A files button: where each of the download's files will be stored in its library. */
export default function DownloadPlan({ download }: { download: Download }) {
  const { plan, error } = usePlan(download)
  if (!download.wanted_id || download.imported_at) return null
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="size-8" aria-label={`Where the files of ${download.name} go`}>
          <FolderTree />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[min(36rem,90vw)]" aria-label={`Where the files of ${download.name} go`}>
        {plan ? (
          <div className="flex flex-col gap-3 text-sm">
            <div>
              <h3 className="font-medium">In {plan.library}</h3>
              <p className="text-muted-foreground">{plan.renamed ? 'Named with the library’s naming.' : 'Renaming is off for this library: files keep their names.'}</p>
            </div>
            <ul className="flex max-h-72 flex-col gap-1 overflow-y-auto">
              {plan.files.map((path) => (
                <li key={path} className="font-mono text-xs break-all">
                  {path}
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">{error ? error.charAt(0).toUpperCase() + error.slice(1) + '.' : 'Loading…'}</p>
        )}
      </PopoverContent>
    </Popover>
  )
}
