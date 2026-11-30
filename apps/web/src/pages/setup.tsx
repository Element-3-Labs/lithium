import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { Check } from 'lucide-react'
import { type FormEvent, useEffect, useState } from 'react'
import LibraryFields from '@/components/LibraryFields'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api, deviceName, setToken } from '@/lib/connection'
import { useTitle } from '@/lib/head'
import { Link } from '@/lib/nav'
import { serverPath } from '@/lib/serverPaths'
import { activeKey } from '@/lib/servers'
import { session } from '@/lib/session'
import { cn } from '@/lib/utils'

export const layout = 'bare'

const steps = [
  { id: 'account', label: 'Your account' },
  { id: 'library', label: 'First library' },
  { id: 'tmdb', label: 'Posters' },
] as const

export default function Setup() {
  useTitle('Set up Lithium')
  const [step, setStep] = useState<'account' | 'library' | 'tmdb' | 'done'>(session.user.get() ? 'library' : 'account')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [account, setAccount] = useState({ display_name: '', username: '', password: '' })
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
      const created = await unwrap(api().POST('/api/v1/setup', { body: { ...account, device_name: deviceName() } }))
      setToken(created.token)
      session.user.set(created.user)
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
      setStep('done')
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
          : 'Three short steps and your media is ready to watch. You can invite your household afterwards.'}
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
            <h2 className="text-xl font-semibold">Create your account</h2>
            <p className="-mt-3 text-sm text-muted-foreground">You’ll own this server. You can add the rest of the household later.</p>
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
            {errorText}
            <Button type="submit" size="lg" className="self-end" disabled={busy}>
              Continue
            </Button>
          </form>
        ) : step === 'library' ? (
          <form className="flex flex-col gap-6" onSubmit={addLibrary}>
            <h2 className="text-xl font-semibold">Add your first library</h2>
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
              <Button type="button" variant="ghost" size="lg" onClick={() => setStep('done')}>
                Skip for now
              </Button>
              <Button type="submit" size="lg" disabled={busy || !tmdbKey.trim()}>
                Save key
              </Button>
            </div>
          </form>
        ) : (
          <div className="flex flex-col items-start gap-6">
            <p className="text-muted-foreground">Next, you can add the rest of your household and choose which libraries they can see.</p>
            <Button size="lg" asChild>
              <Link to={serverPath(activeKey() ?? '', '/libraries')}>Go to my libraries</Link>
            </Button>
          </div>
        )}
      </section>
    </div>
  )
}
