import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { useState } from 'react'
import RuleEditor, { NEW_RULES, type SmartRules } from '@/components/playlists/RuleEditor'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { api } from '@/lib/servers'
import { cn } from '@/lib/utils'

const pill = 'rounded-full px-4 py-2 text-sm text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground'
const pillOn = 'bg-surface-raised font-medium text-foreground'

/** The kinds of titles a library's smart collection holds (the server fixes them too). */
const KIND = { movies: 'movie', shows: 'show' } as Record<string, string>

/**
 * Makes a collection in library `library` (`kind` is the library's), or edits `editing`: its name,
 * a summary, and for a new one whether it's a list or fills itself from rules (a smart one's rules
 * stay editable). Calls `onSaved` with the collection.
 */
export default function CollectionDialog({
  server,
  library,
  kind,
  editing,
  open,
  onOpenChange,
  onSaved,
}: {
  server: string
  library: number
  kind: string
  editing?: Schemas['Collection']
  open: boolean
  onOpenChange: (open: boolean) => void
  onSaved: (collection: Schemas['Collection']) => void
}) {
  const fixed = (r: SmartRules): SmartRules => ({ ...r, kinds: [KIND[kind] ?? 'video'], libraries: [library] })
  const [name, setName] = useState(editing?.name ?? '')
  const [summary, setSummary] = useState(editing?.summary ?? '')
  const [rules, setRules] = useState<SmartRules | null>(editing?.rules ? fixed(editing.rules) : null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function save() {
    setBusy(true)
    setError('')
    try {
      const body = { name, summary, ...(rules && { rules }) }
      const saved = editing
        ? await unwrap(api(server).PATCH('/api/v1/collections/{id}', { params: { path: { id: editing.id } }, body }))
        : await unwrap(api(server).POST('/api/v1/libraries/{id}/collections', { params: { path: { id: library } }, body }))
      onSaved(saved)
      onOpenChange(false)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="p-8 sm:max-w-2xl">
        <form
          className="flex flex-col gap-5"
          onSubmit={(event) => {
            event.preventDefault()
            void save()
          }}
        >
          <DialogHeader>
            <DialogTitle className="text-xl">{editing ? 'Edit collection' : 'New collection'}</DialogTitle>
            <DialogDescription>{editing ? 'Its name and what it says about itself.' : 'A list you fill from the titles’ pages, or one that fills itself from rules.'}</DialogDescription>
          </DialogHeader>
          <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Its name" aria-label="Collection name" maxLength={200} required className="h-11" />
          <Textarea value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="What it’s about (optional)" aria-label="Summary" maxLength={5000} rows={3} />
          {!editing && (
            <nav aria-label="Kind of collection" className="flex gap-2">
              <button type="button" className={cn(pill, !rules && pillOn)} aria-pressed={!rules} onClick={() => setRules(null)}>
                A list
              </button>
              <button type="button" className={cn(pill, !!rules && pillOn)} aria-pressed={!!rules} onClick={() => setRules(rules ?? fixed({ ...NEW_RULES, unwatched: false }))}>
                Smart: fills itself
              </button>
            </nav>
          )}
          {rules && <RuleEditor server={server} value={rules} onChange={(r) => setRules(fixed(r))} within={library} />}
          {error && (
            <p className="text-sm text-danger" role="alert">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" size="lg" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" size="lg" disabled={busy || !name.trim()}>
              {editing ? 'Save' : 'Create'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
