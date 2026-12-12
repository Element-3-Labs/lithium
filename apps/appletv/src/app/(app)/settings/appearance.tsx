import { RATING_SOURCES, type RatingSource } from '@lithium/core'
import { PanelLeft, Sparkles, Star } from 'lucide-react-native'
import { useState } from 'react'
import { Text, View } from 'react-native'
import { CardGrid, SettingsCard, SettingsLayout, SwitchRow } from '@/components/settings/Settings'
import { Select } from '@/components/ui'
import { floatingUi, setFloatingUi } from '@/lib/floatingUi'
import { frameRates, setFrameRates } from '@/lib/frameRates'
import { artworkColors, setArtworkColors } from '@/lib/artworkColors'
import { navSoundOn, setNavSound } from '@/lib/navSound'
import { ratingSource, scoreIcons, setRatingSource, setScoreIcons } from '@/lib/ratings'
import { openSidebarSettings } from '@/lib/sidebar'
import { colors, px, space, type } from '@/theme'

/** web pages/settings/appearance.tsx in TV mode. */
export default function Screen() {
  const [sound, setSound] = useState(navSoundOn)
  const floating = floatingUi.use()
  const rates = frameRates.use()
  const colours = artworkColors.use()
  const icons = scoreIcons.use()
  const source = ratingSource.use()
  const sourceLabel = RATING_SOURCES.find((s) => s.value === source)?.label ?? 'Best score'
  return (
    <SettingsLayout title="Appearance" description="How Lithium looks and sounds as you move around, and what your sidebar shows." cards>
      <CardGrid>
        <SettingsCard icon={Sparkles} title="Look and feel" scope="device" status={[floating && 'Floating', colours && 'artwork colors', sound && 'sound'].filter(Boolean).join(' · ').replace(/^./, (c) => c.toUpperCase()) || 'All off'} autoFocus>
          <SwitchRow title="Floating UI" hint="The sidebar and the player float, with space around them and rounded corners." on={floating} onChange={setFloatingUi} />
          <SwitchRow title="Colors from the artwork" hint="Pages and the player take on the colors of the poster or cover they show. Turn off to keep Lithium’s own colors everywhere." on={colours} onChange={setArtworkColors} />
          <SwitchRow
            title="Navigation sound"
            hint="A soft tick as you move with the arrow keys or a remote."
            on={sound}
            onChange={(on) => {
              setSound(on)
              void setNavSound(on)
            }}
          />
          <SwitchRow title="Show frame rates" hint="For troubleshooting: how smoothly this TV draws (UI) and runs Lithium (JS), in a corner of the screen." on={rates} onChange={setFrameRates} />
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
        <SettingsCard icon={PanelLeft} title="Sidebar" scope="everywhere" status="What it shows, and in which order" onOpen={openSidebarSettings} />
      </CardGrid>
    </SettingsLayout>
  )
}
