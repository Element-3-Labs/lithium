import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { Check, Layers, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import CollectionDialog from '@/components/collections/CollectionDialog'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { api } from '@/lib/servers'

/**
 * Puts a title in, or takes it out of, its library's lists (admins); "New collection" makes one
 * with the title in it. Box sets and smart collections fill themselves: they aren't offered.
 */
export default function AddToCollectionDialog({
  server,
  item,
  libraryKind,
  open,
  onOpenChange,
  onChanged,
}: {
  server: string
  item: Schemas['Item']
  libraryKind: string
  open: boolean
  onOpenChange: (open: boolean) => void
  onChanged: () => void
}) {
  const [lists, setLists] = useState<Schemas['Collection'][] | null>(null)
  const [holding, setHolding] = useState<Set<number>>(new Set())
  const [making, setMaking] = useState(false)
  const load = () =>
    Promise.all([
      unwrap(api(server).GET('/api/v1/libraries/{id}/collections', { params: { path: { id: item.library_id } } })),
      unwrap(api(server).GET('/api/v1/items/{id}/collections', { params: { path: { id: item.id } } })),
    ]).then(([all, mine]) => {
      setLists(all.filter((c) => c.kind === 'manual'))
      setHolding(new Set(mine.map((c) => c.id)))
    })
  useEffect(() => {
    if (open) void load().catch((e: Error) => toast.error(e.message))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, server, item.id])

  async function toggle(collection: Schemas['Collection']) {
    const path = { params: { path: { id: collection.id, item: item.id } } }
    try {
      if (holding.has(collection.id)) await unwrap(api(server).DELETE('/api/v1/collections/{id}/items/{item}', path))
      else await unwrap(api(server).PUT('/api/v1/collections/{id}/items/{item}', path))
      await load()
      onChanged()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <>
      <Dialog open={open && !making} onOpenChange={onOpenChange}>
        <DialogContent className="p-8 sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-xl">Collections</DialogTitle>
            <DialogDescription>Choose the collections {item.title} is in.</DialogDescription>
          </DialogHeader>
          <ul className="flex flex-col gap-1" aria-label="Collections">
            {lists?.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={holding.has(c.id)}
                  onClick={() => void toggle(c)}
                  className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left hover:bg-foreground/10"
                >
                  <Layers className="size-4 text-muted-foreground" aria-hidden />
                  <span className="flex-1">{c.name}</span>
                  {holding.has(c.id) && <Check className="size-4 text-primary" aria-hidden />}
                </button>
              </li>
            ))}
            {lists?.length === 0 && <li className="px-3 py-2 text-muted-foreground">No list yet in this library.</li>}
          </ul>
          <Button variant="secondary" size="lg" className="self-start" onClick={() => setMaking(true)}>
            <Plus /> New collection
          </Button>
        </DialogContent>
      </Dialog>
      {making && (
        <CollectionDialog
          server={server}
          library={item.library_id}
          kind={libraryKind}
          open
          onOpenChange={setMaking}
          onSaved={(made) => void (made.kind === 'manual' ? toggle(made) : load())}
        />
      )}
    </>
  )
}
