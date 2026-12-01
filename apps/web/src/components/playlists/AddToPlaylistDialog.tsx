import { unwrap } from '@lithium/core'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import PlaylistCover from '@/components/playlists/PlaylistCover'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { accepts, addingToPlaylist, type AddRequest, loadPlaylists, usePlaylists } from '@/lib/playlists'
import { api } from '@/lib/servers'

/** "Add to playlist…": the server's playlists that take these items, or a new one. Opened with `askPlaylist`. */
export default function AddToPlaylistDialog() {
  const request = addingToPlaylist.use()
  return request ? <Picker key={request.server + request.items.map((i) => i.id).join()} request={request} /> : null
}

function Picker({ request }: { request: AddRequest }) {
  const all = usePlaylists()[request.server] ?? []
  const fitting = all.filter((p) => request.items.every((item) => accepts(p, item.kind)))
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const what = request.items.length === 1 ? request.items[0]!.title : `${request.items.length} items`
  const close = () => addingToPlaylist.set(null)

  async function addTo(id: number) {
    setBusy(true)
    setError('')
    try {
      await unwrap(api(request.server).POST('/api/v1/playlists/{id}/items', { params: { path: { id } }, body: { item_ids: request.items.map((i) => i.id) } }))
      loadPlaylists(request.server)
      close()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  async function create() {
    setBusy(true)
    setError('')
    try {
      const created = await unwrap(api(request.server).POST('/api/v1/playlists', { body: { name } }))
      await addTo(created.id)
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent className="p-8 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-xl">Add to playlist</DialogTitle>
          <DialogDescription>
            {what}
            {request.note ? ` — ${request.note}` : ''}
          </DialogDescription>
        </DialogHeader>
        {fitting.length > 0 && (
          <ul className="-mx-2 flex max-h-80 flex-col gap-1 overflow-y-auto px-2" aria-label="Playlists">
            {fitting.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void addTo(p.id)}
                  className="flex w-full items-center gap-3 rounded-lg p-2 text-left outline-none hover:bg-foreground/10 focus-visible:outline-3 focus-visible:outline-solid focus-visible:outline-[var(--ring)] disabled:opacity-60"
                >
                  <PlaylistCover server={request.server} covers={p.covers} kind={p.kind} className="size-12 flex-none" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{p.name}</span>
                    <span className="block truncate text-sm text-muted-foreground">
                      {p.item_count} {p.item_count === 1 ? 'item' : 'items'}
                      {p.role !== 'owner' && ` · ${p.owner_name}’s`}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            if (name.trim()) void create()
          }}
        >
          <Input value={name} onChange={(event) => setName(event.target.value)} placeholder="New playlist" aria-label="New playlist name" maxLength={100} className="h-11" />
          <Button type="submit" size="lg" disabled={busy || !name.trim()}>
            <Plus /> Create
          </Button>
        </form>
        {error && (
          <p className="text-sm text-danger" role="alert">
            {error}
          </p>
        )}
      </DialogContent>
    </Dialog>
  )
}
