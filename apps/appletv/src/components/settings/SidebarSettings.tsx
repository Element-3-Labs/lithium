import { arrange, DEFAULT_SIDEBAR, libraryEntry, moved } from '@lithium/core'
import { ArrowDown, ArrowUp, House, ListMusic, type LucideIcon } from 'lucide-react-native'
import { Text, View } from 'react-native'
import { Focusable } from '@/components/Focusable'
import { Switch } from '@/components/Switch'
import { Button, Dialog } from '@/components/ui'
import { useTheme } from '@/lib/artwork'
import { useAllLibraries } from '@/lib/libraries'
import { libraryIcon } from '@/lib/libraryIcons'
import { useServers, useSession } from '@/lib/session'
import { saveSidebar, sidebarDialog, sidebarPrefs } from '@/lib/sidebar'
import { colors, px, radius, space, type } from '@/theme'

/** "Customize the sidebar" (web components/settings/SidebarDialog.tsx), wherever it's asked from (`openSidebarSettings`). */
export function SidebarDialog() {
  const open = sidebarDialog.use()
  const close = () => sidebarDialog.set(false)
  return (
    <Dialog open={open} onClose={close} title="Customize the sidebar" description="What it shows, and in which order. It follows you on every device; each profile has its own." width={px(640)}>
      <SidebarSettings />
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
        <Button label="Done" onPress={close} />
      </View>
    </Dialog>
  )
}

type Row = { id: string; label: string; detail?: string; icon: LucideIcon }

/** web components/settings/SidebarSettings.tsx: what the sidebar shows, and in which order (Move up and down; no dragging on a remote). */
export function SidebarSettings() {
  const { api } = useSession()
  const { inUse } = useServers()
  const theme = useTheme()
  const prefs = sidebarPrefs.use()
  // The libraries of every server in use; with several, each says which one.
  const libraries = useAllLibraries()
  const several = inUse.length > 1
  const rows: Row[] = [
    { id: 'home', label: 'Home', icon: House },
    ...libraries.map((l) => ({ id: libraryEntry(l.server, l.id), label: l.name, detail: several ? inUse.find((s) => s.key === l.server)?.name : undefined, icon: libraryIcon(l) })),
    { id: 'playlists', label: 'Playlists', icon: ListMusic },
  ]
  const { all } = arrange(rows, prefs)
  const ids = all.map((r) => r.id)
  const save = (next: typeof prefs) => saveSidebar(api, next)
  const move = (id: string, by: number) => save({ ...prefs, order: moved(ids, id, by) })
  const show = (id: string, on: boolean) => save({ ...prefs, hidden: on ? prefs.hidden.filter((h) => h !== id) : [...prefs.hidden, id] })
  return (
    <View>
      <View accessibilityLabel="Sidebar entries" style={{ gap: space[1] }}>
        {all.map((row, index) => {
          const shown = !prefs.hidden.includes(row.id)
          return (
            <View key={row.id} style={{ flexDirection: 'row', alignItems: 'center', gap: space[3], borderRadius: radius.lg, backgroundColor: theme.background, paddingHorizontal: space[3], paddingVertical: space[2] }}>
              <row.icon size={px(20)} color={shown ? colors.foreground : colors.muted} />
              <Text numberOfLines={1} style={[type.body, { flex: 1, color: shown ? colors.foreground : colors.muted }]}>
                {row.label}
                {row.detail ? <Text style={{ color: colors.muted }}> · {row.detail}</Text> : null}
              </Text>
              <Button ghost small icon={<ArrowUp size={px(16)} color={colors.foreground} />} width={px(32)} height={px(32)} accessibilityLabel={`Move ${row.label} up`} disabled={index === 0} onPress={() => move(row.id, -1)} />
              <Button ghost small icon={<ArrowDown size={px(16)} color={colors.foreground} />} width={px(32)} height={px(32)} accessibilityLabel={`Move ${row.label} down`} disabled={index === all.length - 1} onPress={() => move(row.id, 1)} />
              <Focusable accessibilityRole="switch" accessibilityLabel={`Show ${row.label}`} accessibilityState={{ checked: shown }} radius={radius.full} onPress={() => show(row.id, !shown)}>
                <Switch on={shown} />
              </Focusable>
            </View>
          )
        })}
      </View>
      <View style={{ marginTop: space[6] }}>
        <Button ghost label="Back to the usual order" onPress={() => save({ ...DEFAULT_SIDEBAR, playlists_open: prefs.playlists_open })} />
      </View>
    </View>
  )
}
