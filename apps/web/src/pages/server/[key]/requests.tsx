import type { Schemas } from '@lithium/api-client'
import { formatDateTime, plural, unwrap } from '@lithium/core'
import { Check, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import RequestCover from '@/components/RequestCover'
import UserAvatar from '@/components/UserAvatar'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { api } from '@/lib/connection'
import { useEvents } from '@/lib/events'
import { useTitle } from '@/lib/head'
import { useLibraries } from '@/lib/libraries'
import { Link } from '@/lib/nav'
import { REQUEST_STATE, titlePath } from '@/lib/requests'
import { serverPath, useServerKey } from '@/lib/serverPaths'
import { cn } from '@/lib/utils'
import { LIBRARY_KIND, type WantedKind } from '@/lib/wanted'
import Choice from '@/components/Choice'

type TitleRequest = Schemas['TitleRequest']
const NOUN: Record<string, string> = { movie: 'Movie', show: 'Show', album: 'Album', artist: 'Artist' }
/** The library kind a request goes to: an artist's albums go to music. */
const wantedKind = (kind: string) => (kind === 'artist' ? 'album' : kind) as WantedKind

/** What people asked for on this server: accept (it becomes wanted, an artist followed) or refuse with a reason. */
export default function Page() {
  useTitle('Requests · Lithium')
  const key = useServerKey()
  const [requests, setRequests] = useState<TitleRequest[] | null>(null)
  const [accepting, setAccepting] = useState<TitleRequest | null>(null)
  const [refusing, setRefusing] = useState<TitleRequest | null>(null)

  async function load() {
    setRequests(await unwrap(api().GET('/api/v1/requests', { params: { query: { scope: 'all' } } })))
  }
  useEffect(() => {
    void load()
  }, [key])
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  useEvents((event) => {
    if (event.server !== key || !(event.type === 'request.changed' || event.type === 'wanted.changed' || event.type.startsWith('download.'))) return
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void load(), 600)
  })

  async function acceptNow(request: TitleRequest) {
    try {
      const done = await unwrap(api().POST('/api/v1/requests/{id}/accept', { params: { path: { id: request.id } }, body: {} }))
      void load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const pending = requests?.filter((r) => r.state === 'pending') ?? []
  const decided = requests?.filter((r) => r.state !== 'pending') ?? []

  return (
    <div className="flex flex-col gap-10">
      <header>
        <h2 className="text-2xl font-semibold tracking-tight">Requests</h2>
        <p className="mt-2 text-muted-foreground">
          {requests === null
            ? 'Looking…'
            : pending.length
              ? `${plural(pending.length, 'request')} waiting for your answer.`
              : 'Nothing waiting. People’s requests appear here; you set who may ask in Users.'}
        </p>
      </header>

      {requests === null ? (
        <div className="flex flex-col gap-3">
          {[1, 2].map((n) => (
            <Skeleton key={n} className="h-32 rounded-xl" />
          ))}
        </div>
      ) : (
        pending.length > 0 && (
          <ul className="flex flex-col gap-3" aria-label="Waiting">
            {pending.map((r) => (
              <li key={r.id} className="flex flex-wrap items-start gap-5 rounded-xl bg-surface p-5">
                <RequestCover url={r.poster_url} kind={r.kind} className="w-16" />
                <div className="flex min-w-60 flex-1 flex-col gap-1">
                  <p className="font-medium">
                    {r.title} {r.year && <span className="font-normal text-muted-foreground">{r.year}</span>}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {NOUN[r.kind]}
                    {r.artist && ` · ${r.artist}`}
                  </p>
                  <p className="mt-1 flex items-center gap-2 text-sm">
                    <UserAvatar name={r.user_name} seed={r.user_id} url={r.user_avatar_url} size="xs" server={key} />
                    <span>
                      {r.user_name} · <time dateTime={r.created_at}>{formatDateTime(r.created_at)}</time>
                    </span>
                  </p>
                  {r.message && <p className="mt-1 max-w-prose text-sm">“{r.message}”</p>}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button onClick={() => void acceptNow(r)}>
                    <Check /> Accept
                  </Button>
                  <Button variant="secondary" onClick={() => setAccepting(r)}>
                    Accept…
                  </Button>
                  <Button variant="ghost" onClick={() => setRefusing(r)}>
                    <X /> Refuse
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )
      )}

      {decided.length > 0 && (
        <section aria-labelledby="answered" className="flex flex-col gap-3">
          <h3 id="answered" className="text-lg font-semibold">
            Answered
          </h3>
          <ul className="flex flex-col gap-1">
            {decided.map((r) => (
              <li key={r.id} className="flex items-center gap-4 rounded-lg px-2 py-2">
                <RequestCover url={r.poster_url} kind={r.kind} className="w-10" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate">
                    {r.item_id ? (
                      <Link to={titlePath(key, r.item_id)} className="hover:underline">
                        {r.title}
                      </Link>
                    ) : r.wanted_id ? (
                      <Link to={serverPath(key, `/wanted/${r.wanted_id}`)} className="hover:underline">
                        {r.title}
                      </Link>
                    ) : (
                      r.title
                    )}{' '}
                    {r.year && <span className="text-muted-foreground">{r.year}</span>}
                  </span>
                  <span className="block truncate text-sm text-muted-foreground">
                    {r.user_name} · <time dateTime={r.created_at}>{formatDateTime(r.created_at)}</time>
                    {r.reason && ` · “${r.reason}”`}
                  </span>
                </span>
                <span className={cn('shrink-0 text-sm', REQUEST_STATE[r.state].tone)}>{r.state === 'accepted' ? 'Accepted' : REQUEST_STATE[r.state].label}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {accepting && <AcceptDialog request={accepting} onClose={() => setAccepting(null)} onDone={() => void load()} />}
      {refusing && <RefuseDialog request={refusing} onClose={() => setRefusing(null)} onDone={() => void load()} />}
    </div>
  )
}

/** Accept with a chosen library, quality and (shows) episodes or (artists) albums. */
function AcceptDialog({ request, onClose, onDone }: { request: TitleRequest; onClose: () => void; onDone: () => void }) {
  const key = useServerKey()
  const libraries = useLibraries().libraries.filter((l) => l.server === key && l.kind === LIBRARY_KIND[wantedKind(request.kind)])
  const [libraryId, setLibraryId] = useState<number | null>(libraries[0]?.id ?? null)
  const [profiles, setProfiles] = useState<Schemas['QualityProfile'][]>([])
  const [profileId, setProfileId] = useState<number | null>(null)
  const [monitor, setMonitor] = useState<'all' | 'future' | 'none'>('all')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    void unwrap(api().GET('/api/v1/quality-profiles'))
      .then(setProfiles)
      .catch(() => setProfiles([]))
  }, [])
  useEffect(() => {
    if (libraryId == null && libraries[0]) setLibraryId(libraries[0].id)
  }, [libraries.length])
  const libraryProfile = profiles.find((p) => p.id === libraries.find((l) => l.id === libraryId)?.quality_profile_id)

  async function accept() {
    if (libraryId == null) return
    setSaving(true)
    setError('')
    try {
      const done = await unwrap(
        api().POST('/api/v1/requests/{id}/accept', {
          params: { path: { id: request.id } },
          body: { library_id: libraryId, quality_profile_id: profileId, monitor },
        }),
      )
      onDone()
      onClose()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="p-8 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-xl">Accept {request.title}</DialogTitle>
          <DialogDescription>
            {request.kind === 'artist' ? `Their albums go on the wanted list for ${request.user_name}, and new ones as they come out.` : `It goes on the wanted list for ${request.user_name}.`}
          </DialogDescription>
        </DialogHeader>
        <form
          id="accept-form"
          className="flex flex-col gap-5"
          onSubmit={(e) => {
            e.preventDefault()
            void accept()
          }}
        >
          <div className="flex flex-col gap-2">
            <Label htmlFor="accept-library">Library</Label>
            {!libraries.length ? (
              <p className="text-sm text-danger">Add a {{ movie: 'Movies', show: 'TV Shows', album: 'Music' }[wantedKind(request.kind)]} library first.</p>
            ) : (
              <Choice id="accept-library" value={String(libraryId ?? '')} onChange={(v) => setLibraryId(Number(v))} options={libraries.map((l) => ({ value: String(l.id), label: l.name }))} />
            )}
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="accept-profile">Quality</Label>
            <Choice
              id="accept-profile"
              value={String(profileId ?? '')}
              onChange={(v) => setProfileId(v ? Number(v) : null)}
              options={[{ value: '', label: `Library default${libraryProfile ? ` (${libraryProfile.name})` : ''}` }, ...profiles.map((p) => ({ value: String(p.id), label: p.name }))]}
            />
          </div>
          {request.kind === 'show' && (
            <div className="flex flex-col gap-2">
              <Label htmlFor="accept-monitor">Episodes to get</Label>
              <Choice
                id="accept-monitor"
                value={monitor}
                onChange={(v) => setMonitor(v as typeof monitor)}
                options={[
                  { value: 'all', label: 'All episodes' },
                  { value: 'future', label: 'Only new episodes, from now on' },
                  { value: 'none', label: 'None for now' },
                ]}
              />
            </div>
          )}
          {request.kind === 'artist' && (
            <div className="flex flex-col gap-2">
              <Label htmlFor="accept-monitor">Albums to get</Label>
              <Choice
                id="accept-monitor"
                value={monitor}
                onChange={(v) => setMonitor(v as typeof monitor)}
                options={[
                  { value: 'all', label: 'All their albums' },
                  { value: 'future', label: 'Only new albums, from now on' },
                ]}
              />
            </div>
          )}
        </form>
        {error && (
          <p className="text-sm text-danger" role="alert">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="accept-form" disabled={saving || libraryId == null}>
            Accept
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Refuse, with an optional reason the requester reads. */
function RefuseDialog({ request, onClose, onDone }: { request: TitleRequest; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  async function refuse() {
    setSaving(true)
    setError('')
    try {
      await unwrap(api().POST('/api/v1/requests/{id}/refuse', { params: { path: { id: request.id } }, body: { reason: reason.trim() || undefined } }))
      onDone()
      onClose()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="p-8 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-xl">Refuse {request.title}</DialogTitle>
          <DialogDescription>{request.user_name} sees that it was refused, with your reason if you give one.</DialogDescription>
        </DialogHeader>
        <form
          id="refuse-form"
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            void refuse()
          }}
        >
          <Label htmlFor="refuse-reason">
            Reason <span className="font-normal text-muted-foreground">(optional)</span>
          </Label>
          <Textarea
            id="refuse-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={500}
            rows={3}
            placeholder="Already on another server, not in a good enough quality…"
          />
        </form>
        {error && (
          <p className="text-sm text-danger" role="alert">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="refuse-form" variant="destructive" disabled={saving}>
            Refuse
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
