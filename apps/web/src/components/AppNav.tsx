import { ArrowDownToLine, Bug, Heart, Share2, CalendarDays, Lightbulb, Mic, MonitorSmartphone, ChevronsUpDown, Compass, Home, Inbox, Info, LoaderCircle, PanelLeft, Repeat, Search, Server, Settings, Settings2, Unplug } from 'lucide-react'
import { type ComponentType, type ReactNode, type RefObject, useEffect, useRef, useState } from 'react'
import { Tooltip } from 'radix-ui'
import { useLocation } from 'react-router'
import logo from '@/assets/logo.png'
import { paletteShortcut } from '@/components/CommandPalette'
import PlaylistNav from '@/components/playlists/PlaylistNav'
import { downText } from '@/components/ServerDown'
import SidebarSettings from '@/components/settings/SidebarSettings'
import UserAvatar from '@/components/UserAvatar'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { setPaletteOpen } from '@/lib/commandPalette'
import { api } from '@/lib/connection'
import { type FeedbackKind, openFeedback } from '@/lib/feedback'
import { openShare } from '@/lib/shareLithium'
import { canSponsor, openSponsor } from '@/lib/sponsor'
import { activity, activityDetails, type Library, libraryRef, useLibraries } from '@/lib/libraries'
import { libraryIcon } from '@/lib/libraryIcons'
import { Link } from '@/lib/nav'
import { catalog } from '@/lib/offline/catalog'
import { canRequest } from '@/lib/requests'
import { messages, useDownTest } from '@/lib/reachability'
import { serverPath } from '@/lib/serverPaths'
import { entry, isAdminOf, useServers } from '@/lib/servers'
import { useAdministered, useSession } from '@/lib/session'
import { arrange, libraryEntry, useSidebar } from '@/lib/sidebar'
import { canListen, startListening, stopListening, voice } from '@/lib/voice'
import { onTv } from '@/lib/tv'
import { scrollPageToTop } from '@/lib/smoothScroll'
import { cn } from '@/lib/utils'
import { controlling, openRemote, otherApps, tooOld } from '@/lib/remote'

// Rows tighten on short windows: 8 libraries and the playlists fit at 1280×800 without scrolling.
const item = 'flex items-center gap-3 rounded-md px-3 py-2 [@media(max-height:56rem)]:py-1.5 text-[0.95rem] text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground'
const current = 'bg-surface-raised font-medium text-foreground'
const rowButton = 'grid h-9 flex-1 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground'
const rowCurrent = 'bg-surface-raised text-primary'

/** An entry of the arranged part: Home, a library, or the playlists. */
type Entry = { id: string; render: () => ReactNode }

export default function AppNav({ onNavigate }: { onNavigate?: () => void }) {
  const { user: activeUser } = useSession()
  /** The sidebar's settings, open in a dialog from the icon beside the logo. */
  const [customizing, setCustomizing] = useState(false)
  const customize = useRef<HTMLButtonElement>(null)
  const menuTrigger = useRef<HTMLButtonElement>(null)
  // Set when an item opens a dialog: the menu then leaves focus to it (taking it back would close the
  // dialog), and the dialog gives it back to the menu's button when it closes.
  const toDialog = useRef(false)
  const signedIn = useServers()
  const administered = useAdministered()
  const { libraries, progress } = useLibraries()
  const { pathname } = useLocation()
  const [prefs, setPrefs] = useSidebar()
  const user = activeUser ?? signedIn[0]?.user ?? null
  const several = signedIn.length > 1
  const serverName = (key: string) => signedIn.find((s) => s.key === key)?.name ?? ''
  const isDown = useDownTest()
  const said = messages.use()
  const switchProfile = useCanSwitchProfile()
  const offlineRoots = catalog.use().roots.length > 0
  const active = (to: string) => (to === '/' ? pathname === to : pathname === to || pathname.startsWith(`${to}/`))

  const headerLinks: { to: string; label: string; icon: ComponentType<{ className?: string }> }[] = [
    { to: '/discover', label: 'Discover', icon: Compass },
    { to: '/calendar', label: 'Calendar', icon: CalendarDays },
    ...(signedIn.some(canRequest) ? [{ to: '/requests', label: 'Requests', icon: Inbox }] : []),
  ]

  /** The page's own link, clicked again: back to its top. */
  const toTopIfHere = (to: string) => {
    if (pathname === to) scrollPageToTop()
    onNavigate?.()
  }

  const libraryLink = (library: Library) => {
    const Icon = libraryIcon(library)
    const to = `/libraries/${library.server}/${library.id}`
    return (
      <Link key={to} to={to} className={cn(item, pathname === to && current)} aria-current={pathname === to ? 'page' : undefined} onClick={() => toTopIfHere(to)}>
        <Icon className={cn('size-5', isDown(library.server) && 'opacity-50')} />
        <span className={cn('flex-1 truncate', isDown(library.server) && 'text-muted-foreground')}>
          {library.name}
          {several && <span className="text-muted-foreground"> · {serverName(library.server)}</span>}
        </span>
        {isDown(library.server) ? (
          <SideHint icon={<Unplug className="size-4 text-muted-foreground" aria-hidden="true" />} title={downText(serverName(library.server))} lines={said[library.server] ? [said[library.server]!] : []} spoken={[downText(serverName(library.server)), said[library.server] ?? '']} />
        ) : (
          // What a server is busy with is for the people who run it (owner and admins).
          activity(library) &&
          isAdminOf(entry(library.server)) && (
            <SideHint
              icon={<LoaderCircle className="size-4 animate-spin text-primary motion-reduce:animate-none" aria-hidden="true" />}
              title={library.name}
              lines={activityDetails(library, progress[libraryRef(library)])}
              spoken={activityDetails(library, progress[libraryRef(library)])}
            />
          )
        )}
      </Link>
    )
  }
  const entries: Entry[] = [
    {
      id: 'home',
      render: () => (
        <Link key="home" to="/" className={cn(item, active('/') && current)} aria-current={pathname === '/' ? 'page' : undefined} onClick={() => toTopIfHere('/')}>
          <Home className={cn('size-5', active('/') && 'text-primary')} />
          Home
        </Link>
      ),
    },
    ...libraries.map((library) => ({ id: libraryEntry(library.server, library.id), render: () => libraryLink(library) })),
    {
      id: 'playlists',
      render: () => <PlaylistNav key="playlists" onNavigate={onNavigate} open={prefs.playlists_open} onOpenChange={(open) => setPrefs({ ...prefs, playlists_open: open })} />,
    },
  ]
  const { shown } = arrange(entries, prefs)
  const listening = voice.use()?.phase === 'listening'

  // Only apps this one can control (an older version can't be).
  const others = otherApps.use()?.filter((a) => !tooOld(a))
  const held = controlling.use()
  return (
    <Tooltip.Provider delayDuration={150}>
    <nav className="flex h-full flex-col px-4 py-5" aria-label="Main">
      {/* The logo (32 px, 6 px in) is centred on the entries' icons below (centres 22 px in); the name starts where their labels do (44 px in).
          The sidebar's own settings sit at the end of its row. */}
      <div className="mb-5 flex items-center justify-between gap-2">
        <Link to="/" className="ml-1.5 flex items-center gap-1.5 rounded-md py-1 font-logo text-xl font-medium tracking-tight" onClick={onNavigate}>
          <img src={logo} alt="" className="size-8" />
          Lithium
        </Link>
        <Dialog open={customizing} onOpenChange={setCustomizing}>
          <DialogTrigger asChild>
            <button
              ref={customize}
              type="button"
              aria-label="Customize the sidebar"
              title="Customize the sidebar"
              className="grid size-9 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground"
            >
              <Settings2 className="size-5" />
            </button>
          </DialogTrigger>
          <DialogContent
            className="max-h-[calc(100dvh-2rem)] overflow-y-auto p-8 sm:max-w-lg"
            // Back on the icon, for the keys and the remote (Radix sometimes leaves it on the page).
            onCloseAutoFocus={(event) => {
              event.preventDefault()
              customize.current?.focus()
            }}
          >
            <DialogHeader>
              <DialogTitle className="text-2xl">Customize the sidebar</DialogTitle>
              <DialogDescription>What it shows, and in which order. It follows you on every device; each profile has its own.</DialogDescription>
            </DialogHeader>
            <SidebarSettings />
            <DialogFooter>
              <Button variant="secondary" onClick={() => setCustomizing(false)}>
                Done
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      {/* Search and the places beside the libraries: equal icon buttons, named in their tooltips; keys enter the row at Search. */}
      <div className="mb-4 flex gap-0.5 rounded-lg bg-foreground/5 p-1" role="group" aria-label="Explore" data-nav-entry>
        {onTv() ? (
          <Link to="/search" aria-label="Search" title="Search" aria-current={active('/search') ? 'page' : undefined} className={cn(rowButton, active('/search') && rowCurrent)} onClick={onNavigate}>
            <Search className="size-5" />
          </Link>
        ) : (
          <button
            type="button"
            aria-label="Search or jump to"
            title={`Search or jump to (${paletteShortcut()})`}
            aria-keyshortcuts={paletteShortcut() === '⌘P' ? 'Meta+P' : 'Control+P'}
            className={rowButton}
            onClick={() => {
              onNavigate?.()
              setPaletteOpen(true)
            }}
          >
            <Search className="size-5" />
          </button>
        )}
        {canListen() && (
          <button
            type="button"
            aria-label={listening ? 'Stop listening' : 'Speak a command'}
            aria-pressed={listening}
            title="Speak a command (hold ⌥ Space)"
            className={cn(rowButton, listening && rowCurrent)}
            onClick={() => (listening ? void stopListening() : startListening(true))}
          >
            <Mic className="size-5" />
          </button>
        )}
        {headerLinks.map((link) => (
          <Link
            key={link.to}
            to={link.to}
            aria-label={link.label}
            title={link.label}
            aria-current={active(link.to) ? 'page' : undefined}
            className={cn(rowButton, active(link.to) && rowCurrent)}
            onClick={onNavigate}
          >
            <link.icon className="size-5" />
          </Link>
        ))}
      </div>

      {/* Home, the libraries and the playlists, as the person arranged them; they scroll only when they can't fit. */}
      <div className="-mx-2 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2 py-1">{shown.map((entry) => entry.render())}</div>

      {user && (
        <div className="pt-3">
          <DropdownMenu>
            <DropdownMenuTrigger ref={menuTrigger} className={cn(item, 'w-full text-left')} aria-label={`${user.display_name}: profile, settings and servers`}>
              <UserAvatar name={user.display_name} seed={user.uid} url={user.avatar_url} size="xs" />
              <span className="min-w-0 flex-1 truncate">{user.display_name}</span>
              <ChevronsUpDown className="size-4 flex-none" />
            </DropdownMenuTrigger>
            <DropdownMenuContent
              side="top"
              align="start"
              className="w-60"
              onCloseAutoFocus={(e) => {
                // Focus goes back to the menu's button without scrolling the page (the default does).
                e.preventDefault()
                if (!toDialog.current) menuTrigger.current?.focus({ preventScroll: true })
                toDialog.current = false
              }}
            >
              <MenuLink to="/about" icon={Info} onNavigate={onNavigate}>
                About {__APP_VERSION__}
              </MenuLink>
              <FeedbackItem kind="feature" icon={Lightbulb} opener={menuTrigger} onNavigate={() => {
                  toDialog.current = true
                  onNavigate?.()
                }}>
                Request a feature
              </FeedbackItem>
              <FeedbackItem kind="issue" icon={Bug} opener={menuTrigger} onNavigate={() => {
                  toDialog.current = true
                  onNavigate?.()
                }}>
                Declare an issue
              </FeedbackItem>
              {canSponsor() && (
                <DropdownMenuItem
                  onSelect={() => {
                    onNavigate?.()
                    toDialog.current = true
                    openSponsor(menuTrigger.current)
                  }}
                >
                  <Heart />
                  Sponsor Lithium
                </DropdownMenuItem>
              )}
              {canSponsor() && (
                <DropdownMenuItem
                  onSelect={() => {
                    onNavigate?.()
                    toDialog.current = true
                    openShare(menuTrigger.current)
                  }}
                >
                  <Share2 />
                  Share Lithium
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              {administered.length > 0 && (
                <>
                  <DropdownMenuLabel className="text-xs text-muted-foreground">Servers you manage</DropdownMenuLabel>
                  {administered.map((server) => (
                    <MenuLink key={server.key} to={serverPath(server.key, '')} icon={Server} onNavigate={onNavigate}>
                      {server.name || 'Unnamed server'}
                    </MenuLink>
                  ))}
                  <DropdownMenuSeparator />
                </>
              )}
              <MenuLink to="/settings" icon={Settings} onNavigate={onNavigate}>
                Settings
              </MenuLink>
              <MenuLink to="/settings/appearance" icon={PanelLeft} onNavigate={onNavigate}>
                Customize the sidebar
              </MenuLink>
              {offlineRoots && (
                <MenuLink to="/offline" icon={ArrowDownToLine} onNavigate={onNavigate}>
                  Offline
                </MenuLink>
              )}
              {!!others?.length && (
                <DropdownMenuItem
                  className={cn(held && 'text-primary focus:text-primary')}
                  onSelect={() => {
                    onNavigate?.()
                    openRemote()
                  }}
                >
                  <MonitorSmartphone className={cn(held && 'text-primary')} />
                  {held ? (
                    <span className="truncate">Controlling {held.device}</span>
                  ) : (
                    <>
                      <span className="flex-1 truncate">Your other apps</span>
                      <span className="text-muted-foreground tabular-nums">{others.length}</span>
                    </>
                  )}
                </DropdownMenuItem>
              )}
              {switchProfile && (
                <>
                  <DropdownMenuSeparator />
                  <MenuLink to="/profiles" icon={Repeat} onNavigate={onNavigate}>
                    Switch profile
                  </MenuLink>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}
    </nav>
    </Tooltip.Provider>
  )
}

/** Whether this device can switch profile: the account has profiles (or is one). */
export function useCanSwitchProfile() {
  const { user } = useSession()
  const [canSwitch, setCanSwitch] = useState(false)
  useEffect(() => {
    if (user?.kind !== 'local') return
    void api()
      .GET('/api/v1/me/profiles')
      .then(({ data }) => setCanSwitch((data?.length ?? 0) > 1))
  }, [user?.kind, user?.id])
  return canSwitch
}

function FeedbackItem({ kind, icon: Icon, opener, onNavigate, children }: { kind: FeedbackKind; icon: ComponentType<{ className?: string }>; opener: RefObject<HTMLButtonElement | null>; onNavigate?: () => void; children: ReactNode }) {
  return (
    // The menu's button gets focus back when the dialog closes (the item is gone by then).
    <DropdownMenuItem
      onSelect={() => {
        onNavigate?.()
        openFeedback(kind, opener.current)
      }}
    >
      <Icon />
      <span className="truncate">{children}</span>
    </DropdownMenuItem>
  )
}

function MenuLink({ to, icon: Icon, onNavigate, children }: { to: string; icon: ComponentType<{ className?: string }>; onNavigate?: () => void; children: ReactNode }) {
  return (
    <DropdownMenuItem asChild>
      <Link to={to} onClick={onNavigate}>
        <Icon />
        <span className="truncate">{children}</span>
      </Link>
    </DropdownMenuItem>
  )
}

/** A sidebar row's trailing icon with a card on hover; the card's text is read out for screen readers too. */
function SideHint({ icon, title, lines, spoken }: { icon: ReactNode; title: string; lines: string[]; /** Read out after the row's name. */ spoken: string[] }) {
  return (
    <>
      <Tooltip.Root>
        <Tooltip.Trigger asChild>
          <span className="-m-1 flex-none p-1">{icon}</span>
        </Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Content side="right" sideOffset={12} className="z-50 max-w-72 rounded-lg border border-border bg-popover px-3 py-2.5 text-sm text-popover-foreground shadow-lg">
            <p className={cn('font-medium', lines.length > 0 && 'mb-1')}>{title}</p>
            <ul className="flex flex-col gap-0.5 text-muted-foreground">
              {lines.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </Tooltip.Content>
        </Tooltip.Portal>
      </Tooltip.Root>
      <span className="sr-only">{spoken.filter(Boolean).join(', ')}</span>
    </>
  )
}
