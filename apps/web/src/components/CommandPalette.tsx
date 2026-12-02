import { unwrap } from '@lithium/core'
import { Film, Search } from 'lucide-react'
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { actions, filterItems, type PaletteAction, type PaletteContext, type PaletteGroup, type PaletteItem, paletteOpen, places, recentTitles, restorePaletteFocus, setPaletteOpen } from '@/lib/commandPalette'
import { ServerImg } from '@/lib/image'
import { useLibraries } from '@/lib/libraries'
import { useNav } from '@/lib/nav'
import { playlists } from '@/lib/playlists'
import { playerToggle, queue } from '@/lib/queue'
import { api, isAdminOf, servers, useServers } from '@/lib/servers'
import { signOut, useAdvanced, useSession } from '@/lib/session'
import { mergeTitles, type Source, titleRef } from '@/lib/titles'
import { isTv } from '@/lib/tv'
import { cn } from '@/lib/utils'

/** Whether Cmd (Mac) or Ctrl (elsewhere) is the shortcut's key. */
export const isMac = () => /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)

/** The shortcut as shown: ⌘P on a Mac, Ctrl P elsewhere. */
export const paletteShortcut = () => (isMac() ? '⌘P' : 'Ctrl P')

/** Titles asked of each server while typing. */
const TITLES_PER_SERVER = 8
const GROUP_ORDER: PaletteGroup[] = ['Recent', 'Titles', 'Go to', 'Actions', 'Search']

/** Cmd/Ctrl+P opens and closes the palette; never on a TV or over the full-screen player. */
function useShortcut() {
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'p' || event.shiftKey || event.altKey) return
      const mac = isMac()
      if (mac ? !event.metaKey || event.ctrlKey : !event.ctrlKey || event.metaKey) return
      if (isTv()) return
      if (!paletteOpen.get() && document.querySelector('[role=dialog][aria-label^="Playing "]')) return
      // Before the browser's print dialog, even from a text field.
      event.preventDefault()
      event.stopPropagation()
      setPaletteOpen(!paletteOpen.get())
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])
}

/** The command palette: mounted once in the layout, open with Cmd/Ctrl+P or the sidebar's entry. */
export default function CommandPalette() {
  useShortcut()
  const open = paletteOpen.use()
  return (
    <Dialog open={open} onOpenChange={setPaletteOpen}>
      <DialogContent
        className="top-[12vh] max-w-[calc(100%-2rem)] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-xl"
        showCloseButton={false}
        // Opened by a shortcut, there's no trigger for Radix to give focus back to.
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          restorePaletteFocus()
        }}
      >
        <DialogTitle className="sr-only">Search or jump to</DialogTitle>
        <DialogDescription className="sr-only">Type a title, a page or an action. Arrows move, Enter opens.</DialogDescription>
        {open && <Palette />}
      </DialogContent>
    </Dialog>
  )
}

const kindName: Record<string, string> = { movie: 'Movie', show: 'Show', artist: 'Artist', album: 'Album', video: 'Video', track: 'Track', episode: 'Episode', season: 'Season' }

function Palette() {
  const navigate = useNav()
  const signedIn = useServers()
  const { user } = useSession()
  const { libraries } = useLibraries()
  const lists = playlists.use()
  const [advanced, setAdvanced] = useAdvanced()
  const music = queue.use()
  const [query, setQuery] = useState('')
  const [titles, setTitles] = useState<PaletteItem[]>([])
  /** The selected row's id: results arriving later don't move it. */
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [canSwitch, setCanSwitch] = useState(false)
  const run = useRef(0)
  const list = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (user?.kind !== 'local') return
    void api()
      .GET('/api/v1/profiles')
      .then(({ data }) => setCanSwitch(!!data?.length))
  }, [user?.kind])

  // Titles on every signed-in server, once typing pauses; only the latest text's answer counts.
  useEffect(() => {
    const q = query.trim()
    const current = ++run.current
    if (!q) return setTitles([])
    const timer = setTimeout(() => {
      void Promise.all(
        signedIn.map((server) =>
          unwrap(api(server.key).GET('/api/v1/search', { params: { query: { q, limit: TITLES_PER_SERVER } } })).then(
            (items) => items.map((item): Source => ({ server: server.key, item })),
            () => [],
          ),
        ),
      ).then((found) => {
        if (current !== run.current) return
        const several = signedIn.length > 1
        setTitles(
          mergeTitles(found.flat())
            .slice(0, 6)
            .map((copies) => ({ ...copies[0]!, copies: copies.length }))
            .map(({ server, item, copies }) => ({
              id: `title:${server}:${item.id}`,
              group: 'Titles',
              label: item.title,
              hint: [kindName[item.kind] ?? item.kind, item.year, several && copies === 1 ? signedIn.find((s) => s.key === server)?.name : null].filter(Boolean).join(' · '),
              poster: item.poster_url,
              server,
              to: `/title/${titleRef(item, server)}`,
            })),
        )
      })
    }, 150)
    return () => clearTimeout(timer)
  }, [query, signedIn])

  const context: PaletteContext = {
    servers: signedIn,
    libraries,
    playlists: Object.fromEntries(Object.entries(lists).map(([server, found]) => [server, found.map((p) => ({ id: p.id, name: p.name }))])),
    advanced,
    canSwitch,
    music: music ? { paused: music.paused } : null,
  }
  const q = query.trim()
  const items = useMemo<PaletteItem[]>(() => {
    if (!q) {
      const recent = recentTitles().map((t): PaletteItem => ({ id: `recent:${t.ref}`, group: 'Recent', label: t.title, hint: t.hint, poster: t.poster, server: t.server, to: `/title/${t.ref}` }))
      // Before typing: the everyday places (administration shows once typed).
      const everyday = places(context).filter((p) => !p.hint?.startsWith('Admin'))
      return [...recent, ...everyday.slice(0, 8), ...actions(context)]
    }
    return [...titles, ...filterItems(q, places(context)), ...filterItems(q, actions(context)), { id: 'search', group: 'Search', label: `Search for “${q}”`, icon: Search, to: `/search?q=${encodeURIComponent(q)}` }]
    // `context` is rebuilt each render from the stores read above.
  }, [q, titles, signedIn, libraries, lists, advanced, canSwitch, music?.paused, !!music])

  // A new text selects the first row; titles arriving keep the selection where it is.
  useEffect(() => setSelectedId(null), [q])
  const found = items.findIndex((item) => item.id === selectedId)
  const selected = found < 0 ? 0 : found
  const setSelected = (index: number) => setSelectedId(items[index]?.id ?? null)
  useEffect(() => {
    list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' })
  }, [selected])

  async function act(action: PaletteAction) {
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
    }
  }

  function choose(item: PaletteItem | undefined) {
    if (!item) return
    setPaletteOpen(false)
    if (item.to) void navigate(item.to)
    else if (item.action) void act(item.action).catch((e: Error) => toast.error(e.message))
  }

  function onKey(event: KeyboardEvent<HTMLInputElement>) {
    if (!items.length) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const step = event.key === 'ArrowDown' ? 1 : -1
      setSelected((selected + step + items.length) % items.length)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      choose(items[selected])
    }
  }

  const groups = GROUP_ORDER.map((group) => ({ group, rows: items.map((item, index) => ({ item, index })).filter((r) => r.item.group === group) })).filter((g) => g.rows.length)
  const optionId = (index: number) => `palette-option-${index}`

  return (
    <div className="flex flex-col">
      <div className="flex items-center gap-3 border-b border-border px-4">
        <Search className="size-5 flex-none text-muted-foreground" aria-hidden />
        <input
          autoFocus
          role="combobox"
          aria-expanded
          aria-controls="palette-list"
          aria-autocomplete="list"
          aria-activedescendant={items.length ? optionId(selected) : undefined}
          aria-label="Search or jump to"
          placeholder="Search titles, pages and actions"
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
      <div ref={list} id="palette-list" role="listbox" aria-label="Results" className="max-h-[min(60vh,28rem)] overflow-y-auto p-2">
        {groups.map(({ group, rows }) => (
          <div key={group} role="group" aria-labelledby={`palette-group-${group}`} className="mb-1 last:mb-0">
            {group !== 'Search' && (
              <div id={`palette-group-${group}`} role="presentation" className="px-3 pt-2 pb-1 text-xs font-medium text-muted-foreground">
                {group}
              </div>
            )}
            {rows.map(({ item, index }) => {
              const Icon = item.icon
              return (
                <div
                  key={item.id}
                  id={optionId(index)}
                  role="option"
                  aria-selected={index === selected}
                  className={cn('flex cursor-pointer items-center gap-3 rounded-md px-3 py-2', index === selected ? 'bg-surface-raised text-foreground' : 'text-foreground/90')}
                  onMouseMove={() => index !== selected && setSelected(index)}
                  onClick={() => choose(item)}
                >
                  {item.poster !== undefined ? (
                    <span className="grid h-10 w-7 flex-none place-items-center overflow-hidden rounded-sm bg-foreground/10">
                      {item.poster ? <ServerImg server={item.server} src={`${item.poster}&width=120`} alt="" className="size-full object-cover" /> : <Film className="size-4 text-muted-foreground" aria-hidden />}
                    </span>
                  ) : (
                    Icon && <Icon className="size-5 flex-none text-muted-foreground" aria-hidden />
                  )}
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  {item.hint && <span className="flex-none truncate text-sm text-muted-foreground">{item.hint}</span>}
                </div>
              )
            })}
          </div>
        ))}
        {!groups.length && <p className="px-3 py-6 text-center text-sm text-muted-foreground">Nothing found.</p>}
      </div>
      <p className="sr-only" aria-live="polite">
        {items.length === 1 ? '1 result' : `${items.length} results`}
      </p>
      <p className="hidden border-t border-border px-4 py-2 text-xs text-muted-foreground sm:block">↑ ↓ to move · Enter to open · Esc to close</p>
    </div>
  )
}
