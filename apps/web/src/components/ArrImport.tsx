import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import Choice from '@/components/Choice'
import { Button } from '@/components/ui/button'
import { DialogScrollContent, Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Switch } from '@/components/ui/switch'
import { api } from '@/lib/connection'

type Row = Schemas['ImportRow']

const COUNTS: Record<string, string> = { monitored: 'now monitored', added: 'added to Wanted', already: 'already monitored', skipped: 'skipped', unmatched: 'not found' }

/** "3 now monitored · 12 added to Wanted" */
export function importSummary(counts: Record<string, number>): string {
  const parts = Object.entries(counts).map(([key, n]) => `${n} ${COUNTS[key] ?? key}`)
  return parts.length ? parts.join(' · ') : 'Nothing imported.'
}

/**
 * Imports a Sonarr, Radarr or Lidarr app's monitored titles once: those in a library become
 * monitored there; the others join the wanted list in the library chosen for each.
 */
export default function ArrImport({ connection, appName, libraries, onClose }: { connection: Schemas['AppConnection']; appName: string; libraries: Schemas['Library'][]; onClose: () => void }) {
  const client = api()
  const [rows, setRows] = useState<Row[] | null>(null)
  const [error, setError] = useState('')
  const [chosen, setChosen] = useState<Set<number>>(new Set())
  const [into, setInto] = useState<Record<number, string>>({})
  const [search, setSearch] = useState(false)
  const [busy, setBusy] = useState(false)
  const first = libraries[0] ? String(libraries[0].id) : ''
  const libraryName = (id: number | null | undefined) => libraries.find((l) => l.id === id)?.name ?? 'a library'

  useEffect(() => {
    unwrap(client.GET('/api/v1/integrations/{id}/import', { params: { path: { id: connection.id } } }))
      .then((list) => {
        setRows(list)
        setChosen(new Set(list.filter((r) => r.state === 'monitor' || (r.state === 'want' && first)).map((r) => r.key)))
        setInto(Object.fromEntries(list.filter((r) => r.state === 'want').map((r) => [r.key, first])))
      })
      .catch((e: Error) => setError(e.message))
    // Loads once per dialog.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const wanted = rows?.filter((r) => r.state === 'want') ?? []
  const toggle = (key: number, on: boolean) => {
    const next = new Set(chosen)
    if (on) next.add(key)
    else next.delete(key)
    setChosen(next)
  }

  async function submit() {
    setBusy(true)
    try {
      const items = [...chosen].map((key) => ({ key, library_id: into[key] ? Number(into[key]) : null }))
      const result = await unwrap(client.POST('/api/v1/integrations/{id}/import', { params: { path: { id: connection.id } }, body: { items, search } }))
      toast(`${appName}: ${importSummary(result.counts)}`)
      onClose()
    } catch (e) {
      toast.error((e as Error).message)
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogScrollContent className="grid-cols-[minmax(0,1fr)] p-8 sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-xl">Import from {appName}</DialogTitle>
          <DialogDescription>Once: titles in a library become monitored; the others join Wanted. {appName} itself doesn’t change.</DialogDescription>
        </DialogHeader>
        {error && (
          <p className="text-sm text-warning" role="alert">
            {error}
          </p>
        )}
        {!rows && !error && <p className="text-sm text-muted-foreground">Asking {appName}…</p>}
        {rows?.length === 0 && <p className="text-sm text-muted-foreground">{appName} monitors nothing.</p>}
        {wanted.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-sm font-medium">Put new titles in</span>
            {libraries.length ? (
              <Choice
                value=""
                onChange={(id) => setInto(Object.fromEntries(wanted.map((r) => [r.key, id])))}
                options={libraries.map((l) => ({ value: String(l.id), label: l.name }))}
                placeholder="Choose for all"
                aria-label="Put new titles in"
              />
            ) : (
              <span className="text-sm text-warning">Add a library of this kind first.</span>
            )}
          </div>
        )}
        {rows && rows.length > 0 && (
          <ul className="flex flex-col gap-2" data-arrival>
            {rows.map((row) => {
              const importable = row.state === 'monitor' || (row.state === 'want' && libraries.length > 0)
              return (
                <li key={row.key} className={importable ? 'flex items-center gap-3' : 'flex items-center gap-3 opacity-60'}>
                  <input
                    type="checkbox"
                    checked={chosen.has(row.key)}
                    disabled={!importable}
                    onChange={(e) => toggle(row.key, e.target.checked)}
                    aria-label={`Import ${row.title}`}
                    className="size-4 shrink-0 accent-[var(--primary)]"
                  />
                  {row.poster ? <img src={row.poster} alt="" loading="lazy" className="h-12 w-8 shrink-0 rounded object-cover" /> : <span className="h-12 w-8 shrink-0 rounded bg-muted" />}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">
                      {row.title} {row.year && <span className="font-normal text-muted-foreground">{row.year}</span>}
                    </span>
                    <span className="block text-sm text-muted-foreground">
                      {row.state === 'monitor' && `In ${libraryName(row.library_id)} · will be monitored`}
                      {row.state === 'monitored' && 'Already monitored'}
                      {row.state === 'want' && 'Not in a library · joins Wanted'}
                      {row.state === 'elsewhere' && `In ${appName}’s files, not in a library: add that folder as a library`}
                    </span>
                  </span>
                  {row.state === 'want' && libraries.length > 0 && (
                    <Choice
                      className="shrink-0 sm:w-44"
                      value={into[row.key] ?? ''}
                      onChange={(id) => setInto({ ...into, [row.key]: id })}
                      options={libraries.map((l) => ({ value: String(l.id), label: l.name }))}
                      aria-label={`Library for ${row.title}`}
                    />
                  )}
                </li>
              )
            })}
          </ul>
        )}
        {rows && rows.length > 0 && (
          <label className="flex cursor-pointer items-center justify-between gap-4 text-sm">
            <span id="arr-import-search">Search for them now</span>
            <Switch checked={search} onCheckedChange={setSearch} aria-labelledby="arr-import-search" />
          </label>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={busy || chosen.size === 0}>
            {busy ? 'Importing…' : `Import ${chosen.size}`}
          </Button>
        </DialogFooter>
      </DialogScrollContent>
    </Dialog>
  )
}
