import type { Schemas } from '@lithium/api-client'
import { ask as askAssistant, assistantInfo, assistantOpen, assistantReady } from '@/lib/assistant'
import { bringForward, spoken, voiceDone } from '@/lib/voice'
import { catalog, type Command, type Reply, unwrap } from '@lithium/core'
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
  paletteRows,
  reportedRows,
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
import { playingReport } from '@/lib/agentControl'
import { CATALOG_ICONS, catalogCtx } from '@/lib/catalog'
import { currentNow, nowPlaying } from '@/lib/mediaSession'
import { openFeedback } from '@/lib/feedback'
import { joinTogetherOpen } from '@/lib/together'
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

/** Fixed groups, in order, after the ones registered by what's open; others (each server's) follow. */
const GROUP_ORDER = ['Recent', 'Library', 'Titles', 'Albums & tracks', 'Episodes', 'People', 'Go to', 'Playback', 'Actions', 'Request', 'Search']

/** A row, maybe a title (its actions come with →) or a catalog title to request. */
type Row = PaletteItem & {
  subject?: { item: Item; server: string; ref: string }
  /** A recent title: its actions once the item is loaded. */
  lazy?: { server: string; id: number; ref: string }
  request?: { kind: RequestKind; candidate: Schemas['RequestCandidate'] }
  /** What a voice command run on this row says back. */
  said?: Reply
  /** A row of the command catalog (shared with Raycast). */
  command?: Command
  /** On the right: a percentage and speed, a gauge's value. */
  detail?: string
  /** 0 to 1: a bar under the label. */
  progress?: number
}

/**
 * A list entered from a row (→): a title's actions, a catalog list (downloads, requests…), or a
 * question (`ask`). `back` is the text typed before entering, given back on leaving.
 */
type Level = { title: string; rows: Row[]; state?: 'loading' | 'gone' | 'failed'; command?: Command; ask?: Command; back: string }

/** A catalog command as a palette row: titles keep their page and the app's own title actions. */
function fromCommand(c: Command): Row {
  const ref = c.title ? titleRef(c.title.item, c.title.server) : undefined
  return {
    id: `cat:${c.id}`,
    group: c.group,
    label: c.label,
    hint: c.hint,
    detail: c.detail,
    progress: c.progress,
    icon: c.icon ? CATALOG_ICONS[c.icon] : undefined,
    ...(c.poster ? { poster: c.poster.url, server: c.poster.server } : {}),
    ...(c.title && ref ? { subject: { item: c.title.item, server: c.title.server, ref }, to: `/title/${ref}` } : {}),
    command: c,
  }
}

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
/**
 * What the palette's fixed rows depend on (servers, libraries, playlists, the music), and what runs
 * their actions: shared by the palette and the rows this app offers other apps and agents.
 */
function usePaletteBase() {
  const navigate = useNav()
  const signedIn = useServers()
  const { libraries } = useLibraries()
  const lists = playlists.use()
  const [advanced, setAdvanced] = useAdvanced()
  const music = queue.use()
  assistantInfo.use()
  const context: PaletteContext = {
    servers: signedIn,
    libraries,
    playlists: Object.fromEntries(Object.entries(lists).map(([server, found]) => [server, found.map((p) => ({ id: p.id, name: p.name }))])),
    advanced,
    canSwitch: false,
    music: music ? { paused: music.paused } : null,
    assistant: assistantReady(),
  }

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
      case 'assistant':
        assistantOpen.set(true)
        break
      case 'together-join':
        joinTogetherOpen.set(true)
        break
      case 'switch-server':
        if (item.server) setActive(item.server)
        await navigate('/')
        break
    }
  }

  return { navigate, signedIn, libraries, lists, advanced, music, context, act }
}

/** Keeps `paletteRows` (what other apps and agents may run here) in step with the palette's fixed rows. */
function useReportedRows() {
  const { navigate, context, act } = usePaletteBase()
  const rows = reportedRows(context)
  const latest = useRef({ rows, navigate, act })
  latest.current = { rows, navigate, act }
  const signature = rows.map((r) => `${r.id}:${r.label}`).join('|')
  useEffect(() => {
    paletteRows.set(
      latest.current.rows.map((row) => ({
        id: row.id,
        // The palette's muted hint tells apart what has the same name ("Requests", "Admin · Den").
        label: row.hint ? `${row.label} · ${row.hint}` : row.label,
        // The latest navigate and act: they read the stores as they are when it runs.
        run: () => (row.to ? latest.current.navigate(row.to) : row.action && latest.current.act(row.action, row)),
      })),
    )
  }, [signature])
}

export default function CommandPalette() {
  useShortcut()
  useReportedRows()
  const mode = paletteOpen.use()
  const open = !!mode
  /** Leaves the list entered (→), if any: Esc does that before closing the palette. */
  const back = useRef<() => boolean>(() => false)
  const [asking, setAsking] = useState<{ servers: ServerEntry[]; kind: RequestKind; candidate: Schemas['RequestCandidate'] } | null>(null)
  return (
    <>
      <Dialog open={open} onOpenChange={setPaletteOpen}>
        <DialogContent
          className="top-[12vh] z-[60] max-w-[calc(100%-2rem)] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-xl"
          showCloseButton={false}
          onEscapeKeyDown={(event) => {
            // Esc leaves an entered list first.
            if (back.current()) event.preventDefault()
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
          {mode && <Palette key={mode} mode={mode} back={back} ask={setAsking} />}
        </DialogContent>
      </Dialog>
      {asking && <RequestDialog servers={asking.servers} kind={asking.kind} candidate={asking.candidate} onClose={() => setAsking(null)} onSent={() => setAsking(null)} />}
    </>
  )
}

const kindName: Record<string, string> = { movie: 'Movie', show: 'Show', artist: 'Artist', album: 'Album', video: 'Video', track: 'Track', episode: 'Episode', season: 'Season' }
const verbLabel: Record<Verb, string> = { 'start radio': 'Start radio from', 'play next': 'Play next', play: 'Play', shuffle: 'Shuffle', queue: 'Add to queue', resume: 'Resume', watch: 'Watch', download: 'Download', request: 'Request', open: 'Open' }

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
    case 'start radio':
      return by('Start radio')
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
  back,
  ask,
}: {
  mode: PaletteMode
  back: React.MutableRefObject<() => boolean>
  ask: (asking: { servers: ServerEntry[]; kind: RequestKind; candidate: Schemas['RequestCandidate'] }) => void
}) {
  const { navigate, signedIn, libraries, lists, advanced, music, context: base, act } = usePaletteBase()
  const { user } = useSession()
  const registered = paletteCommands.use()
  const [query, setQuery] = useState('')
  /** Lists entered (→), innermost last. */
  const [levels, setLevels] = useState<Level[]>([])
  const top = levels.at(-1)
  /** Asks the entered catalog list again (after a run, or while it's live). */
  const [tick, setTick] = useState(0)
  /** The row whose command asks to confirm, waiting for a second Enter. */
  const [confirming, setConfirming] = useState<string | null>(null)
  // A video playing (not just music) shows the catalog's player commands.
  nowPlaying.use()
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
      .GET('/api/v1/me/profiles')
      .then(({ data }) => setProfiles((data ?? []).filter((p) => p.id !== user.id)), () => {})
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

  const context: PaletteContext = { ...base, canSwitch: profiles.length > 0 }
  const contextual = openGroups(registered).flatMap((g) => g.items)
  // The catalog (shared with Raycast), minus what this screen already offers under the same name.
  const ctx = catalogCtx(signedIn, navigate)
  const own = new Set([...contextual, ...actions(context)].map((r) => r.label))
  const catalogRows = catalog(ctx, playingReport(currentNow(), music))
    .map(fromCommand)
    .filter((r) => !own.has(r.label))
  const libraryRows = catalogRows.filter((r) => r.group === 'Library')

  /** Enters a list: its rows (or none yet, while loading). */
  function push(level: Omit<Level, 'back'>) {
    setLevels((all) => [...all, { ...level, back: query }])
    setQuery('')
  }
  /** Keeps the first `keep` levels, giving back what was typed before the first one left. */
  function popTo(keep: number) {
    const left = levels[keep]
    if (!left) return false
    setLevels(levels.slice(0, keep))
    setQuery(left.back)
    return true
  }
  back.current = () => popTo(levels.length - 1)

  // An entered catalog list: asked when entered, as typing changes (lists that search), and again
  // after a run or while live. Only the latest answer counts.
  const listed = top?.command
  const typed = listed?.searches ? q : ''
  useEffect(() => {
    if (!listed?.open) return
    let current = true
    const timer = setTimeout(
      () =>
        listed.open!(typed).then(
          (found) => current && setLevels((all) => all.map((l) => (l.command === listed ? { ...l, rows: found.map(fromCommand), state: undefined } : l))),
          (e: Error) => {
            if (!current) return
            setLevels((all) => all.map((l) => (l.command === listed ? { ...l, state: 'failed' } : l)))
            toast.error(e.message)
          },
        ),
      typed ? 250 : 0,
    )
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [listed, typed, tick])
  useEffect(() => {
    if (!listed?.live) return
    const timer = setInterval(() => setTick((t) => t + 1), listed.live)
    return () => clearInterval(timer)
  }, [listed])

  /** Runs a catalog command: the palette closes for what plays; otherwise back to the list it was listed from (asked again), else it closes. */
  function runCatalog(command: Command, answer?: string) {
    const done = command.run!(answer).then(
      (message) => toast(message),
      (e: Error) => toast.error(e.message),
    )
    // What acts on the player or the queue closes the palette, wherever it was run from.
    if (command.closes) return setPaletteOpen(false)
    // A question was its own level; the actions of one row were the level above.
    const holding = levels.length - (top?.ask ? 1 : 0)
    if (holding >= 2) popTo(holding - 1)
    else if (holding === 1 && levels[0]!.command?.live) popTo(1)
    else return setPaletteOpen(false)
    void done.then(() => setTick((t) => t + 1))
  }
  const switchProfiles: Row[] = profiles.map((p) => ({ id: `profile:${p.uid}`, group: 'Actions', label: `Switch to ${p.display_name}`, icon: Repeat, to: `/profiles?pick=${encodeURIComponent(p.uid)}` }))

  /** The actions of a title, as rows. */
  const menuOf = (s: NonNullable<Row['subject']>) => itemActions(s.item, s.server, s.ref, { navigate, admin: isAdminOf(signedIn.find((x) => x.key === s.server)) })

  const items = useMemo<Row[]>(() => {
    if (top) {
      if (top.ask) return []
      // A list that searches answers what's typed; others are filtered by it.
      return q && !top.command?.searches ? filterItems(q, top.rows, top.rows.length) : top.rows
    }
    if (!finding) {
      // What's open first, then the player, what can be done from anywhere, and each server's jobs.
      const all = [...contextual, ...catalogRows.filter((r) => r.group !== 'Library'), ...actions(context), ...switchProfiles]
      return q ? filterItems(q, all, all.length) : all
    }
    if (!q) {
      const recent = recentTitles().map((t): Row => ({ id: `recent:${t.ref}`, group: 'Recent', label: t.title, hint: t.hint, poster: t.poster, server: t.server, to: `/title/${t.ref}`, lazy: t.id == null ? undefined : { server: t.server, id: t.id, ref: t.ref } }))
      // Before typing: what's open, then the everyday places (views and administration show once typed).
      const everyday = places(context).filter((p) => !p.hint?.startsWith('Admin') && !p.id.startsWith('view:'))
      return [...recent, ...libraryRows, ...everyday.slice(0, 8)]
    }
    if (verb && verb.verb !== 'request' && verb.verb !== 'open') {
      // "play muse": the titles that can take it, as ready commands.
      const commands = found.flatMap((row): Row[] => {
        if (!row.subject) return []
        const action = verbAction(verb.verb, menuOf(row.subject))
        return action ? [{ ...row, id: `verb:${row.id}`, label: `${verbLabel[verb.verb]} ${row.label}`, to: undefined, run: action.onSelect, subject: undefined, said: { key: verb.verb === 'play next' ? 'play-next' : verb.verb === 'start radio' ? 'radio' : verb.verb, subject: row.label } }] : []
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
      ...filterItems(q, catalogRows, PER_GROUP),
      ...requests,
      searchRow,
    ]
    // `context` and the catalog are rebuilt each render from the stores read above.
  }, [mode, q, found, requests, top, registered, signedIn, libraries, lists, advanced, profiles, music, currentNow()?.paused])

  // A new text, or entering or leaving a list, selects the first row; results arriving keep it.
  useEffect(() => setSelectedId(null), [q, levels.length])
  // Moving off a row forgets a confirmation it waited for.
  useEffect(() => setConfirming(null), [selectedId, levels.length])
  const at = items.findIndex((item) => item.id === selectedId)
  const selected = at < 0 ? 0 : at
  const setSelected = (index: number) => setSelectedId(items[index]?.id ?? null)
  useEffect(() => {
    list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' })
  }, [selected, items])

  function choose(item: Row | undefined) {
    if (!item) return
    const command = item.command
    if (command && !item.to) {
      if (command.ask && command.run) return push({ title: command.label, rows: [], ask: command })
      if (command.run) {
        if (command.confirm && confirming !== item.id) return setConfirming(item.id)
        return runCatalog(command)
      }
      if (command.open) return void enter(item)
      return
    }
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
    // No clear match: the assistant takes the words, when there is one.
    if (!clear && assistantReady()) {
      setPaletteOpen(false)
      if (!document.hasFocus()) bringForward()
      void askAssistant(wanted, { spoken: true })
      return voiceDone('Asking the assistant…')
    }
    // Behind other apps (desktop): playing stays in the background; opening a page, or choosing, comes forward.
    if (!document.hasFocus() && (!clear || (!clear.run && clear.to))) bringForward()
    if (clear) choose(clear)
    // A page opened says its title; an action without its own reply, "done".
    voiceDone(clear ? clear.label : 'Choose one', !clear ? { key: 'choose-one' } : (clear.said ?? (clear.to ? { key: 'title', subject: clear.label } : { key: 'done' })))
  }, [items, foundFor])

  /** A title's actions (the app's own menu), as rows. */
  const menuRows = (title: string, menu: MenuAction[]): Row[] => menu.map((a, i) => ({ id: `sub:${i}:${a.label}`, group: title, label: a.label, icon: a.icon, run: a.onSelect }))

  /** → on a row: a title's actions, or a catalog list, in place. */
  /** Which title is being loaded: a late answer for a title left meanwhile is dropped. */
  const entering = useRef(0)
  function enter(item: Row | undefined) {
    if (item?.lazy) {
      const { server, id, ref } = item.lazy
      const current = ++entering.current
      const title = item.label
      push({ title, rows: [], state: 'loading' })
      const settle = (change: Partial<Level>) => current === entering.current && setLevels((all) => all.map((l) => (l.title === title && !l.command ? { ...l, ...change } : l)))
      void unwrap(api(server).GET('/api/v1/items/{id}', { params: { path: { id } } })).then(
        (found) => settle({ rows: menuRows(title, menuOf({ item: found, server, ref })), state: undefined }),
        () => settle({ state: 'gone' }),
      )
      return true
    }
    if (item?.subject) {
      const menu = menuOf(item.subject)
      if (!menu.length) return false
      push({ title: item.label, rows: menuRows(item.label, menu) })
      return true
    }
    const command = item?.command
    if (command?.open) {
      push({ title: command.label, rows: [], state: 'loading', command })
      return true
    }
    if (command?.ask && command.run) {
      push({ title: command.label, rows: [], ask: command })
      return true
    }
    return false
  }

  function onKey(event: KeyboardEvent<HTMLInputElement>) {
    const caretAtStart = event.currentTarget.selectionStart === 0 && event.currentTarget.selectionEnd === 0
    if (event.key === 'ArrowLeft' && top && caretAtStart) {
      event.preventDefault()
      popTo(levels.length - 1)
      return
    }
    if (event.key === 'Enter' && top?.ask) {
      event.preventDefault()
      if (q || top.ask.ask?.optional) runCatalog(top.ask, q)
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

  // Then the groups only some rows have (each server's, a list's own), in the order they come.
  const order = [...(top ? [] : openGroups(registered).map((g) => g.title)), ...(top ? [] : GROUP_ORDER), ...items.map((i) => i.group)]
  const groups = order
    .filter((group, i) => order.indexOf(group) === i)
    .map((group) => ({ group, rows: items.map((item, index) => ({ item, index })).filter((r) => r.item.group === group) }))
    .filter((g) => g.rows.length)
  const optionId = (index: number) => `palette-option-${index}`
  const headingId = (group: string) => `palette-group-${encodeURIComponent(group).replace(/[^\w-]/g, '_')}`

  return (
    <div className="flex flex-col">
      <div className="flex items-center gap-3 border-b border-border px-4">
        {top ? (
          <button type="button" aria-label={`Back from ${top.title}`} className="flex max-w-[40%] flex-none items-center gap-1 text-sm text-muted-foreground hover:text-foreground" onClick={() => popTo(levels.length - 1)}>
            <ChevronLeft className="size-5 flex-none" />
            <span className="truncate">{top.title}</span>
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
          placeholder={top?.ask ? (top.ask.ask?.placeholder ?? top.ask.ask?.label) : top ? (top.command?.searches ? top.command.hint : top.command ? `Filter ${top.title.toLowerCase()}` : `What to do with ${top.title}`) : finding ? 'Search titles, artists, people and pages, or “play …”' : 'Actions for what’s open'}
          // No autocorrect bubble or spelling marks: it's a search box, not prose.
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={onKey}
          className="h-14 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground"
        />
      </div>
      <div ref={list} id="palette-list" role="listbox" aria-label="Results" className="max-h-[min(60vh,30rem)] overflow-y-auto p-2">
        {groups.map(({ group, rows }) => (
          <div key={group} role="group" aria-labelledby={headingId(group)} className="mb-1 last:mb-0">
            {group !== 'Search' && (
              // A list named like the level it's in is named once on screen (by the back button).
              <div id={headingId(group)} role="presentation" className={cn('truncate px-3 pt-2 pb-1 text-xs font-medium text-muted-foreground', group === top?.title && 'sr-only')}>
                {group}
              </div>
            )}
            {rows.map(({ item, index }) => {
              const Icon = item.icon
              const hasActions = !!item.subject || !!item.lazy || !!item.command?.open || !!item.command?.ask
              const asking = confirming === item.id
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
                  {item.progress != null ? (
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{item.label}</span>
                      <span className="mt-1 block h-1 overflow-hidden rounded-full bg-foreground/10" aria-hidden>
                        <span className="block h-full rounded-full bg-primary" style={{ width: `${Math.round(Math.min(1, Math.max(0, item.progress)) * 100)}%` }} />
                      </span>
                    </span>
                  ) : (
                    <span className={cn('min-w-0 flex-1 truncate', asking && 'text-destructive')}>{asking ? item.command?.confirm : item.label}</span>
                  )}
                  {asking ? (
                    <span className="flex-none text-sm text-destructive">Enter to confirm</span>
                  ) : (
                    item.hint && <span className="min-w-0 max-w-[45%] flex-none truncate text-sm text-muted-foreground">{item.hint}</span>
                  )}
                  {item.detail && !asking && <span className="max-w-[45%] flex-none truncate text-sm text-muted-foreground tabular-nums">{item.detail}</span>}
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
        {!groups.length && <p className="px-3 py-6 text-center text-sm text-muted-foreground" role="status">{top?.ask ? `${top.ask.ask?.label ?? 'Your answer'}: type it, then press Enter.` : top?.state === 'loading' ? 'Loading…' : top?.state === 'gone' ? 'This title is no longer here.' : top?.state === 'failed' ? 'Couldn’t load this list.' : top ? 'Nothing here.' : verb ? `Nothing to ${verb.verb} called “${verb.rest}”.` : 'Nothing found.'}</p>}
      </div>
      <p className="sr-only" aria-live="polite">
        {items.length === 1 ? '1 result' : `${items.length} results`}
      </p>
      <p className="hidden border-t border-border px-4 py-2 text-xs text-muted-foreground sm:block">
        {top?.ask
          ? 'Enter to send · Esc to go back'
          : top
          ? '↑ ↓ to move · Enter to run · → to open · ← or Esc to go back'
          : !finding
            ? `↑ ↓ to move · Enter to run · ${paletteShortcut()} to find`
            : items[selected]?.subject || items[selected]?.lazy
              ? `↑ ↓ to move · Enter to open · → for its actions · ${actionsShortcut()} for actions`
              : `↑ ↓ to move · Enter to open · try “play …” · ${actionsShortcut()} for actions`}
      </p>
    </div>
  )
}

