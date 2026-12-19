import type { Schemas } from '@lithium/api-client'
import { limitsBody, limitsDraft, unwrap } from '@lithium/core'
import { type FormEvent, useEffect, useState } from 'react'
import AvatarPicker from '@/components/AvatarPicker'
import ParentalLimits from '@/components/ParentalLimits'
import SaveButton from '@/components/SaveButton'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { api } from '@/lib/connection'
import { libraries as libraryStore, refreshLibraries, useLibraries } from '@/lib/libraries'
import { useServerKey } from '@/lib/serverPaths'
import { useSession } from '@/lib/session'
import { cn } from '@/lib/utils'

type User = Schemas['User']

const ageLimits = [
  { value: null, label: 'No limit' },
  { value: 7, label: 'Little kids (up to 7)' },
  { value: 12, label: 'Kids (up to 12)' },
  { value: 16, label: 'Teens (up to 16)' },
]
const requestChoices = [
  { value: 'none', label: 'Not allowed' },
  { value: 'allowed', label: 'Allowed' },
  { value: 'auto', label: 'Auto accept' },
] as const
const pill =
  'cursor-pointer rounded-full border px-4 py-2 text-sm has-[:checked]:border-primary has-[:checked]:bg-surface-raised has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-ring'

function initial(u: User | undefined) {
  return {
    display_name: u?.display_name ?? '',
    username: u?.username ?? '',
    email: u?.email ?? '',
    password: '',
    pin: '',
    role: (u?.role === 'admin' ? 'admin' : 'user') as 'user' | 'admin',
    library_ids: u ? [] : libraryStore.list.get().map((l) => l.id),
    max_age: (u?.max_age ?? null) as number | null,
    requests: (u?.requests ?? 'allowed') as User['requests'],
    // New accounts are local: allowed by default.
    downloads: u?.downloads ?? true,
    server_ai: u?.server_ai ?? true,
    limits: limitsDraft(u),
  }
}

/** Add a person, or edit one: photo, name, email, role, libraries, kids profile, PIN, password reset. */
export default function UserDialog({ user, open, onOpenChange, onSaved }: { user?: User; open: boolean; onOpenChange: (open: boolean) => void; onSaved?: () => void }) {
  const { user: me } = useSession()
  const key = useServerKey()
  const libraries = useLibraries().libraries.filter((l) => l.server === key)
  const [form, setForm] = useState(() => initial(user))
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }))
  const [avatarUrl, setAvatarUrl] = useState<string | null>(user?.avatar_url ?? null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const isOwner = user?.role === 'owner'
  /** People from another server have no password, email or PIN here and always just watch. */
  const isRemote = user?.kind === 'remote'
  const canChangeRole = !isOwner && !isRemote && user?.id !== me?.id
  const watches = user && !canChangeRole ? user.role === 'user' : form.role === 'user'

  const [wasOpen, setWasOpen] = useState(false)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      setError('')
      setForm(initial(user))
      setAvatarUrl(user?.avatar_url ?? null)
    }
  }
  // Whether the server allows downloads at all, for the note under the switch.
  const [serverDownloads, setServerDownloads] = useState<boolean | null>(null)
  useEffect(() => {
    if (!open) return
    void unwrap(api().GET('/api/v1/settings/server')).then(
      (s) => setServerDownloads(s.downloads),
      () => setServerDownloads(null),
    )
  }, [open])
  const userId = user?.id
  const userRole = user?.role
  useEffect(() => {
    if (!open) return
    void (async () => {
      if (!libraryStore.loaded.get()) {
        await refreshLibraries(key)
        if (userId === undefined) set({ library_ids: libraryStore.list.get().filter((l) => l.server === key).map((l) => l.id) })
      }
      if (userId !== undefined && userRole === 'user') {
        const { library_ids } = await unwrap(api().GET('/api/v1/users/{id}/libraries', { params: { path: { id: userId } } }))
        set({ library_ids })
      }
    })()
  }, [open, userId, userRole])

  async function avatarChanged() {
    if (!user) return
    setAvatarUrl((await unwrap(api().GET('/api/v1/users/{id}', { params: { path: { id: user.id } } }))).avatar_url ?? null)
    onSaved?.()
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    setSaving(true)
    setError('')
    try {
      const client = api()
      let id: number
      const kids = watches ? form.max_age : undefined
      const limits = watches ? limitsBody(form.limits) : undefined
      if (user) {
        id = user.id
        await unwrap(
          client.PATCH('/api/v1/users/{id}', {
            params: { path: { id } },
            body: {
              display_name: form.display_name,
              role: canChangeRole ? form.role : undefined,
              password: form.password || undefined,
              email: isRemote ? undefined : form.email,
              pin: form.pin || undefined,
              max_age: kids,
              requests: watches ? form.requests : undefined,
              downloads: isOwner ? undefined : form.downloads,
              server_ai: isOwner ? undefined : form.server_ai,
              ...limits,
            },
          }),
        )
      } else {
        const body = { display_name: form.display_name, username: form.username, password: form.password, role: form.role }
        id = (await unwrap(client.POST('/api/v1/users', { body }))).id
        if (form.email || form.pin || kids != null || (watches && form.requests !== 'allowed') || !form.downloads || !form.server_ai || limits) {
          await unwrap(
            client.PATCH('/api/v1/users/{id}', {
              params: { path: { id } },
              body: { email: form.email || undefined, pin: form.pin || undefined, max_age: kids, requests: watches ? form.requests : undefined, downloads: form.downloads ? undefined : false, server_ai: form.server_ai ? undefined : false, ...limits },
            }),
          )
        }
      }
      if (watches) {
        await unwrap(client.PUT('/api/v1/users/{id}/libraries', { params: { path: { id } }, body: { library_ids: form.library_ids } }))
      }
      onSaved?.()
      onOpenChange(false)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const toggleLibrary = (id: number, on: boolean) => set({ library_ids: on ? [...form.library_ids, id] : form.library_ids.filter((l) => l !== id) })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="p-8 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-xl">{user ? `Edit ${user.display_name}` : 'Add a person'}</DialogTitle>
          <DialogDescription>
            {isRemote
              ? `${user?.display_name} signs in on ${user?.home_name}. You can change the name shown here and what they see.`
              : user
                ? 'Change their details, what they can do, or their password.'
                : 'They’ll sign in with this username and password.'}
          </DialogDescription>
        </DialogHeader>
        <form id="user-form" className="flex flex-col gap-5 py-2" onSubmit={(e) => void save(e)}>
          {user && <AvatarPicker name={user.display_name} seed={user.uid} url={avatarUrl} endpoint={`/api/v1/users/${user.id}/avatar`} onChanged={() => void avatarChanged()} />}
          <div className="flex flex-col gap-2">
            <Label htmlFor="user-name">Name</Label>
            <Input id="user-name" value={form.display_name} onChange={(e) => set({ display_name: e.target.value })} required maxLength={100} className="h-11" />
          </div>
          {!user && (
            <div className="flex flex-col gap-2">
              <Label htmlFor="user-username">Username</Label>
              <Input
                id="user-username"
                value={form.username}
                onChange={(e) => set({ username: e.target.value })}
                required
                pattern="[A-Za-z0-9._\-]{1,64}"
                title="Letters, digits, dots, dashes or underscores"
                autoComplete="off"
                className="h-11"
              />
            </div>
          )}
          {!isRemote && (
            <div className="flex flex-col gap-2">
              <Label htmlFor="user-email">
                Email <span className="font-normal text-muted-foreground">(optional)</span>
              </Label>
              <Input id="user-email" value={form.email} onChange={(e) => set({ email: e.target.value })} type="email" maxLength={254} autoComplete="off" className="h-11" />
            </div>
          )}
          {!isRemote && (
            <div className="flex flex-col gap-2">
              <Label htmlFor="user-password">{user ? 'New password (optional)' : 'Password'}</Label>
              <Input
                id="user-password"
                value={form.password}
                onChange={(e) => set({ password: e.target.value })}
                type="password"
                required={!user}
                minLength={8}
                autoComplete="new-password"
                className="h-11"
              />
            </div>
          )}
          {(canChangeRole || !user) && (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 text-sm font-medium">What they can do</legend>
              <label className={cn('flex cursor-pointer items-start gap-3 rounded-md border p-4', form.role === 'user' && 'border-primary')}>
                <input type="radio" value="user" checked={form.role === 'user'} onChange={() => set({ role: 'user' })} className="mt-1 accent-[var(--primary)]" />
                <span>
                  <span className="font-medium">Watch</span>
                  <span className="block text-sm text-muted-foreground">Sees the libraries you pick below.</span>
                </span>
              </label>
              <label className={cn('flex cursor-pointer items-start gap-3 rounded-md border p-4', form.role === 'admin' && 'border-primary')}>
                <input type="radio" value="admin" checked={form.role === 'admin'} onChange={() => set({ role: 'admin' })} className="mt-1 accent-[var(--primary)]" />
                <span>
                  <span className="font-medium">Manage</span>
                  <span className="block text-sm text-muted-foreground">Sees everything and can manage the server, libraries and people.</span>
                </span>
              </label>
            </fieldset>
          )}
          {watches && (
            <fieldset className="flex flex-col gap-1">
              <legend className="mb-2 text-sm font-medium">Libraries they can see</legend>
              {!libraries.length && <p className="text-sm text-muted-foreground">No libraries yet.</p>}
              {libraries.map((library) => (
                <label key={library.id} className="flex cursor-pointer items-center gap-3 rounded-md px-1 py-2">
                  <input
                    type="checkbox"
                    value={library.id}
                    checked={form.library_ids.includes(library.id)}
                    onChange={(e) => toggleLibrary(library.id, e.target.checked)}
                    className="size-4 accent-[var(--primary)]"
                  />
                  {library.name}
                </label>
              ))}
            </fieldset>
          )}
          {watches && (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 text-sm font-medium">Kids profile</legend>
              <div className="flex flex-wrap gap-2">
                {ageLimits.map((limit) => (
                  <label key={String(limit.value)} className={pill}>
                    <input type="radio" value={String(limit.value)} checked={form.max_age === limit.value} onChange={() => set({ max_age: limit.value })} className="sr-only" />
                    {limit.label}
                  </label>
                ))}
              </div>
              <p className="text-sm text-muted-foreground">
                Kids only see movies and shows rated for their age, and appear on shared screens without a PIN. Unrated movies and shows stay hidden from them.
              </p>
            </fieldset>
          )}
          {watches && (
            <fieldset className="flex flex-col gap-4">
              <legend className="mb-2 text-sm font-medium">Tags and viewing hours</legend>
              <ParentalLimits value={form.limits} onChange={(limits) => set({ limits })} />
            </fieldset>
          )}
          {watches && (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 text-sm font-medium">Requests</legend>
              <div className="flex flex-wrap gap-2">
                {requestChoices.map((choice) => (
                  <label key={choice.value} className={pill}>
                    <input type="radio" value={choice.value} checked={form.requests === choice.value} onChange={() => set({ requests: choice.value })} className="sr-only" />
                    {choice.label}
                  </label>
                ))}
              </div>
              <p className="text-sm text-muted-foreground">
                {
                  {
                    none: 'They can’t ask for movies, shows or music.',
                    allowed: 'They can ask for movies, shows and music. You accept or refuse each request.',
                    auto: 'What they ask for is added to Wanted right away and downloaded.',
                  }[form.requests]
                }
              </p>
            </fieldset>
          )}
          {!isOwner && (
            <div className="flex flex-col gap-2">
              <label className="flex cursor-pointer items-start gap-3">
                <Switch checked={form.downloads} onCheckedChange={(downloads) => set({ downloads })} className="mt-0.5" aria-describedby="user-downloads-note" />
                <span className="text-sm font-medium">Can download media</span>
              </label>
              <p id="user-downloads-note" className="text-sm text-muted-foreground">
                {serverDownloads === false
                  ? 'Downloads are off on this server. Turn them on in Server settings.'
                  : isRemote
                    ? 'They can save titles from this server to their devices. Friends can’t unless you allow it.'
                    : 'They can save movies, episodes and music to their devices.'}
              </p>
            </div>
          )}
          {!isOwner && form.role !== 'admin' && (
            <div className="flex flex-col gap-2">
              <label className="flex cursor-pointer items-start gap-3">
                <Switch checked={form.server_ai} onCheckedChange={(server_ai) => set({ server_ai })} className="mt-0.5" aria-describedby="user-server-ai-note" />
                <span className="text-sm font-medium">Can use this server’s AI models</span>
              </label>
              <p id="user-server-ai-note" className="text-sm text-muted-foreground">
                {form.server_ai
                  ? 'Their assistant can answer with the models you set up for everyone.'
                  : 'Their assistant answers only with a model they add themselves, in Settings → AI assistant.'}
              </p>
            </div>
          )}
          {!isRemote && (
            <div className="flex flex-col gap-2">
              <Label htmlFor="user-pin">{user?.has_pin ? 'New PIN for shared screens (optional)' : 'PIN for shared screens (optional)'}</Label>
              <Input
                id="user-pin"
                value={form.pin}
                onChange={(e) => set({ pin: e.target.value })}
                type="password"
                inputMode="numeric"
                pattern="[0-9]{4,8}"
                title="4 to 8 digits"
                autoComplete="off"
                className="h-11 w-48"
              />
              <p className="text-sm text-muted-foreground">Lets them switch to their profile on the living-room TV with this PIN.</p>
            </div>
          )}
        </form>
        {error && (
          <p className="text-sm text-danger" role="alert">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <SaveButton form="user-form" state={saving ? 'saving' : 'idle'}>
            {user ? 'Save' : 'Add person'}
          </SaveButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
