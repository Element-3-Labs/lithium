import type { Schemas } from '@lithium/api-client'
import { expiresIn, inviteLink, unwrap } from '@lithium/core'
import { Check, Copy } from 'lucide-react'
import { type FormEvent, type MouseEvent, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { copyText } from '@/lib/clipboard'
import { api } from '@/lib/connection'
import { entry } from '@/lib/servers'
import { libraries as libraryStore, refreshLibraries, useLibraries } from '@/lib/libraries'
import { useServerKey } from '@/lib/serverPaths'
import { cn } from '@/lib/utils'

const durations = [
  { days: 1, label: '1 day' },
  { days: 7, label: '1 week' },
  { days: 30, label: '30 days' },
]
const pill =
  'cursor-pointer rounded-full border px-4 py-2 text-sm has-[:checked]:border-primary has-[:checked]:bg-surface-raised has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-ring'
const fresh = () => ({ role: 'user' as 'user' | 'admin', library_ids: libraryStore.list.get().map((l) => l.id), expires_in_days: 7, note: '' })

/** Creates an invite link: what the person can do, which libraries, how long the link works. */
export default function InviteDialog({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange: (open: boolean) => void; onCreated?: () => void }) {
  const key = useServerKey()
  const libraries = useLibraries().libraries.filter((l) => l.server === key)
  const [form, setForm] = useState(fresh)
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }))
  const [link, setLink] = useState('')
  /** For a friend with their own Lithium server; empty for admin invites. */
  const [friendLink, setFriendLink] = useState('')
  const [friendCopied, setFriendCopied] = useState(false)
  const [expiresAt, setExpiresAt] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [copied, setCopied] = useState(false)
  const linkInput = useRef<HTMLInputElement>(null)

  const [wasOpen, setWasOpen] = useState(false)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      setForm(fresh())
      setLink('')
      setFriendLink('')
      setError('')
      setCopied(false)
      setFriendCopied(false)
    }
  }
  useEffect(() => {
    if (!open || libraryStore.loaded.get()) return
    void refreshLibraries(key).then(() => set({ library_ids: libraryStore.list.get().filter((l) => l.server === key).map((l) => l.id) }))
  }, [open])

  async function create(event: FormEvent) {
    event.preventDefault()
    setSaving(true)
    setError('')
    try {
      const invite: Schemas['Invite'] = await unwrap(
        api().POST('/api/v1/invites', {
          body: { ...form, library_ids: form.role === 'admin' ? [] : form.library_ids, note: form.note.trim() || undefined },
        }),
      )
      // App mode: the link must point at the server, not at the app's own origin.
      setLink(inviteLink(entry()?.url || window.location.origin, invite.code ?? ''))
      setFriendLink(form.role === 'user' ? (invite.friend_link ?? '') : '')
      setExpiresAt(invite.expires_at)
      onCreated?.()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  async function copyFriend(event: MouseEvent<HTMLButtonElement>) {
    const input = event.currentTarget.parentElement?.querySelector('input') ?? undefined
    const ok = await copyText(friendLink, input)
    setFriendCopied(ok)
    if (!ok) toast('Link selected. Press Ctrl+C (or ⌘C) to copy it.')
  }

  async function copy() {
    const ok = await copyText(link, linkInput.current)
    setCopied(ok)
    if (!ok) toast('Link selected. Press Ctrl+C (or ⌘C) to copy it.')
  }

  const toggleLibrary = (id: number, on: boolean) => set({ library_ids: on ? [...form.library_ids, id] : form.library_ids.filter((l) => l !== id) })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="p-8 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-xl">{link ? 'Send this link' : 'Invite someone'}</DialogTitle>
          <DialogDescription>
            {link
              ? `Whoever opens it picks their own username and password. It works once, and ${expiresIn(expiresAt).toLowerCase()}.`
              : 'You get a link to send them. They choose their own username and password.'}
          </DialogDescription>
        </DialogHeader>

        {link ? (
          <div className="flex flex-col gap-3 py-2">
            <Label htmlFor="invite-link">Invite link</Label>
            <div className="flex gap-3">
              <Input id="invite-link" ref={linkInput} value={link} readOnly className="h-11 font-mono text-sm" onFocus={(e) => e.target.select()} />
              <Button className="h-11" onClick={() => void copy()}>
                {copied ? <Check /> : <Copy />} {copied ? 'Copied' : 'Copy'}
              </Button>
            </div>
            <p className="text-sm text-muted-foreground">For people at home: it opens this server’s address in a browser.</p>
            {friendLink && (
              <>
                <Label htmlFor="friend-link" className="mt-4">
                  Or, for a friend with their own Lithium server
                </Label>
                <div className="flex gap-3">
                  <Input id="friend-link" value={friendLink} readOnly className="h-11 font-mono text-sm" onFocus={(e) => e.target.select()} />
                  <Button variant="secondary" className="h-11" onClick={(e) => void copyFriend(e)}>
                    {friendCopied ? <Check /> : <Copy />} {friendCopied ? 'Copied' : 'Copy'}
                  </Button>
                </div>
                <p className="text-sm text-muted-foreground">They paste it in Settings → Shared with me on their own server, and keep their own account. Either link works once.</p>
              </>
            )}
          </div>
        ) : (
          <form id="invite-form" className="flex flex-col gap-6 py-2" onSubmit={(e) => void create(e)}>
            <div className="flex flex-col gap-2">
              <Label htmlFor="invite-note">
                Who is it for? <span className="font-normal text-muted-foreground">(optional)</span>
              </Label>
              <Input id="invite-note" value={form.note} onChange={(e) => set({ note: e.target.value })} maxLength={100} placeholder="Sam" autoComplete="off" className="h-11" />
            </div>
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
                  <span className="block text-sm text-muted-foreground">Sees everything and can manage libraries and people.</span>
                </span>
              </label>
            </fieldset>
            {form.role === 'user' && (
              <fieldset className="flex flex-col gap-1">
                <legend className="mb-2 text-sm font-medium">Libraries they’ll see</legend>
                {!libraries.length && <p className="text-sm text-muted-foreground">You have no libraries yet. You can share them later from each library’s menu.</p>}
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
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 text-sm font-medium">Link works for</legend>
              <div className="flex flex-wrap gap-2">
                {durations.map((d) => (
                  <label key={d.days} className={pill}>
                    <input type="radio" value={d.days} checked={form.expires_in_days === d.days} onChange={() => set({ expires_in_days: d.days })} className="sr-only" />
                    {d.label}
                  </label>
                ))}
              </div>
            </fieldset>
          </form>
        )}

        {error && (
          <p className="text-sm text-danger" role="alert">
            {error}
          </p>
        )}
        <DialogFooter>
          {link ? (
            <Button onClick={() => onOpenChange(false)}>Done</Button>
          ) : (
            <>
              <Button variant="ghost" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit" form="invite-form" disabled={saving}>
                Create link
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
