import type { Schemas } from '@lithium/api-client'
import { bestLocale, unwrap } from '@lithium/core'
import { Check, Folder, Plus } from 'lucide-react'
import { type FormEvent, type ReactNode, useEffect, useState } from 'react'
import Choice from '@/components/Choice'
import Confetti from '@/components/Confetti'
import LibraryFields, { defaultNames } from '@/components/LibraryFields'
import RestoreDialog from '@/components/RestoreDialog'
import SecretField from '@/components/SecretField'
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
import { Connections } from '@/pages/server/[key]/settings/connections'
import { activeKey, entry } from '@/lib/servers'
import { session } from '@/lib/session'
import { cn } from '@/lib/utils'

export const layout = 'bare'

const allSteps = [
  { id: 'account', label: 'You' },
  { id: 'library', label: 'Your media' },
  { id: 'tmdb', label: 'Services' },
  { id: 'household', label: 'Household' },
  { id: 'plex', label: 'Other apps' },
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
  /** Moving a server here: restore a backup instead of making an account. */
  const [restoring, setRestoring] = useState(false)
  const [account, setAccount] = useState({ display_name: '', username: '', password: '' })
  const [languages, setLanguages] = useState(() => ({ spoken: bestLocale(navigator.language), content: bestLocale(navigator.language) }))
  const [kind, setKind] = useState<Schemas['LibraryKind']>('movies')
  const [name, setName] = useState('Movies')
  const [folders, setFolders] = useState<string[]>([])
  /** Libraries made in this step: more can be added before going on. */
  const [added, setAdded] = useState<{ id: number; name: string; folders: number }[]>([])
  /** Keys of the information services, all optional; TMDB is the one that matters most. */
  const [keys, setKeys] = useState({ tmdb_api_key: '', omdb_api_key: '', tvdb_api_key: '', tvdb_pin: '' })
  const setKey = (patch: Partial<typeof keys>) => setKeys((k) => ({ ...k, ...patch }))
  const filled = Object.fromEntries(Object.entries(keys).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v))
  const [subtitlesKey, setSubtitlesKey] = useState('')
  const [appsConnected, setAppsConnected] = useState(false)
  const index = steps.findIndex((s) => s.id === step)

  // An error only describes the current state; any change clears it.
  useEffect(() => setError(''), [step, kind, folders, account, keys, subtitlesKey])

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

  /** Makes the library in the form. `next`: go on to the next step, or stay to add another. */
  const addLibrary = (event: FormEvent, next = true) =>
    run(event, async () => {
      // Going on with an empty form is fine once a library exists; it's only left blank.
      if (!folders.length && !(next && added.length)) throw new Error('Choose the folder where this media lives.')
      if (folders.length) {
        const library = await unwrap(api().POST('/api/v1/libraries', { body: { kind, name, folders } }))
        setAdded((list) => [...list, { id: library.id, name: library.name, folders: folders.length }])
        // A fresh form for the next one, on the first kind not used yet.
        const used = [...added.map((a) => a.name), name]
        const nextKind = (['movies', 'shows', 'music', 'other'] as const).find((k) => k !== kind && !used.includes(defaultNames[k])) ?? 'other'
        setKind(nextKind)
        setName(defaultNames[nextKind])
        setFolders([])
      }
      if (next) setStep('tmdb')
    })

  const saveKey = (event: FormEvent) =>
    run(event, async () => {
      // Only the keys typed: a blank one would remove a saved key.
      if (Object.keys(filled).length) await unwrap(api().PUT('/api/v1/settings/metadata', { body: filled }))
      if (subtitlesKey.trim()) await unwrap(api().PUT('/api/v1/settings/subtitles', { body: { api_key: subtitlesKey.trim() } }))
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
          ? `${added.length > 1 ? 'Your libraries are' : 'Your library is'} being scanned. Posters appear as Lithium finds them.`
          : 'A few short steps and your media is ready to watch. Everything after your account can be skipped and done later.'}
      </p>

      {restoring && <RestoreDialog setup onClose={() => setRestoring(false)} />}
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
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Button type="button" variant="ghost" size="lg" onClick={() => setRestoring(true)}>
                Restore from a backup
              </Button>
              <Button type="submit" size="lg" disabled={busy}>
                Continue
              </Button>
            </div>
          </form>
        ) : step === 'library' ? (
          <form className="flex flex-col gap-6" onSubmit={(e) => addLibrary(e)}>
            <h2 className="text-xl font-semibold">{added.length ? 'Add another library, or continue' : localOnly ? 'Pick a folder with your media' : 'Add your first library'}</h2>
            {added.length > 0 && (
              <ul className="-mt-2 flex flex-col gap-2" aria-label="Libraries added">
                {added.map((library) => (
                  <li key={library.id} className="flex items-center gap-3 rounded-md bg-background px-4 py-2.5 text-sm">
                    <Check className="size-4 flex-none text-primary" aria-hidden />
                    <span className="flex-1 truncate font-medium">{library.name}</span>
                    <span className="flex items-center gap-1.5 text-muted-foreground">
                      <Folder className="size-4" aria-hidden />
                      {library.folders} {library.folders === 1 ? 'folder' : 'folders'}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {/* Keyed by the count: a new form (folder picker open) after each library. */}
            <LibraryFields key={added.length} kind={kind} onKindChange={setKind} name={name} onNameChange={setName} folders={folders} onFoldersChange={setFolders} />
            {errorText}
            <div className="flex flex-wrap justify-end gap-3">
              <Button type="button" variant="secondary" size="lg" disabled={busy || !folders.length} onClick={(e) => void addLibrary(e, false)}>
                <Plus />
                Add, then another
              </Button>
              <Button type="submit" size="lg" disabled={busy}>
                {added.length && !folders.length ? 'Continue' : 'Add and continue'}
              </Button>
            </div>
          </form>
        ) : step === 'tmdb' ? (
          <form className="flex flex-col gap-6" onSubmit={saveKey}>
            <h2 className="text-xl font-semibold">Posters, info and subtitles</h2>
            <p className="-mt-3 text-muted-foreground">
              Lithium finds TV and music artwork on its own. These services add the rest; each needs a key you get from its site, free unless noted. Only TMDB really matters; add the others now or later in Server settings.
            </p>
            <Service
              name="TMDB"
              tag="Recommended"
              text="Movie posters and descriptions, and age ratings: kids profiles only see rated titles."
              link="https://www.themoviedb.org/settings/api"
            >
              <SecretField id="tmdb-key" value={keys.tmdb_api_key} onChange={(tmdb_api_key) => setKey({ tmdb_api_key })} saved={false} what="TMDB API key" placeholder="Paste your key" />
            </Service>
            <Service name="OMDb" tag="Optional" text="IMDb, Rotten Tomatoes and Metacritic scores on movies and shows." link="https://www.omdbapi.com/apikey.aspx">
              <SecretField id="omdb-key" value={keys.omdb_api_key} onChange={(omdb_api_key) => setKey({ omdb_api_key })} saved={false} what="OMDb API key" placeholder="Paste your key" />
            </Service>
            <Service name="TheTVDB" tag="Optional" text="Cast and age ratings for shows. Its PIN comes with a TheTVDB subscription." link="https://thetvdb.com/api-information">
              <div className="grid gap-3 sm:grid-cols-2">
                <SecretField id="tvdb-key" value={keys.tvdb_api_key} onChange={(tvdb_api_key) => setKey({ tvdb_api_key })} saved={false} what="TheTVDB API key" placeholder="API key" />
                <SecretField value={keys.tvdb_pin} onChange={(tvdb_pin) => setKey({ tvdb_pin })} saved={false} what="TheTVDB PIN" placeholder="PIN" />
              </div>
            </Service>
            <Service
              name="OpenSubtitles"
              tag="Optional"
              text="Subtitles found from the player, and fetched for new downloads. An account (in Server settings → Subtitles) raises the daily downloads."
              link="https://www.opensubtitles.com/en/consumers"
            >
              <SecretField id="opensubtitles-key" value={subtitlesKey} onChange={setSubtitlesKey} saved={false} what="OpenSubtitles API key" placeholder="Paste your key" />
            </Service>
            {errorText}
            <div className="flex justify-end gap-3">
              <Button type="button" variant="ghost" size="lg" onClick={() => setStep(afterPosters)}>
                Skip for now
              </Button>
              <Button type="submit" size="lg" disabled={busy || (!Object.keys(filled).length && !subtitlesKey.trim())}>
                Save keys
              </Button>
            </div>
          </form>
        ) : step === 'household' ? (
          <HouseholdStep password={account.password} language={session.user.get()?.spoken_language || bestLocale(navigator.language)} onDone={() => setStep('plex')} />
        ) : step === 'plex' ? (
          <div className="flex flex-col gap-6">
            <h2 className="flex items-center gap-2 text-xl font-semibold">
              Bring what your other apps know <Tag tag="Optional" />
            </h2>
            <p className="-mt-3 text-muted-foreground">
              Already on Plex? Each person’s watched titles, where they stopped, playlists and ratings come along. Sonarr, Radarr and Lidarr bring the shows, movies and artists they follow. Lithium never changes anything in them. None of these? Skip this step.
            </p>
            <Connections setup onConnected={setAppsConnected} />
            <div className="flex justify-end gap-3">
              {appsConnected ? (
                <Button size="lg" onClick={() => setStep('done')}>
                  Continue
                </Button>
              ) : (
                <Button variant="ghost" size="lg" onClick={() => setStep('done')}>
                  Skip for now
                </Button>
              )}
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-start gap-6">
            <Confetti />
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
/** One information service in setup: what it brings, whether it matters, and its key field (`children`). */
function Service({ name, tag, text, link, children }: { name: string; tag: 'Recommended' | 'Optional'; text: string; link: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-lg bg-background p-4" aria-label={name}>
      <div>
        <h3 className="flex items-center gap-2 font-semibold">
          {name}
          <Tag tag={tag} />
        </h3>
        <p className="mt-1 text-sm text-muted-foreground">
          {text}{' '}
          <a href={link} target="_blank" rel="noopener" className="text-primary underline underline-offset-4" aria-label={`Get a ${name} key`}>
            Get a key
          </a>
        </p>
      </div>
      {children}
    </section>
  )
}

/** Says whether a setup choice matters: Recommended (accent) or Optional (quiet). */
function Tag({ tag }: { tag: 'Recommended' | 'Optional' }) {
  return <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium', tag === 'Recommended' ? 'bg-primary/15 text-primary' : 'bg-surface-raised text-muted-foreground')}>{tag}</span>
}
