import { Shuffle, SlidersVertical } from 'lucide-react-native'
import { EQUALIZER_UNAVAILABLE } from '@/components/music/NowPlaying'
import { CardGrid, Muted, SettingsCard, SettingsLayout } from '@/components/settings/Settings'

/**
 * web pages/settings/playback.tsx in TV mode. The TV leaves out Media keys (the Siri Remote always
 * controls Lithium), Remember (the queue and its place are always kept) and Offline (no downloads on
 * a TV); the tray player is the desktop's. Crossfade and the equalizer need the web's audio graph.
 */
export default function Screen() {
  return (
    <SettingsLayout title="Playback" description="How music and videos play, sound, and are kept for offline." cards>
      <CardGrid>
        <SettingsCard icon={Shuffle} title="Crossfade between songs" scope="everywhere" status="Not on Apple TV" description="The end of a song blends into the next." autoFocus>
          <Muted>Not available on Apple TV: each song starts when the one before ends.</Muted>
        </SettingsCard>
        <SettingsCard icon={SlidersVertical} title="Equalizer" scope="everywhere" status="Not on Apple TV">
          <Muted>{EQUALIZER_UNAVAILABLE}</Muted>
        </SettingsCard>
      </CardGrid>
    </SettingsLayout>
  )
}
