import type { Schemas } from '@lithium/api-client'
import { arrange, avatarColor, initial, libraryEntry, tooOld, unwrap } from '@lithium/core'
import { type Href, router, usePathname } from 'expo-router'
import { Bug, CalendarDays, ChevronDown, ChevronsUpDown, Clock, Compass, Heart, House, Inbox, Info, Library, Lightbulb, ListMusic, type LucideIcon, Mic, MonitorSmartphone, PanelLeft, Plus, Repeat, Search, Settings, Share2, Sparkles } from 'lucide-react-native'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { Image, Modal, ScrollView, Text, TVFocusGuideView, useWindowDimensions, View } from 'react-native'
import { oklchToHex } from '@lithium/tokens'
import { useReducedMotion } from 'react-native-reanimated'
import { useTheme } from '@/lib/artwork'
import { appVersion, feedbackOpen } from '@/lib/feedback'
import { useAllLibraries } from '@/lib/libraries'
import { libraryIcon } from '@/lib/libraryIcons'
import { loadPlaylists, playlists as playlistStore } from '@/lib/playlists'
import { useServers, useSession } from '@/lib/session'
import { loadSidebar, saveSidebar, sidebarPrefs } from '@/lib/sidebar'
import { shareOpen, sponsorOpen } from '@/lib/sponsor'
import { colors, layout, logoFont, px, radius, space, type } from '@/theme'
import { AuthImage } from './AuthImage'
import { Focusable } from './Focusable'
import { MenuItem } from './ItemMenu'

const PLAYLIST_ICONS: Record<string, LucideIcon> = { favorites: Heart, later: Clock, smart: Sparkles, manual: ListMusic }
/** Pinned playlists shown before "All playlists". */
const SHOWN = 3

/**
 * The web's sidebar in TV mode (components/AppNav.tsx): the wordmark, the Explore row, Home, the libraries
 * and Playlists in the person's order (GET/PUT /me/sidebar, shared with their other apps), and their menu.
 * No server administration: that stays in the web UI. Up and Down stay inside it; Left and Right go in and out.
 */
export function Sidebar() {
  const { api, user } = useSession()
  const theme = useTheme()
  const pathname = usePathname()
  // Every server's libraries; the order, hidden entries and playlists are the primary server's (the person's account).
  const libraries = useAllLibraries()
  // With several servers, each library says whose it is (web AppNav "Movies · Friend's server").
  const { inUse } = useServers()
  const several = inUse.length > 1
  const serverName = (key: string) => inUse.find((s) => s.key === key)?.name ?? ''
  const prefs = sidebarPrefs.use()
  const playlists = playlistStore.use()
  useEffect(() => {
    loadSidebar(api)
    void loadPlaylists(api)
  }, [api])
  const active = (to: string) => (to === '/' ? pathname === to : pathname === to || pathname.startsWith(`${to}/`))
  const go = (to: string) => () => (active(to) ? undefined : router.navigate(to as Href))

  const explore: { to: string; label: string; icon: LucideIcon }[] = [
    { to: '/search', label: 'Search', icon: Search },
    // The web's voice button: holding Siri dictates into that page's field (tvOS gives apps no microphone).
    { to: '/voice', label: 'Speak a command', icon: Mic },
    { to: '/discover', label: 'Discover', icon: Compass },
    { to: '/calendar', label: 'Calendar', icon: CalendarDays },
    ...(user && (user.role === 'owner' || user.role === 'admin' || user.requests !== 'none') ? [{ to: '/requests', label: 'Requests', icon: Inbox }] : []),
  ]
  const togglePlaylists = () => saveSidebar(api, { ...prefs, playlists_open: !prefs.playlists_open })
  const pinned = playlists.filter((p) => p.pinned)
  const entries: { id: string; render: () => ReactNode }[] = [
    { id: 'home', render: () => <NavItem key="home" icon={House} label="Home" current={active('/')} accentIcon onPress={go('/')} /> },
    ...libraries.map((library) => {
      const to = `/libraries/${encodeURIComponent(library.server)}/${library.id}`
      const here = decodeURIComponent(pathname) === `/libraries/${library.server}/${library.id}`
      const id = libraryEntry(library.server, library.id)
      return { id, render: () => <NavItem key={id} icon={libraryIcon(library)} label={library.name} suffix={several ? serverName(library.server) : undefined} current={here} onPress={here ? () => undefined : () => router.navigate(to as Href)} /> }
    }),
    {
      id: 'playlists',
      render: () => (
        <View key="playlists" style={{ marginTop: space[4], gap: space[0.5] }} accessibilityLabel="Playlists">
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Focusable accessibilityRole="button" accessibilityState={{ expanded: prefs.playlists_open }} onPress={togglePlaylists} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space[2], paddingHorizontal: space[3], paddingVertical: space[1.5] }}>
              <Text style={[type.label, { color: colors.muted, textTransform: 'uppercase', letterSpacing: 0.025 * px(12) }]}>Playlists</Text>
              <ChevronDown size={px(14)} color={colors.muted} style={{ transform: [{ rotate: prefs.playlists_open ? '0deg' : '-90deg' }] }} />
            </Focusable>
            <Focusable accessibilityRole="button" accessibilityLabel="New playlist" onPress={() => router.navigate('/playlists?new=1')} style={{ width: px(32), height: px(32), alignItems: 'center', justifyContent: 'center' }}>
              <Plus size={px(16)} color={colors.muted} />
            </Focusable>
          </View>
          {prefs.playlists_open &&
            pinned.slice(0, SHOWN).map((p) => <NavItem key={p.id} icon={PLAYLIST_ICONS[p.kind] ?? ListMusic} label={p.name} current={pathname === `/playlists/${p.id}`} dot={p.unseen > 0 ? `${p.unseen} new` : undefined} onPress={go(`/playlists/${p.id}`)} />)}
          {prefs.playlists_open && <NavItem icon={Library} label={pinned.length > SHOWN ? `All playlists · ${pinned.length - SHOWN} more` : 'All playlists'} current={pathname === '/playlists'} onPress={go('/playlists')} />}
        </View>
      ),
    },
  ]
  const { shown } = arrange(entries, prefs)

  return (
    <TVFocusGuideView autoFocus trapFocusUp trapFocusDown style={{ width: layout.sidebar, backgroundColor: theme.surface, paddingHorizontal: space[4], paddingVertical: space[5] }} accessibilityLabel="Main">
      {/* The logo (32 px, 6 px in) sits over the entries' icons; the name starts where their labels do. */}
      <View style={{ marginBottom: space[5], marginLeft: space[1.5], flexDirection: 'row', alignItems: 'center', gap: space[1.5], paddingVertical: space[1] }}>
        <Image source={require('../../assets/images/logo.png')} style={{ width: px(32), height: px(32) }} />
        <Text style={{ fontFamily: logoFont, fontSize: type.logo.fontSize, lineHeight: type.logo.lineHeight, letterSpacing: type.logo.letterSpacing, color: colors.foreground }}>Lithium</Text>
      </View>

      <View accessibilityLabel="Explore" style={{ marginBottom: space[4], flexDirection: 'row', gap: space[0.5], borderRadius: radius.lg, backgroundColor: colors.foreground5, padding: space[1] }}>
        {explore.map((link) => (
          <Focusable key={link.to} accessibilityRole="link" accessibilityLabel={link.label} onPress={go(link.to)} style={{ flex: 1, height: px(36), alignItems: 'center', justifyContent: 'center', backgroundColor: active(link.to) ? theme.surfaceRaised : undefined }}>
            <link.icon size={px(20)} color={active(link.to) ? theme.accent : colors.muted} />
          </Focusable>
        ))}
      </View>

      {/* Many libraries and playlists scroll above the person's menu, which stays in place. */}
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: space[0.5], paddingVertical: space[1] }}>
        {shown.map((entry) => entry.render())}
      </ScrollView>

      {user && <UserMenu user={user} />}
    </TVFocusGuideView>
  )
}

/** A sidebar link: muted at rest; the current one on the raised step, medium weight. */
function NavItem({ icon: Icon, label, suffix, current, accentIcon, dot, onPress }: { icon: LucideIcon; label: string; suffix?: string; current: boolean; accentIcon?: boolean; dot?: string; onPress: () => void }) {
  const theme = useTheme()
  return (
    <Focusable
      accessibilityRole="link"
      accessibilityLabel={suffix ? `${label} · ${suffix}` : label}
      accessibilityState={{ selected: current }}
      onPress={onPress}
      style={{ flexDirection: 'row', alignItems: 'center', gap: space[3], paddingHorizontal: space[3], paddingVertical: space[2], backgroundColor: current ? theme.surfaceRaised : undefined }}
    >
      <Icon size={px(20)} color={current && accentIcon ? theme.accent : current ? colors.foreground : colors.muted} />
      <Text numberOfLines={1} style={[type.nav, { flex: 1, color: current ? colors.foreground : colors.muted, fontWeight: current ? '500' : '400' }]}>
        {label}
        {suffix ? <Text style={{ color: colors.muted, fontWeight: '400' }}> · {suffix}</Text> : null}
      </Text>
      {dot && <View accessibilityLabel={dot} style={{ width: space[1.5], height: space[1.5], borderRadius: radius.full, backgroundColor: theme.accent }} />}
    </Focusable>
  )
}

/** The person's menu, opening upward: their profile, settings and the app's own places. */
function UserMenu({ user }: { user: Schemas['User'] }) {
  const { api } = useSession()
  const theme = useTheme()
  const [open, setOpen] = useState(false)
  const still = useReducedMotion()
  const [at, setAt] = useState({ x: 0, y: 0 })
  const trigger = useRef<View>(null)
  const { height } = useWindowDimensions()
  const [canSwitch, setCanSwitch] = useState(false)
  const [others, setOthers] = useState(0)
  useEffect(() => {
    if (user.kind === 'local') void unwrap(api.GET('/api/v1/me/profiles')).then((family) => setCanSwitch(family.some((p) => p.id !== user.id)), () => {})
    void unwrap(api.GET('/api/v1/apps')).then((apps) => setOthers(apps.filter((a) => a.mine && !a.this_app && !tooOld(a)).length), () => {})
  }, [api, user.kind, user.id])
  // The page or dialog opens once the menu is gone: opened under it, its first item couldn't take the focus.
  const next = useRef<(() => void) | null>(null)
  const after = (run: () => void) => () => {
    next.current = run
    setOpen(false)
  }
  const choose = (to: string) => after(() => router.navigate(to as Href))
  const opened = () => {
    next.current?.()
    next.current = null
  }
  return (
    <View style={{ paddingTop: space[3] }}>
      <View ref={trigger} collapsable={false}>
        <Focusable
          accessibilityRole="button"
          accessibilityLabel={`${user.display_name}: profile, settings and servers`}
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
        <TVFocusGuideView autoFocus trapFocusUp trapFocusDown trapFocusLeft trapFocusRight style={{ position: 'absolute', left: at.x, bottom: height - at.y + space[1], width: px(240), borderRadius: radius.md, borderWidth: 1, borderColor: theme.border, backgroundColor: colors.surfaceRaisedFlat, padding: space[1], boxShadow: '0 4px 6px -1px rgba(0,0,0,0.1), 0 2px 4px -2px rgba(0,0,0,0.1)' }}>
          {canSwitch && <MenuItem icon={Repeat} label="Switch profile" first onPress={choose('/profiles')} />}
          <MenuItem icon={Settings} label="Settings" first={!canSwitch} onPress={choose('/settings')} />
          <MenuItem icon={PanelLeft} label="Customize the sidebar" onPress={choose('/settings/appearance')} />
          {others > 0 && <MenuItem icon={MonitorSmartphone} label="Your other apps" count={others} onPress={choose('/apps')} />}
          <View style={{ height: 1, marginHorizontal: -space[1], marginVertical: space[1], backgroundColor: theme.border }} />
          <MenuItem icon={Info} label={`About ${appVersion()}`} onPress={choose('/about')} />
          <MenuItem icon={Lightbulb} label="Request a feature" onPress={after(() => feedbackOpen.set('feature'))} />
          <MenuItem icon={Bug} label="Declare an issue" onPress={after(() => feedbackOpen.set('issue'))} />
          {/* The web leaves these out on TVs (paying needs a phone): here a QR code takes them to one. */}
          <MenuItem icon={Heart} label="Sponsor Lithium" onPress={after(() => sponsorOpen.set(true))} />
          <MenuItem icon={Share2} label="Share Lithium" onPress={after(() => shareOpen.set(true))} />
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
