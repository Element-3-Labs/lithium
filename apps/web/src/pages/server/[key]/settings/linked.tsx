import type { Schemas } from '@lithium/api-client'
import { expiresIn, plural, timeAgo, unwrap } from '@lithium/core'
import { Check, Copy, Server } from 'lucide-react'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import ServerSettingsLayout from '@/components/ServerSettingsLayout'
import SaveButton from '@/components/SaveButton'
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
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { useSaving } from '@/hooks/useSaving'
import { copyText } from '@/lib/clipboard'
import { api } from '@/lib/connection'
import { useTitle } from '@/lib/head'
import { refreshLibraries, useLibraries } from '@/lib/libraries'
import { Link } from '@/lib/nav'
import { formatBitrate } from '@/lib/overview'
import { useServerKey } from '@/lib/serverPaths'
import { cn } from '@/lib/utils'

type Terms = { library_ids: number[]; max_streams: number | null; max_bitrate: number | null; can_copy: boolean }
type ServerLink = Schemas['ServerLink']
type Linked = Schemas['Link']
type Libraries = ReturnType<typeof useVideoLibraries>
/** A linked server: what it shares with this one, and what it sees here. */
type Peer = { key: string; name: string; link?: Linked; share?: ServerLink }

const STREAMS = [null, 1, 2, 4]
const BITRATES = [null, 20_000_000, 8_000_000, 4_000_000]
const pill =
  'cursor-pointer rounded-full border px-4 py-2 text-sm has-[:checked]:border-primary has-[:checked]:bg-surface-raised has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-ring'
const fail = (e: unknown) => toast.error((e as Error).message)

/** The servers linked to this one, each with what it shares and what it sees here; and linking another. */
export default function Page() {
  useTitle('Linked servers · Lithium')
  const key = useServerKey()
  const libraries = useVideoLibraries()
  const [links, setLinks] = useState<Linked[] | null>(null)
  const [shares, setShares] = useState<ServerLink[]>([])
  const load = () =>
    Promise.all([unwrap(api().GET('/api/v1/linked-servers')), unwrap(api().GET('/api/v1/server-links'))])
      .then(([from, to]) => (setLinks(from), setShares(to)))
      .catch(fail)
  useEffect(() => void load(), [])
  const changed = () => {
    void load()
    void refreshLibraries(key)
  }

  const peers: Peer[] = (links ?? []).map((link) => ({ key: link.server_key, name: link.server_name, link, share: shares.find((s) => s.server_key === link.server_key) }))
  for (const share of shares) if (!peers.some((p) => p.key === share.server_key)) peers.push({ key: share.server_key, name: share.name, share })
  peers.sort((a, b) => a.name.localeCompare(b.name))
  return (
    <ServerSettingsLayout
      title="Linked servers"
      description="Link with a friend’s Lithium server, and each of you picks the libraries the other sees. Their titles join your libraries, and your people play them like your own, with their progress kept here. Link only with people you trust."
    >
      {links && (
        <div className="flex flex-col gap-12">
          {peers.length > 0 && (
            <ul className="flex flex-col gap-4" aria-label="Linked servers">
              {peers.map((peer) => (
                <PeerCard key={peer.key} peer={peer} libraries={libraries} onChange={changed} />
              ))}
            </ul>
          )}
          <Paste libraries={libraries} onLinked={changed} />
          <Codes libraries={libraries} />
          <DirectAddress />
        </div>
      )}
    </ServerSettingsLayout>
  )
}

/** The video libraries of this server, the ones a link can share or show into. */
function useVideoLibraries() {
  const key = useServerKey()
  const { libraries, loaded } = useLibraries()
  useEffect(() => {
    if (!loaded) void refreshLibraries(key)
  }, [loaded])
  return libraries.filter((l) => l.server === key && l.source === 'folders' && ['movies', 'shows', 'other', 'music'].includes(l.kind))
}

// ---- A linked server ----

const STATUS: Record<string, string> = { active: 'Linked', unreachable: 'Not reachable now', removed: 'Its admin removed the link' }

function PeerCard({ peer, libraries, onChange }: { peer: Peer; libraries: Libraries; onChange: () => void }) {
  const { link, share, name } = peer
  const [syncing, setSyncing] = useState(false)
  const [asking, setAsking] = useState(false)
  const ok = !link || link.status === 'active'

  async function sync() {
    if (!link) return
    setSyncing(true)
    try {
      await unwrap(api().POST('/api/v1/linked-servers/{id}/sync', { params: { path: { id: link.id } } }))
      onChange()
    } catch (e) {
      fail(e)
    } finally {
      setSyncing(false)
    }
  }

  async function remove() {
    try {
      if (link) await unwrap(api().DELETE('/api/v1/linked-servers/{id}', { params: { path: { id: link.id } } }))
      else if (share) await unwrap(api().DELETE('/api/v1/server-links/{id}', { params: { path: { id: share.id } } }))
      onChange()
    } catch (e) {
      fail(e)
    }
  }

  return (
    <li className="rounded-lg bg-background px-5 py-4" aria-label={name}>
      <div className="flex items-start gap-4">
        <Server className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden />
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-medium">{name}</h3>
          <p className="mt-1 flex items-start gap-2 text-sm" aria-live="polite">
            <span aria-hidden className={cn('mt-1.5 size-2 flex-none rounded-full', ok ? 'bg-success' : 'bg-danger')} />
            <span className={cn('min-w-0 break-words', ok ? 'text-muted-foreground' : 'text-danger')}>
              {link ? (STATUS[link.status] ?? link.status) : 'Linked'}
              {link?.error && !ok && ` · ${link.error}`}
              {link?.checked_at && ` · checked ${timeAgo(link.checked_at)}`}
            </span>
          </p>
        </div>
      </div>
      {link?.status !== 'removed' && (
        <div className="mt-5 flex flex-col gap-6">
          <Theirs peer={peer} libraries={libraries} onChange={onChange} />
          <Ours peer={peer} libraries={libraries} onChange={onChange} />
        </div>
      )}
      <div className="mt-5 flex flex-wrap gap-2">
        {link && link.status !== 'removed' && (
          <Button variant="secondary" size="sm" disabled={syncing} onClick={() => void sync()}>
            {syncing ? 'Checking…' : 'Check now'}
          </Button>
        )}
        <Button variant="ghost" size="sm" className="text-danger hover:text-danger" onClick={() => (link?.status === 'removed' ? void remove() : setAsking(true))}>
          {link?.status === 'removed' ? 'Remove from this list' : 'Unlink'}
        </Button>
      </div>
      <AlertDialog open={asking} onOpenChange={(v) => !v && setAsking(false)}>
        <AlertDialogContent className="p-8">
          <AlertDialogHeader>
            <AlertDialogTitle>Unlink {name}?</AlertDialogTitle>
            <AlertDialogDescription>Its titles leave this server, and yours leave it. Both servers stop sharing with each other.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep the link</AlertDialogCancel>
            <AlertDialogAction className="bg-danger text-destructive-foreground hover:bg-danger/90" onClick={() => void remove()}>
              Unlink
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  )
}

/** What it shares with this server, and where each library shows here. */
function Theirs({ peer: { name, link }, libraries, onChange }: { peer: Peer; libraries: Libraries; onChange: () => void }) {
  async function place(library: Linked['libraries'][number], value: string) {
    const body = value === 'new' ? { new: true } : { target_library_id: value === 'none' ? null : Number(value) }
    try {
      await unwrap(api().PUT('/api/v1/linked-servers/{id}/libraries/{library}', { params: { path: { id: link!.id, library: library.id } }, body }))
      onChange()
    } catch (e) {
      fail(e)
    }
  }

  return (
    <section aria-label={`${name} shares with you`}>
      <h4 className="mb-3 text-sm font-semibold">{name} shares with you</h4>
      {!link && <p className="text-sm text-muted-foreground">Nothing yet: {name} needs to update Lithium to share its libraries too.</p>}
      {link && !link.libraries.length && <p className="text-sm text-muted-foreground">Nothing yet. Its admin picks the libraries.</p>}
      {link && link.libraries.length > 0 && (
        <>
          <div className="flex flex-col gap-3">
            {link.libraries.map((library) => {
              const id = `place-${link.id}-${library.id}`
              return (
                <div key={library.id} className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <label htmlFor={id} className="min-w-32 flex-1 text-sm">
                    <span className="font-medium">{library.name}</span>
                    <span className="block text-muted-foreground">{library.target_library_id == null ? 'Not shown' : `${plural(library.titles, library.kind === 'music' ? 'album' : 'title')} here`}</span>
                  </label>
                  <Select value={library.target_library_id == null ? 'none' : String(library.target_library_id)} onValueChange={(v) => void place(library, v)}>
                    <SelectTrigger id={id} className="w-48" aria-label={`Where ${library.name} shows`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Not shown</SelectItem>
                      {libraries
                        .filter((l) => l.kind === library.kind)
                        .map((l) => (
                          <SelectItem key={l.id} value={String(l.id)}>
                            In {l.name}
                          </SelectItem>
                        ))}
                      <SelectItem value="new">In a new library</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              )
            })}
          </div>
          <p className="mt-3 text-sm text-muted-foreground">{link.address ? `Streams come from ${link.address}.` : 'Streams come through this server.'}</p>
        </>
      )}
    </section>
  )
}

// ---- Linking another ----

/** Links with the code another server's admin made, and picks what that server sees here. */
function Paste({ libraries, onLinked }: { libraries: Libraries; onLinked: () => void }) {
  const nothing: Terms = { library_ids: [], max_streams: 2, max_bitrate: null, can_copy: false }
  const [pasted, setPasted] = useState('')
  const [terms, setTerms] = useState(nothing)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function add(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      // Nothing picked: a server linked before keeps what it sees.
      await unwrap(api().POST('/api/v1/linked-servers', { body: { link: pasted.trim(), ...(terms.library_ids.length ? terms : {}) } }))
      setPasted('')
      setTerms(nothing)
      onLinked()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-labelledby="paste">
      <h3 id="paste" className="text-lg font-semibold">
        Link with their code
      </h3>
      <p className="mt-1 mb-5 text-sm text-muted-foreground">The other server’s admin makes a code and sends it to you.</p>
      <form className="flex flex-col gap-6" onSubmit={(e) => void add(e)}>
        <div className="flex flex-col gap-2">
          <Label htmlFor="link-code">Link code from the other server</Label>
          <Input
            id="link-code"
            value={pasted}
            onChange={(e) => setPasted(e.target.value)}
            placeholder="lithium://link/…"
            autoComplete="off"
            spellCheck={false}
            className="h-11 font-mono text-sm"
            data-arrival
          />
        </div>
        {pasted.trim() && (
          <>
            <TermsFields terms={terms} set={setTerms} libraries={libraries} id="back" hint="Your side of the link. You can also pick them later." />
            <Button type="submit" className="self-start" disabled={busy}>
              {busy ? 'Linking…' : 'Link'}
            </Button>
          </>
        )}
      </form>
      {error && (
        <p className="mt-3 text-sm text-danger" role="alert">
          {error}
        </p>
      )}
    </section>
  )
}

/** Codes this server made, and making one. */
function Codes({ libraries }: { libraries: Libraries }) {
  const [codes, setCodes] = useState<Schemas['ServerLinkCode'][]>([])
  const [making, setMaking] = useState(false)
  const load = () => unwrap(api().GET('/api/v1/server-links/codes')).then(setCodes).catch(fail)
  useEffect(() => void load(), [])

  async function revoke(id: number) {
    try {
      await unwrap(api().DELETE('/api/v1/invites/{id}', { params: { path: { id } } }))
      await load()
    } catch (e) {
      fail(e)
    }
  }

  const name = (id: number) => libraries.find((l) => l.id === id)?.name ?? `Library ${id}`
  return (
    <section aria-labelledby="codes">
      <h3 id="codes" className="text-lg font-semibold">
        Or send them yours
      </h3>
      <p className="mt-1 mb-5 text-sm text-muted-foreground">Pick what they see, and they pick what you see when they paste it. You see what plays, never who watches.</p>
      {codes.length > 0 && (
        <ul className="mb-6 flex flex-col gap-2">
          {codes.map((code) => (
            <li key={code.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg bg-background px-5 py-3 text-sm">
              <span className="min-w-0 flex-1">
                Link code, unused · {code.library_ids.map(name).join(', ')} · {expiresIn(code.expires_at).toLowerCase()}
              </span>
              <Button variant="ghost" size="sm" onClick={() => void revoke(code.id)}>
                Revoke
              </Button>
            </li>
          ))}
        </ul>
      )}
      {making ? (
        <MakeCode libraries={libraries} onDone={() => (setMaking(false), void load())} />
      ) : (
        <Button variant="secondary" onClick={() => setMaking(true)}>
          Make a code
        </Button>
      )}
    </section>
  )
}

/** Which libraries, how many streams at once, how much bitrate, and whether files, a linked server gets. */
function TermsFields({ terms, set, libraries, id, hint }: { terms: Terms; set: (t: Terms) => void; libraries: Libraries; id: string; hint?: string }) {
  return (
    <>
      <fieldset className="flex flex-col gap-1">
        <legend className="mb-2 text-sm font-medium">Your libraries they see</legend>
        {hint && <p className="mb-1 text-sm text-muted-foreground">{hint}</p>}
        {!libraries.length && <p className="text-sm text-muted-foreground">No library on folders yet.</p>}
        {libraries.map((library) => (
          <label key={library.id} className="flex cursor-pointer items-center gap-3 rounded-md px-1 py-2">
            <input
              type="checkbox"
              checked={terms.library_ids.includes(library.id)}
              onChange={(e) => set({ ...terms, library_ids: e.target.checked ? [...terms.library_ids, library.id] : terms.library_ids.filter((l) => l !== library.id) })}
              className="size-4 accent-[var(--primary)]"
            />
            {library.name}
          </label>
        ))}
      </fieldset>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">Streams at once</legend>
        <div className="flex flex-wrap gap-2">
          {STREAMS.map((n) => (
            <label key={n ?? 0} className={pill}>
              <input type="radio" name={`${id}-streams`} checked={terms.max_streams === n} onChange={() => set({ ...terms, max_streams: n })} className="sr-only" />
              {n ?? 'No limit'}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">Quality of each stream</legend>
        <div className="flex flex-wrap gap-2">
          {BITRATES.map((b) => (
            <label key={b ?? 0} className={pill}>
              <input type="radio" name={`${id}-bitrate`} checked={terms.max_bitrate === b} onChange={() => set({ ...terms, max_bitrate: b })} className="sr-only" />
              {b ? `Up to ${formatBitrate(b).replace('.0', '')}` : 'Original'}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="flex items-center justify-between gap-4">
        <label htmlFor={`${id}-copy`} className="cursor-pointer text-sm">
          <span className="font-medium">They can download files to their server</span>
          <span className="block text-muted-foreground">The original files of the libraries they see. What they downloaded stays theirs, even once unlinked.</span>
        </label>
        <Switch id={`${id}-copy`} checked={terms.can_copy} onCheckedChange={(can_copy) => set({ ...terms, can_copy })} />
      </div>
    </>
  )
}

function MakeCode({ libraries, onDone }: { libraries: Libraries; onDone: () => void }) {
  const [terms, setTerms] = useState<Terms>({ library_ids: libraries.map((l) => l.id), max_streams: 2, max_bitrate: null, can_copy: false })
  const [link, setLink] = useState('')
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  async function make(event: FormEvent) {
    event.preventDefault()
    setError('')
    try {
      const code = await unwrap(api().POST('/api/v1/server-links/codes', { body: terms }))
      setLink(code.link ?? '')
    } catch (e) {
      setError((e as Error).message)
    }
  }

  async function copy() {
    const ok = await copyText(link, input.current)
    setCopied(ok)
    if (!ok) toast('Code selected. Press Ctrl+C (or ⌘C) to copy it.')
  }

  if (link)
    return (
      <div className="flex flex-col gap-3 rounded-lg bg-background p-5">
        <Label htmlFor="new-link-code">Send this code to the other server’s admin</Label>
        <div className="flex gap-3">
          <Input id="new-link-code" ref={input} value={link} readOnly className="h-11 font-mono text-sm" onFocus={(e) => e.target.select()} />
          <Button className="h-11" onClick={() => void copy()}>
            {copied ? <Check /> : <Copy />} {copied ? 'Copied' : 'Copy'}
          </Button>
        </div>
        <p className="text-sm text-muted-foreground">They paste it in their Linked servers. It works once, for a week.</p>
        <Button variant="secondary" className="self-start" onClick={onDone}>
          Done
        </Button>
      </div>
    )
  return (
    <form className="flex flex-col gap-6 rounded-lg bg-background p-5" onSubmit={(e) => void make(e)}>
      <TermsFields terms={terms} set={setTerms} libraries={libraries} id="new" />
      {error && (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" disabled={!terms.library_ids.length}>
          Make a link code
        </Button>
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

/** What it sees of this server, within which limits, and what it plays. */
function Ours({ peer: { name, link, share }, libraries, onChange }: { peer: Peer; libraries: Libraries; onChange: () => void }) {
  const key = useServerKey()
  const [editing, setEditing] = useState<Terms | null>(null)
  const saving = useSaving()

  async function save(event: FormEvent) {
    event.preventDefault()
    try {
      await saving.track(unwrap(api().PUT('/api/v1/server-links/{id}', { params: { path: { id: share!.id } }, body: editing! })))
      setEditing(null)
      onChange()
    } catch (e) {
      fail(e)
    }
  }

  const title = <h4 className="mb-3 text-sm font-semibold">You share with {name}</h4>
  if (!share || (link && !link.two_way))
    return (
      <section aria-label={`You share with ${name}`}>
        {title}
        <p className="text-sm text-muted-foreground">Nothing yet: {name} needs to update Lithium to show your libraries.</p>
      </section>
    )
  const names = share.library_ids.map((id) => libraries.find((l) => l.id === id)?.name).filter(Boolean)
  return (
    <section aria-label={`You share with ${name}`}>
      {title}
      {editing ? (
        <form className="flex flex-col gap-6" onSubmit={(e) => void save(e)}>
          <TermsFields terms={editing} set={setEditing} libraries={libraries} id={`link-${share.id}`} />
          <div className="flex gap-2">
            <SaveButton state={saving.state} size="sm" />
            <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(null)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap items-start gap-4">
          <div className="min-w-32 flex-1">
            {names.length ? (
              <>
                <p className="text-sm font-medium">{names.join(', ')}</p>
                <p className="text-sm text-muted-foreground">
                  {share.max_streams ? `${share.max_streams} ${share.max_streams === 1 ? 'stream' : 'streams'} at once` : 'No stream limit'}
                  {share.max_bitrate ? ` · up to ${formatBitrate(share.max_bitrate)}` : ''}
                  {share.can_copy ? ' · can download files' : ''}
                </p>
                <p className="mt-1 text-sm">{share.streams ? `${share.streams} playing now` : <span className="text-muted-foreground">Nothing playing</span>}</p>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">Nothing: pick the libraries it sees.</p>
            )}
            {share.recent.length > 0 && (
              <p className="mt-1 text-sm text-muted-foreground">
                Lately:{' '}
                {share.recent.slice(0, 5).map((play, i) => (
                  <span key={`${play.item_id}-${play.at}`}>
                    {i > 0 && ', '}
                    <Link to={`/title/s-${encodeURIComponent(key)}-${play.item_id}`} className="text-foreground hover:underline">
                      {play.title}
                    </Link>
                    {play.copied && ' (downloaded)'}
                  </span>
                ))}
              </p>
            )}
          </div>
          <Button
            variant="secondary"
            size="sm"
            aria-label={`${names.length ? 'Change' : 'Choose'} what ${name} sees`}
            onClick={() => setEditing({ library_ids: share.library_ids, max_streams: share.max_streams ?? null, max_bitrate: share.max_bitrate ?? null, can_copy: share.can_copy })}
          >
            {names.length ? 'Change' : 'Choose libraries'}
          </Button>
        </div>
      )}
    </section>
  )
}

/** The HTTPS address linked servers' apps stream from; without it, their streams go through their own server. */
function DirectAddress() {
  const [address, setAddress] = useState<string | null>(null)
  const saving = useSaving()
  useEffect(() => void unwrap(api().GET('/api/v1/server-links/address')).then((a) => setAddress(a.address ?? '')).catch(fail), [])
  if (address === null) return null

  async function save(event: FormEvent) {
    event.preventDefault()
    try {
      const a = await saving.track(unwrap(api().PUT('/api/v1/server-links/address', { body: { address: address?.trim() || null } })))
      setAddress(a.address ?? '')
    } catch (e) {
      fail(e)
    }
  }

  return (
    <form className="flex flex-col gap-2" onSubmit={(e) => void save(e)}>
      <Label htmlFor="link-address">
        Direct address <span className="font-normal text-muted-foreground">(optional)</span>
      </Label>
      <div className="flex gap-3">
        <Input
          id="link-address"
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          placeholder="https://media.example.com"
          autoComplete="off"
          spellCheck={false}
          className="h-11"
        />
        <SaveButton state={saving.state} variant="secondary" className="h-11" />
      </div>
      <p className="text-sm text-muted-foreground">An HTTPS address of this server. Linked servers’ apps stream from it directly; without it, streams go through their own server.</p>
    </form>
  )
}
