import type { Schemas } from '@lithium/api-client'
import { bestLocale, unwrap } from '@lithium/core'
import { Check, Plus } from 'lucide-react'
import { type FormEvent, useEffect, useState } from 'react'
import Choice from '@/components/Choice'
import LibraryFields from '@/components/LibraryFields'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api, deviceName, setToken } from '@/lib/connection'
import { useTitle } from '@/lib/head'
import { localeChoices } from '@/lib/language'
import { Link } from '@/lib/nav'
import { serverPath } from '@/lib/serverPaths'
import { saveLocalSecret } from '@/lib/desktop'
import { createHousehold, newKey, savePerson } from '@/lib/household'
import { PlexCard } from '@/pages/server/[key]/settings/connections'
import { activeKey, entry } from '@/lib/servers'
import { session } from '@/lib/session'
import { cn } from '@/lib/utils'

export const layout = 'bare'

const allSteps = [
  { id: 'account', label: 'You' },
  { id: 'library', label: 'Your media' },
  { id: 'tmdb', label: 'Posters' },
  { id: 'household', label: 'Household' },
  { id: 'plex', label: 'Plex' },
] as const
type Step = (typeof allSteps)[number]['id'] | 'done'

/** A username from a name: letters and digits only ("Edgar Black" → "edgarblack"). */
export const usernameOf = (name: string) =>
  name
    .normalize('NFD')
    .replace(/[^A-Za-z0-9._-]/g, '')
    .toLowerCase()
    .slice(0, 64) || 'me'

export default function Setup() {
  useTitle('Set up Lithium')
  /**
   * "Start on this computer": no server talk. Only a name is asked: the owner's password is
   * generated and kept in the system keychain, and the household (this computer's) made at once.
   * Read here, not when the module loads: that can be before the address says so.
   */
  const localOnly = new URLSearchParams(location.search).has('local')
  const steps = allSteps.filter((s) => !(localOnly && s.id === 'household'))
  const afterPosters: Step = localOnly ? 'plex' : 'household'
  const [step, setStep] = useState<Step>(session.user.get() ? 'library' : 'account')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [account, setAccount] = useState({ display_name: '', username: '', password: '' })
  const [languages, setLanguages] = useState(() => ({ spoken: bestLocale(navigator.language), content: bestLocale(navigator.language) }))
  const [kind, setKind] = useState<Schemas['LibraryKind']>('movies')
  const [name, setName] = useState('Movies')
  const [folders, setFolders] = useState<string[]>([])
  const [tmdbKey, setTmdbKey] = useState('')
  const index = steps.findIndex((s) => s.id === step)

  // An error only describes the current state; any change clears it.
  useEffect(() => setError(''), [step, kind, folders, account, tmdbKey])

  async function run(event: FormEvent, action: () => Promise<void>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const createAccount = (event: FormEvent) =>
    run(event, async () => {
      const body = localOnly ? { display_name: account.display_name, username: usernameOf(account.display_name), password: newKey() } : account
      // Kept before the account exists: an account nobody can open would be worse than a spare secret.
      if (localOnly) await saveLocalSecret(body.password)
      const created = await unwrap(api().POST('/api/v1/setup', { body: { ...body, device_name: deviceName() } }))
      setToken(created.token)
      const user = await unwrap(api().PATCH('/api/v1/me', { body: { spoken_language: languages.spoken, content_language: languages.content } }))
      session.user.set(user)
      // Library metadata is fetched once for the whole server: in the owner's language.
      await unwrap(api().PUT('/api/v1/settings/metadata', { body: { language: languages.content } }))
      if (localOnly) {
        const key = activeKey()!
        const server = entry(key)!
        await createHousehold('Home', key, body.password, [{ key, url: server.url, name: server.name, api: api(), user }])
      }
      session.needsSetup.set(false)
      setStep('library')
    })

  const addLibrary = (event: FormEvent) =>
    run(event, async () => {
      if (!folders.length) throw new Error('Choose the folder where this media lives.')
      await unwrap(api().POST('/api/v1/libraries', { body: { kind, name, folders } }))
      setStep('tmdb')
    })

  const saveKey = (event: FormEvent) =>
    run(event, async () => {
      if (tmdbKey.trim()) await unwrap(api().PUT('/api/v1/settings/metadata', { body: { tmdb_api_key: tmdbKey.trim() } }))
      setStep(afterPosters)
    })

  const errorText = error && (
    <p className="text-sm text-danger" role="alert">
      {error}
    </p>
  )

  return (
    <div className="w-full max-w-2xl">
      <h1 className="mb-2 text-3xl font-semibold tracking-tight">{step === 'done' ? 'You’re all set' : 'Welcome to Lithium'}</h1>
      <p className="mb-10 text-muted-foreground">
        {step === 'done'
          ? 'Your library is being scanned. Posters appear as Lithium finds them.'
          : 'A few short steps and your media is ready to watch. Everything after your account can be skipped and done later.'}
      </p>

      {step !== 'done' && (
        <ol className="mb-10 flex gap-3" aria-label="Setup steps">
          {steps.map((s, i) => (
            <li key={s.id} className="flex flex-1 flex-col gap-2 text-sm" aria-current={i === index ? 'step' : undefined}>
              <span className={cn('h-1 rounded-full', i <= index ? 'bg-primary' : 'bg-surface-raised')} />
              <span className={i === index ? 'font-medium' : 'text-muted-foreground'}>
                {i < index && <Check className="mr-1 inline size-4 text-primary" />}
                {s.label}
              </span>
            </li>
          ))}
        </ol>
      )}

      <section className="rounded-xl bg-surface p-8 sm:p-10">
        {step === 'account' ? (
          <form className="flex flex-col gap-6" onSubmit={createAccount}>
            <h2 className="text-xl font-semibold">{localOnly ? 'What’s your name?' : 'Create your account'}</h2>
            <p className="-mt-3 text-sm text-muted-foreground">
              {localOnly ? 'Lithium runs on this computer: no account or password to make. Add your family’s profiles whenever you like.' : 'You’ll own this server. Your family gets profiles in a moment.'}
            </p>
            <div className="flex flex-col gap-2">
              <Label htmlFor="display-name">Your name</Label>
              <Input
                id="display-name"
                value={account.display_name}
                onChange={(e) => setAccount({ ...account, display_name: e.target.value })}
                required
                autoComplete="name"
                className="h-11"
              />
            </div>
            {!localOnly && (
              <>
            <div className="flex flex-col gap-2">
              <Label htmlFor="username">Username</Label>
              <Input
                id="username"
                value={account.username}
                onChange={(e) => setAccount({ ...account, username: e.target.value })}
                required
                autoComplete="username"
                pattern="[A-Za-z0-9._\-]{1,64}"
                title="Letters, digits, dots, dashes or underscores"
                className="h-11"
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                value={account.password}
                onChange={(e) => setAccount({ ...account, password: e.target.value })}
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                className="h-11"
              />
              <p className="text-sm text-muted-foreground">At least 8 characters.</p>
            </div>
              </>
            )}
            <div className="grid gap-6 sm:grid-cols-2">
              <div className="flex flex-col gap-2">
                <Label htmlFor="spoken-language">Language you speak</Label>
                <Choice id="spoken-language" value={languages.spoken} onChange={(spoken) => setLanguages({ ...languages, spoken })} options={localeChoices} aria-label="Language you speak" />
                <p className="text-sm text-muted-foreground">For voice commands, dictation and spoken replies.</p>
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="content-language">Language of descriptions</Label>
                <Choice id="content-language" value={languages.content} onChange={(content) => setLanguages({ ...languages, content })} options={localeChoices} aria-label="Language of descriptions" />
                <p className="text-sm text-muted-foreground">Titles and summaries of movies, shows and music.</p>
              </div>
            </div>
            {errorText}
            <Button type="submit" size="lg" className="self-end" disabled={busy}>
              Continue
            </Button>
          </form>
        ) : step === 'library' ? (
          <form className="flex flex-col gap-6" onSubmit={addLibrary}>
            <h2 className="text-xl font-semibold">{localOnly ? 'Pick a folder with your media' : 'Add your first library'}</h2>
            <LibraryFields kind={kind} onKindChange={setKind} name={name} onNameChange={setName} folders={folders} onFoldersChange={setFolders} />
            {errorText}
            <Button type="submit" size="lg" className="self-end" disabled={busy}>
              Add library
            </Button>
          </form>
        ) : step === 'tmdb' ? (
          <form className="flex flex-col gap-6" onSubmit={saveKey}>
            <h2 className="text-xl font-semibold">Get posters for your movies</h2>
            <p className="-mt-3 text-muted-foreground">
              Lithium finds TV and music artwork on its own. Movie posters and descriptions come from TMDB, which needs a free key.{' '}
              <a href="https://www.themoviedb.org/settings/api" target="_blank" rel="noopener" className="text-primary underline underline-offset-4">
                Get a key from TMDB
              </a>{' '}
              and paste it here.
            </p>
            <div className="flex flex-col gap-2">
              <Label htmlFor="tmdb-key">TMDB API key</Label>
              <Input id="tmdb-key" value={tmdbKey} onChange={(e) => setTmdbKey(e.target.value)} autoComplete="off" spellCheck={false} className="h-11" />
            </div>
            {errorText}
            <div className="flex justify-end gap-3">
              <Button type="button" variant="ghost" size="lg" onClick={() => setStep(afterPosters)}>
                Skip for now
              </Button>
              <Button type="submit" size="lg" disabled={busy || !tmdbKey.trim()}>
                Save key
              </Button>
            </div>
          </form>
        ) : step === 'household' ? (
          <HouseholdStep password={account.password} language={session.user.get()?.spoken_language || bestLocale(navigator.language)} onDone={() => setStep('plex')} />
        ) : step === 'plex' ? (
          <div className="flex flex-col gap-6">
            <h2 className="text-xl font-semibold">Bring your Plex history</h2>
            <p className="-mt-3 text-muted-foreground">Already on Plex? Each person’s watched titles, where they stopped, playlists and ratings come along. Lithium never changes anything at Plex.</p>
            <PlexStep />
            <Button size="lg" className="self-end" onClick={() => setStep('done')}>
              Continue
            </Button>
          </div>
        ) : (
          <div className="flex flex-col items-start gap-6">
            <p className="text-muted-foreground">Home keeps a short checklist of what’s left, whenever you’re ready: your other servers, Lithium on your TV and phone, watching away from home, and downloads for offline.</p>
            <div className="flex flex-wrap gap-3">
              <Button size="lg" asChild>
                <Link to="/">Start watching</Link>
              </Button>
              <Button size="lg" variant="secondary" asChild>
                <Link to={serverPath(activeKey() ?? '', '/libraries')}>My libraries</Link>
              </Button>
            </div>
          </div>
        )}
      </section>
    </div>
  )
}

type Draft = { name: string; pin: string; age: string; language: string }

/** The household: its name and the family, with a PIN and a kids limit each. This server keeps it. */
function HouseholdStep({ password, language, onDone }: { password: string; language: string; onDone: () => void }) {
  const [name, setName] = useState('Home')
  const [people, setPeople] = useState<Draft[]>([{ name: '', pin: '', age: 'none', language }])
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (i: number, change: Partial<Draft>) => setPeople(people.map((p, j) => (j === i ? { ...p, ...change } : p)))
  const valid = people.every((p) => !p.pin || /^\d{4,8}$/.test(p.pin))

  async function create(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const key = activeKey()!
      const server = entry(key)!
      await createHousehold(name, key, password || typed, [{ key, url: server.url || location.origin, name: server.name, api: api(), user: server.user! }])
      const libraryIds = (await unwrap(api().GET('/api/v1/libraries'))).map((l) => l.id)
      for (const person of people.filter((p) => p.name.trim())) {
        await savePerson({ uid: crypto.randomUUID(), name: person.name.trim(), role: 'person', max_age: person.age === 'none' ? null : Number(person.age), has_pin: false, language: person.language, libraries: { [key]: libraryIds } }, person.pin || undefined)
      }
      onDone()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="flex flex-col gap-6" onSubmit={create}>
      <h2 className="text-xl font-semibold">Who watches here?</h2>
      <p className="-mt-3 text-muted-foreground">Each person gets a profile with their own history and progress. A PIN keeps a profile theirs; a kids profile only shows what suits their age.</p>
      <div className="flex flex-col gap-2">
        <Label htmlFor="household-name">Household name</Label>
        <Input id="household-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} className="h-11 max-w-xs" />
      </div>
      <ul className="flex flex-col gap-3" aria-label="Family">
        {people.map((person, i) => (
          <li key={i} className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-2">
              <span className="text-sm font-medium">Name</span>
              <Input value={person.name} onChange={(e) => set(i, { name: e.target.value })} maxLength={60} className="h-11 w-44" aria-label={`Person ${i + 1} name`} />
            </label>
            <label className="flex flex-col gap-2">
              <span className="text-sm font-medium">PIN (optional)</span>
              <Input value={person.pin} inputMode="numeric" onChange={(e) => set(i, { pin: e.target.value.replace(/\D/g, '').slice(0, 8) })} className="h-11 w-32" aria-label={`Person ${i + 1} PIN`} aria-invalid={!!person.pin && !/^\d{4,8}$/.test(person.pin)} />
            </label>
            <div className="flex flex-col gap-2">
              <span className="text-sm font-medium">Kids profile</span>
              <Choice
                className="w-40"
                value={person.age}
                onChange={(age) => set(i, { age })}
                options={[{ value: 'none', label: 'No' }, ...[6, 10, 12, 14, 16].map((age) => ({ value: String(age), label: `Up to ${age}` }))]}
                aria-label={`Person ${i + 1} age limit`}
              />
            </div>
            <div className="flex flex-col gap-2">
              <span className="text-sm font-medium">Language</span>
              <Choice className="w-48" value={person.language} onChange={(language) => set(i, { language })} options={localeChoices} aria-label={`Person ${i + 1} language`} />
            </div>
          </li>
        ))}
      </ul>
      <Button type="button" variant="secondary" className="self-start" onClick={() => setPeople([...people, { name: '', pin: '', age: 'none', language }])}>
        <Plus /> Someone else
      </Button>
      {!password && (
        <div className="flex flex-col gap-2">
          <Label htmlFor="household-password">Your password</Label>
          <Input id="household-password" type="password" autoComplete="current-password" value={typed} onChange={(e) => setTyped(e.target.value)} required className="h-11 max-w-xs" />
          <p className="text-sm text-muted-foreground">It opens the household: only you and your admins can change it.</p>
        </div>
      )}
      {error && (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-3">
        <Button type="button" variant="ghost" size="lg" onClick={onDone}>
          Skip for now
        </Button>
        <Button type="submit" size="lg" disabled={busy || !valid || (!password && !typed)}>
          {busy ? 'Setting up…' : 'Set up the household'}
        </Button>
      </div>
    </form>
  )
}

/** Plex sign-in, as on the server's Connections page. */
function PlexStep() {
  const [connection, setConnection] = useState<Schemas['AppConnection'] | undefined>()
  const [users, setUsers] = useState<Schemas['User'][]>([])
  const load = () => void unwrap(api().GET('/api/v1/integrations')).then((all) => setConnection(all.find((c) => c.kind === 'plex')), () => {})
  useEffect(() => {
    load()
    void unwrap(api().GET('/api/v1/users')).then(setUsers, () => {})
  }, [])
  return <PlexCard connection={connection} users={users} onChange={load} open />
}
