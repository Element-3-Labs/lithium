import type { Schemas } from '@lithium/api-client'
import { type ApiError, unwrap } from '@lithium/core'
import { Pencil, Trash2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useParams } from 'react-router'
import { toast } from 'sonner'
import CollectionDialog from '@/components/collections/CollectionDialog'
import { ItemMenuButton } from '@/components/ItemMenu'
import { linkActions } from '@/components/ShareLinkDialog'
import PosterTile, { PosterTileSkeleton } from '@/components/PosterTile'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { useTitle } from '@/lib/head'
import { useLibraries } from '@/lib/libraries'
import { Link, useNav } from '@/lib/nav'
import { api } from '@/lib/servers'
import { useAdministered } from '@/lib/session'

const KIND_NOTE = { auto: 'A box set: its films join as they’re matched.', smart: 'Fills itself from its rules.', manual: '' } as const

/** A collection: its titles as posters; admins rename it, edit a smart one's rules, take titles out of a list, or delete it. */
export default function Page() {
  const params = useParams()
  const server = decodeURIComponent(params.server ?? '')
  const id = Number(params.id)
  const navigate = useNav()
  const admin = useAdministered().some((s) => s.key === server)
  const { libraries } = useLibraries()
  const [collection, setCollection] = useState<Schemas['CollectionDetail'] | null>(null)
  const [missing, setMissing] = useState(false)
  const [editing, setEditing] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const links = collection ? linkActions(server, `/collections/${encodeURIComponent(server)}/${id}`, collection.name, false) : []
  useTitle(collection ? `${collection.name} · Lithium` : 'Collection · Lithium')

  const load = () =>
    unwrap(api(server).GET('/api/v1/collections/{id}', { params: { path: { id } } }))
      .then(setCollection)
      .catch((e: ApiError) => (e.status === 404 ? setMissing(true) : toast.error(e.message)))
  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [server, id])

  const library = libraries.find((l) => l.server === server && l.id === collection?.library_id)

  async function takeOut(item: Schemas['Item']) {
    try {
      await unwrap(api(server).DELETE('/api/v1/collections/{id}/items/{item}', { params: { path: { id, item: item.id } } }))
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  async function remove() {
    try {
      await unwrap(api(server).DELETE('/api/v1/collections/{id}', { params: { path: { id } } }))
      toast.success(`${collection?.name} deleted`)
      navigate(library ? `/libraries/${encodeURIComponent(server)}/${library.id}` : '/')
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  if (missing)
    return (
      <div className="rounded-xl bg-surface p-10">
        <h1 className="text-xl font-semibold">This collection isn’t available</h1>
        <p className="mt-2 text-muted-foreground">It may have been deleted, or its library isn’t shared with you.</p>
      </div>
    )

  return (
    <div className="flex flex-col gap-10">
      <header className="flex flex-col gap-3">
        {library && (
          <Link to={`/libraries/${encodeURIComponent(server)}/${library.id}`} className="text-sm text-muted-foreground hover:text-foreground">
            {library.name}
          </Link>
        )}
        <h1 className="text-3xl font-semibold tracking-tight">{collection?.name ?? <span aria-label="Loading" className="inline-block h-8 w-56 animate-pulse rounded-md bg-foreground/10 align-middle" />}</h1>
        {collection && (
          <p className="text-muted-foreground">
            {[collection.item_count === 1 ? '1 title' : `${collection.item_count} titles`, KIND_NOTE[collection.kind]].filter(Boolean).join(' · ')}
          </p>
        )}
        {collection?.summary && <p className="max-w-3xl text-foreground/90">{collection.summary}</p>}
        {collection && (admin || links.length > 0) && (
          <div className="mt-2 flex gap-3">
            {admin && (
              <>
                <Button variant="secondary" size="lg" onClick={() => setEditing(true)}>
                  <Pencil /> Edit
                </Button>
                <Button variant="ghost" size="lg" className="text-danger hover:text-danger" onClick={() => setDeleting(true)}>
                  <Trash2 /> Delete
                </Button>
              </>
            )}
            {links.length > 0 && <ItemMenuButton size="lg" label="More actions" actions={links} />}
          </div>
        )}
      </header>

      <div className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-x-6 gap-y-10" data-arrival>
        {collection === null
          ? Array.from({ length: 6 }, (_, i) => <PosterTileSkeleton key={i} />)
          : collection.items.map((item) => (
              <div key={item.id} className="flex flex-col gap-2">
                <PosterTile item={item} server={server} subtitle={item.year ? String(item.year) : undefined} />
                {admin && collection.kind === 'manual' && (
                  <Button variant="ghost" size="sm" className="self-start text-muted-foreground" onClick={() => void takeOut(item)} aria-label={`Take ${item.title} out`}>
                    <X /> Take out
                  </Button>
                )}
              </div>
            ))}
      </div>
      {collection?.items.length === 0 && (
        <p className="rounded-xl bg-surface p-6 text-muted-foreground">
          {collection.kind === 'manual' ? 'Nothing here yet. On a title’s page, its “⋯” menu has “Add to collection…”.' : 'No title matches its rules yet.'}
        </p>
      )}

      {editing && collection && library && (
        <CollectionDialog server={server} library={library.id} kind={library.kind} editing={collection} open onOpenChange={setEditing} onSaved={() => void load()} />
      )}
      <AlertDialog open={deleting} onOpenChange={setDeleting}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {collection?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              Its titles stay in the library.{collection?.kind === 'auto' && ' A box set comes back when one of its films is refreshed.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void remove()}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
