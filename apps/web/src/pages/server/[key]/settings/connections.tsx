import SettingsCard from '@/components/SettingsCard'
import SaveButton from '@/components/SaveButton'
import type { Schemas } from '@lithium/api-client'
import { unwrap, withScheme } from '@lithium/core'
import { type FormEvent, type ReactNode, useEffect, useState } from 'react'
import { toast } from 'sonner'
import ArrImport from '@/components/ArrImport'
import Choice from '@/components/Choice'
import OverrideDialog from '@/components/connections/OverrideDialog'
import SecretField from '@/components/SecretField'
import ServerSettingsLayout from '@/components/ServerSettingsLayout'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { type Saving, useSaving } from '@/hooks/useSaving'
import { api } from '@/lib/connection'
import { useTitle } from '@/lib/head'
import { cn } from '@/lib/utils'
import jellyfin from '@/assets/apps/jellyfin.svg'
import lidarr from '@/assets/apps/lidarr.svg'
import navidrome from '@/assets/apps/navidrome.svg'
import plex from '@/assets/apps/plex.svg'
import radarr from '@/assets/apps/radarr.svg'
import sonarr from '@/assets/apps/sonarr.svg'

type Connection = Schemas['AppConnection']
type Kind = Connection['kind']
type MusicKind = 'jellyfin' | 'navidrome'

const ARR: {
  kind: Exclude<Kind, 'plex' | MusicKind>
  name: string
  library: string
  what: string
}[] = [
  {
    kind: 'sonarr',
    name: 'Sonarr',
    library: 'shows',
    what: 'Its monitored shows',
  },
  {
    kind: 'radarr',
    name: 'Radarr',
    library: 'movies',
    what: 'Its monitored movies',
  },
  {
    kind: 'lidarr',
    name: 'Lidarr',
    library: 'music',
    what: 'Its monitored artists',
  },
]

const ICONS: Record<Kind, string> = { plex, sonarr, radarr, lidarr, jellyfin, navidrome }
const APPS: Record<Kind, string> = { plex: 'Plex', sonarr: 'Sonarr', radarr: 'Radarr', lidarr: 'Lidarr', jellyfin: 'Jellyfin', navidrome: 'Navidrome' }

/** The music servers imported once: each person's favorites, ratings, plays and playlists. */
const MUSIC: Record<MusicKind, { name: string; port: number }> = {
  jellyfin: { name: 'Jellyfin', port: 8096 },
  navidrome: { name: 'Navidrome', port: 4533 },
}
const isMusic = (kind: Kind): kind is MusicKind => kind in MUSIC

const PLEX_SYNC = [
  { key: 'watched', label: 'Watched and where each person stopped' },
  { key: 'history', label: 'Play history, with its dates' },
  { key: 'playlists', label: 'Playlists and collections' },
  { key: 'ratings', label: 'Ratings' },
] as const

/** How each count reads, for one and for several. */
const COUNT_WORDS: Record<string, [string, string]> = {
  added: ['added', 'added'],
  already: ['already wanted', 'already wanted'],
  unmatched: ['not in Lithium', 'not in Lithium'],
  'watched or resumed': ['watched or resumed', 'watched or resumed'],
  plays: ['play', 'plays'],
  playlists: ['playlist', 'playlists'],
  'playlist items': ['playlist item', 'playlist items'],
  'playlist items missing': ['playlist track not in Lithium', 'playlist tracks not in Lithium'],
  'playlist repeats': ['playlist repeat kept once', 'playlist repeats kept once'],
  ratings: ['rating', 'ratings'],
  favorites: ['favorite', 'favorites'],
  played: ['track played', 'tracks played'],
  erased: ['erased first', 'erased first'],
}

/** What each run finds again, so not news. */
const MISSES = ['unmatched', 'playlist items missing', 'playlist repeats']

/** "35 added · 5 already wanted · 2 not in Lithium"; "Nothing new · 1 not in Lithium" */
function summary(connection: Connection): string {
  const counts = connection.last_result?.counts ?? {}
  const parts = Object.entries(counts).map(([key, n]) => `${n} ${COUNT_WORDS[key]?.[n === 1 ? 0 : 1] ?? key}`)
  if (Object.keys(counts).every((key) => MISSES.includes(key))) parts.unshift('Nothing new')
  return parts.join(' · ')
}

/** The server's message as a sentence (it sends lowercase fragments). */
const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1) + (/[.!?]$/.test(text) ? '' : '.')

const when = (at: string) =>
  new Date(at).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  })

/** How a connection is doing, in a line (the card's header). */
function statusText(connection: Connection | undefined): string {
  if (!connection) return 'Not connected'
  if (connection.overriding) return 'Overriding now…'
  if (isMusic(connection.kind)) {
    if (connection.syncing) return 'Importing now…'
    if (connection.last_error) return `Last import failed: ${connection.last_error}.`
    if (connection.last_sync_at) return `Imported ${when(connection.last_sync_at)}: ${summary(connection)}`
    return 'Connected: choose the people, then import.'
  }
  if (connection.kind !== 'plex') return 'Connected: import its titles any time.'
  if (connection.syncing) return 'Syncing now…'
  if (connection.last_error) return `Last sync failed: ${connection.last_error}.`
  if (connection.last_sync_at) return `Synced ${when(connection.last_sync_at)}: ${summary(connection)}`
  return 'Not synced yet. It syncs every hour.'
}

/** One app's card: its icon, name and status; opens to its settings. */
function AppCard({ kind, name, connection, open, children }: { kind: Kind; name: string; connection: Connection | undefined; open?: boolean; children: ReactNode }) {
  return (
    <SettingsCard icon={<img src={ICONS[kind]} alt="" className="size-10 shrink-0 rounded-lg" />} title={name} status={statusText(connection)} warning={!!connection?.last_error} defaultOpen={open}>
      {children}
    </SettingsCard>
  )
}

/** A connection's last titles not found, and its buttons: Test, Sync now (Plex), Import (music) or Import… (the *arr apps), Override…, Remove. */
function Actions({ connection, onChange, onImport, run = 'Sync now' }: { connection: Connection; onChange: () => void; onImport?: () => void; run?: string }) {
  const [tested, setTested] = useState<Schemas['ConnectionTest'] | null>(null)
  const [overriding, setOverriding] = useState(false)
  const client = api()
  const path = { params: { path: { id: connection.id } } }
  async function remove() {
    await unwrap(client.DELETE('/api/v1/integrations/{id}', path))
    toast(`${connection.name} removed. What it brought stays in Lithium.`)
    onChange()
  }
  return (
    <div className="flex flex-col gap-3">
      {!onImport && !!connection.last_result?.unmatched.length && (
        <details className="text-sm">
          <summary className="cursor-pointer text-muted-foreground">Not in Lithium ({connection.last_result.unmatched.length})</summary>
          <ul className="mt-2 max-h-48 overflow-y-auto pl-4 text-muted-foreground">
            {connection.last_result.unmatched.map((title) => (
              <li key={title}>{title}</li>
            ))}
          </ul>
        </details>
      )}
      {tested && <p className={tested.error ? 'text-sm text-warning' : 'text-sm text-success'}>{tested.error ? sentence(tested.error) : `Connected: ${tested.app}`}</p>}
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => void unwrap(client.POST('/api/v1/integrations/{id}/test', path)).then(setTested)}>
          Test
        </Button>
        {onImport ? (
          <Button onClick={onImport}>Import…</Button>
        ) : (
          <Button variant="secondary" disabled={connection.syncing} onClick={() => void unwrap(client.POST('/api/v1/integrations/{id}/sync', path)).then(onChange, (e: Error) => toast.error(e.message))}>
            {run}
          </Button>
        )}
        <Button variant="ghost" className="text-danger hover:bg-danger/10 hover:text-danger" disabled={connection.syncing} onClick={() => setOverriding(true)}>
          Override from {APPS[connection.kind]}
          {connection.name !== APPS[connection.kind] && ` (${connection.name})`}…
        </Button>
        <Button variant="ghost" onClick={() => void remove()}>
          Remove
        </Button>
      </div>
      {overriding && <OverrideDialog connection={connection} onClose={() => setOverriding(false)} onDone={onChange} />}
    </div>
  )
}

/** The Plex playlists and collections to copy; none are chosen on a new connection. */
function PlexPlaylists({ connection, chosen, onChoose }: { connection: Connection; chosen: string[] | undefined; onChoose: (keys: string[]) => void }) {
  const [choices, setChoices] = useState<Schemas['PlexPlaylist'][] | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    void unwrap(
      api().GET('/api/v1/integrations/{id}/playlists', {
        params: { path: { id: connection.id } },
      }),
    ).then(setChoices, (e: Error) => setError(e.message))
  }, [connection.id])
  if (error) return <p className="text-sm text-warning">{sentence(error)}</p>
  if (!choices) return <p className="text-sm text-muted-foreground">Reading Plex’s playlists…</p>
  if (!choices.length) return <p className="text-sm text-muted-foreground">No playlist or collection in Plex for the people above.</p>
  // No choice saved (a connection from before the choice existed): all of them.
  const on = new Set(chosen ?? choices.map((c) => c.key))
  const toggle = (key: string, checked: boolean) => onChoose(choices.map((c) => c.key).filter((k) => (k === key ? checked : on.has(k))))
  return (
    <fieldset className="flex flex-col gap-2 pl-1">
      <legend className="sr-only">Playlists to copy</legend>
      {on.size === 0 && <p className="text-sm text-muted-foreground">None chosen yet: no playlist comes over.</p>}
      <ul className="flex max-h-72 flex-col gap-1 overflow-y-auto">
        {choices.map((choice) => (
          <li key={choice.key}>
            <label className="flex items-center gap-3 rounded-md px-2 py-1.5 text-sm hover:bg-foreground/5">
              <input type="checkbox" className="size-4 accent-primary" checked={on.has(choice.key)} onChange={(e) => toggle(choice.key, e.target.checked)} />
              <span className="min-w-0 flex-1 truncate">{choice.title}</span>
              <span className="shrink-0 text-muted-foreground">
                {choice.collection ? `Collection · ${choice.from}` : choice.from} · {choice.count}
              </span>
            </label>
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        <Button variant="ghost" size="sm" onClick={() => onChoose(choices.map((c) => c.key))}>
          All
        </Button>
        <Button variant="ghost" size="sm" onClick={() => onChoose([])}>
          None
        </Button>
      </div>
    </fieldset>
  )
}

/** A connection's people (read from the other app) and the Lithium account each maps to. */
function usePeople(connection: Connection) {
  const [people, setPeople] = useState<Schemas['ConnectionPerson'][]>([])
  const [error, setError] = useState('')
  const client = api()
  const path = { params: { path: { id: connection.id } } }
  const reload = () => void unwrap(client.GET('/api/v1/integrations/{id}/people', path)).then(setPeople, (e: Error) => setError(e.message))
  useEffect(reload, [connection.id])

  async function mapPerson(external_id: string, user: string) {
    const user_id = user ? Number(user) : null
    await unwrap(client.PUT('/api/v1/integrations/{id}/people', { ...path, body: { external_id, user_id } }))
    setPeople((list) => list.map((p) => (p.external_id === external_id ? { ...p, user_id } : p)))
  }
  return { people, error, mapPerson, reload }
}

/** Each person of the other app, with a choice of Lithium account (or none). */
function People({ people, users, none, onMap }: { people: Schemas['ConnectionPerson'][]; users: Schemas['User'][]; none: string; onMap: (external_id: string, user: string) => void }) {
  if (!people.length) return null
  return (
    <div className="flex flex-col gap-2">
      <h4 className="text-sm font-medium">People</h4>
      {people.map((person) => (
        <label key={person.external_id} className="flex items-center justify-between gap-4 text-sm">
          <span>{person.external_name}</span>
          <Choice
            className="w-56"
            value={person.user_id == null ? '' : String(person.user_id)}
            onChange={(user) => onMap(person.external_id, user)}
            options={[
              { value: '', label: none },
              ...users
                .filter((u) => u.kind === 'local')
                .map((u) => ({
                  value: String(u.id),
                  label: u.display_name,
                })),
            ]}
            aria-label={`Lithium account for ${person.external_name}`}
          />
        </label>
      ))}
    </div>
  )
}

/** Plex once connected: map its people to Lithium's, and choose what comes over. */
function PlexSettings({ connection, users, onChange }: { connection: Connection; users: Schemas['User'][]; onChange: () => void }) {
  const { people, error: peopleError, mapPerson } = usePeople(connection)
  const client = api()
  const options = (connection.options ?? {}) as Record<string, unknown>

  async function setOption(key: string, value: unknown) {
    await unwrap(
      client.PATCH('/api/v1/integrations/{id}', {
        params: { path: { id: connection.id } },
        body: { options: { ...options, [key]: value } as never },
      }),
    )
    onChange()
  }

  return (
    <>
      <p className="text-sm">
        Connected to <span className="font-medium">{connection.name}</span> at {connection.url}.
      </p>
      <People people={people} users={users} none="Don’t sync" onMap={(id, user) => void mapPerson(id, user)} />
      <div className="flex flex-col gap-2">
        <h4 className="text-sm font-medium">What comes over</h4>
        {PLEX_SYNC.map(({ key, label }) => (
          <div key={key} className="flex flex-col gap-2">
            <label className="flex items-center justify-between gap-4 text-sm">
              <span>{label}</span>
              <Switch checked={options[key] !== false} onCheckedChange={(on) => void setOption(key, on)} aria-label={label} />
            </label>
            {/* Once the people are known: they decide which playlists there are, and Plex can be slow to ask twice. */}
            {key === 'playlists' && options.playlists !== false && (people.length > 0 || peopleError) && (
              <PlexPlaylists
                // Read again when who's synced changes: each person's playlists are their own.
                key={people.map((p) => p.user_id ?? '').join()}
                connection={connection}
                chosen={options.playlist_keys as string[] | undefined}
                onChoose={(keys) => void setOption('playlist_keys', keys)}
              />
            )}
          </div>
        ))}
      </div>
      <Actions connection={connection} onChange={onChange} />
    </>
  )
}

/** Plex: sign in, then its settings. */
/** `open`: shown open (the setup wizard), not folded like the other cards. */
export function PlexCard({ connection, users, onChange, open }: { connection: Connection | undefined; users: Schemas['User'][]; onChange: () => void; open?: boolean }) {
  const [pin, setPin] = useState<Schemas['PlexSignIn'] | null>(null)
  const client = api()

  // Waits for the sign-in to be approved at Plex.
  useEffect(() => {
    if (!pin) return
    const every = setInterval(() => {
      void unwrap(
        client.GET('/api/v1/integrations/plex/pin/{id}', {
          params: { path: { id: pin.id }, query: { client_id: pin.client_id } },
        }),
      ).then(
        (made) => {
          if (!made) return
          setPin(null)
          onChange()
        },
        (e: Error) => {
          setPin(null)
          toast.error(e.message)
        },
      )
    }, 2000)
    return () => clearInterval(every)
  }, [pin?.id])

  async function signIn() {
    try {
      setPin(await unwrap(client.POST('/api/v1/integrations/plex/pin')))
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <AppCard kind="plex" name="Plex" connection={connection} open={open}>
      <p className="text-sm text-muted-foreground">Each person’s watched titles, where they stopped, their history, playlists and ratings. Collections become shared playlists.</p>
      {connection ? (
        <PlexSettings connection={connection} users={users} onChange={onChange} />
      ) : pin ? (
        <div className="flex flex-col gap-2 text-sm">
          <p>
            Approve Lithium at Plex:{' '}
            <a href={pin.url} target="_blank" rel="noopener" className="text-primary underline underline-offset-4">
              open Plex
            </a>{' '}
            or enter <span className="font-mono font-semibold">{pin.code}</span> at plex.tv/link.
          </p>
          <p className="text-muted-foreground">Waiting for Plex…</p>
        </div>
      ) : (
        <Button className="self-start" onClick={() => void signIn()}>
          Sign in with Plex
        </Button>
      )}
    </AppCard>
  )
}

/** Sonarr, Radarr or Lidarr: its address and key, and importing its monitored titles once. */
function ArrCard({ app, connection, libraries, onChange }: { app: (typeof ARR)[number]; connection: Connection | undefined; libraries: Schemas['Library'][]; onChange: () => void }) {
  const [url, setUrl] = useState(connection?.url ?? '')
  const [key, setKey] = useState('')
  const [importing, setImporting] = useState(false)
  const [error, setError] = useState('')
  const saving = useSaving()
  const client = api()
  const choices = libraries.filter((l) => l.kind === app.library && l.source !== 'indexers')

  async function save(e: FormEvent) {
    e.preventDefault()
    setError('')
    const body = { url: url.trim(), ...(key.trim() ? { secret: key.trim() } : {}) }
    try {
      await saving.track(
        connection
          ? unwrap(client.PATCH('/api/v1/integrations/{id}', { params: { path: { id: connection.id } }, body }))
          : unwrap(client.POST('/api/v1/integrations', { body: { kind: app.kind, ...body } })),
      )
      setKey('')
      onChange()
    } catch (err) {
      setError((err as Error).message)
    }
  }

  return (
    <AppCard kind={app.kind} name={app.name} connection={connection}>
      <p className="text-sm text-muted-foreground">{app.what}, imported once: those in a library become monitored, the others join Wanted in the library you choose, with the quality profile of the same name.</p>
      <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => void save(e)}>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${app.kind}-url`}>Address</Label>
          <Input id={`${app.kind}-url`} value={url} onChange={(e) => setUrl(e.target.value)} onBlur={(e) => setUrl(withScheme(e.target.value))} placeholder="http://192.168.1.10:7878" required />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${app.kind}-key`}>API key</Label>
          <SecretField
            id={`${app.kind}-key`}
            value={key}
            onChange={setKey}
            saved={!!connection?.secret_set}
            what={`${app.name} API key`}
            placeholder={`From ${app.name}: Settings → General`}
            required={!connection?.secret_set}
          />
        </div>
        {error && <p className="text-sm text-warning sm:col-span-2">{error}</p>}
        <SaveButton state={saving.state} className="self-start">{connection ? 'Save' : `Connect ${app.name}`}</SaveButton>
      </form>
      {connection && <Actions connection={connection} onChange={onChange} onImport={() => setImporting(true)} />}
      {connection && importing && <ArrImport connection={connection} appName={app.name} libraries={choices} onClose={() => setImporting(false)} />}
    </AppCard>
  )
}

/** One Lithium person's Navidrome account: their username and password there (checked by Navidrome). */
function NavidromeAccount({ connection, user, account, onChange }: { connection: Connection; user: Schemas['User']; account: Schemas['ConnectionPerson'] | undefined; onChange: () => void }) {
  const [username, setUsername] = useState(account?.external_id ?? '')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const saving = useSaving()
  const client = api()
  const path = { params: { path: { id: connection.id } } }

  async function put(body: Schemas['PersonMapping'], saving?: Saving) {
    setError('')
    try {
      const request = unwrap(client.PUT('/api/v1/integrations/{id}/people', { ...path, body }))
      await (saving?.track(request) ?? request)
      setPassword('')
      onChange()
    } catch (e) {
      setError((e as Error).message)
    }
  }
  function save(e: FormEvent) {
    e.preventDefault()
    void put({ external_id: username.trim(), user_id: user.id, ...(password ? { password } : {}) }, saving)
  }
  const field = `navidrome-${connection.id}-${user.id}`
  return (
    <form className="grid gap-2 rounded-md border border-border p-3 sm:grid-cols-2" onSubmit={save} aria-label={`Navidrome account of ${user.display_name}`}>
      <p className="text-sm font-medium sm:col-span-2">{user.display_name}</p>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${field}-user`}>Navidrome username</Label>
        <Input id={`${field}-user`} value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="off" spellCheck={false} maxLength={200} required />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${field}-password`}>Password</Label>
        <SecretField id={`${field}-password`} value={password} onChange={setPassword} saved={!!account?.secret_set} what={`Navidrome password of ${user.display_name}`} required={!account?.secret_set} />
      </div>
      {error && <p className="text-sm text-warning sm:col-span-2">{sentence(error)}</p>}
      <div className="flex gap-2 sm:col-span-2">
        <SaveButton state={saving.state} variant="secondary" size="sm" />
        {account && (
          <Button type="button" variant="ghost" size="sm" onClick={() => void put({ external_id: account.external_id, user_id: null })}>
            Remove
          </Button>
        )}
      </div>
    </form>
  )
}

/** Jellyfin or Navidrome: its address (and Jellyfin's API key), who's imported, and Import. */
function MusicCard({ kind, connection, users, onChange }: { kind: MusicKind; connection: Connection | undefined; users: Schemas['User'][]; onChange: () => void }) {
  const app = MUSIC[kind]
  const [url, setUrl] = useState(connection?.url ?? '')
  const [key, setKey] = useState('')
  const [error, setError] = useState('')
  const saving = useSaving()
  const client = api()

  async function save(e: FormEvent) {
    e.preventDefault()
    setError('')
    const body = { url: url.trim(), ...(key.trim() ? { secret: key.trim() } : {}) }
    try {
      await saving.track(
        connection
          ? unwrap(client.PATCH('/api/v1/integrations/{id}', { params: { path: { id: connection.id } }, body }))
          : unwrap(client.POST('/api/v1/integrations', { body: { kind, ...body } })),
      )
      setKey('')
      onChange()
    } catch (err) {
      setError(sentence((err as Error).message))
    }
  }

  return (
    <AppCard kind={kind} name={app.name} connection={connection}>
      <p className="text-sm text-muted-foreground">Each person’s music favorites, ratings, play counts and playlists, imported once. Importing again adds only what’s new.</p>
      <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => void save(e)}>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${kind}-url`}>Address</Label>
          <Input id={`${kind}-url`} value={url} onChange={(e) => setUrl(e.target.value)} onBlur={(e) => setUrl(withScheme(e.target.value))} placeholder={`http://192.168.1.10:${app.port}`} required />
        </div>
        {kind === 'jellyfin' && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${kind}-key`}>API key</Label>
            <SecretField id={`${kind}-key`} value={key} onChange={setKey} saved={!!connection?.secret_set} what="Jellyfin API key" placeholder="From Jellyfin: Dashboard → API Keys" required={!connection?.secret_set} />
          </div>
        )}
        {error && <p className="text-sm text-warning sm:col-span-2">{error}</p>}
        <SaveButton state={saving.state} className="self-start sm:col-start-1">{connection ? 'Save' : `Connect ${app.name}`}</SaveButton>
      </form>
      {connection && (kind === 'jellyfin' ? <JellyfinPeople connection={connection} users={users} /> : <NavidromeAccounts connection={connection} users={users} />)}
      {connection && <Actions connection={connection} onChange={onChange} run="Import" />}
    </AppCard>
  )
}

function JellyfinPeople({ connection, users }: { connection: Connection; users: Schemas['User'][] }) {
  const { people, error, mapPerson } = usePeople(connection)
  if (error) return <p className="text-sm text-warning">{sentence(error)}</p>
  return <People people={people} users={users} none="Don’t import" onMap={(id, user) => void mapPerson(id, user)} />
}

/** Navidrome reads each person with their own sign-in: one account per Lithium person. */
function NavidromeAccounts({ connection, users }: { connection: Connection; users: Schemas['User'][] }) {
  const { people, reload } = usePeople(connection)
  return (
    <div className="flex flex-col gap-2">
      <h4 className="text-sm font-medium">People</h4>
      <p className="text-sm text-muted-foreground">Navidrome shares each person’s music only with their own sign-in. Enter it for each person to import; leave the others empty.</p>
      {users
        .filter((u) => u.kind === 'local')
        .map((user) => {
          const account = people.find((p) => p.user_id === user.id)
          return <NavidromeAccount key={`${user.id}-${account?.external_id ?? ''}`} connection={connection} user={user} account={account} onChange={reload} />
        })}
    </div>
  )
}

export default function Page() {
  useTitle('Connections · Lithium')
  return (
    <ServerSettingsLayout title="Connections" description="Bring what Plex, Jellyfin, Navidrome, Sonarr, Radarr and Lidarr know into Lithium. Lithium only reads them: it never changes them." cards>
      <Connections />
    </ServerSettingsLayout>
  )
}

/**
 * Plex, the music servers and the *arr apps, each in its card. `setup`: one column with Plex open (the setup wizard);
 * `onConnected` hears whether any is connected.
 */
export function Connections({ setup, onConnected }: { setup?: boolean; onConnected?: (connected: boolean) => void }) {
  const [connections, setConnections] = useState<Connection[] | null>(null)
  const [users, setUsers] = useState<Schemas['User'][]>([])
  const [libraries, setLibraries] = useState<Schemas['Library'][]>([])
  const client = api()
  const load = () =>
    void unwrap(client.GET('/api/v1/integrations')).then((all) => {
      setConnections(all)
      onConnected?.(all.length > 0)
    })

  useEffect(() => {
    load()
    void unwrap(client.GET('/api/v1/users')).then(setUsers, () => {})
    void unwrap(client.GET('/api/v1/libraries')).then(setLibraries, () => {})
  }, [])
  // Follows a sync while one runs.
  const syncing = connections?.some((c) => c.syncing)
  useEffect(() => {
    if (!syncing) return
    const every = setInterval(load, 2000)
    return () => clearInterval(every)
  }, [syncing])

  const of = (kind: Kind) => connections?.find((c) => c.kind === kind)
  return (
    <>
      {connections && (
        // Setup: one app per row (a grid would grow a column for the open card's span).
        <div className={setup ? 'flex flex-col gap-3' : 'grid grid-cols-1 items-start gap-4 @2xl:grid-cols-2'}>
          <PlexCard connection={of('plex')} users={users} onChange={load} open={setup} />
          {(['jellyfin', 'navidrome'] as const).map((kind) => (
            // Not keyed by the connection: the card stays open once connected.
            <MusicCard key={kind} kind={kind} connection={of(kind)} users={users} onChange={load} />
          ))}
          {ARR.map((app) => (
            <ArrCard key={`${app.kind}-${of(app.kind)?.id ?? 'new'}`} app={app} connection={of(app.kind)} libraries={libraries} onChange={load} />
          ))}
        </div>
      )}
    </>
  )
}
