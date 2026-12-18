import type { Schemas } from '@lithium/api-client'
import { formatBytes, languageName, PREFERRED_LANGUAGES, unwrap, withScheme } from '@lithium/core'
import { BookOpen, CircleAlert, CircleCheck, Plus, Radar, Search, ShieldCheck } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import DownloadDestinationDialog from '@/components/DownloadDestinationDialog'
import GrabButton, { toastGrabbed } from '@/components/GrabButton'
import LanguageChecks from '@/components/LanguageChecks'
import { AddSite, DefinitionSources, SiteFields, useDefinitionSources } from '@/components/IndexerSites'
import SecretField from '@/components/SecretField'
import ServerSettingsLayout from '@/components/ServerSettingsLayout'
import { CardGrid } from '@/components/SettingsCard'
import SettingsSection from '@/components/settings/SettingsSection'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { api } from '@/lib/connection'
import { useTitle } from '@/lib/head'
import { useNav } from '@/lib/nav'
import { serverPath, useServerKey } from '@/lib/serverPaths'
import { initialValues, type SettingValues, settingsBody } from '@/lib/indexerSites'
import { MEDIA_TYPES, mediaLabel } from '@/lib/indexerMedia'
import { cn } from '@/lib/utils'
import Choice from '@/components/Choice'

type Indexer = Schemas['Indexer']
// Number fields hold the input's text; '' means "not set".
const blank = () => ({ name: '', kind: 'torznab' as Schemas['IndexerKind'], url: '', api_key: '', username: '', password: '', cookie: '', sharing: 'global' as Sharing, seed_ratio: '', seed_hours: '', seed_both: true, remove_when_done: '', upload_limit: '', searches_per_hour: '60', allow_streaming: true, default_language: '', languages: [] as string[], media: [] as string[] })

/** The Downloads settings' sharing choices (ratio, minutes; 0 is no limit), and "same as" them. */
const SHARING = [
  { id: 'global', label: 'Same as Downloads settings' },
  { id: 'once', label: 'Until shared once', ratio: 1, minutes: 0 },
  { id: 'day', label: 'For a day', ratio: 0, minutes: 1440 },
  { id: 'always', label: 'Always', ratio: 0, minutes: 0 },
  { id: 'custom', label: 'Custom' },
] as const
type Sharing = (typeof SHARING)[number]['id']

function sharingOf(indexer: Indexer): Sharing {
  if (indexer.seed_ratio == null && indexer.seed_minutes == null) return 'global'
  const preset = SHARING.find((s) => 'ratio' in s && s.ratio === indexer.seed_ratio && s.minutes === indexer.seed_minutes)
  return preset?.id ?? 'custom'
}

const searchTypes = (indexer: Indexer) =>
  [indexer.caps.movie?.length ? 'movies' : '', indexer.caps.tv?.length ? 'TV' : '', indexer.caps.search?.length ? 'text' : ''].filter(Boolean).join(', ')

function definitionsStatus({ sources }: Schemas['DefinitionSources']): string {
  if (!sources.length) return 'No source yet'
  return `${sources.length} ${sources.length === 1 ? 'source' : 'sources'}${sources.some((s) => s.error) ? ' · some fail' : ''}`
}

const pill =
  'cursor-pointer rounded-full border px-4 py-2 text-sm has-[:checked]:border-primary has-[:checked]:bg-surface-raised has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-ring'

export default function Page() {
  useTitle('Indexers · Lithium')
  const [indexers, setIndexers] = useState<Indexer[]>([])
  const [loaded, setLoaded] = useState(false)
  const [adding, setAdding] = useState(false)
  /** The indexer being edited; null while adding. */
  const [editing, setEditing] = useState<Indexer | null>(null)
  const [form, setForm] = useState(blank)
  const [error, setError] = useState('')
  const [solverUrl, setSolverUrl] = useState('')
  const definitions = useDefinitionSources()
  const [addingSite, setAddingSite] = useState(false)
  /** The site being edited: its settings' values. */
  const [siteValues, setSiteValues] = useState<SettingValues>({})
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Schemas['FoundRelease'][] | null>(null)
  const [profiles, setProfiles] = useState<Schemas['QualityProfile'][]>([])
  const [profile, setProfile] = useState<number | null>(null)
  const [searching, setSearching] = useState(false)
  /** The release being grabbed, while its library is chosen. */
  const [grabbing, setGrabbing] = useState<Schemas['FoundRelease'] | null>(null)
  /** Releases being sent, and those added (by guid). */
  const [sending, setSending] = useState<string | null>(null)
  const [grabbed, setGrabbed] = useState<Set<string>>(new Set())
  const navigate = useNav()
  const serverKey = useServerKey()

  const set = (patch: Partial<ReturnType<typeof blank>>) => setForm((f) => ({ ...f, ...patch }))

  async function load() {
    setIndexers(await unwrap(api().GET('/api/v1/indexers')))
    setLoaded(true)
  }
  useEffect(() => {
    void (async () => {
      await load()
      setProfiles(await unwrap(api().GET('/api/v1/quality-profiles')))
      const shared = await unwrap(api().GET('/api/v1/settings/indexers'))
      setSolverUrl(shared.solver_url ?? '')
    })()
  }, [])

  function startAdding() {
    setForm(blank())
    setEditing(null)
    setError('')
    setAddingSite(false)
    setAdding(true)
  }

  function startAddingSite() {
    setAdding(false)
    setAddingSite(true)
  }

  function startEditing(indexer: Indexer) {
    setForm({
      ...blank(),
      name: indexer.name,
      kind: indexer.kind,
      url: indexer.url,
      username: indexer.username ?? '',
      sharing: sharingOf(indexer),
      seed_ratio: indexer.seed_ratio == null ? '' : String(indexer.seed_ratio),
      seed_hours: indexer.seed_minutes == null ? '' : String(Math.round(indexer.seed_minutes / 60)),
      seed_both: indexer.seed_both,
      remove_when_done: indexer.remove_when_done == null ? '' : indexer.remove_when_done ? 'yes' : 'no',
      upload_limit: indexer.upload_limit ? String(indexer.upload_limit) : '',
      searches_per_hour: String(indexer.searches_per_hour),
      allow_streaming: indexer.allow_streaming,
      default_language: indexer.default_language ?? '',
      languages: indexer.languages,
      media: indexer.media,
    })
    setSiteValues(initialValues(indexer.setting_fields, indexer.settings))
    setEditing(indexer)
    setAddingSite(false)
    setError('')
    setAdding(true)
  }

  async function save() {
    setError('')
    const optional = (value: string) => value || undefined
    const preset = SHARING.find((s) => s.id === form.sharing)
    const seeding = {
      ...(form.sharing === 'global'
        ? { seed_ratio: null, seed_minutes: null }
        : preset && 'ratio' in preset
          ? { seed_ratio: preset.ratio, seed_minutes: preset.minutes }
          : {
              seed_ratio: form.seed_ratio === '' ? null : Number(form.seed_ratio),
              seed_minutes: form.seed_hours === '' ? null : Math.round(Number(form.seed_hours) * 60),
            }),
      seed_both: form.seed_both,
      remove_when_done: form.remove_when_done === '' ? null : form.remove_when_done === 'yes',
      upload_limit: form.upload_limit === '' ? null : Math.round(Number(form.upload_limit)),
      ...(form.searches_per_hour !== '' && { searches_per_hour: Math.round(Number(form.searches_per_hour)) }),
      allow_streaming: form.allow_streaming,
      default_language: form.default_language,
      languages: form.languages,
      media: form.media,
    }
    try {
      const site = editing?.kind === 'cardigann'
      const saved = editing
        ? await unwrap(
            api().PATCH('/api/v1/indexers/{id}', {
              params: { path: { id: editing.id } },
              body: site
                ? { name: form.name, settings: settingsBody(editing.setting_fields, siteValues), ...seeding }
                : { name: form.name, kind: form.kind, url: form.url, api_key: optional(form.api_key), username: form.username, password: optional(form.password), cookie: optional(form.cookie), ...seeding },
            }),
          )
        : await unwrap(
            api().POST('/api/v1/indexers', {
              body: { name: form.name, kind: form.kind, url: form.url, api_key: optional(form.api_key), username: optional(form.username), password: optional(form.password), cookie: optional(form.cookie), ...seeding },
            }),
          )
      setAdding(false)
      if (saved.last_error) toast.warning(`Saved, but it doesn’t answer yet: ${saved.last_error}`)
      await load()
    } catch (e) {
      setError((e as Error).message)
    }
  }

  /** Removes a saved password or cookie from the indexer being edited. */
  async function forget(field: 'password' | 'cookie') {
    if (!editing) return
    setEditing(await unwrap(api().PATCH('/api/v1/indexers/{id}', { params: { path: { id: editing.id } }, body: { [field]: '' } })))
    await load()
  }

  async function saveSolver() {
    try {
      const saved = await unwrap(api().PUT('/api/v1/settings/indexers', { body: { solver_url: solverUrl.trim() || null } }))
      setSolverUrl(saved.solver_url ?? '')
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  async function test(indexer: Indexer) {
    const result = await unwrap(api().POST('/api/v1/indexers/{id}/test', { params: { path: { id: indexer.id } } }))
    if (result.ok) toast.success(`${indexer.name} works.`)
    else toast.error(`${indexer.name}: ${result.error}`)
    await load()
  }

  async function toggle(indexer: Indexer, enabled: boolean) {
    await unwrap(api().PATCH('/api/v1/indexers/{id}', { params: { path: { id: indexer.id } }, body: { enabled } }))
    await load()
  }

  async function remove(indexer: Indexer) {
    await unwrap(api().DELETE('/api/v1/indexers/{id}', { params: { path: { id: indexer.id } } }))
    await load()
  }

  async function grab(destination: Schemas['Destination'] | null) {
    const r = grabbing
    setGrabbing(null)
    if (!r?.download) return
    setSending(r.guid)
    try {
      await unwrap(
        api().POST('/api/v1/downloads', {
          body: {
            link: r.download,
            protocol: r.protocol,
            release_title: r.title,
            indexer_id: r.indexer_id,
            size: r.size ?? undefined,
            guid: r.guid,
            ...(destination ? { library_id: destination.library_id, title: destination.title, season: destination.season, episodes: destination.episodes } : {}),
          },
        }),
      )
      setGrabbed((done) => new Set(done).add(r.guid))
      toastGrabbed(r.title, () => void navigate(serverPath(serverKey, '/downloads')))
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSending(null)
    }
  }

  async function search() {
    setSearching(true)
    try {
      setResults(await unwrap(api().GET('/api/v1/releases/search', { params: { query: { q: query, profile: profile ?? undefined } } })))
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSearching(false)
    }
  }

  return (
    <ServerSettingsLayout
      title="Indexers"
      description="Where Lithium looks for releases: sites, added from their definitions, and Torznab or Newznab feeds, for example from Prowlarr or Jackett. Lithium comes with none."
      cards
    >
      <CardGrid>
      <SettingsSection
        icon={Radar}
        title="Your indexers"
        status={!loaded ? 'Loading…' : indexers.length ? `${indexers.filter((i) => i.enabled).length} of ${indexers.length} in use${indexers.some((i) => i.last_error) ? ' · some fail' : ''}` : 'None yet'}
        warning={indexers.some((i) => !!i.last_error)}
        defaultOpen
      >
      {!loaded ? (
        <div className="flex flex-col gap-3">
          {[1, 2].map((n) => (
            <Skeleton key={n} className="h-16 rounded-lg" />
          ))}
        </div>
      ) : indexers.length ? (
        <ul className="flex flex-col gap-2">
          {indexers.map((indexer) => {
            const Icon = indexer.last_error ? CircleAlert : CircleCheck
            return (
              <li key={indexer.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg bg-background px-5 py-4">
                <Icon className={cn('size-5 shrink-0', indexer.last_error ? 'text-danger' : 'text-success')} aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    {indexer.name} <span className="text-sm font-normal text-muted-foreground">· {indexer.kind === 'cardigann' ? 'Site' : indexer.kind === 'torznab' ? 'Torrent feed' : 'Usenet feed'}</span>
                  </p>
                  <p className={cn('truncate text-sm', indexer.last_error ? 'text-danger' : 'text-muted-foreground')}>
                    {indexer.last_error ?? (searchTypes(indexer) ? `Searches ${searchTypes(indexer)}` : 'Not checked yet')}
                  </p>
                  {indexer.media.length > 0 && <p className="text-sm text-muted-foreground">Used for {mediaLabel(indexer.media)}</p>}
                  {indexer.resumes_at && (
                    <p className="text-sm text-muted-foreground">
                      Resting: searches by the server resume at {new Date(indexer.resumes_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}. Your own searches still go through.
                    </p>
                  )}
                </div>
                <Switch checked={indexer.enabled} aria-label={`Use ${indexer.name}`} onCheckedChange={(v) => void toggle(indexer, v)} />
                <Button variant="secondary" size="sm" onClick={() => void test(indexer)}>
                  Test
                </Button>
                <Button variant="ghost" size="sm" aria-label={`Edit ${indexer.name}`} onClick={() => startEditing(indexer)}>
                  Edit
                </Button>
                <Button variant="ghost" size="sm" className="text-danger hover:text-danger" onClick={() => void remove(indexer)}>
                  Remove
                </Button>
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="text-muted-foreground">No indexers yet.</p>
      )}

      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto p-8 sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="text-xl">{editing ? `Edit ${editing.name}` : 'Add a feed'}</DialogTitle>
            <DialogDescription>{editing ? 'Saving tests it again.' : 'A Torznab or Newznab feed, for example from Prowlarr or Jackett.'}</DialogDescription>
          </DialogHeader>
            <form
              className="flex flex-col gap-5"
              onSubmit={(e) => {
                e.preventDefault()
                void save()
              }}
            >
              <div className="flex flex-col gap-2">
                <Label htmlFor="indexer-name">Name</Label>
                <Input id="indexer-name" value={form.name} onChange={(e) => set({ name: e.target.value })} required maxLength={100} className="h-11" />
              </div>
              {editing?.kind === 'cardigann' && (
                <SiteFields fields={editing.setting_fields} links={editing.links} values={siteValues} secretsSet={editing.secrets_set} onChange={setSiteValues} />
              )}
              {editing?.kind !== 'cardigann' && (
              <>
              <fieldset className="flex gap-2">
                <legend className="mb-2 text-sm font-medium">Type</legend>
                {(
                  [
                    { v: 'torznab', l: 'Torznab (torrents)' },
                    { v: 'newznab', l: 'Newznab (Usenet)' },
                  ] as const
                ).map((k) => (
                  <label key={k.v} className={pill}>
                    <input type="radio" value={k.v} checked={form.kind === k.v} onChange={() => set({ kind: k.v })} className="sr-only" />
                    {k.l}
                  </label>
                ))}
              </fieldset>
              <div className="flex flex-col gap-2">
                <Label htmlFor="indexer-url">Feed URL</Label>
                <Input
                  id="indexer-url"
                  value={form.url}
                  onChange={(e) => set({ url: e.target.value })}
                  onBlur={(e) => set({ url: withScheme(e.target.value) })}
                  type="url"
                  required
                  placeholder="http://localhost:9696/1/api"
                  spellCheck={false}
                  className="h-11"
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="indexer-key">API key</Label>
                <SecretField id="indexer-key" value={form.api_key} onChange={(api_key) => set({ api_key })} saved={!!editing?.api_key_set} what="indexer API key" />
              </div>
              </>
              )}
              {form.kind !== 'newznab' && (
                <label className="flex cursor-pointer items-start gap-3 px-1">
                  <Switch checked={form.allow_streaming} onCheckedChange={(on) => set({ allow_streaming: on })} className="mt-0.5" />
                  <span>
                    <span className="text-sm font-medium">Allow streaming</span>
                    <span className="block text-sm text-muted-foreground">
                      Streaming libraries and “Play” on unfinished downloads fetch pieces out of order. Private trackers often forbid that and may ban your account: turn it on only if this tracker allows it.
                    </span>
                  </span>
                </label>
              )}
              {form.kind !== 'newznab' && (
                <div className="flex flex-col gap-2">
                  <Label htmlFor="indexer-language">Language of untagged releases</Label>
                  <Choice
                    id="indexer-language"
                    value={form.default_language}
                    onChange={(default_language) => set({ default_language })}
                    options={[{ value: '', label: 'The original (English)' }, ...PREFERRED_LANGUAGES.map((code) => ({ value: code, label: languageName(code) ?? code }))]}
                  />
                  <p className="text-sm text-muted-foreground">Releases whose name gives no language. On a French tracker, choose French.</p>
                </div>
              )}
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-2 text-sm font-medium">
                  Use for <span className="font-normal text-muted-foreground">(none checked: everything)</span>
                </legend>
                <div className="flex flex-wrap gap-x-5 gap-y-1">
                  {MEDIA_TYPES.map((type) => (
                    <label key={type.id} className="flex cursor-pointer items-center gap-2 py-1 text-sm">
                      <input
                        type="checkbox"
                        checked={form.media.includes(type.id)}
                        onChange={(e) => set({ media: e.target.checked ? [...form.media, type.id] : form.media.filter((m) => m !== type.id) })}
                        className="size-4 accent-[var(--primary)]"
                      />
                      {type.label}
                    </label>
                  ))}
                </div>
                <p className="text-sm text-muted-foreground">Searches for other types skip it.</p>
              </fieldset>
              {form.kind !== 'newznab' && (
                <LanguageChecks
                  legend={<>Only keep releases in <span className="font-normal text-muted-foreground">(none checked keeps all; MULTi releases always count)</span></>}
                  value={form.languages}
                  onChange={(languages) => set({ languages })}
                />
              )}
              {editing?.kind !== 'cardigann' && (
              <fieldset className="flex flex-col gap-5 rounded-lg border p-5">
                <legend className="px-1 text-sm font-medium">Private tracker</legend>
                <>
                <p className="text-sm text-muted-foreground">
                  Only for feeds that need more than an API key. Sites with a sign-in page are best added as sites. Those with picture captchas go through Prowlarr or Jackett: add their feed here.
                </p>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="indexer-user">Username</Label>
                    <Input id="indexer-user" value={form.username} onChange={(e) => set({ username: e.target.value })} autoComplete="off" spellCheck={false} className="h-11" />
                  </div>
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="indexer-password">Password</Label>
                    <div className="flex gap-2">
                      <SecretField
                        id="indexer-password"
                        value={form.password}
                        onChange={(password) => set({ password })}
                        saved={!!editing?.password_set}
                        what="indexer password"
                        className="min-w-0 flex-1"
                      />
                      {editing?.password_set && (
                        <Button type="button" variant="ghost" className="h-11" onClick={() => void forget('password')}>
                          Remove
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
                <p className="-mt-2 text-sm text-muted-foreground">Sent as HTTP sign-in (Basic auth), for example to a Jackett behind a password.</p>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="indexer-cookie">Cookie</Label>
                  <div className="flex gap-2">
                    <SecretField
                      id="indexer-cookie"
                      value={form.cookie}
                      onChange={(cookie) => set({ cookie })}
                      saved={!!editing?.cookie_set}
                      what="cookie"
                      placeholder="uid=…; pass=…"
                      className="min-w-0 flex-1"
                    />
                    {editing?.cookie_set && (
                      <Button type="button" variant="ghost" className="h-11" onClick={() => void forget('cookie')}>
                        Remove
                      </Button>
                    )}
                  </div>
                  <p className="text-sm text-muted-foreground">Sent only to this site, never to other sites its results link to.</p>
                </div>
                </>
              </fieldset>
              )}
              <fieldset className="flex flex-col gap-5 rounded-lg border p-5">
                <legend className="px-1 text-sm font-medium">Sharing</legend>
                <div className="flex flex-col gap-3">
                  <p id="indexer-sharing" className="text-sm font-medium">Keep sharing its downloads after they finish</p>
                  <div className="flex flex-wrap gap-2" role="radiogroup" aria-labelledby="indexer-sharing">
                    {SHARING.map((s) => (
                      <label key={s.id} className={pill}>
                        <input type="radio" name="indexer-sharing" value={s.id} checked={form.sharing === s.id} onChange={() => set({ sharing: s.id })} className="sr-only" />
                        {s.label}
                      </label>
                    ))}
                  </div>
                  {form.sharing === 'custom' && (
                    <>
                      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
                        <label className="flex items-center gap-2">
                          Until shared{' '}
                          <Input
                            value={form.seed_ratio}
                            onChange={(e) => set({ seed_ratio: e.target.value })}
                            type="number"
                            min="0"
                            max="100"
                            step="0.1"
                            placeholder="—"
                            className="h-10 w-24"
                            aria-label="Share ratio"
                          />{' '}
                          times its size
                        </label>
                        <label className="flex items-center gap-2">
                          {form.seed_both ? 'and' : 'or'} for{' '}
                          <Input
                            value={form.seed_hours}
                            onChange={(e) => set({ seed_hours: e.target.value })}
                            type="number"
                            min="0"
                            max="8760"
                            placeholder="—"
                            className="h-10 w-24"
                            aria-label="Seeding hours"
                          />{' '}
                          hours
                        </label>
                      </div>
                      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="When sharing stops">
                        {[
                          { both: true, label: 'Both are needed' },
                          { both: false, label: 'Either is enough' },
                        ].map((o) => (
                          <label key={o.label} className={pill}>
                            <input type="radio" name="indexer-seed-both" checked={form.seed_both === o.both} onChange={() => set({ seed_both: o.both })} className="sr-only" />
                            {o.label}
                          </label>
                        ))}
                      </div>
                      <p className="text-sm text-muted-foreground">0 means no limit; empty uses the Downloads settings. Private trackers usually ask for both.</p>
                    </>
                  )}
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="indexer-remove">Finished downloads</Label>
                    <Choice
                      id="indexer-remove"
                      aria-label="Finished downloads"
                      value={form.remove_when_done}
                      onChange={(remove_when_done) => set({ remove_when_done })}
                      options={[
                        { value: '', label: 'Same as Downloads settings' },
                        { value: 'yes', label: 'Leave the list' },
                        { value: 'no', label: 'Stay in the list' },
                      ]}
                    />
                    <p className="text-sm text-muted-foreground">Once in a library and done sharing. Their files are in the library.</p>
                  </div>
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="indexer-upload">Upload limit</Label>
                    <div className="flex items-center gap-2">
                      <Input
                        id="indexer-upload"
                        value={form.upload_limit}
                        onChange={(e) => set({ upload_limit: e.target.value })}
                        type="number"
                        min="0"
                        max="1000000"
                        placeholder="None"
                        className="h-11 w-32"
                      />
                      <span className="text-sm text-muted-foreground">KB/s</span>
                    </div>
                    <p className="text-sm text-muted-foreground">For its downloads, on top of the Downloads settings’ limits. A change restarts its downloads: their files are checked first.</p>
                  </div>
                </div>
              </fieldset>
              <div className="flex flex-col gap-2 px-1">
                <label className="flex items-center gap-2 text-sm">
                  Lithium searches it on its own at most{' '}
                  <Input
                    value={form.searches_per_hour}
                    onChange={(e) => set({ searches_per_hour: e.target.value })}
                    type="number"
                    min="1"
                    max="1000"
                    className="h-10 w-24"
                    aria-label="Searches per hour"
                  />{' '}
                  times an hour
                </label>
                <p className="text-sm text-muted-foreground">Checks for streaming libraries stay within this. Your own searches always go through.</p>
              </div>
              {error && (
                <p className="text-sm text-danger" role="alert">
                  {error}
                </p>
              )}
              <div className="flex gap-2">
                <Button type="submit">{editing ? 'Save and test' : 'Add and test'}</Button>
                <Button type="button" variant="ghost" onClick={() => setAdding(false)}>
                  Cancel
                </Button>
              </div>
            </form>
        </DialogContent>
      </Dialog>

      {addingSite && definitions.list ? (
        <AddSite
          list={definitions.list}
          onSourcesChanged={definitions.reload}
          onCancel={() => setAddingSite(false)}
          onAdded={(saved) => {
            setAddingSite(false)
            if (saved.last_error) toast.warning(`Added, but it doesn’t answer yet: ${saved.last_error}`)
            else toast.success(`${saved.name} works.`)
            void load()
          }}
        />
      ) : (
        <div className="mt-6 flex flex-wrap gap-3">
          <Button variant="secondary" onClick={startAddingSite} disabled={!definitions.list}>
            <Plus /> Add a site
          </Button>
          <Button variant="ghost" onClick={startAdding}>
            <Plus /> Add a feed
          </Button>
        </div>
      )}

      </SettingsSection>

      <SettingsSection icon={ShieldCheck} title="Challenge solver" status={solverUrl || 'Off'}>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          void saveSolver()
        }}
      >
        <Label htmlFor="solver-url">Solver address</Label>
        <div className="flex gap-3">
          <Input id="solver-url" value={solverUrl} onChange={(e) => setSolverUrl(e.target.value)} onBlur={(e) => setSolverUrl(withScheme(e.target.value))} type="url" placeholder="http://localhost:8191" spellCheck={false} className="h-11" />
          <Button type="submit" variant="secondary" className="h-11">
            Save
          </Button>
        </div>
        <p className="text-sm text-muted-foreground">
          A FlareSolverr-compatible service you run. When a site shows a “checking your browser” page, Lithium asks it to get through, then reuses the result for 30 minutes. It sees the addresses Lithium visits, API keys
          included. Leave empty to turn it off.
        </p>
      </form>
      </SettingsSection>

      {definitions.list && (
        <SettingsSection
          icon={BookOpen}
          title="Site definitions"
          status={definitionsStatus(definitions.list)}
          warning={!definitions.list.refreshing && definitions.list.sources.some((s) => !!s.error)}
        >
          <DefinitionSources list={definitions.list} onChanged={definitions.reload} />
        </SettingsSection>
      )}

      {indexers.length > 0 && (
        <SettingsSection icon={Search} title="Search" status="See what your indexers find">
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            void search()
          }}
        >
          <Label htmlFor="release-search">Try a search</Label>
          <div className="flex gap-3">
            <Input id="release-search" value={query} onChange={(e) => setQuery(e.target.value)} required placeholder="The Matrix 1999" className="h-11" />
            <Choice
              value={String(profile ?? '')}
              onChange={(v) => setProfile(v === '' ? null : Number(v))}
              aria-label="Judge with a quality profile"
              options={[{ value: '', label: 'No profile' }, ...profiles.map((p) => ({ value: String(p.id), label: p.name }))]}
            />
            <Button type="submit" variant="secondary" className="h-11" disabled={searching}>
              Search
            </Button>
          </div>
          {results && !results.length ? (
            <p className="text-muted-foreground">Nothing found.</p>
          ) : results ? (
            <ul className="flex flex-col gap-1 text-sm">
              {results.slice(0, 50).map((r) => (
                <li key={r.guid} className="flex flex-wrap gap-x-3 rounded-md px-3 py-2 odd:bg-background">
                  <span className="min-w-0 flex-1 break-all">{r.title}</span>
                  <span className="text-muted-foreground tabular-nums">{r.size ? formatBytes(r.size) : ''}</span>
                  {r.seeders != null && <span className="text-muted-foreground tabular-nums">{r.seeders} seeders</span>}
                  <span className="text-muted-foreground">{r.indexer}</span>
                  {r.download && r.protocol === 'torrent' && (
                    <GrabButton state={grabbed.has(r.guid) ? 'added' : r.in_downloads ? 'in-downloads' : sending === r.guid ? 'busy' : 'idle'} onClick={() => setGrabbing(r)} />
                  )}
                  {r.decision && (
                    <span className={cn('w-full text-xs', r.decision.accepted ? 'text-success' : 'text-muted-foreground')}>
                      {r.decision.accepted ? `Accepted · ${r.decision.quality}` : r.decision.rejections.join(' · ')}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          ) : null}
        </form>
        </SettingsSection>
      )}
      </CardGrid>
      <DownloadDestinationDialog
        open={!!grabbing}
        onOpenChange={(v) => !v && setGrabbing(null)}
        name={grabbing?.title ?? ''}
        skipLabel="Download without adding"
        confirmLabel="Download"
        onChoose={(d) => void grab(d)}
      />
    </ServerSettingsLayout>
  )
}
