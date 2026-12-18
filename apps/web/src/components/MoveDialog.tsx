import { unwrap } from '@lithium/core'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import Choice from '@/components/Choice'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { libraries } from '@/lib/libraries'
import { type Movable, moveTargets } from '@/lib/moveTitles'
import { api } from '@/lib/servers'
import { createStore } from '@/lib/store'

/** The titles asked about, from any menu or the selection bar (`itemActions` runs outside React too). */
const asked = createStore<{ server: string; items: Movable[] } | null>(null)
export const askMove = (server: string, items: Movable[]) => asked.set({ server, items })

/** Moves titles to another library of their kind, files and all (admins; mounted once, in the layout). */
export default function MoveDialog() {
  const which = asked.use()
  const list = libraries.list.use()
  const targets = which ? moveTargets(list, which.server, which.items) : []
  const [library, setLibrary] = useState('')
  const [folder, setFolder] = useState('')
  const [error, setError] = useState('')
  const [moving, setMoving] = useState(false)
  useEffect(() => (setLibrary(''), setFolder(''), setError('')), [which])
  const target = targets.find((l) => String(l.id) === library) ?? targets[0]
  const place = target?.folders.includes(folder) ? folder : target?.folders[0]
  const one = which?.items.length === 1 ? which.items[0] : null
  const what = one ? one.title : `${which?.items.length ?? 0} titles`

  async function move() {
    if (!which || !target) return
    setMoving(true)
    setError('')
    try {
      const results = await unwrap(api(which.server).POST('/api/v1/items/move', { body: { items: which.items.map((i) => i.id), library_id: target.id, folder: place } }))
      const failed = results.filter((r) => r.error)
      const moved = results.length - failed.length
      if (moved) toast.success(`${moved === 1 ? (results.find((r) => !r.error)?.title ?? 'A title') : `${moved} titles`} moved to ${target.name}`)
      if (failed.length) setError(failed.map((r) => `${r.title}: ${r.error}`).join('\n'))
      else asked.set(null)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setMoving(false)
    }
  }

  return (
    <Dialog open={!!which} onOpenChange={(open) => !open && !moving && asked.set(null)}>
      <DialogContent className="p-8 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-xl">Move {what}</DialogTitle>
          <DialogDescription>
            {one ? 'Its files go' : 'Their files go'} to the other library’s folder with the same names. Watched state, history, favorites and playlists stay.
          </DialogDescription>
        </DialogHeader>
        {target ? (
          <div className="flex flex-col gap-5 py-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="move-library">Library</Label>
              <Choice id="move-library" value={String(target.id)} onChange={setLibrary} options={targets.map((l) => ({ value: String(l.id), label: l.name }))} />
            </div>
            {target.folders.length > 1 && (
              <div className="flex flex-col gap-2">
                <Label htmlFor="move-folder">Folder</Label>
                <Choice id="move-folder" value={place ?? ''} onChange={setFolder} options={target.folders.map((f) => ({ value: f, label: f }))} />
              </div>
            )}
            {target.folders.length === 1 && <p className="font-mono text-xs break-all text-muted-foreground">{place}</p>}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">There’s no other library of this kind with a folder. Add one in Libraries first.</p>
        )}
        {error && (
          <p className="text-sm whitespace-pre-line text-danger" role="alert">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={() => asked.set(null)} disabled={moving}>
            {error ? 'Close' : 'Cancel'}
          </Button>
          {target && (
            <Button onClick={() => void move()} disabled={moving}>
              {moving ? 'Moving…' : 'Move'}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
