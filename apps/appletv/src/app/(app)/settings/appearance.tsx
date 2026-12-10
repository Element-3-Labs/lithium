import { arrange, DEFAULT_SIDEBAR, libraryEntry, moved, RATING_SOURCES, type RatingSource } from '@lithium/core'
import { ArrowDown, ArrowUp, House, ListMusic, type LucideIcon, PanelLeft, Sparkles, Star } from 'lucide-react-native'
import { useState } from 'react'
import { Text, View } from 'react-native'
import { Focusable } from '@/components/Focusable'
import { CardGrid, SettingsCard, SettingsLayout, SwitchRow } from '@/components/settings/Settings'
import { Switch } from '@/components/Switch'
import { Button, Select } from '@/components/ui'
import { useTheme } from '@/lib/artwork'
import { libraryIcon } from '@/lib/libraryIcons'
import { floatingUi, setFloatingUi } from '@/lib/floatingUi'
import { navSoundOn, setNavSound } from '@/lib/navSound'
import { ratingSource, scoreIcons, setRatingSource, setScoreIcons } from '@/lib/ratings'
import { useAllLibraries } from '@/lib/libraries'
import { useServers, useSession } from '@/lib/session'
import { saveSidebar, sidebarPrefs } from '@/lib/sidebar'
import { colors, px, radius, space, type } from '@/theme'

/** web pages/settings/appearance.tsx in TV mode (artwork colours are the desktop's). */
export default function Screen() {
  const [sound, setSound] = useState(navSoundOn)
  const floating = floatingUi.use()
  const icons = scoreIcons.use()
  const source = ratingSource.use()
  const sourceLabel = RATING_SOURCES.find((s) => s.value === source)?.label ?? 'Best score'
  return (
    <SettingsLayout title="Appearance" description="How Lithium looks and sounds as you move around, and what your sidebar shows." cards>
      <CardGrid>
        <SettingsCard icon={Sparkles} title="Look and feel" scope="device" status={[floating && 'Floating', sound && 'sound'].filter(Boolean).join(' · ').replace(/^./, (c) => c.toUpperCase()) || 'All off'} autoFocus>
          <SwitchRow title="Floating UI" hint="The sidebar and the player float, with space around them and rounded corners." on={floating} onChange={setFloatingUi} />
          <SwitchRow
            title="Navigation sound"
            hint="A soft tick as you move with the arrow keys or a remote."
            on={sound}
            onChange={(on) => {
              setSound(on)
              void setNavSound(on)
            }}
          />
        </SettingsCard>
        <SettingsCard icon={Star} title="Ratings" scope="everywhere" status={`${icons ? 'Icons' : 'Names'} · sorted by ${sourceLabel}`}>
          <SwitchRow title="Rating icons" hint="Show IMDb, Rotten Tomatoes, Metacritic and TMDB as small icons instead of their names." on={icons} onChange={setScoreIcons} />
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: space[6] }}>
            <View style={{ flex: 1 }}>
              <Text style={[type.body, { fontWeight: '500', color: colors.foreground }]}>Sort by rating uses</Text>
              <Text style={[type.bodySm, { marginTop: space[1], color: colors.muted }]}>The score a library’s “Rating” sort orders titles by. Best score takes each title’s highest, whatever its source.</Text>
            </View>
            <Select<RatingSource> label="Sort by rating uses" value={source} options={RATING_SOURCES} onChange={setRatingSource} minWidth={px(176)} />
          </View>
        </SettingsCard>
        <SettingsCard icon={PanelLeft} title="Sidebar" scope="everywhere" status="What it shows, and in which order" description="It follows you on every device; each profile has its own.">
          <SidebarSettings />
        </SettingsCard>
      </CardGrid>
    </SettingsLayout>
  )
}

type Row = { id: string; label: string; detail?: string; icon: LucideIcon }

/** web components/settings/SidebarSettings.tsx: what the sidebar shows, and in which order (Move up and down; no dragging on a remote). */
function SidebarSettings() {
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
