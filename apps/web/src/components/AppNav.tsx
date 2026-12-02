import { ArrowDownToLine, CalendarDays, Clapperboard, Compass, Film, Home, Inbox, LoaderCircle, Music, Repeat, Search, Server, Settings, Tv } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useLocation } from 'react-router'
import { catalog } from '@/lib/offline/catalog'
import logo from '@/assets/logo.png'
import PlaylistNav from '@/components/playlists/PlaylistNav'
import { paletteShortcut } from '@/components/CommandPalette'
import UserAvatar from '@/components/UserAvatar'
import { setPaletteOpen } from '@/lib/commandPalette'
import { api } from '@/lib/connection'
import { libraryRef, useLibraries } from '@/lib/libraries'
import { Link } from '@/lib/nav'
import { canRequest } from '@/lib/requests'
import { serverPath } from '@/lib/serverPaths'
import { useServers } from '@/lib/servers'
import { useAdministered, useSession } from '@/lib/session'
import { onTv } from '@/lib/tv'
import { cn } from '@/lib/utils'

const kindIcon = { movies: Film, shows: Tv, music: Music, other: Clapperboard } as const
const item = 'flex items-center gap-3 rounded-md px-3 py-2.5 text-[0.95rem] text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground'
const current = 'bg-surface-raised font-medium text-foreground'

export default function AppNav({ onNavigate }: { onNavigate?: () => void }) {
  const { user: activeUser } = useSession()
  const signedIn = useServers()
  const administered = useAdministered()
  const { libraries } = useLibraries()
  const { pathname } = useLocation()
  const user = signedIn[0]?.user ?? null
  const several = signedIn.length > 1
  const serverName = (key: string) => signedIn.find((s) => s.key === key)?.name ?? ''
  /** The server whose administration is open, if any. */
  const openKey = /^\/server\/([^/]+)/.exec(pathname)?.[1]
  const openServer = openKey ? administered.find((s) => s.key === decodeURIComponent(openKey)) : undefined
  /** Profiles this device can switch to (people with a PIN); the link shows only when there are some. */
  const [canSwitch, setCanSwitch] = useState(false)
  useEffect(() => {
    if (activeUser?.kind !== 'local') return
    void api()
      .GET('/api/v1/profiles')
      .then(({ data }) => setCanSwitch(!!data?.length))
  }, [activeUser?.kind])

  const offlineRoots = catalog.use().roots.length > 0
  const links = [
    { to: '/', label: 'Home', icon: Home },
    { to: '/search', label: 'Search', icon: Search },
    { to: '/discover', label: 'Discover', icon: Compass },
    { to: '/calendar', label: 'Calendar', icon: CalendarDays },
    ...(signedIn.some(canRequest) ? [{ to: '/requests', label: 'Requests', icon: Inbox }] : []),
  ]
  const bottomLinks = [
    ...(administered.length ? [{ to: '/server', label: 'Servers', icon: Server }] : []),
    // Once something is kept on this device: its titles, playable without a network.
    ...(offlineRoots ? [{ to: '/offline', label: 'Offline', icon: ArrowDownToLine }] : []),
    { to: '/settings', label: 'Settings', icon: Settings },
  ]
  const renderLink = (link: (typeof bottomLinks)[number]) => (
    <div key={link.to} className="flex flex-col gap-1">
      <Link to={link.to} className={cn(item, active(link.to) && current)} aria-current={pathname === link.to ? 'page' : undefined} onClick={onNavigate}>
        <link.icon className={cn('size-5', active(link.to) && 'text-primary')} />
        {link.label}
      </Link>
      {link.to === '/server' && (
        <div className="flex flex-col gap-1" role="group" aria-label="Servers you manage">
          {administered.map((server) => {
            const to = serverPath(server.key, '')
            const here = openServer?.key === server.key
            return (
              <Link key={server.key} to={to} className={cn(item, 'py-2 pl-11 text-sm', here && current)} aria-current={here ? 'page' : undefined} onClick={onNavigate}>
                <span className="truncate">{server.name || 'Unnamed server'}</span>
              </Link>
            )
          })}
        </div>
      )}
    </div>
  )
  const active = (to: string) => (to === '/' ? pathname === to : pathname === to || pathname.startsWith(`${to}/`))

  return (
    <nav className="flex h-full flex-col px-4 py-6" aria-label="Main">
      <Link to="/" className="mb-6 flex items-center gap-1.5 px-1.5 font-logo text-xl font-medium tracking-tight" onClick={onNavigate}>
        <img src={logo} alt="" className="size-8" />
        Lithium
      </Link>
      {!onTv() && (
        <button
          type="button"
          aria-label="Search or jump to"
          aria-keyshortcuts={paletteShortcut() === '⌘P' ? 'Meta+P' : 'Control+P'}
          className={cn(item, 'mb-3 w-full border border-border bg-background/40 text-left')}
          onClick={() => {
            onNavigate?.()
            setPaletteOpen(true)
          }}
        >
          <Search className="size-5" />
          <span className="flex-1 truncate">Jump to…</span>
          <kbd className="rounded border border-border px-1.5 font-sans text-xs text-muted-foreground">{paletteShortcut()}</kbd>
        </button>
      )}
      {/* The logo and the bottom block stay put; when the pages, libraries and playlists don't fit, they scroll. */}
      <div className="-mx-2 flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-2 py-1">
      {links.map(renderLink)}

      {libraries.length > 0 && (
        <>
          {libraries.map((library) => {
            const Icon = kindIcon[library.kind]
            const to = `/libraries/${library.server}/${library.id}`
            return (
              <Link key={libraryRef(library)} to={to} className={cn(item, pathname === to && current)} aria-current={pathname === to ? 'page' : undefined} onClick={onNavigate}>
                <Icon className="size-5" />
                <span className="flex-1 truncate">
                  {library.name}
                  {several && <span className="text-muted-foreground"> · {serverName(library.server)}</span>}
                </span>
                {/* Syncing: the library's scan runs (live, from its scan events). */}
                {library.scanning && (
                  <>
                    <LoaderCircle className="size-4 flex-none animate-spin text-muted-foreground motion-reduce:animate-none" aria-hidden="true" />
                    <span className="sr-only">Scanning</span>
                  </>
                )}
              </Link>
            )
          })}
        </>
      )}
      <PlaylistNav onNavigate={onNavigate} />
      </div>

      <div className="flex flex-col gap-1 pt-6">
        {bottomLinks.map(renderLink)}
        {user && (
          <Link to="/settings" className={item} onClick={onNavigate}>
            <UserAvatar name={user.display_name} seed={user.uid} url={user.avatar_url} size="xs" />
            <span className="min-w-0 flex-1 truncate">{user.display_name}</span>
          </Link>
        )}
        {canSwitch && (
          <Link to="/profiles" className={item} onClick={onNavigate}>
            <Repeat className="size-5" /> Switch profile
          </Link>
        )}
      </div>
    </nav>
  )
}
