import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { Plus, Trash2 } from 'lucide-react'
import { type FormEvent, useEffect, useState } from 'react'
import { toast } from 'sonner'
import Choice from '@/components/Choice'
import JoinHome from '@/components/JoinHome'
import SettingsLayout from '@/components/SettingsLayout'
import UserAvatar from '@/components/UserAvatar'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { isOwnServer, localSecret } from '@/lib/desktop'
import { useTitle } from '@/lib/head'
import { localeChoices } from '@/lib/language'
import { addServer, createHousehold, household, leaveHousehold, type Person, removePerson, savePerson, unlock, unlocked } from '@/lib/household'
import { api } from '@/lib/servers'
import { Link } from '@/lib/nav'
import { useAdministered } from '@/lib/session'

const roleLabel = { owner: 'Owner', admin: 'Admin', person: 'Person' }

/** The household on this device: creating it, unlocking it, and its people. */
export default function Page() {
  useTitle('Household · Lithium')
  const local = household.use()
  const open = unlocked.use()
  const onThisComputer = !!local && isOwnServer(local.shared.servers.find((s) => s.key === local.shared.master)?.url ?? '')
  return (
    <SettingsLayout title="Household" description="The people who share this Lithium. Each one has their own profile, history and libraries on every server; family members enter with a PIN, the owner and admins with their password.">
      {onThisComputer && <JoinHome />}
      {!local ? <Create /> : !open ? <Unlock /> : <People />}
    </SettingsLayout>
  )
}

function Create() {
  const administered = useAdministered()
  const [name, setName] = useState('Home')
  const [master, setMaster] = useState(administered[0]?.key ?? '')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  if (!administered.length) return <p className="text-muted-foreground">Sign in to a server you own or manage first: it will keep the household.</p>
  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    try {
      const signed = administered.map((s) => ({ key: s.key, url: s.url || location.origin, name: s.name, api: api(s.key), user: s.user! }))
      await createHousehold(name, master || administered[0]!.key, password, signed)
      toast.success('Your household is ready.')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-5">
      <p className="text-sm text-muted-foreground">
        You become its owner on every server you manage. The people who watch on the master server join with their accounts and history; so do accounts of the same name on your other servers.
      </p>
      <label className="flex flex-col gap-2">
        <span className="text-sm font-medium">Name</span>
        <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} className="max-w-xs" />
      </label>
      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium">Master server</span>
        <Choice className="w-64" value={master || administered[0]!.key} onChange={setMaster} options={administered.map((s) => ({ value: s.key, label: s.name || 'Unnamed server' }))} aria-label="Master server" />
        <span className="text-sm text-muted-foreground">It keeps the household, sealed, so a new Lithium sets itself up from it.</span>
      </div>
      <label className="flex flex-col gap-2">
        <span className="text-sm font-medium">Your password on the master server</span>
        <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className="max-w-xs" required />
        <span className="text-sm text-muted-foreground">It opens the household: only you and your admins can change it.</span>
      </label>
      <Button type="submit" className="self-start" disabled={busy || !password}>
        {busy ? 'Creating…' : 'Create the household'}
      </Button>
    </form>
  )
}

function Unlock() {
  const local = household.use()!
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  // This computer's own household opens with its owner's password from the keychain.
  useEffect(() => {
    if (!isOwnServer(local.shared.servers.find((s) => s.key === local.shared.master)?.url ?? '')) return
    void localSecret()
      .then((secret) => (secret ? unlock(secret) : undefined))
      .catch(() => {})
  }, [])
  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    try {
      await unlock(password)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="flex flex-col gap-6">
      <p>
        <span className="font-medium">{local.shared.name}</span> · {local.shared.people.length} {local.shared.people.length === 1 ? 'person' : 'people'} · kept on {local.shared.servers.find((s) => s.key === local.shared.master)?.name}
      </p>
      <form onSubmit={(e) => void submit(e)} className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-2">
          <span className="text-sm font-medium">Owner or admin password</span>
          <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className="w-64" required />
        </label>
        <Button type="submit" disabled={busy || !password}>
          {busy ? 'Opening…' : 'Manage the household'}
        </Button>
      </form>
      <Button variant="ghost" className="self-start" onClick={leaveHousehold}>
        Leave the household on this device
      </Button>
    </div>
  )
}

function People() {
  const local = household.use()!
  const [editing, setEditing] = useState<Person | null>(null)
  const [libraries, setLibraries] = useState<Record<string, Schemas['Library'][]>>({})
  useEffect(() => {
    for (const server of local.shared.servers)
      void unwrap(api(server.key).GET('/api/v1/libraries')).then(
        (list) => setLibraries((all) => ({ ...all, [server.key]: list })),
        () => {},
      )
  }, [local.shared.servers])

  if (editing) return <Editor person={editing} libraries={libraries} onDone={() => setEditing(null)} />
  return (
    <div className="flex flex-col gap-6">
      <ul className="flex flex-col gap-2">
        {local.shared.people.map((person) => (
          <li key={person.uid} className="flex items-center gap-4 rounded-lg bg-background px-5 py-3">
            <UserAvatar name={person.name} seed={person.uid} size="md" />
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{person.name}</span>
              <span className="block text-sm text-muted-foreground">
                {[roleLabel[person.role], person.has_pin ? 'PIN' : null, person.max_age !== null ? `Kids, up to ${person.max_age}` : null, person.role === 'person' ? `${Object.keys(person.libraries).length} of ${local.shared.servers.length} servers` : null]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </span>
            {person.role === 'person' && (
              <Button variant="secondary" size="sm" onClick={() => setEditing(person)}>
                Edit
              </Button>
            )}
          </li>
        ))}
      </ul>
      <Button
        variant="secondary"
        className="self-start"
        onClick={() => setEditing({ uid: crypto.randomUUID(), name: '', role: 'person', max_age: null, has_pin: false, libraries: Object.fromEntries(local.shared.servers.map((s) => [s.key, []])) })}
      >
        <Plus /> Add someone
      </Button>
      <Servers />
      <Button variant="ghost" className="self-start" onClick={() => unlocked.set(null)}>
        Lock
      </Button>
    </div>
  )
}

function Editor({ person, libraries, onDone }: { person: Person; libraries: Record<string, Schemas['Library'][]>; onDone: () => void }) {
  const local = household.use()!
  const [draft, setDraft] = useState(person)
  const [pin, setPin] = useState<string | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const isNew = !local.shared.people.some((p) => p.uid === person.uid)
  const pinOk = pin === undefined || pin === '' || /^\d{4,8}$/.test(pin)

  async function save(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    try {
      await savePerson({ ...draft, name: draft.name.trim() }, pin)
      onDone()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const toggle = (server: string, id: number, on: boolean) => {
    const current = draft.libraries[server] ?? []
    setDraft({ ...draft, libraries: { ...draft.libraries, [server]: on ? [...current, id] : current.filter((l) => l !== id) } })
  }
  const toggleServer = (server: string, on: boolean) => {
    const next = { ...draft.libraries }
    if (on) next[server] = []
    else delete next[server]
    setDraft({ ...draft, libraries: next })
  }

  return (
    <form onSubmit={(e) => void save(e)} className="flex flex-col gap-6">
      <label className="flex flex-col gap-2">
        <span className="text-sm font-medium">Name</span>
        <Input autoFocus value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} maxLength={60} className="max-w-xs" required />
      </label>
      <label className="flex flex-col gap-2">
        <span className="text-sm font-medium">PIN</span>
        <Input
          inputMode="numeric"
          value={pin ?? ''}
          placeholder={draft.has_pin ? 'Unchanged' : 'None'}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
          className="max-w-xs"
          aria-invalid={!pinOk}
        />
        <span className="text-sm text-muted-foreground">4 to 8 digits, asked when they choose their profile.</span>
        {draft.has_pin && (
          <Button type="button" variant="ghost" size="sm" className="self-start" onClick={() => setPin('')}>
            Remove the PIN
          </Button>
        )}
      </label>
      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium">Kids profile</span>
        <Choice
          className="w-56"
          value={draft.max_age === null ? 'none' : String(draft.max_age)}
          onChange={(v) => setDraft({ ...draft, max_age: v === 'none' ? null : Number(v) })}
          options={[{ value: 'none', label: 'No age limit' }, ...[0, 6, 10, 12, 14, 16, 18].map((age) => ({ value: String(age), label: `Up to ${age}` }))]}
          aria-label="Age limit"
        />
      </div>
      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium">Language</span>
        <Choice
          className="w-56"
          value={draft.language ?? ''}
          onChange={(v) => setDraft({ ...draft, language: v || null })}
          options={[{ value: '', label: 'Same as their device' }, ...localeChoices]}
          aria-label="Language"
        />
        <span className="text-sm text-muted-foreground">What they speak to Lithium, and descriptions are in.</span>
      </div>
      <fieldset className="flex flex-col gap-4">
        <legend className="mb-2 text-sm font-medium">Servers and libraries</legend>
        {local.shared.servers.map((server) => {
          const on = !!draft.libraries[server.key]
          return (
            <div key={server.key} className="rounded-lg bg-background px-5 py-4">
              <label className="flex cursor-pointer items-center gap-3 font-medium">
                <input type="checkbox" checked={on} onChange={(e) => toggleServer(server.key, e.target.checked)} className="size-4 accent-primary" />
                {server.name}
              </label>
              {on && (
                <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2 pl-7">
                  {(libraries[server.key] ?? []).map((library) => (
                    <label key={library.id} className="flex cursor-pointer items-center gap-2 text-sm">
                      <input type="checkbox" checked={draft.libraries[server.key]!.includes(library.id)} onChange={(e) => toggle(server.key, library.id, e.target.checked)} className="size-4 accent-primary" />
                      {library.name}
                    </label>
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy || !draft.name.trim() || !pinOk}>
          {busy ? 'Saving…' : isNew ? 'Add' : 'Save'}
        </Button>
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        {!isNew && (
          <Button
            type="button"
            variant="ghost"
            className="ml-auto"
            disabled={busy}
            onClick={() => {
              setBusy(true)
              removePerson(person.uid).then(onDone, (e: Error) => {
                toast.error(e.message)
                setBusy(false)
              })
            }}
          >
            <Trash2 /> Remove from the household
          </Button>
        )}
      </div>
    </form>
  )
}

/** The household's servers, and the ones this device manages that could join it. */
function Servers() {
  const local = household.use()!
  const administered = useAdministered()
  const [busy, setBusy] = useState<string | null>(null)
  const outside = administered.filter((s) => !local.shared.servers.some((h) => h.key === s.key))
  async function add(key: string) {
    const server = outside.find((s) => s.key === key)!
    setBusy(key)
    try {
      await addServer({ key, url: server.url || location.origin, name: server.name, api: api(key) })
      toast.success(`${server.name} is now part of the household. Choose who gets which of its libraries.`)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }
  return (
    <section className="flex flex-col gap-3 border-t pt-5" aria-labelledby="household-servers">
      <h3 id="household-servers" className="font-semibold">
        Servers
      </h3>
      <ul className="flex flex-col gap-1 text-sm">
        {local.shared.servers.map((s) => (
          <li key={s.key}>
            {s.name}
            {s.key === local.shared.master && <span className="text-muted-foreground"> · keeps the household</span>}
          </li>
        ))}
      </ul>
      {outside.map((s) => (
        <Button key={s.key} variant="secondary" size="sm" className="self-start" disabled={!!busy} onClick={() => void add(s.key)}>
          <Plus /> {busy === s.key ? 'Adding…' : `Add ${s.name || 'this server'}`}
        </Button>
      ))}
      <p className="text-sm text-muted-foreground">
        To add another server you own or manage, first sign in to it in{' '}
        <Link to="/settings/servers" className="underline underline-offset-4">
          Servers
        </Link>
        .
      </p>
    </section>
  )
}
