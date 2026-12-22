import { toast } from 'sonner'
import Choice from '@/components/Choice'
import { Blend } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Switch } from '@/components/ui/switch'
import { appleMobile } from '@/lib/capabilities'
import { twoVideos } from '@/lib/nativePlayer'
import { artworkColors, setArtworkColors } from '@/lib/artworkColors'
import { crossfade, setCrossfade } from '@/lib/crossfade'
import { floatingUi, setFloatingUi } from '@/lib/floatingUi'
import { hapticFeedback, setHapticFeedback } from '@/lib/haptics'
import { mediaKeys, mediaKeysAlways, setMediaKeys, setMediaKeysAlways } from '@/lib/mediaSession'
import { navSound, setNavSound } from '@/lib/navSound'
import { notifications, requestNotificationPermission, setNotifications } from '@/lib/notifications'
import { offlinePrefs, setOfflinePrefs } from '@/lib/offline/actions'
import { scoreIcons, setScoreIcons } from '@/lib/ratingPrefs'
import { isApp, type Remember, remember, setRemember } from '@/lib/remember'
import { cn } from '@/lib/utils'

// The switches and choices of this device's settings, shared by the settings pages.

export function RememberSettings() {
  const choice = remember.use()
  const rows: { key: keyof Remember; label: string; off?: boolean }[] = [
    { key: 'queue', label: 'The play queue' },
    { key: 'position', label: 'Where the song was', off: !choice.queue },
    // A browser tab has its own address to come back to.
    ...(isApp() ? [{ key: 'page' as const, label: 'The page I was on' }] : []),
    { key: 'scroll', label: 'Where I had scrolled, when going back' },
    { key: 'panel', label: 'The queue panel, open or closed' },
  ]
  return (
    <div className="flex flex-col gap-3">
      {rows.map(({ key, label, off }) => (
        <label key={key} className={cn('flex items-center justify-between gap-6 text-sm', off && 'opacity-50')}>
          <span>{label}</span>
          <Switch checked={choice[key] && !off} disabled={off} onCheckedChange={(on) => setRemember({ [key]: on })} aria-label={label} />
        </label>
      ))}
    </div>
  )
}

export function ArtworkColorsSwitch() {
  const on = artworkColors.use()
  return <Switch checked={on} onCheckedChange={setArtworkColors} aria-labelledby="artwork-colors-heading" />
}

export function ScoreIconsSwitch() {
  const on = scoreIcons.use()
  return <Switch checked={on} onCheckedChange={setScoreIcons} aria-labelledby="score-icons-heading" />
}

export function NotificationsSwitch() {
  const { on } = notifications.use()
  async function change(next: boolean) {
    if (!next) return setNotifications({ on: false })
    if (await requestNotificationPermission()) return setNotifications({ on: true })
    toast.error('Notifications are blocked', { description: 'Allow Lithium to show notifications in your system’s or browser’s settings, then turn them on again.' })
  }
  return <Switch checked={on} onCheckedChange={(next) => void change(next)} aria-labelledby="notifications-heading" />
}

export const NOTIFICATION_GROUPS: { key: 'playback' | 'casting'; label: string; hint: string }[] = [
  { key: 'playback', label: 'Playback', hint: 'A new song, or a movie or episode starting.' },
  { key: 'casting', label: 'Casting', hint: 'Casting started or stopped, or a title sent here.' },
]

/** When notifications show, and for what; only while they're on. */
export function NotificationSettings() {
  const settings = notifications.use()
  if (!settings.on) return null
  return (
    <div className="flex flex-col gap-4">
      <label className="flex items-center justify-between gap-6 text-sm">
        <span className="font-medium">Show them</span>
        <Choice
          value={settings.when}
          onChange={(when) => setNotifications({ when: when === 'always' ? 'always' : 'background' })}
          options={[
            { value: 'background', label: 'When Lithium isn’t in front' },
            { value: 'always', label: 'Always' },
          ]}
          aria-label="Show notifications"
        />
      </label>
      {NOTIFICATION_GROUPS.map(({ key, label, hint }) => (
        <label key={key} className="flex cursor-pointer items-start justify-between gap-6 text-sm">
          <span>
            <span className="block font-medium">{label}</span>
            <span className="mt-1 block text-muted-foreground">{hint}</span>
          </span>
          <Switch checked={settings[key]} onCheckedChange={(on) => setNotifications({ [key]: on })} aria-label={label} />
        </label>
      ))}
    </div>
  )
}

/** This device's crossfade: how long songs overlap, and whether an album's songs stay gapless. */
export function CrossfadeSettings() {
  const { seconds, albums } = crossfade.use()
  return (
    <div className="flex flex-col gap-4">
      <label className="flex items-center justify-between gap-6 text-sm">
        <span className="font-medium">{seconds ? `${seconds} seconds` : 'Off'}</span>
        <input
          type="range"
          min={0}
          max={12}
          step={1}
          value={seconds}
          onChange={(e) => setCrossfade({ seconds: Number(e.target.value) })}
          aria-label="Crossfade between songs"
          aria-valuetext={seconds ? `${seconds} seconds` : 'Off'}
          className="player-range player-volume w-full max-w-xs"
          style={{ '--fill': `${(seconds / 12) * 100}%` } as React.CSSProperties}
        />
      </label>
      <label className="flex cursor-pointer items-start justify-between gap-6 text-sm">
        <span>
          <span className="block font-medium">Not within an album</span>
          <span className="mt-1 block text-muted-foreground">An album’s songs follow each other without a gap, as recorded.</span>
        </span>
        <Switch checked={albums} onCheckedChange={(on) => setCrossfade({ albums: on })} aria-label="Not within an album" />
      </label>
    </div>
  )
}

/** Seconds a video's sound overlaps the next video's in the queue (its picture switches at its end). */
export function VideoCrossfadeSettings() {
  const { videos } = crossfade.use()
  const said = videos ? `${videos} seconds` : 'Off'
  return (
    <label className="flex items-center justify-between gap-6 text-sm">
      <span className="font-medium">{said}</span>
      <input
        type="range"
        min={0}
        max={12}
        step={1}
        value={videos}
        onChange={(e) => setCrossfade({ videos: Number(e.target.value) })}
        aria-label="Crossfade between videos"
        aria-valuetext={said}
        className="player-range player-volume w-full max-w-xs"
        style={{ '--fill': `${(videos / 12) * 100}%` } as React.CSSProperties}
      />
    </label>
  )
}

/** This device's offline choices: the videos' quality and the episodes a show keeps. */
export function OfflineSettings() {
  const prefs = offlinePrefs.use()
  return (
    <div className="grid max-w-md gap-4 sm:grid-cols-2">
      <label className="flex flex-col gap-2 text-sm">
        <span className="font-medium">Video quality</span>
        <Choice
          value={prefs.quality ?? 'original'}
          onChange={(quality) => setOfflinePrefs({ quality: quality as 'original' | '1080p' | '720p' })}
          options={[
            { value: 'original', label: 'Original quality' },
            { value: '1080p', label: '1080p' },
            { value: '720p', label: '720p' },
          ]}
          aria-label="Video quality"
        />
      </label>
      <label className="flex flex-col gap-2 text-sm">
        <span className="font-medium">Episodes kept per show</span>
        <Choice
          value={prefs.keep == null ? 'all' : String(prefs.keep)}
          onChange={(keep) => setOfflinePrefs({ keep: keep === 'all' ? null : Number(keep) })}
          options={[
            { value: '3', label: 'Next 3 unwatched' },
            { value: '5', label: 'Next 5 unwatched' },
            { value: '10', label: 'Next 10 unwatched' },
            { value: 'all', label: 'All episodes' },
          ]}
          aria-label="Episodes kept per show"
        />
      </label>
    </div>
  )
}

/** This device's navigation sound switch. */
export function NavSoundSwitch() {
  const on = navSound.use()
  return <Switch checked={on} onCheckedChange={setNavSound} aria-labelledby="nav-sound-heading" />
}

/** This device's haptic feedback switch (phone and tablet apps; kept on the device, not the account). */
export function HapticsSwitch() {
  const on = hapticFeedback.use()
  return <Switch checked={on} onCheckedChange={setHapticFeedback} aria-labelledby="haptics-heading" />
}

/** This device's Floating UI switch (kept on the device, not the account). */
export function FloatingSwitch() {
  const on = floatingUi.use()
  return <Switch checked={on} onCheckedChange={setFloatingUi} aria-labelledby="floating-heading" />
}

/** The desktop app: the media keys go to Lithium while it's open, even when another app played last. */
export function MediaKeysAlwaysSwitch() {
  const on = mediaKeysAlways.use()
  const change = (next: boolean) =>
    void setMediaKeysAlways(next).then((ok) => {
      if (!ok) toast('Allow Lithium in System Settings → Privacy & Security → Accessibility, then turn this on again.')
    })
  return (
    <label className="flex cursor-pointer items-start justify-between gap-6 pl-4">
      <span>
        <span id="media-keys-always-heading" className="block font-medium">
          Always to Lithium while it’s open
        </span>
        <span className="mt-1 block text-sm text-muted-foreground">Even when another app played last, without pressing play first. Other apps don’t get the media keys meanwhile. macOS asks once to allow it (Accessibility).</span>
      </span>
      <Switch checked={on} onCheckedChange={change} aria-labelledby="media-keys-always-heading" />
    </label>
  )
}

/** This device's media keys switch (kept on the device, not the account). */
export function MediaKeysSwitch() {
  const on = mediaKeys.use()
  return <Switch checked={on} onCheckedChange={setMediaKeys} aria-labelledby="media-keys-heading" />
}

/**
 * This device's crossfades, changed while listening or watching (as in Settings → Playback): only
 * those it can do (songs not on the iPhone, videos not where one video plays at a time).
 */
export function CrossfadeButton({ video }: { video: boolean }) {
  const { seconds, videos } = crossfade.use()
  const songsHere = !appleMobile
  const videosHere = twoVideos()
  if (!songsHere && !videosHere) return null
  // The length that applies to what's playing.
  const now = video && videosHere ? videos : songsHere ? seconds : videos
  const said = now ? `${now} s` : 'Off'
  return (
    <Popover>
      <PopoverTrigger asChild>
        {/* The icon and the length keep the queue's toolbar on one line; its name says what it is. */}
        <Button variant="ghost" size="sm" aria-label={`Crossfade · ${said}`} title={`Crossfade · ${said}`}>
          <Blend /> {said}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" aria-label="Crossfade" className="flex w-[min(22rem,calc(100vw-2rem))] flex-col gap-5">
        {songsHere && (
          <section aria-labelledby="queue-crossfade-songs" className="flex flex-col gap-3">
            <h3 id="queue-crossfade-songs" className="text-sm text-muted-foreground">Between songs</h3>
            <CrossfadeSettings />
          </section>
        )}
        {videosHere && (
          <section aria-labelledby="queue-crossfade-videos" className="flex flex-col gap-3">
            <h3 id="queue-crossfade-videos" className="text-sm text-muted-foreground">Between videos</h3>
            <VideoCrossfadeSettings />
          </section>
        )}
      </PopoverContent>
    </Popover>
  )
}
