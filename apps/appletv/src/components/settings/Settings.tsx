import { settingsSections, unwrap } from '@lithium/core'
import { type Href, router, usePathname } from 'expo-router'
import { ChevronDown, type LucideIcon } from 'lucide-react-native'
import { createContext, type ReactNode, useContext, useState } from 'react'
import { Text, View } from 'react-native'
import { Focusable } from '@/components/Focusable'
import { Page, PageTitle } from '@/components/Page'
import { Switch } from '@/components/Switch'
import { Pill } from '@/components/ui'
import { useArtwork, useTheme } from '@/lib/artwork'
import { notice } from '@/lib/queue'
import { useSession } from '@/lib/session'
import { colors, px, radius, space, type } from '@/theme'

/**
 * Web pages this app leaves out (see openspec/changes/appletv-settings/tasks.md): Agents & API makes
 * tokens to paste into an agent's setup, which a TV can't copy.
 */
const LEFT_OUT = ['/settings/agents']

/**
 * The web's SettingsLayout in TV mode: "Settings", the Advanced switch, the section links, then the
 * page's title and description over its cards (`cards`) or in one box. No server picker: no server
 * administration here.
 * shortcut: the person's settings are read from and saved to the primary server (the first in use);
 * the web copies them to their other servers (lib/userSync.ts).
 */
export function SettingsLayout({ title, description, cards, children }: { title: string; description: string; cards?: boolean; children?: ReactNode }) {
  useArtwork(null)
  const { user } = useSession()
  const theme = useTheme()
  const pathname = usePathname()
  const sections = settingsSections(user).filter((s) => !LEFT_OUT.includes(s.to))
  return (
    <Page>
      <View style={{ gap: space[10] }}>
        <View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space[4] }}>
            <PageTitle>Settings</PageTitle>
            <AdvancedToggle />
          </View>
          <View accessibilityLabel="Settings sections" style={{ marginTop: space[6], flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
            {sections.map((s) => {
              const here = pathname === s.to || (s.to === '/settings' && pathname === '/settings/account')
              return <Pill key={s.to} label={s.label} on={here} onPress={() => !here && router.replace(s.to as Href)} />
            })}
          </View>
        </View>
        <View style={cards ? { maxWidth: px(1024) } : { maxWidth: px(672), borderRadius: radius.xl, backgroundColor: theme.surface, padding: space[10] }}>
          <Text accessibilityRole="header" style={[type.title, { fontSize: px(20), lineHeight: px(28), color: colors.foreground }]}>
            {title}
          </Text>
          {description ? <Text style={[type.body, { marginTop: space[2], marginBottom: space[8], color: colors.muted }]}>{description}</Text> : null}
          {children}
        </View>
      </View>
    </Page>
  )
}

/** "Advanced settings": shows or hides expert options everywhere (kept with the account, PATCH /me). */
function AdvancedToggle() {
  const { api, user, setUser } = useSession()
  const on = user?.advanced ?? false
  const change = () => {
    if (user) setUser({ ...user, advanced: !on })
    void unwrap(api.PATCH('/api/v1/me', { body: { advanced: !on } })).then(setUser, (e: Error) => notice.set(e.message))
  }
  return (
    <Focusable accessibilityRole="switch" accessibilityLabel="Advanced settings" accessibilityState={{ checked: on }} onPress={change} style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
      <Text style={[type.bodySm, { color: colors.muted }]}>Advanced settings</Text>
      <Switch on={on} />
    </Focusable>
  )
}

/** Where a setting applies (web settings/SettingsSection `Scope`). */
export type ScopeKind = 'device' | 'account' | 'everywhere'
const SCOPES: Record<ScopeKind, string> = { device: 'This device', everywhere: 'You, on every device', account: 'Your account' }

/**
 * One part of a settings page, as the web's card: its icon, name, where it applies and a one-line
 * status; selecting it opens it (across both columns) to what it does, then its settings.
 */
export function SettingsCard({ icon: Icon, title, status, scope, description, warning, defaultOpen = false, autoFocus, children }: { icon: LucideIcon; title: string; status: ReactNode; scope?: ScopeKind; description?: string; warning?: boolean; defaultOpen?: boolean; autoFocus?: boolean; children: ReactNode }) {
  const theme = useTheme()
  const [open, setOpen] = useState(defaultOpen)
  const half = useContext(HalfWidth)
  return (
    <View style={{ width: open ? '100%' : half || '48%', borderRadius: radius.xl, backgroundColor: theme.surface }}>
      <Focusable
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityState={{ expanded: open }}
        hasTVPreferredFocus={autoFocus}
        radius={radius.xl}
        onPress={() => setOpen(!open)}
        style={{ flexDirection: 'row', alignItems: 'center', gap: space[4], padding: space[5] }}
      >
        <CardIcon icon={Icon} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space[3], rowGap: space[1] }}>
            <Text style={[type.body, { fontWeight: '600', color: colors.foreground }]}>{title}</Text>
            {scope && (
              <View style={{ borderRadius: radius.full, backgroundColor: theme.surfaceRaised, paddingHorizontal: space[2.5], paddingVertical: space[0.5] }}>
                <Text style={[type.label, { fontWeight: '400', color: colors.muted }]}>{SCOPES[scope]}</Text>
              </View>
            )}
          </View>
          {status ? (
            <Text numberOfLines={1} style={[type.bodySm, { color: warning ? colors.warning : colors.muted }]}>
              {status}
            </Text>
          ) : null}
        </View>
        <ChevronDown size={px(20)} color={colors.muted} style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }} />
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
