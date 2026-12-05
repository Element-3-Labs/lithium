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
  /** Only the titles missing everywhere (they join Wanted); the others are hidden and not imported. */
  const [onlyMissing, setOnlyMissing] = useState(true)
  const [busy, setBusy] = useState(false)
  const [models, setModels] = useState<Schemas['AiModel'][]>([])
  const [model, setModel] = useState('')
  const [placing, setPlacing] = useState(false)
  const first = libraries[0] ? String(libraries[0].id) : ''
  const libraryName = (id: number | null | undefined) => libraries.find((l) => l.id === id)?.name ?? 'a library'

  /** Each wanted title in the library the server finds likeliest (its genres and studio), else the first. */
  const suggested = (list: Row[]) => Object.fromEntries(list.filter((r) => r.state === 'want').map((r) => [r.key, String(r.suggested_library_id ?? first)]))

  /** Asks the chosen AI model where each wanted title goes. */
  async function place() {
    setPlacing(true)
    try {
      const placed = await unwrap(client.POST('/api/v1/integrations/{id}/import/placement', { params: { path: { id: connection.id } }, body: { model_id: Number(model) } }))
      setInto({ ...into, ...Object.fromEntries(placed.map((p) => [p.key, String(p.library_id)])) })
      toast(`${models.find((m) => String(m.id) === model)?.name ?? 'The model'} placed ${placed.length} of ${wanted.length} titles.`)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setPlacing(false)
    }
  }

  useEffect(() => {
    unwrap(client.GET('/api/v1/integrations/{id}/import', { params: { path: { id: connection.id } } }))
      .then((list) => {
        setRows(list)
        setChosen(new Set(list.filter((r) => r.state === 'monitor' || (r.state === 'want' && first)).map((r) => r.key)))
        setInto(suggested(list))
      })
      .catch((e: Error) => setError(e.message))
    unwrap(client.GET('/api/v1/models'))
      .then((list) => {
        setModels(list)
        setModel(list[0] ? String(list[0].id) : '')
      })
      .catch(() => {})
    // Loads once per dialog.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const wanted = rows?.filter((r) => r.state === 'want') ?? []
  const shown = onlyMissing ? wanted : (rows ?? [])
  const picked = shown.filter((r) => chosen.has(r.key)).map((r) => r.key)
  const canImport = (r: Row) => r.state === 'monitor' || (r.state === 'want' && libraries.length > 0)
  const selectable = shown.filter(canImport)
  const allPicked = selectable.length > 0 && selectable.every((r) => chosen.has(r.key))
  /** Selects or clears every row shown (rows hidden by Only missing keep their choice). */
  const pickAll = (on: boolean) => {
    const next = new Set(chosen)
    for (const r of selectable) {
      if (on) next.add(r.key)
      else next.delete(r.key)
    }
    setChosen(next)
  }
  const toggle = (key: number, on: boolean) => {
    const next = new Set(chosen)
    if (on) next.add(key)
    else next.delete(key)
    setChosen(next)
  }

  async function submit() {
    setBusy(true)
    try {
      const items = picked.map((key) => ({ key, library_id: into[key] ? Number(into[key]) : null }))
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
        {rows && rows.length > 0 && (
          <label className="flex cursor-pointer items-center justify-between gap-4 text-sm">
            <span>
              <span id="arr-import-missing" className="font-medium">
                Only missing
              </span>
              <span className="block text-muted-foreground">
                {onlyMissing ? `${wanted.length} of ${rows.length}: not in a library, no files in ${appName}.` : 'Also the titles your libraries have: they become monitored.'}
              </span>
            </span>
            <Switch checked={onlyMissing} onCheckedChange={setOnlyMissing} aria-labelledby="arr-import-missing" />
          </label>
        )}
        {wanted.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-sm font-medium">Put new titles in</span>
            {libraries.length ? (
              <Choice
                value=""
                onChange={(id) => setInto(id === 'best' ? suggested(wanted) : Object.fromEntries(wanted.map((r) => [r.key, id])))}
                options={[{ value: 'best', label: 'Best match for each' }, ...libraries.map((l) => ({ value: String(l.id), label: l.name }))]}
                placeholder="Choose for all"
                aria-label="Put new titles in"
              />
            ) : (
              <span className="text-sm text-warning">Add a library of this kind first.</span>
            )}
          </div>
        )}
        {wanted.length > 0 && libraries.length > 1 && models.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>
              <span className="block text-sm font-medium">Let an AI model choose</span>
              <span className="block text-sm text-muted-foreground">From each library’s name and titles.</span>
            </span>
            <span className="flex gap-2">
              {models.length > 1 && <Choice value={model} onChange={setModel} options={models.map((m) => ({ value: String(m.id), label: m.name }))} aria-label="AI model" />}
              <Button variant="secondary" onClick={() => void place()} disabled={placing}>
                {placing ? 'Asking…' : models.length > 1 ? 'Ask' : `Ask ${models[0]!.name}`}
              </Button>
            </span>
          </div>
        )}
        {onlyMissing && rows && rows.length > 0 && !wanted.length && <p className="text-sm text-muted-foreground">Nothing missing: your libraries have every title {appName} monitors.</p>}
        {selectable.length > 1 && (
          <label className="flex cursor-pointer items-center gap-3 text-sm font-medium">
            <input
              type="checkbox"
              checked={allPicked}
              ref={(box) => {
                if (box) box.indeterminate = !allPicked && picked.length > 0
              }}
              onChange={(e) => pickAll(e.target.checked)}
              className="size-4 shrink-0 accent-[var(--primary)]"
            />
            {allPicked ? 'Select none' : 'Select all'}
          </label>
        )}
        {shown.length > 0 && (
          <ul className="flex flex-col gap-2" data-arrival>
            {shown.map((row) => {
              const importable = canImport(row)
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
          <Button onClick={() => void submit()} disabled={busy || picked.length === 0}>
            {busy ? 'Importing…' : `Import ${picked.length}`}
          </Button>
        </DialogFooter>
      </DialogScrollContent>
    </Dialog>
  )
}
