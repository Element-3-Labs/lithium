import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { useState } from 'react'
import Choice from '@/components/Choice'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { useLibraries } from '@/lib/libraries'
import { api } from '@/lib/servers'

/** Keeps a streamed movie or episode (or its season) in a library with folders (admins). */
export default function KeepCopyDialog({
  item,
  server,
  open,
  onOpenChange,
}: {
  item: Schemas['ItemDetail']
  server: string
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const kind = item.kind === 'movie' ? 'movies' : 'shows'
  const targets = useLibraries().libraries.filter((l) => l.server === server && l.kind === kind && l.source === 'folders')
  const [library, setLibrary] = useState('')
  const [scope, setScope] = useState<'item' | 'season'>('item')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const chosen = library || String(targets[0]?.id ?? '')

  async function keep() {
    setSaving(true)
    setError('')
    try {
      await unwrap(
        api(server).POST('/api/v1/items/{id}/keep', {
          params: { path: { id: item.id } },
          body: { library_id: Number(chosen), scope },
        }),
      )
      onOpenChange(false)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="p-8 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-xl">Keep a copy</DialogTitle>
          <DialogDescription>
            {item.title} is downloaded in full, then added to the library you choose. It stays in the streaming library too.
          </DialogDescription>
        </DialogHeader>
        {targets.length ? (
          <div className="flex flex-col gap-5 py-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="keep-library">Library</Label>
              <Choice id="keep-library" value={chosen} onChange={setLibrary} options={targets.map((l) => ({ value: String(l.id), label: l.name }))} />
            </div>
            {item.kind === 'episode' && (
              <div className="flex flex-col gap-2">
                <Label htmlFor="keep-scope">What to keep</Label>
                <Choice
                  id="keep-scope"
                  value={scope}
                  onChange={(v) => setScope(v === 'season' ? 'season' : 'item')}
                  options={[
                    { value: 'item', label: 'This episode' },
                    { value: 'season', label: 'The whole season' },
                  ]}
                />
              </div>
            )}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">Add a {kind === 'movies' ? 'movies' : 'TV shows'} library with folders first: that’s where a copy goes.</p>
        )}
        {error && (
          <p className="text-sm text-danger" role="alert">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={() => void keep()} disabled={saving || !targets.length}>
            Keep a copy
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
