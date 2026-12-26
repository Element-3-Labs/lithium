import { settingsGroups, unwrap } from '@lithium/core'
import { type Href, router, useLocalSearchParams, usePathname } from 'expo-router'
import { ChevronDown, type LucideIcon } from 'lucide-react-native'
import { createContext, Fragment, type ReactNode, useContext, useEffect, useState } from 'react'
import { Text, TVFocusGuideView, View, type ViewInstance } from 'react-native'
import { requestTVFocus } from '@/lib/tvFocus'
import { Focusable } from '@/components/Focusable'
import { Page, PageTitle } from '@/components/Page'
import { Switch } from '@/components/Switch'
import { Pill } from '@/components/ui'
import { useArtwork, useTheme } from '@/lib/artwork'
import { notice } from '@/lib/queue'
import { useSettled } from '@/lib/scene'
import { groupChoices, setGroup } from '@/lib/settingsGroups'
import { ServerScope, useServers, useSession } from '@/lib/session'
import { colors, px, radius, space, type, withAlpha } from '@/theme'

/** Settings pages read from one server (web SettingsLayout `PER_SERVER`): "Settings for" picks which. */
const PER_SERVER = ['/settings', '/settings/account', '/settings/languages', '/settings/notifications', '/settings/devices', '/settings/agents', '/settings/assistant', '/settings/music-apps', '/settings/watch-history']

/**
 * A per-server page (web `usePersonalServer` + `keyByFullPath`): `?server=<key>` (default the primary
 * server) is the one its `useSession()` reads and saves; choosing another remounts the page.
 */
export function perServer(Screen: () => ReactNode) {
  return function PerServer() {
    const wanted = useLocalSearchParams<{ server?: string }>().server
    const { inUse } = useServers()
    const key = inUse.find((s) => s.key === wanted)?.key ?? inUse[0]?.key ?? null
    return (
      <ServerScope server={key}>
        <Screen key={key ?? ''} />
      </ServerScope>
    )
  }
}

/** Set when a row of the list opens its page: focus stays on that row (Right enters the page), as on the web. */
let fromList = false

/**
 * The web's SettingsLayout in TV mode: "Settings", the sections in a list on the left (web SideNav), and
 * beside it, with several servers, "Settings for" and a pill per server on per-server pages, then the
 * page's title and description over its cards (`cards`) or in one box. The list's rows open their page on top of this
 * one, so Back walks back through Settings; a server pill replaces this one.
 */
export function SettingsLayout({ title, description, cards, children }: { title: string; description: string; cards?: boolean; children?: ReactNode }) {
  useArtwork(null)
  const { user, key: current } = useSession()
  const { inUse } = useServers()
  const theme = useTheme()
  const pathname = usePathname()
  const several = PER_SERVER.includes(pathname) && inUse.length > 1
  const groups = settingsGroups(user)
  const choices = groupChoices.use()
  const [hereRow, setHereRow] = useState<ViewInstance | null>(null)
  // Once the page shows: before, it can't take focus, which would fall to the sidebar.
  const settled = useSettled()
  useEffect(() => {
    if (!hereRow || !settled || !fromList) return
    fromList = false
    // A moment after: tvOS gives the page its own first focus as it settles, and the last one wins.
    const timer = setTimeout(() => requestTVFocus(hereRow), 150)
    return () => clearTimeout(timer)
  }, [hereRow, settled])
  const link = (to: string) => (several && PER_SERVER.includes(to) ? `${to}?server=${encodeURIComponent(current)}` : to)
  return (
    <Page>
      <View style={{ gap: space[8] }}>
        <PageTitle>Settings</PageTitle>
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space[10] }}>
          {/* Focus enters the list on the page shown, from either side. */}
          <TVFocusGuideView destinations={hereRow ? [hereRow] : []} accessibilityLabel="Settings sections" style={{ width: px(184), gap: space[0.5] }}>
            {groups.map((group) => {
              const isHere = (to: string) => pathname === to || (to === '/settings' && pathname === '/settings/account')
              // Closed at first, but for the group of the page shown (web SideNav).
              const holds = group.pages.some((page) => isHere(page.to))
              const shut = !(choices[group.label] ?? holds)
              // Closed with the page shown in it, the heading stands for the page's row.
              const hereShut = shut && holds
              return (
              // Not a View: a focused row comes forward among its siblings only, and its ring reaches the next group.
              <Fragment key={group.label}>
                <Focusable
                  ref={hereShut ? setHereRow : undefined}
                  accessibilityRole="button"
                  accessibilityLabel={group.label}
                  accessibilityState={{ expanded: !shut }}
                  radius={radius.lg}
                  onPress={() => setGroup(group.label, shut)}
                  style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space[3], paddingVertical: space[2], backgroundColor: hereShut ? theme.surfaceRaised : undefined }}
                >
                  {({ focused }) => (
                    <>
                      <Text style={[type.bodySm, { color: hereShut || focused ? colors.foreground : colors.muted, fontWeight: hereShut ? '500' : '400' }]}>{group.label}</Text>
                      <ChevronDown size={px(16)} color={colors.muted} style={{ transform: [{ rotate: shut ? '-90deg' : '0deg' }] }} />
                    </>
                  )}
                </Focusable>
                {!shut && group.pages.map((page) => {
                  const here = isHere(page.to)
                  return (
                    <Focusable
                      key={page.to}
                      ref={here ? setHereRow : undefined}
                      accessibilityRole="button"
                      accessibilityLabel={page.label}
                      accessibilityState={{ selected: here }}
                      radius={radius.lg}
                      onPress={() => {
                        if (here) return
                        fromList = true
                        router.push(link(page.to) as Href)
                      }}
                      style={{ marginLeft: space[4], paddingHorizontal: space[3], paddingVertical: space[2], backgroundColor: here ? theme.surfaceRaised : undefined }}
                    >
                      {({ focused }) => <Text style={[type.bodySm, { color: here || focused ? colors.foreground : colors.muted, fontWeight: here ? '500' : '400' }]}>{page.label}</Text>}
                    </Focusable>
                  )
                })}
              </Fragment>
              )
            })}
          </TVFocusGuideView>
          <TVFocusGuideView autoFocus style={{ flex: 1, minWidth: 0 }}>
            {several && (
              <View accessibilityLabel="Server" style={{ marginBottom: space[6], flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[2] }}>
                <Text style={[type.bodySm, { marginRight: space[2], color: colors.muted }]}>Settings for</Text>
                {inUse.map((s) => (
                  <Pill key={s.key} label={s.name || 'Unnamed server'} on={s.key === current} onPress={() => s.key !== current && router.setParams({ server: s.key })} />
                ))}
              </View>
            )}
            <View style={cards ? { maxWidth: px(1024) } : { maxWidth: px(672), borderRadius: radius.xl, backgroundColor: theme.surface, padding: space[10] }}>
              <Text accessibilityRole="header" style={[type.title, { fontSize: px(20), lineHeight: px(28), color: colors.foreground }]}>
                {title}
              </Text>
              {description ? <Text style={[type.body, { marginTop: space[2], marginBottom: space[8], color: colors.muted }]}>{description}</Text> : null}
              {children}
            </View>
          </TVFocusGuideView>
        </View>
      </View>
    </Page>
  )
}

/** Where a setting applies (web settings/SettingsSection `Scope`). */
export type ScopeKind = 'device' | 'account' | 'everywhere'

/** Where a setting applies; with several servers, an account's names the server shown (web `Scope`). */
function ScopeBadge({ of }: { of: ScopeKind }) {
  const theme = useTheme()
  const { serverName } = useSession()
  const several = useServers().inUse.length > 1
  const label = of === 'device' ? 'This device' : of === 'everywhere' ? 'You, on every device' : several ? `Your account · ${serverName || 'this server'}` : 'Your account'
  return (
    <View style={{ borderRadius: radius.full, backgroundColor: theme.surfaceRaised, paddingHorizontal: space[2.5], paddingVertical: space[0.5] }}>
      <Text style={[type.label, { fontWeight: '400', color: colors.muted }]}>{label}</Text>
    </View>
  )
}

/**
 * One part of a settings page, as the web's card: its icon, name, where it applies and a one-line
 * status; selecting it opens it (across both columns) to what it does, then its settings, or calls
 * `onOpen` (its settings live in a dialog).
 */
export function SettingsCard({ icon: Icon, title, status, scope, description, warning, defaultOpen = false, autoFocus, onOpen, children }: { icon: LucideIcon; title: string; status: ReactNode; scope?: ScopeKind; description?: string; warning?: boolean; defaultOpen?: boolean; autoFocus?: boolean; onOpen?: () => void; children?: ReactNode }) {
  const theme = useTheme()
  const [choice, setOpen] = useState(defaultOpen)
  const open = choice && !onOpen
  const half = useContext(HalfWidth)
  return (
    <View style={{ width: open ? '100%' : half || '48%', borderRadius: radius.xl, backgroundColor: theme.surface }}>
      <Focusable
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityState={onOpen ? undefined : { expanded: open }}
        hasTVPreferredFocus={autoFocus}
        radius={radius.xl}
        onPress={() => (onOpen ? onOpen() : setOpen(!open))}
        style={{ flexDirection: 'row', alignItems: 'center', gap: space[4], padding: space[5] }}
      >
        <CardIcon icon={Icon} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space[3], rowGap: space[1] }}>
            <Text style={[type.body, { fontWeight: '600', color: colors.foreground }]}>{title}</Text>
            {scope && <ScopeBadge of={scope} />}
          </View>
          {status ? (
            <Text numberOfLines={1} style={[type.bodySm, { color: warning ? colors.warning : colors.muted }]}>
              {status}
            </Text>
          ) : null}
        </View>
        {!onOpen && <ChevronDown size={px(20)} color={colors.muted} style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }} />}
      </Focusable>
      {open && (
        <View style={{ gap: space[4], paddingHorizontal: space[5], paddingTop: space[1], paddingBottom: space[5] }}>
          {description ? <Muted>{description}</Muted> : null}
          {children}
        </View>
      )}
    </View>
  )
}

/** A card's icon (web `CardIcon`): size-10, rounded-lg, on the raised surface. */
export function CardIcon({ icon: Icon }: { icon: LucideIcon }) {
  const theme = useTheme()
  return (
    <View style={{ width: px(40), height: px(40), borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.surfaceRaised }}>
      <Icon size={px(20)} color={colors.foreground} />
    </View>
  )
}

/** A column's width in the card grid (0 until measured). */
const HalfWidth = createContext(0)

/** The grid settings cards sit in: two columns on a TV; an open card takes the whole row. */
export function CardGrid({ children }: { children: ReactNode }) {
  const [half, setHalf] = useState(0)
  return (
    <View onLayout={(e) => setHalf((e.nativeEvent.layout.width - space[4]) / 2)} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', gap: space[4] }}>
      <HalfWidth.Provider value={half}>{children}</HalfWidth.Provider>
    </View>
  )
}

/** A switch row: its name, what it does, and the switch at the right; the whole row is selectable. */
export function SwitchRow({ title, hint, on, onChange, disabled, small, autoFocus }: { title: string; hint?: string; on: boolean; onChange: (on: boolean) => void; disabled?: boolean; small?: boolean; autoFocus?: boolean }) {
  return (
    <Focusable
      accessibilityRole="switch"
      accessibilityLabel={title}
      accessibilityState={{ checked: on, disabled }}
      disabled={disabled}
      hasTVPreferredFocus={autoFocus}
      onPress={() => onChange(!on)}
      style={{ flexDirection: 'row', alignItems: hint ? 'flex-start' : 'center', justifyContent: 'space-between', gap: space[6], opacity: disabled ? 0.5 : 1 }}
    >
      <View style={{ flex: 1 }}>
        <Text style={[small ? type.bodySm : type.body, { color: colors.foreground, fontWeight: hint ? '500' : '400' }]}>{title}</Text>
        {hint ? <Text style={[type.bodySm, { marginTop: space[1], color: colors.muted }]}>{hint}</Text> : null}
      </View>
      <Switch on={on} />
    </Focusable>
  )
}

/** Muted small text (`text-sm text-muted-foreground`). */
export function Muted({ children }: { children: ReactNode }) {
  return <Text style={[type.bodySm, { color: colors.muted }]}>{children}</Text>
}

/** A setting's name over its control (web `Label`), with a hint under it. */
export function Labelled({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <View style={{ gap: space[2], alignItems: 'flex-start' }}>
      <Text style={[type.bodySm, { fontWeight: '500', color: colors.foreground }]}>{label}</Text>
      {children}
      {hint ? <Muted>{hint}</Muted> : null}
    </View>
  )
}

/** A form's error (`text-sm text-danger`, role alert). */
export function Alert({ children }: { children: ReactNode }) {
  return children ? (
    <Text accessibilityRole="alert" style={[type.bodySm, { color: colors.danger }]}>
      {children}
    </Text>
  ) : null
}

/** A row on the page's ground (`rounded-lg bg-background px-5 py-4`): a device, a server, a profile. */
export function ListRow({ children }: { children: ReactNode }) {
  const theme = useTheme()
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space[4], rowGap: space[2], borderRadius: radius.lg, backgroundColor: theme.background, paddingHorizontal: space[5], paddingVertical: space[4] }}>{children}</View>
}

/**
 * The web's buttons this app's `Button` doesn't draw: `outline` (bordered, on the page's ground: Sign
 * out), `danger` (ghost in red: Remove) and `destructive` (filled red: a confirmation's Remove).
 */
export function ToneButton({ label, onPress, tone, icon: Icon, small, disabled, autoFocus }: { label: string; onPress: () => void; tone: 'outline' | 'danger' | 'destructive'; icon?: LucideIcon; small?: boolean; disabled?: boolean; autoFocus?: boolean }) {
  const theme = useTheme()
  const color = tone === 'danger' ? colors.danger : colors.foreground
  return (
    <Focusable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      hasTVPreferredFocus={autoFocus}
      radius={radius.md}
      onPress={disabled ? undefined : onPress}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        alignSelf: 'flex-start',
        gap: small ? space[1.5] : space[2],
        height: small ? px(36) : px(40),
        paddingHorizontal: small ? space[3] : space[4],
        borderRadius: radius.md,
        borderWidth: tone === 'outline' ? 1 : 0,
        borderColor: theme.border,
        backgroundColor: tone === 'outline' ? withAlpha(theme.border, 0.3) : tone === 'destructive' ? colors.danger : undefined,
        opacity: disabled ? 0.5 : 1,
      }}
    >
      {Icon && <Icon size={px(16)} color={color} />}
      <Text style={[type.bodySm, { fontWeight: '500', color }]}>{label}</Text>
    </Focusable>
  )
}
