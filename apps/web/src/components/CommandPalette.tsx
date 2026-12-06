import type { Schemas } from '@lithium/api-client'
import { bringForward, spoken, voiceDone } from '@/lib/voice'
import { type Reply, unwrap } from '@lithium/core'
import { ChevronLeft, ChevronRight, Disc3, Film, Inbox, Repeat, Search, User } from 'lucide-react'
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { itemActions, type MenuAction } from '@/components/ItemMenu'
import RequestDialog from '@/components/RequestDialog'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import {
  actions,
  filterItems,
  type PaletteAction,
  type PaletteContext,
  type PaletteItem,
  type PaletteMode,
  paletteCommands,
  paletteOpen,
  clearMatch,
  parseVerb,
  places,
  recentTitles,
  paletteOpener,
  restorePaletteFocus,
  setPaletteOpen,
  type Verb,
} from '@/lib/commandPalette'
import { ServerImg } from '@/lib/image'
import { useLibraries } from '@/lib/libraries'
import { useNav } from '@/lib/nav'
import { playlists } from '@/lib/playlists'
import { playerToggle, queue } from '@/lib/queue'
import { canRequest, type RequestKind } from '@/lib/requests'
import { api, isAdminOf, type ServerEntry, servers, setActive, useServers } from '@/lib/servers'
import { signOut, useAdvanced, useSession } from '@/lib/session'
import { mergeTitles, titleRef } from '@/lib/titles'
import { onTv } from '@/lib/tv'
import { cn } from '@/lib/utils'
import { openFeedback } from '@/lib/feedback'
import { openRemote } from '@/lib/remote'

type Item = Schemas['Item']

/** Whether Cmd (Mac) or Ctrl (elsewhere) is the shortcut's key. */
export const isMac = () => /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)

/** The shortcut as shown: ⌘P on a Mac, Ctrl P elsewhere. */
export const paletteShortcut = () => (isMac() ? '⌘P' : 'Ctrl P')

/** The actions palette's shortcut: ⇧⌘P on a Mac, Ctrl Shift P elsewhere. */
export const actionsShortcut = () => (isMac() ? '⇧⌘P' : 'Ctrl Shift P')

/** Results asked of each server while typing. */
const RESULTS_PER_SERVER = 8
/** Each result group shows at most this many. */
const PER_GROUP = 5
/** What's open comes first in this order: the player over the page, the page over the music. */
const OPEN_ORDER = ['player', 'title', 'music']
const openGroups = (registered: Record<string, { title: string; items: PaletteItem[] }>) =>
  Object.entries(registered)
    .filter(([, group]) => group.items.length)
    .sort(([a], [b]) => (OPEN_ORDER.indexOf(a) + 1 || 99) - (OPEN_ORDER.indexOf(b) + 1 || 99))
    .map(([, group]) => group)

/** Fixed groups, in order, after the ones registered by what's open. */
const GROUP_ORDER = ['Recent', 'Titles', 'Albums & tracks', 'Episodes', 'People', 'Go to', 'Actions', 'Request', 'Search']

/** A row, maybe a title (its actions come with →) or a catalog title to request. */
type Row = PaletteItem & {
  subject?: { item: Item; server: string; ref: string }
  /** A recent title: its actions once the item is loaded. */
  lazy?: { server: string; id: number; ref: string }
  request?: { kind: RequestKind; candidate: Schemas['RequestCandidate'] }
  /** What a voice command run on this row says back. */
  said?: Reply
}

/** A title whose actions are listed: loading them (a recent title), or gone from the server. */
type Subject = { title: string; actions: MenuAction[]; state?: 'loading' | 'gone' }

/**
 * Cmd/Ctrl+P opens Find, with Shift the actions; a palette's own shortcut closes it, the other's
 * switches. Over the player too; never on a TV.
 */
function useShortcut() {
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'p' || event.altKey) return
      const mac = isMac()
      if (mac ? !event.metaKey || event.ctrlKey : !event.ctrlKey || event.metaKey) return
      if (onTv()) return
      // Before the browser's print dialog (or private window), even from a text field.
      event.preventDefault()
      event.stopPropagation()
      const mode: PaletteMode = event.shiftKey ? 'actions' : 'find'
      setPaletteOpen(paletteOpen.get() !== mode, mode)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])
}

/** The command palette: mounted once in the layout, open with Cmd/Ctrl+P or the sidebar's entry. */
export default function CommandPalette() {
  useShortcut()
  const mode = paletteOpen.use()
  const open = !!mode
  /** A result whose actions are listed (→), closed by ← or Esc before the palette is. */
  const [subject, setSubject] = useState<Subject | null>(null)
  const [asking, setAsking] = useState<{ servers: ServerEntry[]; kind: RequestKind; candidate: Schemas['RequestCandidate'] } | null>(null)
  useEffect(() => {
    if (!open) setSubject(null)
  }, [open])
  return (
    <>
      <Dialog open={open} onOpenChange={setPaletteOpen}>
        <DialogContent
          className="top-[12vh] z-[60] max-w-[calc(100%-2rem)] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-xl"
          showCloseButton={false}
          onEscapeKeyDown={(event) => {
            // Esc leaves a result's actions first.
            if (!subject) return
            event.preventDefault()
            setSubject(null)
          }}
          // Opened by a shortcut, there's no trigger for Radix to give focus back to.
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            restorePaletteFocus()
          }}
        >
          <DialogTitle className="sr-only">{mode === 'actions' ? 'Actions' : 'Search or jump to'}</DialogTitle>
          <DialogDescription className="sr-only">
            {mode === 'actions' ? 'Type an action. Arrows move, Enter runs.' : 'Type a title, a person or a page, or a verb like “play”. Arrows move, Enter opens, → shows a title’s actions.'}
          </DialogDescription>
          {mode && <Palette key={mode} mode={mode} subject={subject} setSubject={setSubject} ask={setAsking} />}
        </DialogContent>
      </Dialog>
      {asking && <RequestDialog servers={asking.servers} kind={asking.kind} candidate={asking.candidate} onClose={() => setAsking(null)} onSent={() => setAsking(null)} />}
    </>
  )
}

const kindName: Record<string, string> = { movie: 'Movie', show: 'Show', artist: 'Artist', album: 'Album', video: 'Video', track: 'Track', episode: 'Episode', season: 'Season' }
const verbLabel: Record<Verb, string> = { 'play next': 'Play next', play: 'Play', shuffle: 'Shuffle', queue: 'Add to queue', resume: 'Resume', watch: 'Watch', download: 'Download', request: 'Request', open: 'Open' }

/** The action of a title's menu a verb stands for; none when the title can't take it. */
function verbAction(verb: Verb, menu: MenuAction[]): MenuAction | undefined {
  const by = (...labels: string[]) => menu.find((a) => labels.includes(a.label))
  switch (verb) {
    case 'play':
    case 'resume':
    case 'watch':
      return by('Resume', 'Play')
    case 'shuffle':
      return by('Shuffle')
    case 'queue':
      return by('Add to queue')
    case 'play next':
      return by('Play next')
    case 'download':
      return by('Download')
    default:
      return undefined
  }
}

/** Which group a found item goes in. */
const groupOf = (kind: string) => (kind === 'album' || kind === 'track' ? 'Albums & tracks' : kind === 'season' || kind === 'episode' ? 'Episodes' : 'Titles')

function Palette({
  mode,
  subject,
  setSubject,
  ask,
}: {
  mode: PaletteMode
  subject: Subject | null
  setSubject: (subject: Subject | null) => void
  ask: (asking: { servers: ServerEntry[]; kind: RequestKind; candidate: Schemas['RequestCandidate'] }) => void
}) {
  const navigate = useNav()
  const signedIn = useServers()
  const { user } = useSession()
  const { libraries } = useLibraries()
  const lists = playlists.use()
  const registered = paletteCommands.use()
  const [advanced, setAdvanced] = useAdvanced()
  const music = queue.use()
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<Row[]>([])
  /** The text `found` answers (the search is debounced): spoken words act once it's theirs. */
  const [foundFor, setFoundFor] = useState('')
  /** Spoken words to act on once their results are in. */
  const voiced = useRef<string | null>(null)
  const said = spoken.use()
  useEffect(() => {
    if (!said) return
    setQuery(said.text)
    voiced.current = said.text
    spoken.set(null)
  }, [said?.at])
  const [requests, setRequests] = useState<Row[]>([])
  /** The selected row's id: results arriving later don't move it. */
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [profiles, setProfiles] = useState<Schemas['Profile'][]>([])
  const run = useRef(0)
  const list = useRef<HTMLDivElement>(null)
  const askable = signedIn.filter(canRequest)
  /** Stable while the same servers are signed in (the list itself is new on every render). */
  const serverKeys = signedIn.map((s) => s.key).join('|')

  useEffect(() => {
    if (user?.kind !== 'local') return
    void api()
      .GET('/api/v1/profiles')
      .then(({ data }) => setProfiles((data ?? []).filter((p) => p.id !== user.id)))
  }, [user?.kind, user?.id])

  const q = query.trim()
  const finding = mode === 'find'
  const verb = finding ? parseVerb(q) : null
  // The actions palette asks no server.
  const searched = finding ? (verb?.rest ?? q) : ''

  // Everything on every signed-in server, once typing pauses; only the latest text's answer counts.
  useEffect(() => {
    const current = ++run.current
    setRequests((old) => (old.length ? [] : old))
    if (!searched || verb?.verb === 'request') {
      setFoundFor(searched)
      return setFound((old) => (old.length ? [] : old))
    }
    const timer = setTimeout(() => {
      void Promise.all(
        signedIn.map((server) =>
          unwrap(api(server.key).GET('/api/v1/search/everything', { params: { query: { q: searched, limit: RESULTS_PER_SERVER } } })).then(
            (answer) => ({ server: server.key, ...answer }),
            () => ({ server: server.key, items: [], people: [] }),
          ),
        ),
      ).then((answers) => {
        if (current !== run.current) return
        const several = signedIn.length > 1
        const contexts = new Map(answers.flatMap((a) => a.items.map((f) => [`${a.server}:${f.item.id}`, f.context] as const)))
        const sources = answers.flatMap((a) => a.items.map((f) => ({ server: a.server, item: f.item })))
        const titles = mergeTitles(sources).map((copies): Row => {
          const { server, item } = copies[0]!
          const where = several && copies.length === 1 ? signedIn.find((s) => s.key === server)?.name : null
          const ref = titleRef(item, server)
          return {
            id: `title:${server}:${item.id}`,
            group: groupOf(item.kind),
            label: item.title,
            hint: [contexts.get(`${server}:${item.id}`) ?? kindName[item.kind] ?? item.kind, item.kind === 'movie' || item.kind === 'show' ? item.year : null, where].filter(Boolean).join(' · '),
            poster: item.poster_url,
            server,
            to: `/title/${ref}`,
            subject: { item, server, ref },
          }
        })
        const people = answers.flatMap((a) =>
          a.people.map((p): Row => ({ id: `person:${a.server}:${p.id}`, group: 'People', label: p.name, icon: User, hint: several ? signedIn.find((s) => s.key === a.server)?.name : undefined, to: `/people/${encodeURIComponent(a.server)}/${p.id}` })),
        )
        setFound([...titles, ...people])
        setFoundFor(searched)
      })
    }, 150)
    return () => clearTimeout(timer)
  }, [searched, verb?.verb, serverKeys])

  // Titles to request: with "request …", or when nothing here matched (3 letters at least).
  useEffect(() => {
    const server = askable[0]
    if (!server || searched.length < 3) return
    if (verb?.verb !== 'request' && found.length) return
    const current = run.current
    const timer = setTimeout(() => {
      const kinds: RequestKind[] = ['movie', 'show', 'album']
      void Promise.all(
        kinds.map((kind) =>
          unwrap(api(server.key).GET('/api/v1/requests/search', { params: { query: { kind, q: searched } } })).then(
            (candidates) => candidates.filter((c) => c.item_id == null).slice(0, 3).map((candidate) => ({ kind, candidate })),
            () => [],
          ),
        ),
      ).then((lists) => {
        if (current !== run.current) return
        setRequests(
          lists.flat().map(({ kind, candidate }): Row => ({
            id: `request:${kind}:${candidate.provider_id}`,
            group: 'Request',
            label: `Request ${candidate.title}${candidate.year ? ` (${candidate.year})` : ''}`,
            hint: candidate.request_id != null ? 'Already asked' : (kindName[kind] ?? kind),
            icon: Inbox,
            request: { kind, candidate },
          })),
        )
      })
    }, 400)
    return () => clearTimeout(timer)
  }, [searched, verb?.verb, found.length, askable.length])

  const context: PaletteContext = {
    servers: signedIn,
    libraries,
    playlists: Object.fromEntries(Object.entries(lists).map(([server, found]) => [server, found.map((p) => ({ id: p.id, name: p.name }))])),
    advanced,
    canSwitch: profiles.length > 0,
    music: music ? { paused: music.paused } : null,
  }
  const contextual = openGroups(registered).flatMap((g) => g.items)
  const switchProfiles: Row[] = profiles.map((p) => ({ id: `profile:${p.id}`, group: 'Actions', label: `Switch to ${p.display_name}`, icon: Repeat, to: `/profiles?pick=${p.id}` }))

  /** The actions of a title, as rows. */
  const menuOf = (s: NonNullable<Row['subject']>) => itemActions(s.item, s.server, s.ref, { navigate, admin: isAdminOf(signedIn.find((x) => x.key === s.server)) })

  const items = useMemo<Row[]>(() => {
    if (subject) return subject.actions.map((a, i) => ({ id: `sub:${i}:${a.label}`, group: `‹ ${subject.title}`, label: a.label, icon: a.icon, run: a.onSelect }))
    if (!finding) {
      // What's open first, then what can be done from anywhere.
      const all = [...contextual, ...actions(context), ...switchProfiles]
      return q ? filterItems(q, all, all.length) : all
    }
    if (!q) {
      const recent = recentTitles().map((t): Row => ({ id: `recent:${t.ref}`, group: 'Recent', label: t.title, hint: t.hint, poster: t.poster, server: t.server, to: `/title/${t.ref}`, lazy: t.id == null ? undefined : { server: t.server, id: t.id, ref: t.ref } }))
      // Before typing: what's open, then the everyday places (views and administration show once typed).
      const everyday = places(context).filter((p) => !p.hint?.startsWith('Admin') && !p.id.startsWith('view:'))
      return [...recent, ...everyday.slice(0, 8)]
    }
    if (verb && verb.verb !== 'request' && verb.verb !== 'open') {
      // "play muse": the titles that can take it, as ready commands.
      const commands = found.flatMap((row): Row[] => {
        if (!row.subject) return []
        const action = verbAction(verb.verb, menuOf(row.subject))
        return action ? [{ ...row, id: `verb:${row.id}`, label: `${verbLabel[verb.verb]} ${row.label}`, to: undefined, run: action.onSelect, subject: undefined, said: { key: verb.verb === 'play next' ? 'play-next' : verb.verb, subject: row.label } }] : []
      })
      return commands.slice(0, PER_GROUP)
    }
    const searchRow: Row = { id: 'search', group: 'Search', label: `Search for “${searched}”`, icon: Search, to: `/search?q=${encodeURIComponent(searched)}` }
    const byGroup = (group: string) => found.filter((r) => r.group === group).slice(0, PER_GROUP)
    return [
      ...byGroup('Titles'),
      ...byGroup('Albums & tracks'),
      ...byGroup('Episodes'),
      ...byGroup('People'),
      ...filterItems(q, places(context), PER_GROUP),
      ...requests,
      searchRow,
    ]
    // `context` is rebuilt each render from the stores read above.
  }, [mode, q, found, requests, subject, registered, signedIn, libraries, lists, advanced, profiles, music?.paused, !!music])

  // A new text, or entering or leaving a title's actions, selects the first row; results arriving keep it.
  useEffect(() => setSelectedId(null), [q, subject])
  const at = items.findIndex((item) => item.id === selectedId)
  const selected = at < 0 ? 0 : at
  const setSelected = (index: number) => setSelectedId(items[index]?.id ?? null)
  useEffect(() => {
    list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' })
  }, [selected, items])

  async function act(action: PaletteAction, item: PaletteItem) {
    switch (action) {
      case 'toggle-music':
        playerToggle.current?.()
        break
      case 'advanced-on':
      case 'advanced-off':
        setAdvanced(action === 'advanced-on')
        break
      case 'sign-out':
        await Promise.all(servers.get().map((s) => signOut(s.key)))
        await navigate(servers.get().length ? '/login' : '/connect')
        break
      case 'scan-all': {
        const mine = libraries.filter((l) => isAdminOf(signedIn.find((s) => s.key === l.server)))
        await Promise.all(mine.map((l) => api(l.server).POST('/api/v1/libraries/{id}/scan', { params: { path: { id: l.id } } })))
        toast(`Scanning ${mine.length} ${mine.length === 1 ? 'library' : 'libraries'}.`)
        break
      }
      case 'feedback-feature':
      case 'feedback-issue':
        openFeedback(action === 'feedback-feature' ? 'feature' : 'issue', paletteOpener())
        break
      case 'remote':
        openRemote()
        break
      case 'switch-server':
        if (item.server) setActive(item.server)
        await navigate('/')
        break
    }
  }

  function choose(item: Row | undefined) {
    if (!item) return
    if (item.request) {
      setPaletteOpen(false)
      ask({ servers: askable, kind: item.request.kind, candidate: item.request.candidate })
      return
    }
    setPaletteOpen(false)
    if (item.run) void Promise.resolve(item.run()).catch((e: Error) => toast.error(e.message))
    else if (item.to) void navigate(item.to)
    else if (item.action) void act(item.action, item).catch((e: Error) => toast.error(e.message))
  }

  // Spoken words: once their results are in, a clear match runs; otherwise the choices stay.
  useEffect(() => {
    const wanted = voiced.current
    if (!wanted || q !== wanted || foundFor !== searched) return
    voiced.current = null
    const clear = clearMatch(items, searched, verb?.verb ?? null)
    // Behind other apps (desktop): playing stays in the background; opening a page, or choosing, comes forward.
    if (!document.hasFocus() && (!clear || (!clear.run && clear.to))) bringForward()
    if (clear) choose(clear)
    // A page opened says its title; an action without its own reply, "done".
    voiceDone(clear ? clear.label : 'Choose one', !clear ? { key: 'choose-one' } : (clear.said ?? (clear.to ? { key: 'title', subject: clear.label } : { key: 'done' })))
  }, [items, foundFor])

  /** → on a title: its actions, in place. */
  /** Which subject is current: a late answer for a title left meanwhile is dropped. */
  const entering = useRef(0)
  function enter(item: Row | undefined) {
    if (item?.lazy) {
      const { server, id, ref } = item.lazy
      const current = ++entering.current
      setSubject({ title: item.label, actions: [], state: 'loading' })
      void unwrap(api(server).GET('/api/v1/items/{id}', { params: { path: { id } } })).then(
        (found) => current === entering.current && setSubject({ title: item.label, actions: menuOf({ item: found, server, ref }) }),
        () => current === entering.current && setSubject({ title: item.label, actions: [], state: 'gone' }),
      )
      return true
    }
    if (!item?.subject) return false
    const menu = menuOf(item.subject)
    if (!menu.length) return false
    setSubject({ title: item.label, actions: menu })
    return true
  }

  function onKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowLeft' && subject) {
      event.preventDefault()
      setSubject(null)
      return
    }
    if (!items.length) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const step = event.key === 'ArrowDown' ? 1 : -1
      setSelected((selected + step + items.length) % items.length)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      choose(items[selected])
    } else if ((event.key === 'ArrowRight' && event.currentTarget.selectionStart === query.length) || (event.key === 'Tab' && !event.shiftKey)) {
      // → at the end of the text (it still moves the caret inside it), or Tab.
      if (enter(items[selected])) event.preventDefault()
    }
  }

  const order = [...openGroups(registered).map((g) => g.title), ...(subject ? [`‹ ${subject.title}`] : []), ...GROUP_ORDER]
  const groups = order
    .filter((group, i) => order.indexOf(group) === i)
    .map((group) => ({ group, rows: items.map((item, index) => ({ item, index })).filter((r) => r.item.group === group) }))
    .filter((g) => g.rows.length)
  const optionId = (index: number) => `palette-option-${index}`
  const headingId = (group: string) => `palette-group-${encodeURIComponent(group).replace(/[^\w-]/g, '_')}`

  return (
    <div className="flex flex-col">
      <div className="flex items-center gap-3 border-b border-border px-4">
        {subject ? (
          <button type="button" aria-label="Back to the results" className="flex-none text-muted-foreground hover:text-foreground" onClick={() => setSubject(null)}>
            <ChevronLeft className="size-5" />
          </button>
        ) : (
          <Search className="size-5 flex-none text-muted-foreground" aria-hidden />
        )}
        <input
          autoFocus
          role="combobox"
          aria-expanded
          aria-controls="palette-list"
          aria-autocomplete="list"
          aria-activedescendant={items.length ? optionId(selected) : undefined}
          aria-label={finding ? 'Search or jump to' : 'Actions'}
          placeholder={subject ? `What to do with ${subject.title}` : finding ? 'Search titles, artists, people and pages, or “play …”' : 'Actions for what’s open'}
          // No autocorrect bubble or spelling marks: it's a search box, not prose.
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          value={subject ? '' : query}
          readOnly={!!subject}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={onKey}
          className="h-14 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground"
        />
      </div>
      <div ref={list} id="palette-list" role="listbox" aria-label="Results" className="max-h-[min(60vh,30rem)] overflow-y-auto p-2">
        {groups.map(({ group, rows }) => (
          <div key={group} role="group" aria-labelledby={headingId(group)} className="mb-1 last:mb-0">
            {group !== 'Search' && (
              <div id={headingId(group)} role="presentation" className="truncate px-3 pt-2 pb-1 text-xs font-medium text-muted-foreground">
                {group}
              </div>
            )}
            {rows.map(({ item, index }) => {
              const Icon = item.icon
              const hasActions = !!item.subject || !!item.lazy
              return (
                <div
                  key={item.id}
                  id={optionId(index)}
                  role="option"
                  aria-selected={index === selected}
                  aria-keyshortcuts={item.shortcut}
                  className={cn('flex cursor-pointer items-center gap-3 rounded-md px-3 py-2', index === selected ? 'bg-surface-raised text-foreground' : 'text-foreground/90')}
                  onMouseMove={() => index !== selected && setSelected(index)}
                  onClick={() => choose(item)}
                >
                  {item.poster !== undefined ? (
                    <span className="grid h-10 w-7 flex-none place-items-center overflow-hidden rounded-sm bg-foreground/10">
                      {item.poster ? (
                        <ServerImg server={item.server} src={item.poster} width={28} alt="" className="size-full object-cover" />
                      ) : item.subject && (item.subject.item.kind === 'track' || item.subject.item.kind === 'album') ? (
                        <Disc3 className="size-4 text-muted-foreground" aria-hidden />
                      ) : (
                        <Film className="size-4 text-muted-foreground" aria-hidden />
                      )}
                    </span>
                  ) : (
                    Icon && <Icon className="size-5 flex-none text-muted-foreground" aria-hidden />
                  )}
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  {item.hint && <span className="min-w-0 max-w-[45%] flex-none truncate text-sm text-muted-foreground">{item.hint}</span>}
                  {item.shortcut && <kbd className="flex-none rounded border border-border px-1.5 font-sans text-xs text-muted-foreground">{item.shortcut}</kbd>}
                  {hasActions && (
                    <button
                      type="button"
                      tabIndex={-1}
                      aria-label={`Actions for ${item.label}`}
                      className="flex-none rounded p-0.5 text-muted-foreground hover:text-foreground"
                      onClick={(event) => {
                        event.stopPropagation()
                        enter(item)
                      }}
                    >
                      <ChevronRight className="size-4" />
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        ))}
        {!groups.length && <p className="px-3 py-6 text-center text-sm text-muted-foreground" role="status">{subject?.state === 'loading' ? 'Loading…' : subject?.state === 'gone' ? 'This title is no longer here.' : verb ? `Nothing to ${verb.verb} called “${verb.rest}”.` : 'Nothing found.'}</p>}
      </div>
      <p className="sr-only" aria-live="polite">
        {items.length === 1 ? '1 result' : `${items.length} results`}
      </p>
      <p className="hidden border-t border-border px-4 py-2 text-xs text-muted-foreground sm:block">
        {subject
          ? '↑ ↓ to move · Enter to run · ← or Esc to go back'
          : !finding
            ? `↑ ↓ to move · Enter to run · ${paletteShortcut()} to find`
            : items[selected]?.subject || items[selected]?.lazy
              ? `↑ ↓ to move · Enter to open · → for its actions · ${actionsShortcut()} for actions`
              : `↑ ↓ to move · Enter to open · try “play …” · ${actionsShortcut()} for actions`}
      </p>
    </div>
  )
}

