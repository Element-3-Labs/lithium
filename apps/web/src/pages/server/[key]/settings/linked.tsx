import type { Schemas } from '@lithium/api-client'
import { expiresIn, timeAgo, unwrap } from '@lithium/core'
import { Check, Copy, Server } from 'lucide-react'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import ServerSettingsLayout from '@/components/ServerSettingsLayout'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { copyText } from '@/lib/clipboard'
import { api } from '@/lib/connection'
import { useTitle } from '@/lib/head'
import { refreshLibraries, useLibraries } from '@/lib/libraries'
import { Link } from '@/lib/nav'
import { formatBitrate } from '@/lib/overview'
import { useServerKey } from '@/lib/serverPaths'
import { cn } from '@/lib/utils'

type Terms = { library_ids: number[]; max_streams: number | null; max_bitrate: number | null }
type ServerLink = Schemas['ServerLink']
type Linked = Schemas['Link']

const STREAMS = [null, 1, 2, 4]
const BITRATES = [null, 20_000_000, 8_000_000, 4_000_000]
const pill =
  'cursor-pointer rounded-full border px-4 py-2 text-sm has-[:checked]:border-primary has-[:checked]:bg-surface-raised has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-ring'
const fail = (e: unknown) => toast.error((e as Error).message)

/** Links with other Lithium servers: what this one shares, and the servers whose titles show here. */
export default function Page() {
  useTitle('Linked servers · Lithium')
  return (
    <ServerSettingsLayout
      title="Linked servers"
      description="Link with a friend’s Lithium server. Their titles join your libraries, and your people play them like your own, with their progress kept here. Link only with people you trust."
    >
      <div className="flex flex-col gap-12">
        <Showing />
        <Sharing />
      </div>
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
  return libraries.filter((l) => l.server === key && l.source === 'folders' && ['movies', 'shows', 'other'].includes(l.kind))
}

// ---- Servers whose titles show here ----

function Showing() {
  const key = useServerKey()
  const [links, setLinks] = useState<Linked[] | null>(null)
  const [pasted, setPasted] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const load = () => unwrap(api().GET('/api/v1/linked-servers')).then(setLinks)
  useEffect(() => void load().catch((e: Error) => setError(e.message)), [])
  const replace = (link: Linked) => setLinks((list) => list?.map((l) => (l.id === link.id ? link : l)) ?? null)

  async function add(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const link = await unwrap(api().POST('/api/v1/linked-servers', { body: { link: pasted.trim() } }))
      setLinks((list) => [...(list ?? []).filter((l) => l.id !== link.id), link])
      setPasted('')
      void refreshLibraries(key)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-labelledby="showing">
      <h3 id="showing" className="text-lg font-semibold">
        Servers shown here
      </h3>
      <p className="mt-1 mb-5 text-sm text-muted-foreground">Their titles join the libraries you choose; who sees them follows each library’s access.</p>
      {links && links.length > 0 && (
        <ul className="mb-6 flex flex-col gap-3">
          {links.map((link) => (
            <LinkedServer key={link.id} link={link} onChange={replace} onRemoved={() => void load()} />
          ))}
        </ul>
      )}
      <form className="flex flex-col gap-2" onSubmit={(e) => void add(e)}>
        <Label htmlFor="link-code">Link code from the other server</Label>
        <div className="flex gap-3">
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
          <Button type="submit" className="h-11" disabled={busy || !pasted.trim()}>
            {busy ? 'Linking…' : 'Link'}
          </Button>
        </div>
      </form>
      {error && (
        <p className="mt-3 text-sm text-danger" role="alert">
          {error}
        </p>
      )}
    </section>
  )
}

const STATUS: Record<string, string> = { active: 'Linked', unreachable: 'Not reachable now', removed: 'Its admin removed the link' }

function LinkedServer({ link, onChange, onRemoved }: { link: Linked; onChange: (link: Linked) => void; onRemoved: () => void }) {
  const key = useServerKey()
  const own = useVideoLibraries()
  const [syncing, setSyncing] = useState(false)
  const ok = link.status === 'active'

  async function place(library: Linked['libraries'][number], value: string) {
    const body = value === 'new' ? { new: true } : { target_library_id: value === 'none' ? null : Number(value) }
    try {
      onChange(await unwrap(api().PUT('/api/v1/linked-servers/{id}/libraries/{library}', { params: { path: { id: link.id, library: library.id } }, body })))
      void refreshLibraries(key)
    } catch (e) {
      fail(e)
    }
  }

  async function sync() {
    setSyncing(true)
    try {
      onChange(await unwrap(api().POST('/api/v1/linked-servers/{id}/sync', { params: { path: { id: link.id } } })))
      void refreshLibraries(key)
    } catch (e) {
      fail(e)
    } finally {
      setSyncing(false)
    }
  }

  async function remove() {
    if (!confirm(`Stop showing ${link.server_name}’s titles here?`)) return
    try {
      await unwrap(api().DELETE('/api/v1/linked-servers/{id}', { params: { path: { id: link.id } } }))
      onRemoved()
      void refreshLibraries(key)
    } catch (e) {
      fail(e)
    }
  }

  return (
    <li className="rounded-lg bg-background px-5 py-4">
      <div className="flex items-start gap-4">
        <Server className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{link.server_name}</p>
          <p className="mt-1 flex items-start gap-2 text-sm" aria-live="polite">
            <span aria-hidden className={cn('mt-1.5 size-2 flex-none rounded-full', ok ? 'bg-success' : 'bg-danger')} />
            <span className={cn('min-w-0 break-words', ok ? 'text-muted-foreground' : 'text-danger')}>
              {STATUS[link.status] ?? link.status}
              {link.error && !ok && ` · ${link.error}`}
              {link.checked_at && ` · checked ${timeAgo(link.checked_at)}`}
            </span>
          </p>
          <p className="mt-1 text-sm text-muted-foreground">{link.address ? `Streams come from ${link.address}.` : 'Streams come through this server.'}</p>
        </div>
      </div>
      {link.libraries.length > 0 && (
        <div className="mt-4 flex flex-col gap-3">
          {link.libraries.map((library) => {
            const targets = own.filter((l) => l.kind === library.kind)
            const id = `place-${link.id}-${library.id}`
            return (
              <div key={library.id} className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <label htmlFor={id} className="min-w-40 flex-1 text-sm">
                  <span className="font-medium">{library.name}</span>
                  <span className="block text-muted-foreground">{library.target_library_id == null ? 'Not shown' : `${library.titles} ${library.titles === 1 ? 'title' : 'titles'} here`}</span>
                </label>
                <Select value={library.target_library_id == null ? 'none' : String(library.target_library_id)} onValueChange={(v) => void place(library, v)}>
                  <SelectTrigger id={id} className="w-56" aria-label={`Where ${library.name} shows`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Not shown</SelectItem>
                    {targets.map((l) => (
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
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        {link.status !== 'removed' && (
          <Button variant="secondary" size="sm" disabled={syncing} onClick={() => void sync()}>
            {syncing ? 'Checking…' : 'Check now'}
          </Button>
        )}
        <Button variant="ghost" size="sm" className="text-danger hover:text-danger" onClick={() => void remove()}>
          Remove
        </Button>
      </div>
    </li>
  )
}

// ---- What this server shares ----

function Sharing() {
  const libraries = useVideoLibraries()
  const [links, setLinks] = useState<ServerLink[] | null>(null)
  const [codes, setCodes] = useState<Schemas['ServerLinkCode'][]>([])
  const [making, setMaking] = useState(false)
  const load = () => Promise.all([unwrap(api().GET('/api/v1/server-links')).then(setLinks), unwrap(api().GET('/api/v1/server-links/codes')).then(setCodes)]).catch(fail)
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
    <section aria-labelledby="sharing">
      <h3 id="sharing" className="text-lg font-semibold">
        Shared with other servers
      </h3>
      <p className="mt-1 mb-5 text-sm text-muted-foreground">They see only the libraries you pick. You see what plays, never who watches.</p>
      {links && links.length > 0 && (
        <ul className="mb-6 flex flex-col gap-3">
          {links.map((link) => (
            <SharedWith key={link.id} link={link} libraries={libraries} onChange={() => void load()} />
          ))}
        </ul>
      )}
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
          Share with a server
        </Button>
      )}
      <DirectAddress />
    </section>
  )
}

/** Which libraries, how many streams at once, and how much bitrate a linked server gets. */
function TermsFields({ terms, set, libraries, id }: { terms: Terms; set: (t: Terms) => void; libraries: ReturnType<typeof useVideoLibraries>; id: string }) {
  return (
    <>
      <fieldset className="flex flex-col gap-1">
        <legend className="mb-2 text-sm font-medium">Libraries it sees</legend>
        {!libraries.length && <p className="text-sm text-muted-foreground">No movie, show or video library yet.</p>}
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
    </>
  )
}

function MakeCode({ libraries, onDone }: { libraries: ReturnType<typeof useVideoLibraries>; onDone: () => void }) {
  const [terms, setTerms] = useState<Terms>({ library_ids: libraries.map((l) => l.id), max_streams: 2, max_bitrate: null })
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

function SharedWith({ link, libraries, onChange }: { link: ServerLink; libraries: ReturnType<typeof useVideoLibraries>; onChange: () => void }) {
  const key = useServerKey()
  const [editing, setEditing] = useState<Terms | null>(null)
  const names = link.library_ids.map((id) => libraries.find((l) => l.id === id)?.name).filter(Boolean)

  async function save(event: FormEvent) {
    event.preventDefault()
    try {
      await unwrap(api().PUT('/api/v1/server-links/{id}', { params: { path: { id: link.id } }, body: editing! }))
      setEditing(null)
      onChange()
    } catch (e) {
      fail(e)
    }
  }

  async function remove() {
    if (!confirm(`Stop sharing with ${link.name}? Its titles from here disappear from it.`)) return
    try {
      await unwrap(api().DELETE('/api/v1/server-links/{id}', { params: { path: { id: link.id } } }))
      onChange()
    } catch (e) {
      fail(e)
    }
  }

  return (
    <li className="rounded-lg bg-background px-5 py-4">
      <div className="flex items-start gap-4">
        <Server className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{link.name}</p>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {names.join(', ') || 'No libraries'} · {link.max_streams ? `${link.max_streams} at once` : 'no stream limit'}
            {link.max_bitrate ? ` · up to ${formatBitrate(link.max_bitrate)}` : ''}
          </p>
          <p className="mt-1 text-sm">{link.streams ? `${link.streams} playing now` : <span className="text-muted-foreground">Nothing playing</span>}</p>
          {link.recent.length > 0 && (
            <p className="mt-1 text-sm text-muted-foreground">
              Lately:{' '}
              {link.recent.slice(0, 5).map((play, i) => (
                <span key={`${play.item_id}-${play.at}`}>
                  {i > 0 && ', '}
                  <Link to={`/title/s-${encodeURIComponent(key)}-${play.item_id}`} className="text-foreground hover:underline">
                    {play.title}
                  </Link>
                </span>
              ))}
            </p>
          )}
        </div>
      </div>
      {editing ? (
        <form className="mt-5 flex flex-col gap-6" onSubmit={(e) => void save(e)}>
          <TermsFields terms={editing} set={setEditing} libraries={libraries} id={`link-${link.id}`} />
          <div className="flex gap-2">
            <Button type="submit" size="sm">
              Save
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(null)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={() => setEditing({ library_ids: link.library_ids, max_streams: link.max_streams ?? null, max_bitrate: link.max_bitrate ?? null })}>
            Change
          </Button>
          <Button variant="ghost" size="sm" className="text-danger hover:text-danger" onClick={() => void remove()}>
            Remove
          </Button>
        </div>
      )}
    </li>
  )
}

/** The HTTPS address linked servers' apps stream from; without it, their streams go through their own server. */
function DirectAddress() {
  const [address, setAddress] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  useEffect(() => void unwrap(api().GET('/api/v1/server-links/address')).then((a) => setAddress(a.address ?? '')).catch(fail), [])
  if (address === null) return null

  async function save(event: FormEvent) {
    event.preventDefault()
    try {
      const a = await unwrap(api().PUT('/api/v1/server-links/address', { body: { address: address?.trim() || null } }))
      setAddress(a.address ?? '')
      setSaved(true)
    } catch (e) {
      fail(e)
    }
  }

  return (
    <form className="mt-8 flex flex-col gap-2" onSubmit={(e) => void save(e)}>
      <Label htmlFor="link-address">
        Direct address <span className="font-normal text-muted-foreground">(optional)</span>
      </Label>
      <div className="flex gap-3">
        <Input
          id="link-address"
          value={address}
          onChange={(e) => (setAddress(e.target.value), setSaved(false))}
          placeholder="https://media.example.com"
          autoComplete="off"
          spellCheck={false}
          className="h-11"
        />
        <Button type="submit" variant="secondary" className="h-11">
          {saved ? 'Saved' : 'Save'}
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">An HTTPS address of this server. Linked servers’ apps stream from it directly; without it, streams go through their own server.</p>
    </form>
  )
}
