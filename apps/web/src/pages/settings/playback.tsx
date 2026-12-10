import { AppWindow, CloudDownload, Headphones, History, Keyboard, Shuffle, SlidersVertical } from 'lucide-react'
import { CardGrid } from '@/components/SettingsCard'
import SettingsLayout from '@/components/SettingsLayout'
import { CrossfadeSettings, MediaKeysAlwaysSwitch, MediaKeysSwitch, OfflineSettings, RememberSettings } from '@/components/settings/DeviceControls'
import EqualizerSettings from '@/components/settings/EqualizerSettings'
import SettingsSection from '@/components/settings/SettingsSection'
import { TrayPlayerSwitch } from '@/components/settings/TrayPlayerSwitch'
import { Switch } from '@/components/ui/switch'
import { appleMobile } from '@/lib/capabilities'
import { crossfade } from '@/lib/crossfade'
import { trayPlayer } from '@/lib/desktopTray'
import { isDesktop } from '@/lib/desktop'
import { discordAvailable, discordPresence, loadDiscordAvailable, setDiscordPresence } from '@/lib/discordPresence'
import { equalizers, OFF } from '@/lib/equalizer'
import { useTitle } from '@/lib/head'
import { mediaKeys } from '@/lib/mediaSession'
import { offlineSupported } from '@/lib/offline/actions'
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
  const { seconds } = crossfade.use()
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

/** Kept for your other devices: WebKit on iPhone and iPad can't do it without breaking playback once the screen locks. */
function NotHere() {
  return <p className="text-sm text-muted-foreground">Not on iPhone and iPad: songs there play as they are, so they keep playing with the screen locked. Your other devices use this setting.</p>
}
