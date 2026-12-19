import type { Schemas } from '@lithium/api-client'
import { describeWindow, limitsBody, limitsDraft, unwrap } from '@lithium/core'
import { Plus, Trash2 } from 'lucide-react'
import { type FormEvent, useEffect, useState } from 'react'
import { toast } from 'sonner'
import Choice from '@/components/Choice'
import SaveButton from '@/components/SaveButton'
import ParentalLimits from '@/components/ParentalLimits'
import SettingsLayout from '@/components/SettingsLayout'
import UserAvatar from '@/components/UserAvatar'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useSaving } from '@/hooks/useSaving'
import { isOwnServer, localSecret } from '@/lib/desktop'
import { useTitle } from '@/lib/head'
import { Link } from '@/lib/nav'
import { family, type Member, removeProfile, saveProfile } from '@/lib/profiles'
import { api, useServers } from '@/lib/servers'
import { useSession } from '@/lib/session'

const AGES = [0, 6, 10, 12, 14, 16, 18]

/** The account holder's profiles: their family, each with their own history, libraries and age limit. */
export default function Page() {
  useTitle('Profiles · Lithium')
  const { user } = useSession()
  const holder = user?.kind === 'local' && user.profile_of == null
  return (
    <SettingsLayout
      title="Profiles"
      description="Your family on Lithium. Only you sign in to your servers; everyone else picks their profile on Who’s watching?, with their own history, settings, libraries and age limit."
    >
      {holder ? (
        <Family />
      ) : (
        <p className="text-muted-foreground">{user?.kind === 'remote' ? 'Profiles are for accounts of this server.' : 'Profiles are managed by the account holder: switch to them to make changes.'}</p>
      )}
    </SettingsLayout>
  )
}

function Family() {
  const signedIn = useServers()
  const [members, setMembers] = useState<Member[] | null>(null)
  const [editing, setEditing] = useState<Member | null>(null)
  const [libraries, setLibraries] = useState<Record<string, Schemas['Library'][]>>({})
  const reload = () => void family().then(setMembers)
  useEffect(reload, [])
  const serverKeys = signedIn.map((s) => s.key).join('|')
  useEffect(() => {
    for (const server of signedIn)
      void unwrap(api(server.key).GET('/api/v1/libraries')).then(
        (list) => setLibraries((all) => ({ ...all, [server.key]: list })),
        () => {},
      )
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per set of servers
  }, [serverKeys])

  if (editing)
    return (
      <Editor
        member={editing}
        libraries={libraries}
        isNew={!members?.some((m) => m.uid === editing.uid)}
        onDone={() => {
          setEditing(null)
          reload()
        }}
      />
    )
  if (!members) return <p className="text-muted-foreground">Loading…</p>
  const blank = (): Member => ({
    id: 0,
    uid: crypto.randomUUID(),
    display_name: '',
    avatar_url: null,
    has_pin: false,
    max_age: null,
    library_ids: [],
    requests: true,
    holder: false,
    blocked_tags: [],
    // Every library the holder has, on every server, until the holder narrows it.
    on: Object.fromEntries(signedIn.map((s) => [s.key, { id: 0, uid: '', display_name: '', avatar_url: null, has_pin: false, max_age: null, library_ids: (libraries[s.key] ?? []).map((l) => l.id), requests: true, holder: false, blocked_tags: [] }])),
  })
  return (
    <div className="flex flex-col gap-6">
      <ul className="flex flex-col gap-2" data-arrival>
        {members.map((member) => (
          <li key={member.uid} className="flex items-center gap-4 rounded-lg bg-background px-5 py-3">
            <UserAvatar name={member.display_name} seed={member.uid} url={member.avatar_url} size="md" />
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{member.display_name}</span>
              <span className="block text-sm text-muted-foreground">
                {[
                  member.holder ? 'You: you sign in' : null,
                  member.has_pin ? 'PIN' : null,
                  member.max_age !== null ? `Up to ${member.max_age}` : null,
                  member.blocked_tags?.length || member.allowed_tags ? 'Tag limits' : null,
                  member.schedule ? (member.schedule.length ? member.schedule.map(describeWindow).join(', ') : 'Never plays') : null,
                  member.holder ? null : librariesText(member),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </span>
            {member.holder ? (
              <Button asChild variant="ghost" size="sm">
                <Link to="/settings?pin">{member.has_pin ? 'Change your PIN' : 'Add a PIN'}</Link>
              </Button>
            ) : (
              <Button variant="secondary" size="sm" onClick={() => setEditing(member)}>
                Edit
              </Button>
            )}
          </li>
        ))}
      </ul>
      <Button variant="secondary" className="self-start" onClick={() => setEditing(blank())}>
        <Plus /> Add a profile
      </Button>
      <p className="text-sm text-muted-foreground">
        Profiles follow you to every server you use. To add one, sign in to it in{' '}
        <Link to="/settings/servers" className="underline underline-offset-4">
          Servers
        </Link>
        .
      </p>
    </div>
  )
}

function librariesText(member: Member): string {
  const count = Object.values(member.on).reduce((n, p) => n + p.library_ids.length, 0)
  return count === 1 ? '1 library' : `${count} libraries`
}

/** The holder's password: typed, or (this computer's own server only) the one in the keychain. */
function usePassword(): [string, (password: string) => void, boolean] {
  const signedIn = useServers()
  const [password, setPassword] = useState('')
  const [kept, setKept] = useState(false)
  useEffect(() => {
    if (!signedIn.length || !signedIn.every((s) => isOwnServer(s.url))) return
    void localSecret()
      .then((secret) => {
        if (secret) {
          setPassword(secret)
          setKept(true)
        }
      })
      .catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once
  }, [])
  return [password, setPassword, kept]
}

function Editor({ member, libraries, isNew, onDone }: { member: Member; libraries: Record<string, Schemas['Library'][]>; isNew: boolean; onDone: () => void }) {
  const signedIn = useServers()
  const [name, setName] = useState(member.display_name)
  const [maxAge, setMaxAge] = useState(member.max_age ?? null)
  const [requests, setRequests] = useState(member.requests)
  const [limits, setLimits] = useState(() => limitsDraft(member))
  const [chosen, setChosen] = useState<Record<string, number[]>>(() => Object.fromEntries(Object.entries(member.on).map(([key, p]) => [key, p.library_ids])))
  const [pin, setPin] = useState<string | undefined>(undefined)
  const [password, setPassword, kept] = usePassword()
  // Removing deletes their history everywhere: that alone asks for the holder's password.
  const [removing, setRemoving] = useState(false)
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const saving = useSaving()
  const pinOk = pin === undefined || pin === '' || /^\d{4,8}$/.test(pin)

  async function save(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    try {
      await saving.track(saveProfile(member.uid, { display_name: name.trim(), max_age: maxAge, requests, ...limitsBody(limits), ...(pin !== undefined && { pin }) }, chosen))
      toast.success(isNew ? `${name.trim()} can now pick their profile.` : 'Saved.')
      onDone()
    } catch (e) {
      toast.error((e as Error).message)
      setBusy(false)
    }
  }
  function remove() {
    if (!password) return setRemoving(true)
    setAsking(true)
  }
  async function confirmRemove() {
    setBusy(true)
    try {
      await removeProfile(member.uid, password)
      onDone()
    } catch (e) {
      toast.error((e as Error).message)
      setBusy(false)
    }
  }
  const toggle = (server: string, id: number, on: boolean) => {
    const current = chosen[server] ?? []
    setChosen({ ...chosen, [server]: on ? [...current, id] : current.filter((l) => l !== id) })
  }

  return (
    <form onSubmit={(e) => void save(e)} className="flex flex-col gap-6">
      <label className="flex flex-col gap-2">
        <span className="text-sm font-medium">Name</span>
        <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={100} className="max-w-xs" required />
      </label>
      <label className="flex flex-col gap-2">
        <span className="text-sm font-medium">PIN</span>
        <Input
          inputMode="numeric"
          autoComplete="off"
          value={pin ?? ''}
          placeholder={member.has_pin && pin === undefined ? 'Unchanged' : 'None'}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
          className="max-w-xs"
          aria-invalid={!pinOk}
        />
        <span className="text-sm text-muted-foreground">Optional: 4 to 8 digits, asked when someone picks this profile.</span>
        {member.has_pin && pin === undefined && (
          <Button type="button" variant="ghost" size="sm" className="self-start" onClick={() => setPin('')}>
            Remove the PIN
          </Button>
        )}
      </label>
      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium">Age limit</span>
        <Choice
          className="w-56"
          value={maxAge === null ? 'none' : String(maxAge)}
          onChange={(v) => setMaxAge(v === 'none' ? null : Number(v))}
          options={[{ value: 'none', label: 'No age limit' }, ...AGES.map((age) => ({ value: String(age), label: `Up to ${age}` }))]}
          aria-label="Age limit"
        />
        <span className="text-sm text-muted-foreground">Never above yours.</span>
      </div>
      <ParentalLimits value={limits} onChange={setLimits} />
      <label className="flex cursor-pointer items-center gap-3">
        <input type="checkbox" checked={requests} onChange={(e) => setRequests(e.target.checked)} className="size-4 accent-primary" />
        <span className="text-sm font-medium">Can ask for titles, as you can</span>
      </label>
      <fieldset className="flex flex-col gap-4">
        <legend className="mb-2 text-sm font-medium">Libraries</legend>
        {signedIn.map((server) => (
          <div key={server.key} className="rounded-lg bg-background px-5 py-4">
            <p className="font-medium">{server.name || 'Server'}</p>
            <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
              {(libraries[server.key] ?? []).map((library) => (
                <label key={library.id} className="flex cursor-pointer items-center gap-2 text-sm">
                  <input type="checkbox" checked={(chosen[server.key] ?? []).includes(library.id)} onChange={(e) => toggle(server.key, library.id, e.target.checked)} className="size-4 accent-primary" />
                  {library.name}
                </label>
              ))}
              {!libraries[server.key]?.length && <span className="text-sm text-muted-foreground">No libraries you can give here.</span>}
            </div>
          </div>
        ))}
      </fieldset>
      {removing && !kept && (
        <label className="flex flex-col gap-2">
          <span className="text-sm font-medium">Your password, to remove {member.display_name}</span>
          <Input type="password" autoFocus autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className="max-w-xs" />
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        <SaveButton state={saving.state} disabled={busy || !name.trim() || !pinOk}>
          {isNew ? 'Add' : 'Save'}
        </SaveButton>
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        {!isNew && (
          <Button type="button" variant="ghost" className="ml-auto" disabled={busy} onClick={remove}>
            <Trash2 /> Remove {member.display_name}
          </Button>
        )}
      </div>
      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent className="p-8">
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {member.display_name}?</AlertDialogTitle>
            <AlertDialogDescription>Their history, playlists and settings are deleted on every server.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep {member.display_name}</AlertDialogCancel>
            <AlertDialogAction className="bg-danger text-destructive-foreground hover:bg-danger/90" onClick={() => void confirmRemove()}>
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </form>
  )
}
