import type { Schemas } from '@lithium/api-client'
import { unwrap, withScheme } from '@lithium/core'
import { ChevronRight, Globe, Lock, RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import { toast } from 'sonner'
import Choice from '@/components/Choice'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { api } from '@/lib/connection'
import { type CatalogEntry, filterCatalog, initialValues, isInfo, isSecret, plainText, type Setting, type SettingValues, settingsBody, validSource } from '@/lib/indexerSites'

type Source = Schemas['DefinitionSource']
type Sources = Schemas['DefinitionSources']

const TYPES: Record<string, string> = { public: 'Public', 'semi-private': 'Semi-private', private: 'Private' }

/** The sources of site definitions, read again while the server reads them. */
export function useDefinitionSources() {
  const [list, setList] = useState<Sources | null>(null)
  const reload = useCallback(async () => setList(await unwrap(api().GET('/api/v1/indexers/sources'))), [])
  useEffect(() => void reload().catch((e: Error) => toast.error(e.message)), [reload])
  const refreshing = !!list?.refreshing
  useEffect(() => {
    if (!refreshing) return
    const timer = setInterval(() => void reload().catch(() => {}), 1000)
    return () => clearInterval(timer)
  }, [refreshing, reload])
  return { list, reload }
}

/** A source's link: added, or changed when there is a `source`. */
function SourceForm({ source, onSaved }: { source?: Source; onSaved: () => Promise<void> }) {
  const id = useId()
  const [url, setUrl] = useState(source?.url ?? '')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  async function save() {
    setError('')
    if (!validSource(url)) {
      setError('Enter a link (http or https) or a folder on the server.')
      return
    }
    setSaving(true)
    const body = { url: url.trim() }
    try {
      if (source) await unwrap(api().PUT('/api/v1/indexers/sources/{id}', { params: { path: { id: source.id } }, body }))
      else await unwrap(api().POST('/api/v1/indexers/sources', { body }))
      if (!source) setUrl('')
      await onSaved()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <Label htmlFor={id}>{source ? 'Link or folder' : 'Add a source'}</Label>
      <div className="flex flex-wrap gap-3">
        <Input
          id={id}
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          onBlur={(e) => setUrl(withScheme(e.target.value))}
          placeholder="https://github.com/…/tree/…/definitions"
          spellCheck={false}
          required
          aria-invalid={!!error}
          aria-describedby={`${id}-help`}
          className="h-11 min-w-0 flex-1"
        />
        <Button type="submit" variant="secondary" className="h-11" disabled={saving}>
          {source ? 'Save' : 'Add'}
        </Button>
      </div>
      <p id={`${id}-help`} className="text-sm text-muted-foreground">
        A link to a folder of site definitions, the YAML files Jackett and Prowlarr use (a GitHub folder works), or a folder on this server. Lithium comes with none, and checks for changes every day.
      </p>
      {error && (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      )}
    </form>
  )
}

/** Where site definitions come from: each source with what it gave, to change or remove, and a form to add one. */
export function DefinitionSources({ list, onChanged }: { list: Sources; onChanged: () => Promise<void> }) {
  const [editing, setEditing] = useState<Source | null>(null)
  const [removing, setRemoving] = useState<Source | null>(null)

  async function act(call: Promise<unknown>) {
    try {
      await call
      await onChanged()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <>
      {list.sources.length > 0 && (
        <>
          <ul className="flex flex-col gap-2" aria-label="Sources">
            {list.sources.map((source) => (
              <li key={source.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg bg-background px-5 py-4">
                <div className="min-w-0 flex-1 basis-60">
                  <p className="font-medium break-all">{source.url}</p>
                  <SourceStatus source={source} refreshing={list.refreshing} />
                </div>
                <Button variant="ghost" size="sm" aria-label={`Edit ${source.url}`} onClick={() => setEditing(source)}>
                  Edit
                </Button>
                <Button variant="ghost" size="sm" className="text-danger hover:text-danger" aria-label={`Remove ${source.url}`} onClick={() => setRemoving(source)}>
                  Remove
                </Button>
              </li>
            ))}
          </ul>
          {list.sources.length > 1 && <p className="text-sm text-muted-foreground">A site that several sources define is taken from the first one in this list.</p>}
          <div>
            <Button variant="ghost" disabled={list.refreshing} onClick={() => void act(unwrap(api().POST('/api/v1/indexers/catalog/refresh')))}>
              <RefreshCw className={list.refreshing ? 'animate-spin' : ''} aria-hidden="true" /> Refresh now
            </Button>
          </div>
        </>
      )}
      <SourceForm onSaved={onChanged} />

      <Dialog open={!!editing} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="p-8 sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="text-xl">Edit the source</DialogTitle>
            <DialogDescription>Its sites are read again from the new link. Sites you added stay.</DialogDescription>
          </DialogHeader>
          {editing && (
            <SourceForm
              source={editing}
              onSaved={async () => {
                setEditing(null)
                await onChanged()
              }}
            />
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!removing} onOpenChange={(open) => !open && setRemoving(null)}>
        <AlertDialogContent className="p-8">
          <AlertDialogHeader>
            <AlertDialogTitle>Remove this source?</AlertDialogTitle>
            <AlertDialogDescription className="break-words">
              {removing?.url}: its sites leave the list of sites to add. Those you already added stay and keep working, without updates from this source.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction
              className="bg-danger text-destructive-foreground hover:bg-danger/90"
              onClick={() => removing && void act(unwrap(api().DELETE('/api/v1/indexers/sources/{id}', { params: { path: { id: removing.id } } })))}
            >
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

function SourceStatus({ source, refreshing }: { source: Source; refreshing: boolean }) {
  const failed = !refreshing && source.error
  return (
    <p className={failed ? 'text-sm break-words text-danger' : 'text-sm text-muted-foreground'} role="status">
      {refreshing
        ? 'Reading the definitions…'
        : failed
          ? `Couldn’t refresh: ${source.error}. ${source.definitions ? 'The last list is kept.' : ''}`
          : `${source.definitions} ${source.definitions === 1 ? 'site' : 'sites'}${source.refreshed_at ? `, checked ${new Date(source.refreshed_at).toLocaleString()}` : ''}.`}
    </p>
  )
}

/** The sites to choose from. */
export function SitePicker({ entries, onChoose }: { entries: CatalogEntry[]; onChoose: (entry: CatalogEntry) => void }) {
  const [query, setQuery] = useState('')
  const shown = useMemo(() => filterCatalog(entries, query), [entries, query])
  /** The list shows while the search field or the list has focus, like a dropdown. */
  const [open, setOpen] = useState(true)
  return (
    <div
      className="flex flex-col gap-3"
      onFocus={() => setOpen(true)}
      onBlur={(e) => {
        if (e.currentTarget.contains(e.relatedTarget)) return
        // Closing moves what is below: while a press is on, wait for its click, or it misses its button.
        if (document.querySelector(':active')) window.addEventListener('click', () => setOpen(false), { once: true })
        else setOpen(false)
      }}
      onKeyDown={(e) => e.key === 'Escape' && open && (e.stopPropagation(), setOpen(false))}
    >
      <Label htmlFor="site-search">Find a site</Label>
      <Input
        id="site-search"
        type="search"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          setOpen(true)
        }}
        onClick={() => setOpen(true)} placeholder="Name or language" autoComplete="off" className="h-11" autoFocus />
      <p className="sr-only" role="status">
        {shown.length} sites
      </p>
      {!open ? null : shown.length ? (
        // Safari doesn't focus a clicked button: keep the focus in the picker so the list stays for the click.
        <ul className="flex max-h-[28rem] flex-col gap-1 overflow-y-auto rounded-lg bg-background p-1" aria-label="Sites" onMouseDown={(e) => e.target !== e.currentTarget && e.preventDefault()}>
          {shown.slice(0, 200).map((e) => {
            const Icon = e.type === 'public' ? Globe : Lock
            return (
              <li key={e.id}>
                <button
                  type="button"
                  disabled={!!e.unsupported}
                  onClick={() => onChoose(e)}
                  className="flex w-full items-center gap-3 rounded-md px-4 py-3 text-left outline-none hover:bg-surface-raised focus-visible:bg-surface-raised focus-visible:outline-3 focus-visible:outline-ring disabled:cursor-not-allowed"
                >
                  <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className={e.unsupported ? 'font-medium text-muted-foreground' : 'font-medium'}>{e.name}</span>
                    <span className="block truncate text-sm text-muted-foreground">
                      {e.unsupported ? `Can’t be added: ${e.unsupported}` : [TYPES[e.type] ?? e.type, e.language, e.added ? 'Added' : ''].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  {!e.unsupported && <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
                </button>
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="text-muted-foreground">{entries.length ? 'No site matches.' : 'The list is empty.'}</p>
      )}
    </div>
  )
}

/** A site's settings, as its definition declares them. */
export function SiteFields({
  fields,
  links,
  values,
  secretsSet = [],
  onChange,
}: {
  fields: Setting[]
  links: string[]
  values: SettingValues
  secretsSet?: string[]
  onChange: (values: SettingValues) => void
}) {
  const set = (name: string, value: string | boolean) => onChange({ ...values, [name]: value })
  return (
    <>
      {links.length > 1 && (
        <div className="flex flex-col gap-2">
          <Label htmlFor="site-link">Address</Label>
          <Choice id="site-link" value={typeof values.sitelink === 'string' ? values.sitelink : links[0]!} onChange={(v) => set('sitelink', v)} options={links.map((l) => ({ value: l, label: l }))} />
          <p className="text-sm text-muted-foreground">Another address the site answers on, if the first one is blocked where you are.</p>
        </div>
      )}
      {fields.map((f) => {
        const id = `site-setting-${f.name}`
        const label = f.label ?? f.name
        if (isInfo(f)) {
          return f.default ? (
            <div key={f.name} className="flex flex-col gap-1 text-sm">
              <p className="font-medium">{label}</p>
              <p className="whitespace-pre-line text-muted-foreground">{plainText(f.default)}</p>
            </div>
          ) : null
        }
        if (f.type === 'checkbox') {
          return (
            <label key={f.name} htmlFor={id} className="flex cursor-pointer items-center justify-between gap-4">
              <span>{label}</span>
              <Switch id={id} checked={values[f.name] === true} onCheckedChange={(v) => set(f.name, v)} />
            </label>
          )
        }
        if (f.type === 'select') {
          return (
            <div key={f.name} className="flex flex-col gap-2">
              <Label htmlFor={id}>{label}</Label>
              <Choice id={id} value={String(values[f.name] ?? '')} onChange={(v) => set(f.name, v)} options={(f.options ?? []).map((o) => ({ value: o.value, label: o.label }))} />
            </div>
          )
        }
        const secret = isSecret(f)
        return (
          <div key={f.name} className="flex flex-col gap-2">
            <Label htmlFor={id}>{label}</Label>
            <Input
              id={id}
              value={String(values[f.name] ?? '')}
              onChange={(e) => set(f.name, e.target.value)}
              type={f.type === 'password' ? 'password' : 'text'}
              autoComplete={secret ? 'new-password' : 'off'}
              spellCheck={false}
              placeholder={secret && secretsSet.includes(f.name) ? 'Saved. Type a new one to replace it.' : ''}
              className="h-11"
            />
          </div>
        )
      })}
    </>
  )
}

/** Adding a site: a source of definitions when there is none, then the list, then the chosen site's settings. */
export function AddSite({ list, onSourcesChanged, onAdded, onCancel }: { list: Sources; onSourcesChanged: () => Promise<void>; onAdded: (saved: Schemas['Indexer']) => void; onCancel: () => void }) {
  const [entries, setEntries] = useState<CatalogEntry[] | null>(null)
  const [chosen, setChosen] = useState<Schemas['CatalogSite'] | null>(null)
  const [values, setValues] = useState<SettingValues>({})
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const { sources, refreshing } = list
  /** Changes as each source is read, added or removed: the sites to choose from follow. */
  const read = sources.map((s) => `${s.id}:${s.definitions}`).join()

  useEffect(() => {
    if (!read) return
    let live = true
    void unwrap(api().GET('/api/v1/indexers/catalog'))
      .then((sites) => live && setEntries(sites))
      .catch((e: Error) => live && toast.error(e.message))
    return () => void (live = false)
  }, [read, refreshing])

  async function choose(entry: CatalogEntry) {
    setError('')
    const site = await unwrap(api().GET('/api/v1/indexers/catalog/{id}', { params: { path: { id: entry.id } } }))
    setValues(initialValues(site.settings))
    setChosen(site)
  }

  async function add() {
    if (!chosen) return
    setSaving(true)
    setError('')
    try {
      const saved = await unwrap(
        api().POST('/api/v1/indexers', { body: { kind: 'cardigann', definition_id: chosen.id, name: chosen.name, settings: settingsBody(chosen.settings, values) } }),
      )
      onAdded(saved)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="mt-8 flex flex-col gap-5 border-t pt-8" aria-labelledby="add-site-title">
      <h3 id="add-site-title" className="font-semibold">
        {chosen ? `Add ${chosen.name}` : 'Add a site'}
      </h3>
      {!sources.length ? (
        <>
          <p className="text-muted-foreground">Lithium searches sites from their definitions. Tell it where to find them first.</p>
          <SourceForm onSaved={onSourcesChanged} />
        </>
      ) : chosen ? (
        <form
          className="flex flex-col gap-5"
          onSubmit={(e) => {
            e.preventDefault()
            void add()
          }}
        >
          {chosen.description && <p className="text-muted-foreground">{chosen.description}</p>}
          <SiteFields fields={chosen.settings} links={chosen.links} values={values} onChange={setValues} />
          {error && (
            <p className="text-sm text-danger" role="alert">
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <Button type="submit" disabled={saving}>
              {saving ? 'Adding…' : 'Add and test'}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setChosen(null)}>
              Back
            </Button>
          </div>
        </form>
      ) : entries === null || (refreshing && !entries.length) ? (
        <p className="text-muted-foreground" role="status">
          Reading the definitions…
        </p>
      ) : (
        <>
          <SitePicker entries={entries} onChoose={(e) => void choose(e)} />
          {sources.filter((s) => s.error).map((s) => (
            <div key={s.id} className="text-sm">
              <p className="break-all">{s.url}</p>
              <SourceStatus source={s} refreshing={refreshing} />
            </div>
          ))}
        </>
      )}
      {!chosen && (
        <div>
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      )}
    </section>
  )
}
