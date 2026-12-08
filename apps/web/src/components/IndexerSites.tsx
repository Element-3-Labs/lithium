import type { Schemas } from '@lithium/api-client'
import { unwrap, withScheme } from '@lithium/core'
import { ChevronRight, Globe, Lock, RefreshCw } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import Choice from '@/components/Choice'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { api } from '@/lib/connection'
import { type CatalogEntry, filterCatalog, initialValues, isInfo, isSecret, plainText, type Setting, type SettingValues, settingsBody, validSource } from '@/lib/indexerSites'

type Settings = Schemas['IndexerSettings']

const TYPES: Record<string, string> = { public: 'Public', 'semi-private': 'Semi-private', private: 'Private' }

/** Where site definitions come from: the link, with the last refresh and a refresh button. */
export function DefinitionsSource({ settings, onSaved }: { settings: Settings; onSaved: (s: Settings) => void }) {
  const [source, setSource] = useState(settings.definitions_source ?? '')
  const [error, setError] = useState('')
  useEffect(() => setSource(settings.definitions_source ?? ''), [settings.definitions_source])

  async function save() {
    setError('')
    if (source.trim() && !validSource(source)) {
      setError('Enter a link (http or https) or a folder on the server.')
      return
    }
    try {
      onSaved(await unwrap(api().PUT('/api/v1/settings/indexers', { body: { solver_url: settings.solver_url, definitions_source: source.trim() } })))
    } catch (e) {
      setError((e as Error).message)
    }
  }

  async function refresh() {
    try {
      await unwrap(api().POST('/api/v1/indexers/catalog/refresh'))
      onSaved({ ...settings, definitions_refreshing: true })
    } catch (e) {
      setError((e as Error).message)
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
      <Label htmlFor="definitions-source">Site definitions</Label>
      <div className="flex flex-wrap gap-3">
        <Input
          id="definitions-source"
          value={source}
          onChange={(e) => setSource(e.target.value)}
          onBlur={(e) => setSource(withScheme(e.target.value))}
          placeholder="https://github.com/…/tree/…/definitions"
          spellCheck={false}
          className="h-11 min-w-0 flex-1"
        />
        <Button type="submit" variant="secondary" className="h-11">
          Save
        </Button>
        {settings.definitions_source && (
          <Button type="button" variant="ghost" className="h-11" disabled={settings.definitions_refreshing} onClick={() => void refresh()}>
            <RefreshCw className={settings.definitions_refreshing ? 'animate-spin' : ''} aria-hidden="true" /> Refresh now
          </Button>
        )}
      </div>
      <p className="text-sm text-muted-foreground">
        A link to a folder of site definitions, the YAML files Jackett and Prowlarr use (a GitHub folder works), or a folder on this server. Lithium comes with none, and checks the folder for changes every day.
      </p>
      <SourceStatus settings={settings} />
      {error && (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      )}
    </form>
  )
}

function SourceStatus({ settings }: { settings: Settings }) {
  if (!settings.definitions_source) return null
  if (settings.definitions_refreshing) return <p className="text-sm text-muted-foreground" role="status">Reading the definitions…</p>
  return (
    <p className={settings.definitions_error ? 'text-sm text-danger' : 'text-sm text-muted-foreground'} role="status">
      {settings.definitions_error
        ? `Couldn’t refresh: ${settings.definitions_error}. ${settings.definitions_count ? 'The last list is kept.' : ''}`
        : `${settings.definitions_count} sites${settings.definitions_refreshed_at ? `, checked ${new Date(settings.definitions_refreshed_at).toLocaleString()}` : ''}.`}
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
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}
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

/** Adding a site: the definitions link when none is set, then the list, then the chosen site's settings. */
export function AddSite({ settings, onSettings, onAdded, onCancel }: { settings: Settings; onSettings: (s: Settings) => void; onAdded: (saved: Schemas['Indexer']) => void; onCancel: () => void }) {
  const [entries, setEntries] = useState<CatalogEntry[] | null>(null)
  const [chosen, setChosen] = useState<Schemas['CatalogSite'] | null>(null)
  const [values, setValues] = useState<SettingValues>({})
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const refreshing = settings.definitions_refreshing

  useEffect(() => {
    if (!settings.definitions_source) return
    let live = true
    void unwrap(api().GET('/api/v1/indexers/catalog')).then((list) => live && setEntries(list))
    // While the list is read, check back.
    if (!refreshing) return () => void (live = false)
    const timer = setInterval(() => void unwrap(api().GET('/api/v1/settings/indexers')).then((s) => live && !s.definitions_refreshing && onSettings(s)), 1000)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [settings.definitions_source, refreshing])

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
      {!settings.definitions_source ? (
        <>
          <p className="text-muted-foreground">Lithium searches sites from their definitions. Tell it where to find them first.</p>
          <DefinitionsSource settings={settings} onSaved={onSettings} />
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
          <SourceStatus settings={settings} />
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
