import { AppWindow, AudioLines, Clapperboard, CloudDownload, Headphones, History, Keyboard, Shuffle, SlidersVertical } from 'lucide-react'
import type { Leveling } from '@lithium/core'
import { CardGrid } from '@/components/SettingsCard'
import SettingsLayout from '@/components/SettingsLayout'
import { CrossfadeSettings, VideoCrossfadeSettings, MediaKeysAlwaysSwitch, MediaKeysSwitch, OfflineSettings, RememberSettings } from '@/components/settings/DeviceControls'
import EqualizerSettings from '@/components/settings/EqualizerSettings'
import SettingsSection from '@/components/settings/SettingsSection'
import { TrayPlayerSwitch } from '@/components/settings/TrayPlayerSwitch'
import { Switch } from '@/components/ui/switch'
import { appleMobile } from '@/lib/capabilities'
import { crossfade } from '@/lib/crossfade'
import { trayPlayer } from '@/lib/desktopTray'
import { isDesktop } from '@/lib/desktop'
import { discordAvailable, discordPresence, loadDiscordAvailable, setDiscordPresence } from '@/lib/discordPresence'
import { equalizers, OFF, setEqualizer } from '@/lib/equalizer'
import { toast } from 'sonner'
import { useTitle } from '@/lib/head'
import { mediaKeys } from '@/lib/mediaSession'
import { offlineSupported } from '@/lib/offline/actions'
import { twoVideos } from '@/lib/nativePlayer'
import { activeKey } from '@/lib/servers'
import { useEffect } from 'react'
import { useSearchParams } from 'react-router'

const onOff = (on: boolean) => (on ? 'On' : 'Off')

export default function Page() {
  useTitle('Playback · Lithium')
  const keysOn = mediaKeys.use()
  const tray = trayPlayer.use()
  const discord = discordAvailable.use()
  const discordOn = discordPresence.use()
  useEffect(() => void loadDiscordAvailable(), [])
  const { seconds, videos } = crossfade.use()
  const eq = equalizers.use()[activeKey() ?? ''] ?? OFF
  // `?equalizer` (the setup checklist): the Equalizer opens.
  const openEqualizer = useSearchParams()[0].has('equalizer')
  return (
    <SettingsLayout title="Playback" description="How music and videos play, sound, and are kept for offline." cards>
      <CardGrid>
        <SettingsSection icon={Keyboard} title="Media keys" scope="device" status={onOff(keysOn)} description="Play, pause, next and previous keys, headphones and your system’s media controls. Turn off to leave them to other apps.">
          <label className="flex cursor-pointer items-center justify-between gap-6">
            <span id="media-keys-heading">Control playback with media keys</span>
            <MediaKeysSwitch />
          </label>
          {isDesktop && keysOn && <MediaKeysAlwaysSwitch />}
        </SettingsSection>
        {isDesktop && (
          <SettingsSection icon={AppWindow} title="Tray player" scope="device" status={tray === null ? undefined : onOff(tray)} description="A mini player in the menu bar (the system tray on Windows and Linux). On, closing the window keeps Lithium running and the music playing; off, closing the window quits Lithium.">
            <label className="flex cursor-pointer items-center justify-between gap-6">
              <span id="tray-player-heading">Show the tray player</span>
              <TrayPlayerSwitch labelledBy="tray-player-heading" />
            </label>
          </SettingsSection>
        )}
        {discord && (
          <SettingsSection icon={Headphones} title="Discord" scope="device" status={onOff(discordOn)} description="The song playing here shows as your Discord status, while Discord is open on this computer. Videos never show.">
            <label className="flex cursor-pointer items-center justify-between gap-6">
              <span id="discord-presence-heading">Show what I listen to on Discord</span>
              <Switch checked={discordOn} onCheckedChange={setDiscordPresence} aria-labelledby="discord-presence-heading" />
            </label>
          </SettingsSection>
        )}
        <SettingsSection icon={Shuffle} title="Crossfade between songs" scope="everywhere" status={seconds ? `${seconds} seconds` : 'Off'} description="The end of a song blends into the next.">
          <CrossfadeSettings />
          {appleMobile && <NotHere />}
        </SettingsSection>
        <SettingsSection icon={Clapperboard} title="Crossfade between videos" scope="everywhere" status={videos ? `${videos} seconds` : 'Off'} description="Videos played one after another, like music clips: the sound of one blends into the next, and the picture switches at its end.">
          <VideoCrossfadeSettings />
          {!twoVideos() && <p className="text-sm text-muted-foreground">Not on this device: it plays one video at a time. Your computers and browsers use this setting.</p>}
        </SettingsSection>
        <SettingsSection icon={AudioLines} title="Volume leveling" scope="everywhere" status={LEVELING.find((l) => l.id === (eq.leveling ?? 'auto'))?.name} description="Songs play at the same loudness, from what your server measured, so a quiet album and a loud one sound even.">
          <LevelingSettings />
        </SettingsSection>
        <SettingsSection icon={SlidersVertical} title="Equalizer" scope="everywhere" status={onOff(eq.enabled)} defaultOpen={openEqualizer}>
          <EqualizerSettings />
          {appleMobile && <NotHere />}
        </SettingsSection>
        <SettingsSection icon={History} title="Remember" scope="device" status="The queue, the page, where you were" description="What Lithium keeps when it closes and opens again, or when you go back.">
          <RememberSettings />
        </SettingsSection>
        {offlineSupported() && (
          <SettingsSection icon={CloudDownload} title="Offline" scope="device" status="Video quality and episodes kept" description="How titles you keep offline download here. Changes apply to what you keep next, and to shows as they get new episodes.">
            <OfflineSettings />
          </SettingsSection>
        )}
      </CardGrid>
    </SettingsLayout>
  )
}

const LEVELING: { id: Leveling; name: string; hint: string }[] = [
  { id: 'auto', name: 'Auto', hint: 'Album leveling while an album plays in order, so its quiet songs stay quiet; song by song otherwise.' },
  { id: 'track', name: 'Each song', hint: 'Every song at the same loudness.' },
  { id: 'album', name: 'Each album', hint: 'Albums at the same loudness, their songs as mastered.' },
  { id: 'off', name: 'Off', hint: 'Songs as they are.' },
]

/** The person's volume leveling, kept with their equalizer on this server (so every device follows it). */
function LevelingSettings() {
  const server = activeKey() ?? ''
  const eq = equalizers.use()[server] ?? OFF
  const chosen = eq.leveling ?? 'auto'
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="sr-only">Volume leveling</legend>
      {LEVELING.map((l) => (
        <label key={l.id} className="flex cursor-pointer items-start gap-3 text-sm">
          <input type="radio" name="leveling" value={l.id} checked={chosen === l.id} onChange={() => setEqualizer(server, { ...eq, leveling: l.id }, (e) => toast.error(e.message))} className="mt-0.5 size-4 accent-[var(--primary)]" />
          <span>
            <span className="block font-medium">{l.name}</span>
            <span className="mt-1 block text-muted-foreground">{l.hint}</span>
          </span>
        </label>
      ))}
    </fieldset>
  )
}

/** Kept for your other devices: WebKit on iPhone and iPad can't do it without breaking playback once the screen locks. */
function NotHere() {
  return <p className="text-sm text-muted-foreground">Not on iPhone and iPad: songs there play as they are, so they keep playing with the screen locked. Your other devices use this setting.</p>
}
