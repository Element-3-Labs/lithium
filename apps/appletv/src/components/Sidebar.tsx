import type { Schemas } from '@lithium/api-client'
import { arrange, avatarColor, initial, libraryEntry, tooOld, unwrap } from '@lithium/core'
import { type Href, router, useGlobalSearchParams, usePathname } from 'expo-router'
import { Bug, CalendarDays, Gamepad2, ChevronDown, ChevronsUpDown, Compass, House, Inbox, Info, Library, Lightbulb, ListMusic, type LucideIcon, Mic, MonitorSmartphone, PanelLeft, Plus, Repeat, Search, Settings, Settings2, UsersRound } from 'lucide-react-native'
import { type ReactNode, type Ref, useEffect, useRef, useState } from 'react'
import { Modal, ScrollView, Text, TVFocusGuideView, useTVEventHandler, useWindowDimensions, View, type ViewInstance } from 'react-native'
import { requestTVFocus } from '@/lib/tvFocus'
import { oklchToHex } from '@lithium/tokens'
import Animated, { useAnimatedStyle, useReducedMotion } from 'react-native-reanimated'
import { useLiveTheme, useTheme } from '@/lib/artwork'
import { appVersion, feedbackOpen } from '@/lib/feedback'
import { useAllLibraries } from '@/lib/libraries'
import { libraryIcon } from '@/lib/libraryIcons'
import { floatingPanel, floatingUi } from '@/lib/floatingUi'
import { loadPlaylists, playlistHref, playlists as playlistStore } from '@/lib/playlists'
import { ServerScope, useServers, useSession } from '@/lib/session'
import { loadSidebar, openSidebarSettings, saveSidebar, sidebarPrefs } from '@/lib/sidebar'
import { canRequest } from '@/lib/requests'
import { type Hold, holdArrow } from '@/lib/control'
import { type SidebarPart, SidebarPartContext, sidebarFocus } from '@/lib/sidebarFocus'
import { nowPlaying, queuePanel } from '@/lib/queue'
import { controlling } from '@/lib/remote'
import { togetherAsk } from '@/lib/together'
import { listen, voice } from '@/lib/voice'
import { colors, layout, px, radius, space, type } from '@/theme'
import { Wordmark } from './ui'
import { AuthImage } from './AuthImage'
import { Focusable } from './Focusable'
import { addingToPlaylist, MenuItem, openMenu } from './ItemMenu'
import { remoteButtonsOpen } from './RemoteButtonsDialog'
import { PLAYLIST_ICONS, PlaylistCover } from './PlaylistCover'
import { usePlaylistMenu } from './PlaylistMenu'
import { toTop } from './Page'

/** Room for the focus ring (3 pt, 3 pt out) inside the scrolling list. */
const RING_ROOM = layout.ring + layout.ringOffset + space[1]
/** Pinned playlists shown before "All playlists". */
const SHOWN = 3

/**
 * The web's sidebar in TV mode (components/AppNav.tsx): the wordmark, the Explore row, Home, the libraries
 * and Playlists in the person's order (GET/PUT /me/sidebar, shared with their other apps), and their menu.
 * No server administration: that stays in the web UI. Up and Down stay inside it; Left and Right go in and out.
 */
export function Sidebar() {
  const { api, user } = useSession()
  const pathname = usePathname()
  // Every server's libraries; the order, hidden entries and playlists are the primary server's (the person's account).
  const libraries = useAllLibraries()
  // With several servers, each library says whose it is (web AppNav "Movies · Friend's server").
  const { inUse, apiFor } = useServers()
  const several = inUse.length > 1
  const serverName = (key: string) => inUse.find((s) => s.key === key)?.name ?? ''
  const prefs = sidebarPrefs.use()
  const floating = floatingUi.use()
  const playlists = playlistStore.use()
  const servers = inUse.map((s) => `${s.key}:${s.token}`).join(' ')
  useEffect(() => void loadSidebar(api), [api])
  // Every server's playlists (web AppNav): pinned ones from a friend's server show here too.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `servers` names the signed-in servers.
  useEffect(() => {
    for (const s of inUse) void loadPlaylists(apiFor(s.key), s.key)
  }, [servers])
  const shownServer = useGlobalSearchParams<{ server?: string }>().server
  const active = (to: string) => (to === '/' ? pathname === to : pathname === to || pathname.startsWith(`${to}/`))
  const top = () => toTop.set((n) => n + 1)
  // The page in front, chosen again, goes back to its top (web AppNav).
  const go = (to: string) => () => (active(to) ? top() : router.navigate(to as Href))

  const [entry, setEntry] = useState<ViewInstance | null>(null)
  // Holding Left, from anywhere in the app, comes here, at the first item (Home, or what the person put
  // first; web spatialNav): not over the full player, the queue or a dialog.
  const first = useRef<ViewInstance | null>(null)
  const hold = useRef<Hold>(null)
  useTVEventHandler((event) => {
    if (event.eventType !== 'longLeft') return
    const next = holdArrow(hold.current, event.eventKeyAction, () => (nowPlaying.get() || queuePanel.get() || addingToPlaylist.get() ? null : 'sidebar'))
    hold.current = next.hold
    if (next.act === 'sidebar') requestTVFocus(first.current)
  })
  // Holding Down here jumps a section (web `sidebarJump`): from above the playlists to their first one
  // (their heading when they're closed), from them or below to the profile menu; never to the player bar.
  const playlistsHeading = useRef<ViewInstance | null>(null)
  const firstPlaylist = useRef<ViewInstance | null>(null)
  const profile = useRef<ViewInstance | null>(null)
  const downHold = useRef<Hold>(null)
  const downTo = useRef<ViewInstance | null>(null)
  useTVEventHandler((event) => {
    if (event.eventType !== 'longDown') return
    const next = holdArrow(downHold.current, event.eventKeyAction, () => {
      const part = sidebarFocus.get()?.part
      if (!part || part === 'profile') return null
      downTo.current = (part === 'above' && (firstPlaylist.current ?? playlistsHeading.current)) || profile.current
      return downTo.current ? 'section' : null
    })
    downHold.current = next.hold
    if (next.act === 'section') requestTVFocus(downTo.current)
  })
  const listening = voice.use()?.phase === 'listening'
  const explore: { to: string; label: string; icon: LucideIcon; press?: () => void; on?: boolean }[] = [
    { to: '/search', label: 'Search', icon: Search },
    // The web's voice button: the system keyboard opens, where holding Siri dictates (tvOS gives apps no microphone).
    { to: '#voice', label: listening ? 'Stop listening' : 'Speak a command', icon: Mic, press: () => listen.current?.(), on: listening },
    { to: '/discover', label: 'Discover', icon: Compass },
    { to: '/calendar', label: 'Calendar', icon: CalendarDays },
    ...(inUse.some((s) => s.user && canRequest(s.user)) ? [{ to: '/requests', label: 'Requests', icon: Inbox }] : []),
  ]
  const togglePlaylists = () => saveSidebar(api, { ...prefs, playlists_open: !prefs.playlists_open })
  const pinned = inUse.flatMap((s) => (playlists[s.key] ?? []).filter((p) => p.pinned).map((p) => ({ ...p, server: s.key })))
  const entries: { id: string; render: (ref?: Ref<ViewInstance>) => ReactNode }[] = [
    { id: 'home', render: (ref) => <NavItem key="home" ref={ref} icon={House} label="Home" current={active('/')} accentIcon onPress={go('/')} /> },
    ...libraries.map((library) => {
      const to = `/libraries/${encodeURIComponent(library.server)}/${library.id}`
      const here = decodeURIComponent(pathname) === `/libraries/${library.server}/${library.id}`
      const id = libraryEntry(library.server, library.id)
      return { id, render: (ref?: Ref<ViewInstance>) => <NavItem key={id} ref={ref} icon={libraryIcon(library)} label={library.name} suffix={several ? serverName(library.server) : undefined} current={here} onPress={here ? top : () => router.navigate(to as Href)} /> }
    }),
    {
      id: 'playlists',
      render: (ref) => (
        <View key="playlists" style={{ marginTop: space[4], gap: space[0.5] }} accessibilityLabel="Playlists">
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Focusable ref={both(ref, playlistsHeading)} accessibilityRole="button" accessibilityState={{ expanded: prefs.playlists_open }} onPress={togglePlaylists} radius={radius.md} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space[2], paddingHorizontal: space[3], paddingVertical: space[1.5] }}>
              <Text style={[type.label, { color: colors.muted, textTransform: 'uppercase', letterSpacing: 0.025 * px(12) }]}>Playlists</Text>
              <ChevronDown size={px(14)} color={colors.muted} style={{ transform: [{ rotate: prefs.playlists_open ? '0deg' : '-90deg' }] }} />
            </Focusable>
            <Focusable accessibilityRole="button" accessibilityLabel="New playlist" radius={radius.md} onPress={() => router.navigate('/playlists?new=1')} style={{ width: px(32), height: px(32), alignItems: 'center', justifyContent: 'center' }}>
              <Plus size={px(16)} color={colors.muted} />
            </Focusable>
          </View>
          {prefs.playlists_open &&
            pinned.slice(0, SHOWN).map((p, i) => {
              const here = pathname === `/playlists/${p.id}` && (shownServer ?? inUse[0]?.key) === p.server
              return (
                <ServerScope key={`${p.server}-${p.id}`} server={p.server}>
                  <PlaylistItem focusRef={i === 0 ? firstPlaylist : undefined} playlist={p} suffix={several ? serverName(p.server) : undefined} current={here} onPress={here ? top : () => router.navigate(playlistHref(p.server, p.id))} />
                </ServerScope>
              )
            })}
          {prefs.playlists_open && <NavItem icon={Library} label={pinned.length > SHOWN ? `All playlists · ${pinned.length - SHOWN} more` : 'All playlists'} current={pathname === '/playlists'} onPress={go('/playlists')} />}
        </View>
      ),
    },
  ]
  const { shown } = arrange(entries, prefs)

  return (
    <TVFocusGuideView
      autoFocus
      trapFocusUp
      trapFocusDown
      style={[{ width: layout.sidebar, paddingHorizontal: space[4], paddingVertical: space[5] }, floating && { marginVertical: space[3], marginLeft: space[3], borderColor: 'transparent' }, floating && floatingPanel]}
      accessibilityLabel="Main"
    >
      <Panel floating={floating} />
      <SidebarPartContext.Provider value="above">
      {/* The logo (32 px, 6 px in) sits over the entries' icons; the name starts where their labels do. */}
      {/* The sidebar's own settings sit at the end of the logo's row (web AppNav). */}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[2], marginBottom: space[5] }}>
        {/* Not for the remote: Home is below (web AppNav). */}
        <Wordmark style={{ marginLeft: space[1.5], paddingVertical: space[1] }} />
        <Focusable accessibilityRole="button" accessibilityLabel="Customize the sidebar" radius={radius.md} onPress={openSidebarSettings} style={{ width: px(36), height: px(36), alignItems: 'center', justifyContent: 'center' }}>
          <Settings2 size={px(20)} color={colors.muted} />
        </Focusable>
      </View>

      {/* Keys enter the row at Search (web data-nav-entry). */}
      <TVFocusGuideView destinations={entry ? [entry] : []} accessibilityLabel="Explore" style={{ marginBottom: space[4], flexDirection: 'row', gap: space[0.5], borderRadius: radius.lg, backgroundColor: colors.foreground5, padding: space[1] }}>
        {explore.map((link, i) => (
          <ExploreLink key={link.to} ref={i === 0 ? setEntry : undefined} link={link} on={link.on ?? active(link.to)} onPress={link.press ?? go(link.to)} />
        ))}
      </TVFocusGuideView>
      </SidebarPartContext.Provider>

      {/* Many libraries and playlists scroll above the person's menu, which stays in place. The list reaches
          past the column and pads back (web `-mx-2 px-2`), so the focus ring isn't clipped by the scroll view. */}
      <ScrollView style={{ flex: 1, marginHorizontal: -space[2] }} contentContainerStyle={{ gap: space[0.5], paddingVertical: RING_ROOM, paddingHorizontal: space[2] }}>
        {shown.map((entry, i) => (
          <SidebarPartContext.Provider key={entry.id} value={partOf(i, shown.findIndex((e) => e.id === 'playlists'))}>
            {entry.render(i === 0 ? first : undefined)}
          </SidebarPartContext.Provider>
        ))}
      </ScrollView>

      {user && (
        <SidebarPartContext.Provider value="profile">
          <UserMenu user={user} focusRef={profile} />
        </SidebarPartContext.Provider>
      )}
    </TVFocusGuideView>
  )
}

/**
 * The sidebar's surface, coloured on the UI thread: a new artwork colour doesn't render the sidebar (its
 * libraries, playlists and covers). Floating, it draws the panel's border too, over the outer view's clear one.
 */
function Panel({ floating }: { floating: boolean }) {
  const live = useLiveTheme()
  const tinted = useAnimatedStyle(() => ({ backgroundColor: live.value.surface, borderColor: live.value.border }))
  return <Animated.View pointerEvents="none" style={[{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }, floating && { top: -1, left: -1, right: -1, bottom: -1, borderWidth: 1, borderRadius: floatingPanel.borderRadius }, tinted]} />
}

/** One of the Explore row's links: the current one on the raised step, its icon in the accent. */
function ExploreLink({ ref, link, on, onPress }: { ref?: Ref<ViewInstance>; link: { label: string; icon: LucideIcon; press?: () => void }; on: boolean; onPress: () => void }) {
  const theme = useTheme()
  return (
    <Focusable ref={ref} radius={radius.md} accessibilityRole={link.press ? 'button' : 'link'} accessibilityLabel={link.label} accessibilityState={link.press ? { selected: on } : undefined} onPress={onPress} style={{ flex: 1, height: px(36), alignItems: 'center', justifyContent: 'center', backgroundColor: on ? theme.surfaceRaised : undefined }}>
      <link.icon size={px(20)} color={on ? theme.accent : colors.muted} />
    </Focusable>
  )
}

/** A pinned playlist (web PlaylistNav): its covers in the icon's place, else its kind's icon; holding select opens its menu. */
function PlaylistItem({ playlist, suffix, current, onPress, focusRef }: { playlist: Schemas['PlaylistSummary']; suffix?: string; current: boolean; onPress: () => void; focusRef?: Ref<ViewInstance | null> }) {
  const { actions, dialog } = usePlaylistMenu(playlist)
  const self = useRef<ViewInstance>(null)
  return (
    <>
      <NavItem
        ref={both(self, focusRef)}
        icon={PLAYLIST_ICONS[playlist.kind as keyof typeof PLAYLIST_ICONS] ?? ListMusic}
        cover={playlist.covers.length ? <PlaylistCover covers={playlist.covers} kind={playlist.kind} width={px(20)} style={{ borderRadius: 4 }} /> : undefined}
        label={playlist.name}
        suffix={suffix}
        current={current}
        dot={playlist.unseen > 0 ? `${playlist.unseen} new` : undefined}
        onPress={onPress}
        onLongPress={() => openMenu(actions, self.current)}
      />
      {dialog}
    </>
  )
}

/** A sidebar link: muted at rest; the current one on the raised step, medium weight. */
function NavItem({ ref, icon: Icon, cover, label, suffix, current, accentIcon, dot, onPress, onLongPress }: { ref?: Ref<ViewInstance>; icon: LucideIcon; cover?: ReactNode; label: string; suffix?: string; current: boolean; accentIcon?: boolean; dot?: string; onPress: () => void; onLongPress?: () => void }) {
  const theme = useTheme()
  return (
    <Focusable
      ref={ref}
      onLongPress={onLongPress}
      accessibilityRole="link"
      accessibilityLabel={suffix ? `${label} · ${suffix}` : label}
      accessibilityState={{ selected: current }}
      onPress={onPress}
      radius={radius.md}
      style={{ flexDirection: 'row', alignItems: 'center', gap: space[3], paddingHorizontal: space[3], paddingVertical: space[2], backgroundColor: current ? theme.surfaceRaised : undefined }}
    >
      {cover ?? <Icon size={px(20)} color={current && accentIcon ? theme.accent : current ? colors.foreground : colors.muted} />}
      <Text numberOfLines={1} style={[type.nav, { flex: 1, color: current ? colors.foreground : colors.muted, fontWeight: current ? '500' : '400' }]}>
        {label}
        {suffix ? <Text style={{ color: colors.muted, fontWeight: '400' }}> · {suffix}</Text> : null}
      </Text>
      {dot && <View accessibilityLabel={dot} style={{ width: space[1.5], height: space[1.5], borderRadius: radius.full, backgroundColor: theme.accent }} />}
    </Focusable>
  )
}

/** The person's menu, opening upward: their profile, settings and the app's own places. */
function UserMenu({ user, focusRef }: { user: Schemas['User']; focusRef?: Ref<ViewInstance | null> }) {
  const { api, key } = useSession()
  const theme = useTheme()
  const [open, setOpen] = useState(false)
  const still = useReducedMotion()
  const [at, setAt] = useState({ x: 0, y: 0 })
  const trigger = useRef<ViewInstance>(null)
  const { height } = useWindowDimensions()
  const [canSwitch, setCanSwitch] = useState(false)
  const [others, setOthers] = useState(0)
  const held = controlling.use()
  const Separator = () => <View style={{ height: 1, marginHorizontal: -space[1], marginVertical: space[1], backgroundColor: theme.border }} />
  useEffect(() => {
    if (user.kind === 'local') void unwrap(api.GET('/api/v1/me/profiles')).then((family) => setCanSwitch(family.some((p) => p.id !== user.id)), () => {})
  }, [api, user.kind, user.id])
  // Counted again each time the menu opens, so it follows apps opening and closing elsewhere.
  useEffect(() => {
    if (open) void unwrap(api.GET('/api/v1/apps')).then((apps) => setOthers(apps.filter((a) => a.mine && !a.this_app && !tooOld(a)).length), () => {})
  }, [api, open])
  // The page or dialog opens once the menu is gone: opened under it, its first item couldn't take the focus.
  const next = useRef<(() => void) | null>(null)
  const after = (run: () => void) => () => {
    next.current = run
    setOpen(false)
  }
  const choose = (to: string) => after(() => router.navigate(to as Href))
  const button = useRef<ViewInstance>(null)
  // Closed without choosing (Menu): the focus goes back to the menu's button, as on the web.
  const opened = () => {
    const run = next.current
    next.current = null
    if (run) run()
    else requestTVFocus(button.current)
  }
  return (
    <View style={{ paddingTop: space[3] }}>
      <View ref={trigger} collapsable={false}>
        <Focusable
          ref={both(button, focusRef)}
          accessibilityRole="button"
          accessibilityLabel={`${user.display_name}: profile, settings and servers`}
          radius={radius.md}
          onPress={() => trigger.current?.measureInWindow((x, y) => (setAt({ x, y }), setOpen(true)))}
          style={{ flexDirection: 'row', alignItems: 'center', gap: space[3], paddingHorizontal: space[3], paddingVertical: space[2] }}
        >
          <Avatar name={user.display_name} seed={user.uid} url={user.avatar_url} size={px(20)} />
          <Text numberOfLines={1} style={[type.nav, { flex: 1, color: colors.muted }]}>
            {user.display_name}
          </Text>
          <ChevronsUpDown size={px(16)} color={colors.muted} />
        </Focusable>
      </View>
      <Modal transparent visible={open} animationType={still ? 'none' : 'fade'} onRequestClose={() => setOpen(false)} onDismiss={opened}>
        <TVFocusGuideView autoFocus trapFocusUp trapFocusDown trapFocusLeft trapFocusRight style={{ position: 'absolute', left: at.x, bottom: height - at.y + 4, width: px(240), borderRadius: radius.md, borderWidth: 1, borderColor: theme.border, backgroundColor: theme.surfaceRaised, padding: space[1], boxShadow: '0 4px 6px -1px rgba(0,0,0,0.1), 0 2px 4px -2px rgba(0,0,0,0.1)' }}>
          {/* The web's menu in TV mode, in its order (AppNav): no Sponsor on TVs, no servers to manage here. */}
          <MenuItem icon={Info} label={`About ${appVersion()}`} first onPress={choose('/about')} />
          <MenuItem icon={Lightbulb} label="Request a feature" onPress={after(() => feedbackOpen.set('feature'))} />
          <MenuItem icon={Bug} label="Declare an issue" onPress={after(() => feedbackOpen.set('issue'))} />
          <MenuItem icon={UsersRound} label="Join a group watching together" onPress={after(() => togetherAsk.set({ server: key ?? '', code: '', title: '', from: '' }))} />
          <MenuItem icon={Gamepad2} label="Remote buttons" onPress={after(() => remoteButtonsOpen.set(true))} />
          <Separator />
          <MenuItem icon={Settings} label="Settings" onPress={choose('/settings')} />
          <MenuItem icon={PanelLeft} label="Customize the sidebar" onPress={after(openSidebarSettings)} />
          {held ? (
            <MenuItem icon={MonitorSmartphone} label={`Controlling ${held.device}`} color={theme.accent} onPress={choose('/apps')} />
          ) : (
            others > 0 && <MenuItem icon={MonitorSmartphone} label="Your other apps" count={others} onPress={choose('/apps')} />
          )}
          {canSwitch && (
            <>
              <Separator />
              <MenuItem icon={Repeat} label="Switch profile" onPress={choose('/profiles')} />
            </>
          )}
        </TVFocusGuideView>
      </Modal>
    </View>
  )
}

/** A person's photo, or their initial on a colour of their own (web UserAvatar). */
export function Avatar({ name, seed, url, size }: { name: string; seed: string | number; url?: string | null; size: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: oklchToHex(avatarColor(seed)) }}>
      <Text style={{ color: '#fff', fontWeight: '600', fontSize: size * 0.48 }}>{initial(name)}</Text>
      {url && <AuthImage path={url} width={size} style={{ position: 'absolute', top: 0, left: 0, width: size, height: size }} />}
    </View>
  )
}

/** An entry's sidebar part, by its place against the playlists' (`at`; -1: none). */
const partOf = (index: number, at: number): SidebarPart => (at < 0 || index < at ? 'above' : index === at ? 'playlists' : 'below')

/** Sets two refs to one view. */
const both =
  (a: Ref<ViewInstance | null> | undefined, b: Ref<ViewInstance | null> | undefined) =>
  (view: ViewInstance | null): void => {
    for (const ref of [a, b]) {
      if (typeof ref === 'function') ref(view)
      else if (ref) ref.current = view
    }
  }
