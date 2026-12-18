import VoicePill from '@/components/VoicePill'
import AgentControl from '@/components/AgentControl'
import AssistantButton from '@/components/assistant/AssistantButton'
import AiConsentDialog from '@/components/assistant/AiConsentDialog'
import AssistantPanel from '@/components/assistant/AssistantPanel'
import { installAssistantKey } from '@/lib/assistant'
import TogetherHost from '@/components/TogetherHost'
import { installDesktopVoice } from '@/lib/desktopVoice'
import { installDesktopTray } from '@/lib/desktopTray'
import { installDiscordPresence } from '@/lib/discordPresence'
import { installAndroidVoice } from '@/lib/androidVoice'
import { installDesktopUpdates } from '@/lib/desktop'
import { installControlTaps } from '@/lib/haptics'
import { installMediaKeysAlways } from '@/lib/mediaSession'
import { installVoiceKey } from '@/lib/voice'
import { Menu } from 'lucide-react'
import { onComeback, reachable } from '@/lib/reachability'
import { syncOffline } from '@/lib/offline/sync'
import { flushProgress } from '@/lib/offline/progress'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigationType } from 'react-router'
import logo from '@/assets/logo.png'
import AppNav from '@/components/AppNav'
import QueuePlayer from '@/components/QueuePlayer'
import AddToPlaylistDialog from '@/components/playlists/AddToPlaylistDialog'
import PageStack from '@/components/PageStack'
import BackButton from '@/components/BackButton'
import CastBar from '@/components/CastBar'
import CastReceiver from '@/components/CastReceiver'
import CommandPalette from '@/components/CommandPalette'
import FeedbackDialog from '@/components/FeedbackDialog'
import CopyToServerDialog from '@/components/CopyToServerDialog'
import ImportDialog from '@/components/import/ImportDialog'
import MoveDialog from '@/components/MoveDialog'
import MediaInfoDialog from '@/components/MediaInfoDialog'
import ShareLinkDialog from '@/components/ShareLinkDialog'
import SidebarDialog from '@/components/settings/SidebarDialog'
import { canShare, canSponsor } from '@/lib/sponsor'
import SponsorDialog from '@/components/SponsorDialog'
import ShareDialog from '@/components/ShareDialog'
import ShortcutsDialog from '@/components/ShortcutsDialog'
import FocusBackdrop from '@/components/FocusBackdrop'
import JobsPill from '@/components/JobsPill'
import TorrentDrop from '@/components/TorrentDrop'
import SystemNotifications from '@/components/SystemNotifications'
import TabBar from '@/components/TabBar'
import LocalNetworkExplanation from '@/components/LocalNetworkExplanation'
import NearbyPrompt from '@/components/NearbyPrompt'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { Toaster } from '@/components/ui/sonner'
import RemoteBar from '@/components/RemoteBar'
import RemotePanel from '@/components/RemotePanel'
import { controlling } from '@/lib/remote'
import { refreshLibraries, useFollowLibraries } from '@/lib/libraries'
import { canImport } from '@/lib/mediaImport'
import { casting } from '@/lib/cast'
import { persistQueue, queue } from '@/lib/queue'
import { loadEqualizer } from '@/lib/equalizer'
import { api, servers } from '@/lib/servers'
import { Link } from '@/lib/nav'
import { cn } from '@/lib/utils'
import { useHideOnScroll } from '@/hooks/useHideOnScroll'
import { focusFirstMedia, keyboardOrTv } from '@/lib/focusFirstMedia'
import { isTv } from '@/lib/tv'
import { usePhone } from '@/lib/phone'
import { useScrollMemory } from '@/hooks/useScrollMemory'
import { useTrackpadBack } from '@/hooks/useTrackpadBack'
import { noteFocus, restoreFocus } from '@/lib/focusMemory'
import { fromSideNav } from '@/components/SideNav'

export default function DefaultLayout({ children }: { children: ReactNode }) {
  const [menuOpen, setMenuOpen] = useState(false)
  const headerHidden = useHideOnScroll()
  // For keyboard and TV users, a new page starts on its first media (so does a TV app's first
  // page); Back and Forward return focus where it was.
  const main = useRef<HTMLElement>(null)
  const location = useLocation()
  const navigation = useNavigationType()
  const first = useRef(true)
  useEffect(() => {
    const launch = first.current
    first.current = false
    // The shown page of the stack (the ones under it are kept in the page too).
    const shown = main.current?.querySelector<HTMLElement>('[data-page-top]') ?? main.current
    if (!shown) return
    const unnote = noteFocus(shown, location.key)
    // Opened from the list beside it: focus stays there (SideNav), unless the person goes Back to it.
    if (!keyboardOrTv() || (navigation !== 'POP' && fromSideNav(location.state))) return unnote
    const cancel = navigation === 'POP' && !launch ? restoreFocus(shown, location.key) : navigation !== 'POP' || isTv() ? focusFirstMedia(shown) : undefined
    return () => {
      unnote()
      cancel?.()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per page, as it arrives
  }, [location.key])
  // Both hooks run on every render (a short-circuit would skip one and break React's hook order).
  const music = queue.use()
  const cast = casting.use()
  const held = controlling.use()
  const playing = !!music || !!cast || !!held
  const phone = usePhone()
  useEffect(() => {
    void refreshLibraries().catch(() => {})
  }, [])
  useEffect(persistQueue, [])
  // Each server's equalizer, ready before music plays (it decides how a song is streamed).
  useEffect(() => servers.get().forEach((s) => loadEqualizer(s.key)), [])
  useScrollMemory()
  useTrackpadBack()
  const stacked = phone && !/^\/server\//.test(location.pathname)
  // Progress made without the server is sent, and titles kept offline follow their servers: at start,
  // every 15 minutes, and when the network or a server is back (a tunnel ends with no "online" event).
  useEffect(() => {
    const sync = () => void syncOffline()
    sync()
    const every = setInterval(sync, 15 * 60_000)
    // Back: the progress goes at once, not behind the rest of the sync.
    const off = onComeback(() => {
      void flushProgress()
      sync()
    })
    // A server out of reach is asked again every 10 s: its return is noticed even with no events
    // socket to say so (one that never dropped, or waits long to reconnect).
    const probe = setInterval(() => {
      for (const [key, up] of Object.entries(reachable.get())) if (!up) void api(key).GET('/api/v1/health', { signal: AbortSignal.timeout(5000) }).catch(() => {})
    }, 10_000)
    return () => {
      clearInterval(every)
      clearInterval(probe)
      off()
    }
  }, [])
  useFollowLibraries()
  useEffect(installVoiceKey, [])
  useEffect(installAssistantKey, [])
  useEffect(() => void installDesktopVoice(), [])
  useEffect(() => void installAndroidVoice(), [])
  useEffect(installMediaKeysAlways, [])
  useEffect(installControlTaps, [])
  // The desktop app's updates, offered as they're found.
  useEffect(() => {
    const stop = installDesktopUpdates()
    return () => void stop.then((unlisten) => unlisten?.())
  }, [])
  // The tray's mini player shows and drives what plays here.
  useEffect(() => {
    const stop = installDesktopTray()
    return () => void stop.then((undo) => undo?.())
  }, [])
  // Discord's "Listening to" (desktop app, when turned on).
  useEffect(() => {
    const stop = installDiscordPresence()
    return () => void stop.then((undo) => undo?.())
  }, [])

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[14.5rem_minmax(0,1fr)]">
      <FocusBackdrop item={null} fallback />
      <TorrentDrop />
      {/* Floating UI: an inset panel; in the Mac app it starts below the window buttons. */}
      <aside data-nav-side className="sticky top-0 hidden h-dvh overflow-y-auto bg-surface mac-app:pt-10 lg:block floating:top-3 floating:my-3 floating:ml-3 floating:h-[calc(100dvh-1.5rem)] floating:rounded-xl floating:border floating:border-border floating:shadow-lg mac-app:floating:top-10 mac-app:floating:mt-10 mac-app:floating:h-[calc(100dvh-3.25rem)] mac-app:floating:pt-0">
        {/* Mac app: room for the window buttons (the padding above, within the height), and a handle to move the window by. */}
        <div data-tauri-drag-region className="absolute inset-x-0 top-0 hidden h-10 mac-app:block" />
        <AppNav />
      </aside>

      {/* Tablets: a top bar with the menu; phones have the tab bar instead. */}
      {/* It slides up while the page scrolls down, back on scrolling up (and while focus is in it). */}
      <header
        data-tauri-drag-region
        className={cn(
          'sticky top-0 z-20 hidden items-center gap-3 bg-surface/95 px-4 py-3 mac-app:pl-24 md:flex lg:hidden motion-safe:transition-transform motion-safe:duration-300 focus-within:translate-y-0',
          headerHidden && !menuOpen && '-translate-y-full',
        )}
      >
        <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
          <SheetTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="Open menu">
              <Menu />
            </Button>
          </SheetTrigger>
          <SheetContent side="left" closeButton={false} className="w-72 bg-surface p-0">
            <SheetTitle className="sr-only">Menu</SheetTitle>
            <AppNav onNavigate={() => setMenuOpen(false)} />
          </SheetContent>
        </Sheet>
        <Link to="/" className="flex items-center gap-2 font-logo text-lg font-medium">
          <img src={logo} alt="" className="size-7" />
          Lithium
        </Link>
      </header>

      {/* Mac app: the strip above the page moves the window, like a title bar. */}
      <div data-tauri-drag-region className="fixed top-0 right-0 left-[14.5rem] z-30 hidden h-8 lg:mac-app:block" />
      {/* Phones: clear of the status bar at the top, and of the tab bar and player bars at the bottom. */}
      <main
        ref={main}
        className={cn(
          'mx-auto w-full max-w-[1600px] px-5 py-8 pt-[calc(1.5rem+env(safe-area-inset-top))] pb-[calc(var(--dock)+2rem)] sm:px-10 md:pt-8 lg:px-14 lg:py-12',
          playing && '[--bar:7rem] pb-[calc(var(--dock)+7rem)] lg:pb-32 floating:pb-[calc(var(--dock)+8rem)] lg:floating:pb-36',
        )}
      >
        {/* Phones: pages stack, each kept alive under the next, so Back slides it in as it was (server
            pages excepted: their own layout). Wider windows render one page: kept ones tripled the page
            and made Back slower (showing a hidden library grid lays out every tile); the scroll memory
            brings a page back where it was. */}
        {stacked ? (
          <PageStack
            render={(page) => (
              <>
                <BackButton />
                {page}
              </>
            )}
          />
        ) : (
          <>
            <BackButton />
            {children}
          </>
        )}
      </main>
      {!isTv() && <TabBar />}
      <QueuePlayer />
      <CastReceiver />
      <CastBar />
      <RemoteBar />
      <RemotePanel />
      <CommandPalette />
      <FeedbackDialog />
      <SidebarDialog />
      {canSponsor() && <SponsorDialog />}
      {canShare() && <ShareDialog />}
      <ShortcutsDialog />
      <AddToPlaylistDialog />
      <MediaInfoDialog />
      <ShareLinkDialog />
      <CopyToServerDialog />
      {canImport() && <ImportDialog />}
      <MoveDialog />
      <Toaster richColors position={phone ? 'top-center' : 'top-right'} />
      <NearbyPrompt />
      <LocalNetworkExplanation />
      <VoicePill />
      <AgentControl />
      <AssistantButton />
      <AssistantPanel />
      <AiConsentDialog />
      <TogetherHost />
      <JobsPill />
      <SystemNotifications />
    </div>
  )
}
