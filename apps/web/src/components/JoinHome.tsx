import { type FormEvent, useState } from 'react'
import { reloadHome } from '@/lib/nav'
import { toast } from 'sonner'
import Choice from '@/components/Choice'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { localSecret } from '@/lib/desktop'
import { defaultFates, type Fate, household, joinHome, peekHome, type Person } from '@/lib/household'
import { checkServer } from '@/lib/servers'

type Home = { url: string; key: string; name: string; household: string | null }

const encode = (fate: Fate) => (fate.kind === 'same' ? `same:${fate.uid}` : fate.kind)
const decode = (value: string): Fate => (value.startsWith('same:') ? { kind: 'same', uid: value.slice(5) } : { kind: value as 'new' | 'remove' })

/**
 * This computer's household joins a home server's: signing in there (its owner or an admin), then
 * choosing, for each profile here, who they are in the home household.
 */
export default function JoinHome() {
  const local = household.use()!
  const [open, setOpen] = useState(false)
  const [address, setAddress] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [home, setHome] = useState<Home | null>(null)
  const [people, setPeople] = useState<Person[]>([])
  const [fates, setFates] = useState<Record<string, Fate>>({})
  const [share, setShare] = useState(false)
  const [busy, setBusy] = useState(false)
  const profiles = local.shared.people.filter((p) => p.role === 'person')
  const removed = profiles.filter((p) => fates[p.uid]?.kind === 'remove').length

  async function connect(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    try {
      const found = await checkServer(address)
      const homePeople = await peekHome(found, username, password)
      setPeople(homePeople)
      setFates(defaultFates(profiles, homePeople))
      setHome(found)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function join() {
    if (!home) return
    setBusy(true)
    try {
      const secret = await localSecret()
      if (!secret) throw new Error('This computer’s owner password isn’t in the keychain.')
      await joinHome(home, username, password, fates, secret, share)
      reloadHome()
    } catch (e) {
      toast.error((e as Error).message)
      setBusy(false)
    }
  }

  if (!open)
    return (
      <section className="mb-8 flex flex-col gap-3 rounded-lg bg-background px-5 py-4">
        <h2 className="font-semibold">Home server</h2>
        <p className="text-sm text-muted-foreground">This household lives on this computer. Got a Lithium server at home? Sign in to it: this computer’s media and profiles join its household.</p>
        <Button variant="secondary" className="self-start" onClick={() => setOpen(true)}>
          Sign in to a home server
        </Button>
      </section>
    )

  if (!home)
    return (
      <form onSubmit={(e) => void connect(e)} className="mb-8 flex flex-col gap-4 rounded-lg bg-background px-5 py-4" data-arrival>
        <h2 className="font-semibold">Sign in to a home server</h2>
        <p className="text-sm text-muted-foreground">Its owner or an admin signs in. Nothing changes until you choose who everyone is.</p>
        <div className="flex flex-col gap-2">
          <Label htmlFor="home-address">Server address</Label>
          <Input id="home-address" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="192.168.1.20 or media.example.com" inputMode="url" required autoFocus className="max-w-sm" />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="home-username">Username</Label>
          <Input id="home-username" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} required className="max-w-sm" />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="home-password">Password</Label>
          <Input id="home-password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required className="max-w-sm" />
        </div>
        <div className="flex gap-3">
          <Button type="submit" disabled={busy}>
            {busy ? 'Signing in…' : 'Continue'}
          </Button>
          <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
            Cancel
          </Button>
        </div>
      </form>
    )

  const choices = (person: Person) => [
    ...people.filter((p) => p.role === 'person').map((p) => ({ value: `same:${p.uid}`, label: `Same as ${p.name}`, disabled: Object.entries(fates).some(([uid, f]) => uid !== person.uid && f.kind === 'same' && f.uid === p.uid) })),
    { value: 'new', label: 'Add as a new person' },
    { value: 'remove', label: 'Remove, with its history' },
  ]
  return (
    <section className="mb-8 flex flex-col gap-5 rounded-lg bg-background px-5 py-4" data-arrival>
      <div>
        <h2 className="font-semibold">Who is who on {home.name || 'the home server'}?</h2>
        <p className="mt-1 text-sm text-muted-foreground">You become the person who signed in. Each profile here keeps its history on this computer.</p>
      </div>
      {profiles.length > 0 && (
        <ul className="flex flex-col gap-3">
          {profiles.map((person) => (
            <li key={person.uid} className="flex flex-wrap items-center gap-4">
              <span className="w-40 truncate font-medium">{person.name}</span>
              <Choice className="w-64" value={encode(fates[person.uid] ?? { kind: 'new' })} onChange={(value) => setFates({ ...fates, [person.uid]: decode(value) })} options={choices(person)} aria-label={`${person.name} in the home household`} />
            </li>
          ))}
        </ul>
      )}
      <label className="flex cursor-pointer items-start justify-between gap-6">
        <span>
          <span id="home-share" className="block font-medium">
            Let the household’s other devices play this computer’s media
          </span>
          <span className="mt-1 block text-sm text-muted-foreground">Off: only this computer sees its libraries.</span>
        </span>
        <Switch checked={share} onCheckedChange={setShare} aria-labelledby="home-share" />
      </label>
      {removed > 0 && (
        <p className="text-sm text-danger" role="alert">
          {removed === 1 ? '1 profile and its history' : `${removed} profiles and their history`} will be deleted from this computer.
        </p>
      )}
      <div className="flex gap-3">
        <Button onClick={() => void join()} disabled={busy}>
          {busy ? 'Joining…' : removed ? `Join and remove ${removed}` : 'Join the home household'}
        </Button>
        <Button variant="ghost" onClick={() => setHome(null)} disabled={busy}>
          Back
        </Button>
      </div>
    </section>
  )
}
