import { type Leveling, unwrap } from '@lithium/core'
import { AudioLines, Clapperboard, History, Shuffle, SlidersVertical } from 'lucide-react-native'
import { useRef } from 'react'
import { Text, View } from 'react-native'
import { CardGrid, Muted, SettingsCard, SettingsLayout, SwitchRow } from '@/components/settings/Settings'
import { Button, Select } from '@/components/ui'
import { crossfade, setCrossfade } from '@/lib/crossfade'
import { type Equalizer, equalizers, presetOptions, useEqualizer } from '@/lib/equalizer'
import { notice } from '@/lib/queue'
import { remember, setRemember } from '@/lib/remember'
import { useSession } from '@/lib/session'
import { colors, px, space, type } from '@/theme'

const onOff = (on: boolean) => (on ? 'On' : 'Off')
const secondsText = (seconds: number) => (seconds ? `${seconds} ${seconds === 1 ? 'second' : 'seconds'}` : 'Off')
const LEVELING: { value: Leveling; label: string; hint: string }[] = [
  { value: 'auto', label: 'Auto', hint: 'Album leveling while an album plays in order, so its quiet songs stay quiet; song by song otherwise.' },
  { value: 'track', label: 'Each song', hint: 'Every song at the same loudness.' },
  { value: 'album', label: 'Each album', hint: 'Albums at the same loudness, their songs as mastered.' },
  { value: 'off', label: 'Off', hint: 'Songs as they are.' },
]
const CROSSFADE = Array.from({ length: 13 }, (_, seconds) => ({ value: String(seconds), label: secondsText(seconds) }))

/**
 * web pages/settings/playback.tsx in TV mode. The TV leaves out Media keys (the Siri Remote always
 * controls Lithium), Offline (no downloads on a TV) and the desktop's tray player and Discord.
 * Crossfade is kept and applies on the person's other devices: the TV's player starts each song when
 * the one before ends. The equalizer plays here through the server, which converts songs with it.
 */
export default function Screen() {
  const { seconds, albums, videos } = crossfade.use()
  const keep = remember.use()
  const eq = useEqualizerSettings()
  const level = LEVELING.find((l) => l.value === (eq.value?.leveling ?? 'auto')) ?? LEVELING[0]!
  return (
    <SettingsLayout title="Playback" description="How music and videos play, sound, and are kept for offline." cards>
      <CardGrid>
        <SettingsCard icon={Shuffle} title="Crossfade between songs" scope="everywhere" status={`${secondsText(seconds)} · Applies on your other devices`} description="The end of a song blends into the next." autoFocus>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[6] }}>
            <Text style={[type.bodySm, { fontWeight: '500', color: colors.foreground }]}>{secondsText(seconds)}</Text>
            <Select label="Crossfade between songs" value={String(seconds)} options={CROSSFADE} onChange={(v) => setCrossfade({ seconds: Number(v) })} minWidth={px(176)} />
          </View>
          <SwitchRow small title="Not within an album" hint="An album’s songs follow each other without a gap, as recorded." on={albums} onChange={(on) => setCrossfade({ albums: on })} />
          <Muted>Applies on your other devices: on Apple TV, each song starts when the one before ends.</Muted>
        </SettingsCard>
        <SettingsCard icon={Clapperboard} title="Crossfade between videos" scope="everywhere" status={secondsText(videos)} description="Videos played one after another, like music clips: the sound of one blends into the next, and the picture switches at its end.">
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[6] }}>
            <Text style={[type.bodySm, { fontWeight: '500', color: colors.foreground }]}>{secondsText(videos)}</Text>
            <Select label="Crossfade between videos" value={String(videos)} options={CROSSFADE} onChange={(v) => setCrossfade({ videos: Number(v) })} minWidth={px(176)} />
          </View>
        </SettingsCard>
        <SettingsCard icon={AudioLines} title="Volume leveling" scope="everywhere" status={level.label} description="Songs play at the same loudness, from what your server measured, so a quiet album and a loud one sound even.">
          {eq.value && (
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[6] }}>
              <Text style={[type.bodySm, { fontWeight: '500', color: colors.foreground }]}>{level.label}</Text>
              <Select label="Volume leveling" value={level.value} options={LEVELING} onChange={(v) => eq.value && eq.change({ ...eq.value, leveling: v as Leveling })} minWidth={px(176)} />
            </View>
          )}
          <Muted>{level.hint}</Muted>
        </SettingsCard>
        <SettingsCard icon={SlidersVertical} title="Equalizer" scope="everywhere" status={eq.value ? onOff(eq.value.enabled) : ''}>
          {eq.value && <EqualizerSettings eq={eq.value} change={eq.change} />}
        </SettingsCard>
        <SettingsCard icon={History} title="Remember" scope="device" status="The queue, where the song was" description="What Lithium keeps when it closes and opens again, or when you go back.">
          <SwitchRow small title="The play queue" on={keep.queue} onChange={(queue) => setRemember({ queue })} />
          <SwitchRow small title="Where the song was" on={keep.position && keep.queue} disabled={!keep.queue} onChange={(position) => setRemember({ position })} />
        </SettingsCard>
      </CardGrid>
    </SettingsLayout>
  )
}

/**
 * The person's equalizer on the primary server (`/me/equalizer`), saved a moment after each change.
 * A change goes to the playing song at once (the shared store), before the server has it.
 */
function useEqualizerSettings() {
  const { key, api } = useSession()
  const value = useEqualizer(key, api)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const change = (next: Equalizer) => {
    equalizers.set((all) => ({ ...all, [key]: next }))
    clearTimeout(timer.current)
    // A style still being typed elsewhere (no genre yet) isn't saved, as on the web.
    timer.current = setTimeout(() => void unwrap(api.PUT('/api/v1/me/equalizer', { body: { ...next, styles: (next.styles ?? []).filter((s) => s.genre.trim()) } })).catch((e: Error) => notice.set(e.message)), 400)
  }
  return { value, change }
}

/**
 * web components/settings/EqualizerSettings.tsx, of what a remote can set: on or off, the preset for
 * all music, and Flat. The curve's sliders and the presets by music style are set on another device.
 */
function EqualizerSettings({ eq, change }: { eq: Equalizer; change: (eq: Equalizer) => void }) {
  return (
    <>
      <SwitchRow small title="Shapes the sound of the music you play here, on every device you use, the Apple TV app included. Not when casting, nor in the Android app’s own player." on={eq.enabled} onChange={(enabled) => change({ ...eq, enabled })} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[3], opacity: eq.enabled ? 1 : 0.5 }}>
        <Text style={[type.bodySm, { fontWeight: '500', color: colors.foreground }]}>For all music</Text>
        <Select label="Preset for all music" value={eq.preset} options={presetOptions(eq)} onChange={(preset) => change({ ...eq, preset })} minWidth={px(224)} />
        <Button small label="Flat" onPress={() => change({ ...eq, preset: 'flat' })} />
      </View>
    </>
  )
}
