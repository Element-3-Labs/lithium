import type { Schemas } from '@lithium/api-client'
import { crossfade, setCrossfade } from '@/lib/crossfade'
import { isApp, type Remember, remember, setRemember } from '@/lib/remember'
import { cn } from '@/lib/utils'
import { offlinePrefs, offlineSupported, setOfflinePrefs } from '@/lib/offline/actions'
import { type ApiError, languageName, localeName, PREFERRED_LANGUAGES, unwrap } from '@lithium/core'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import AvatarPicker from '@/components/AvatarPicker'
import SignOutButton from '@/components/SignOutButton'
import SettingsLayout, { usePersonalServer } from '@/components/SettingsLayout'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { mediaKeys, mediaKeysAlways, setMediaKeys, setMediaKeysAlways } from '@/lib/mediaSession'
import { isDesktop } from '@/lib/desktop'
import { type NotificationGroup, notifications, notificationsSupported, requestNotificationPermission, setNotifications } from '@/lib/notifications'
import { api } from '@/lib/connection'
import { useTitle } from '@/lib/head'
import { session, useSession } from '@/lib/session'
import { floatingUi, setFloatingUi } from '@/lib/floatingUi'
import { localeChoices } from '@/lib/language'
import { answerAloud, setAnswerAloud } from '@/lib/speak'
import { navSound, setNavSound } from '@/lib/navSound'
import { artworkColors, setArtworkColors } from '@/lib/artworkColors'
import { isTv } from '@/lib/tv'
import Choice from '@/components/Choice'
import SettingsCard, { CardIcon } from '@/components/SettingsCard'
import EqualizerCard from '@/components/EqualizerCard'
import { Bell, Eye, HardDriveDownload, KeyRound, Languages, LogOut, Music2, PanelsTopLeft, UserRound } from 'lucide-react'

const languageChoices = PREFERRED_LANGUAGES.map((code) => ({ code, name: languageName(code) ?? code })).sort((a, b) => a.name.localeCompare(b.name))
const subtitleModes: { value: Schemas['SubtitleMode']; label: string }[] = [
  { value: 'off', label: 'Off' },
  { value: 'forced', label: 'Only for foreign dialogue and signs' },
  { value: 'always', label: 'Always' },
]
const blankPin = { pin: '', password: '', open: false }

/** Each server's settings are their own: choosing another server reloads the page. */
export const keyByFullPath = true

export default function Page() {
  usePersonalServer()
  useTitle('Settings · Lithium')
  const { user } = useSession()
  const isLocal = user?.kind !== 'remote'
  const [profile, setProfile] = useState({ display_name: '', email: '' })
  const [languages, setLanguages] = useState({ spoken_language: '', content_language: '', audio_language: '', subtitle_mode: 'forced' as Schemas['SubtitleMode'], subtitle_language: '' })
  const [passwords, setPasswords] = useState({ current_password: '', new_password: '' })
  const [pin, setPin] = useState(blankPin)
  const [errors, setErrors] = useState({ profile: '', password: '', pin: '' })

  useEffect(() => {
    if (!user) return
    setProfile({ display_name: user.display_name, email: user.email ?? '' })
    setLanguages({ spoken_language: user.spoken_language ?? '', content_language: user.content_language ?? '', audio_language: user.audio_language ?? '', subtitle_mode: user.subtitle_mode, subtitle_language: user.subtitle_language ?? '' })
  }, [user])

  async function reload() {
    session.user.set(await unwrap(api().GET('/api/v1/me')))
  }

  async function saveProfile() {
    setErrors((e) => ({ ...e, profile: '' }))
    try {
      session.user.set(await unwrap(api().PATCH('/api/v1/me', { body: { display_name: profile.display_name, email: isLocal ? profile.email : undefined } })))
    } catch (e) {
      setErrors((x) => ({ ...x, profile: (e as Error).message }))
    }
  }

  async function saveLanguages() {
    session.user.set(await unwrap(api().PATCH('/api/v1/me', { body: { ...languages } })))
  }

  async function changePassword() {
    setErrors((e) => ({ ...e, password: '' }))
    try {
      await unwrap(api().PUT('/api/v1/me/password', { body: passwords }))
      setPasswords({ current_password: '', new_password: '' })
    } catch (e) {
      setErrors((x) => ({ ...x, password: (e as ApiError).status === 403 ? 'Your current password isn’t right.' : (e as Error).message }))
    }
  }

  async function savePin(remove = false) {
    setErrors((e) => ({ ...e, pin: '' }))
    try {
      if (remove) await unwrap(api().DELETE('/api/v1/me/pin', { body: { password: pin.password } }))
      else await unwrap(api().PUT('/api/v1/me/pin', { body: { pin: pin.pin, password: pin.password } }))
      setPin(blankPin)
      await reload()
    } catch (e) {
      setErrors((x) => ({ ...x, pin: (e as ApiError).status === 403 ? 'Your password isn’t right.' : (e as Error).message }))
    }
  }

  // Each card's line: what's set now.
  const keysOn = mediaKeys.use()
  const fade = crossfade.use()
  const notifying = notifications.use()
  const floating = floatingUi.use()
  const tinted = artworkColors.use()
  const subtitleLine = (() => {
    if (user?.subtitle_mode === 'off') return 'subtitles off'
    if (user?.subtitle_mode === 'always') return `subtitles in ${languageName(user.subtitle_language ?? '') ?? 'your language'}`
    return 'subtitles for foreign dialogue'
  })()
  const languagesStatus = `${user?.spoken_language ? `Speaks ${localeName(user.spoken_language)}` : 'Speaks the device’s language'} · ${user?.audio_language ? `${languageName(user.audio_language) ?? user.audio_language} audio` : 'Audio as the file'} · ${subtitleLine}`
  const playbackStatus = `${keysOn ? 'Media keys' : 'No media keys'} · ${fade.seconds ? `${fade.seconds} s crossfade` : 'No crossfade'}`

  return (
    <SettingsLayout title="Your account" description="How you appear to others, how things play for you, and how you sign in." cards>
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
        <SettingsCard icon={<CardIcon><UserRound /></CardIcon>} title="Profile" status={[user?.display_name, isLocal ? user?.email : null].filter(Boolean).join(' · ') || 'Your name and photo'}>
          <section aria-labelledby="photo-heading" className="flex flex-col gap-4">
            <h3 id="photo-heading" className="font-semibold">
              Photo
            </h3>
            {user && <AvatarPicker name={user.display_name} seed={user.uid} url={user.avatar_url} endpoint="/api/v1/me/avatar" onChanged={() => void reload()} />}
          </section>
          <form
            className="flex flex-col gap-5 border-t pt-5"
            onSubmit={(e) => {
              e.preventDefault()
              void saveProfile()
            }}
          >
            <div className="flex flex-col gap-2">
              <Label htmlFor="account-name">Name</Label>
              <Input id="account-name" value={profile.display_name} onChange={(e) => setProfile({ ...profile, display_name: e.target.value })} required maxLength={100} className="h-11" />
            </div>
            {isLocal && (
              <div className="flex flex-col gap-2">
                <Label htmlFor="account-email">
                  Email <span className="font-normal text-muted-foreground">(optional)</span>
                </Label>
                <Input
                  id="account-email"
                  value={profile.email}
                  onChange={(e) => setProfile({ ...profile, email: e.target.value })}
                  type="email"
                  maxLength={254}
                  autoComplete="email"
                  className="h-11"
                />
                <p className="text-sm text-muted-foreground">Only you and the people who manage this server can see it.</p>
              </div>
            )}
            {errors.profile && (
              <p className="text-sm text-danger" role="alert">
                {errors.profile}
              </p>
            )}
            <Button type="submit" variant="secondary" className="self-start">
              Save
            </Button>
          </form>
        </SettingsCard>

        <SettingsCard icon={<CardIcon><Languages /></CardIcon>} title="Languages" status={languagesStatus}>
          <form
            className="flex flex-col gap-5"
            onSubmit={(e) => {
              e.preventDefault()
              void saveLanguages()
            }}
          >
            <div className="flex flex-col gap-2">
              <Label htmlFor="spoken-language">Language you speak</Label>
              <Choice
                id="spoken-language"
                value={languages.spoken_language}
                onChange={(spoken_language) => setLanguages({ ...languages, spoken_language })}
                options={[{ value: '', label: 'Same as this device' }, ...localeChoices]}
              />
              <p className="text-sm text-muted-foreground">Voice commands and dictation listen for it; spoken replies use it.</p>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="content-language">Language of descriptions</Label>
              <Choice
                id="content-language"
                value={languages.content_language}
                onChange={(content_language) => setLanguages({ ...languages, content_language })}
                options={[{ value: '', label: 'Same as this device' }, ...localeChoices]}
              />
              <p className="text-sm text-muted-foreground">Titles and summaries in Discover. The app itself is in English for now.</p>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="audio-language">Audio</Label>
              <Choice
                id="audio-language"
                value={languages.audio_language}
                onChange={(audio_language) => setLanguages({ ...languages, audio_language })}
                options={[{ value: '', label: 'Same as the file' }, ...languageChoices.map((l) => ({ value: l.code, label: l.name }))]}
              />
              <p className="text-sm text-muted-foreground">Plays this language when a file has it.</p>
            </div>
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 text-sm font-medium">Subtitles</legend>
              {subtitleModes.map((mode) => (
                <label key={mode.value} className="flex cursor-pointer items-center gap-3 py-1">
                  <input
                    type="radio"
                    value={mode.value}
                    checked={languages.subtitle_mode === mode.value}
                    onChange={() => setLanguages({ ...languages, subtitle_mode: mode.value })}
                    className="accent-[var(--primary)]"
                  />
                  {mode.label}
                </label>
              ))}
            </fieldset>
            {languages.subtitle_mode === 'always' && (
              <div className="flex flex-col gap-2">
                <Label htmlFor="subtitle-language">Subtitle language</Label>
                <Choice
                  id="subtitle-language"
                  value={languages.subtitle_language}
                  onChange={(subtitle_language) => setLanguages({ ...languages, subtitle_language })}
                  required
                  placeholder="Choose a language"
                  options={languageChoices.map((l) => ({ value: l.code, label: l.name }))}
                />
              </div>
            )}
            <Button type="submit" variant="secondary" className="self-start">
              Save languages
            </Button>
          </form>
          <AnswerAloudSwitch />
        </SettingsCard>

        <SettingsCard icon={<CardIcon><Music2 /></CardIcon>} title="Playback" status={playbackStatus}>
          <section aria-labelledby="media-keys-heading" className="flex flex-col gap-4">
            <label className="flex cursor-pointer items-start justify-between gap-6">
              <span>
                <span id="media-keys-heading" className="block font-semibold">
                  Control playback with media keys
                </span>
                <span className="mt-1 block text-sm text-muted-foreground">
                  Play, pause, next and previous keys, headphones and your system’s media controls. Turn off to leave them to other apps. Applies to this device.
                </span>
              </span>
              <MediaKeysSwitch />
            </label>
            {isDesktop && keysOn && <MediaKeysAlwaysSwitch />}
          </section>
          <section aria-labelledby="nav-sound-heading" className="flex flex-col gap-4 border-t pt-5">
            <label className="flex cursor-pointer items-start justify-between gap-6">
              <span>
                <span id="nav-sound-heading" className="block font-semibold">
                  Navigation sound
                </span>
                <span className="mt-1 block text-sm text-muted-foreground">A soft tick as you move with the arrow keys or a remote. Applies to this device.</span>
              </span>
              <NavSoundSwitch />
            </label>
          </section>
          <section aria-labelledby="crossfade-heading" className="flex flex-col gap-4 border-t pt-5">
            <div>
              <h2 id="crossfade-heading" className="font-semibold">
                Crossfade between songs
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">The end of a song blends into the next. Applies to this device.</p>
            </div>
            <CrossfadeSettings />
          </section>
          <section aria-labelledby="remember-heading" className="flex flex-col gap-4 border-t pt-5">
            <div>
              <h2 id="remember-heading" className="font-semibold">
                Remember on this device
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">What Lithium keeps when it closes and opens again, or when you go back.</p>
            </div>
            <RememberSettings />
          </section>
        </SettingsCard>

        <EqualizerCard />

        {!isTv() && notificationsSupported() && (
          <SettingsCard icon={<CardIcon><Bell /></CardIcon>} title="Notifications" status={notifying.on ? (notifying.when === 'always' ? 'On, always' : 'On, when Lithium isn’t in front') : 'Off'}>
            <section aria-labelledby="notifications-heading" className="flex flex-col gap-4">
              <label className="flex cursor-pointer items-start justify-between gap-6">
                <span>
                  <span id="notifications-heading" className="block font-semibold">
                    Notifications
                  </span>
                  <span className="mt-1 block text-sm text-muted-foreground">
                    Your system shows what starts playing, finished downloads and more. Applies to this device.
                  </span>
                </span>
                <NotificationsSwitch />
              </label>
              <NotificationSettings />
            </section>
          </SettingsCard>
        )}

        {offlineSupported() && (
          <SettingsCard icon={<CardIcon><HardDriveDownload /></CardIcon>} title="Offline" status="How titles you keep offline download here">
            <section aria-labelledby="offline-heading" className="flex flex-col gap-4">
              <div>
                <h2 id="offline-heading" className="font-semibold">
                  Offline on this device
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">How titles you keep offline download here. Changes apply to what you keep next, and to shows as they get new episodes.</p>
              </div>
              <OfflineSettings />
            </section>
          </SettingsCard>
        )}

        {!isTv() && (
          <SettingsCard icon={<CardIcon><PanelsTopLeft /></CardIcon>} title="Appearance" status={[floating ? 'Floating UI on' : 'Floating UI off', tinted ? 'Artwork colors' : 'No artwork colors'].join(' · ')}>
            <section aria-labelledby="floating-heading" className="flex flex-col gap-4">
              <label className="flex cursor-pointer items-start justify-between gap-6">
                <span>
                  <span id="floating-heading" className="block font-semibold">
                    Floating UI
                  </span>
                  <span className="mt-1 block text-sm text-muted-foreground">The sidebar and the player float, with space around them and rounded corners. Applies to this device.</span>
                </span>
                <FloatingSwitch />
              </label>
            </section>
            <section aria-labelledby="artwork-colors-heading" className="flex flex-col gap-4 border-t pt-5">
              <label className="flex cursor-pointer items-start justify-between gap-6">
                <span>
                  <span id="artwork-colors-heading" className="block font-semibold">
                    Colors from the artwork
                  </span>
                  <span className="mt-1 block text-sm text-muted-foreground">Pages and the player take on the colors of the poster or cover they show. Turn off to keep Lithium’s own colors everywhere. Applies to this device.</span>
                </span>
                <ArtworkColorsSwitch />
              </label>
            </section>
          </SettingsCard>
        )}

        <SettingsCard icon={<CardIcon><Eye /></CardIcon>} title="Privacy" status={(user?.share_activity ?? true) ? 'Others see what you watch on Home' : 'What you watch stays unnamed'}>
          <section aria-labelledby="sharing-heading" className="flex flex-col gap-4">
            <label className="flex cursor-pointer items-start justify-between gap-6">
              <span>
                <span id="sharing-heading" className="block font-semibold">
                  Show what I watch to others
                </span>
                <span className="mt-1 block text-sm text-muted-foreground">Your photo appears on titles in Top watched on Home. When off, what you watch still counts, without your name.</span>
              </span>
              <Switch
                checked={user?.share_activity ?? true}
                onCheckedChange={(share_activity) =>
                  void unwrap(api().PATCH('/api/v1/me', { body: { share_activity } })).then(
                    (updated) => session.user.set(updated),
                    (e: Error) => toast.error(e.message),
                  )
                }
                aria-labelledby="sharing-heading"
              />
            </label>
          </section>
          {user?.advanced && (
            <section aria-labelledby="later-heading" className="flex flex-col gap-4 border-t pt-5">
              <label className="flex cursor-pointer items-start justify-between gap-6">
                <span>
                  <span id="later-heading" className="block font-semibold">
                    Keep finished titles in Later
                  </span>
                  <span className="mt-1 block text-sm text-muted-foreground">When off, what you watch or listen to the end leaves your Later playlist.</span>
                </span>
                <Switch
                  checked={user.keep_finished_in_later}
                  onCheckedChange={(keep_finished_in_later) =>
                    void unwrap(api().PATCH('/api/v1/me', { body: { keep_finished_in_later } })).then(
                      (updated) => session.user.set(updated),
                      (e: Error) => toast.error(e.message),
                    )
                  }
                  aria-labelledby="later-heading"
                />
              </label>
            </section>
          )}
        </SettingsCard>

        {isLocal && (
          <SettingsCard icon={<CardIcon><KeyRound /></CardIcon>} title="Sign-in" status={user?.has_pin ? 'Password · PIN on' : 'Password · No PIN'}>
            <section aria-labelledby="pin-heading" className="flex flex-col gap-4">
              <h3 id="pin-heading" className="font-semibold">
                Profile PIN
              </h3>
              <p className="text-muted-foreground">
                {user?.has_pin
                  ? 'Your PIN is on. Your profile appears on the profile switcher of shared screens, like the living-room TV.'
                  : 'Set a PIN to switch to your profile on shared screens, like the living-room TV, without typing your password.'}
              </p>
              {pin.open ? (
                <form
                  className="flex flex-col gap-5"
                  onSubmit={(e) => {
                    e.preventDefault()
                    void savePin()
                  }}
                >
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="pin-new">{user?.has_pin ? 'New PIN' : 'PIN'}</Label>
                    <Input
                      id="pin-new"
                      value={pin.pin}
                      onChange={(e) => setPin({ ...pin, pin: e.target.value })}
                      type="password"
                      inputMode="numeric"
                      pattern="[0-9]{4,8}"
                      title="4 to 8 digits"
                      required
                      autoComplete="off"
                      className="h-11 w-48"
                    />
                    <p className="text-sm text-muted-foreground">4 to 8 digits.</p>
                  </div>
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="pin-password">Your password</Label>
                    <Input
                      id="pin-password"
                      value={pin.password}
                      onChange={(e) => setPin({ ...pin, password: e.target.value })}
                      type="password"
                      required
                      autoComplete="current-password"
                      className="h-11"
                    />
                  </div>
                  {errors.pin && (
                    <p className="text-sm text-danger" role="alert">
                      {errors.pin}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <Button type="submit">Save PIN</Button>
                    {user?.has_pin && (
                      <Button type="button" variant="ghost" className="text-danger hover:text-danger" disabled={!pin.password} onClick={() => void savePin(true)}>
                        Remove PIN
                      </Button>
                    )}
                    <Button type="button" variant="ghost" onClick={() => setPin(blankPin)}>
                      Cancel
                    </Button>
                  </div>
                </form>
              ) : (
                <Button variant="secondary" className="self-start" onClick={() => setPin({ ...pin, open: true })}>
                  {user?.has_pin ? 'Change or remove PIN' : 'Set a PIN'}
                </Button>
              )}
            </section>
            <form
              className="flex flex-col gap-5 border-t pt-5"
              onSubmit={(e) => {
                e.preventDefault()
                void changePassword()
              }}
            >
              <h3 className="font-semibold">Password</h3>
              <div className="flex flex-col gap-2">
                <Label htmlFor="current-password">Current password</Label>
                <Input
                  id="current-password"
                  value={passwords.current_password}
                  onChange={(e) => setPasswords({ ...passwords, current_password: e.target.value })}
                  type="password"
                  required
                  autoComplete="current-password"
                  className="h-11"
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="new-password">New password</Label>
                <Input
                  id="new-password"
                  value={passwords.new_password}
                  onChange={(e) => setPasswords({ ...passwords, new_password: e.target.value })}
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  className="h-11"
                />
              </div>
              {errors.password && (
                <p className="text-sm text-danger" role="alert">
                  {errors.password}
                </p>
              )}
              <Button type="submit" className="self-start">
                Change password
              </Button>
            </form>
          </SettingsCard>
        )}

        <SettingsCard icon={<CardIcon><LogOut /></CardIcon>} title="Sign out" status="Signs this device out of all your servers">
          <section aria-labelledby="sign-out-heading" className="flex flex-col gap-4">
            <h3 id="sign-out-heading" className="font-semibold">
              Sign out
            </h3>
            <p className="text-sm text-muted-foreground">Signs this device out of all your servers. They stay listed, so you can sign in again.</p>
            <SignOutButton />
          </section>
        </SettingsCard>
      </div>
    </SettingsLayout>
  )
}

function RememberSettings() {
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

function ArtworkColorsSwitch() {
  const on = artworkColors.use()
  return <Switch checked={on} onCheckedChange={setArtworkColors} aria-labelledby="artwork-colors-heading" />
}

function NotificationsSwitch() {
  const { on } = notifications.use()
  async function change(next: boolean) {
    if (!next) return setNotifications({ on: false })
    if (await requestNotificationPermission()) return setNotifications({ on: true })
    toast.error('Notifications are blocked', { description: 'Allow Lithium to show notifications in your system’s or browser’s settings, then turn them on again.' })
  }
  return <Switch checked={on} onCheckedChange={(next) => void change(next)} aria-labelledby="notifications-heading" />
}

const NOTIFICATION_GROUPS: { key: NotificationGroup; label: string; hint: string }[] = [
  { key: 'playback', label: 'Playback', hint: 'A new song, or a movie or episode starting.' },
  { key: 'downloads', label: 'Downloads', hint: 'A download finished or failed (admins).' },
  { key: 'library', label: 'Library', hint: 'New titles found in a library.' },
  { key: 'requests', label: 'Requests and casting', hint: 'Your request accepted or available; casting started or stopped.' },
]

/** When notifications show, and for what; only while they're on. */
function NotificationSettings() {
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
function CrossfadeSettings() {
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

/** This device's offline choices: the videos' quality and the episodes a show keeps. */
function OfflineSettings() {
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
function NavSoundSwitch() {
  const on = navSound.use()
  return <Switch checked={on} onCheckedChange={setNavSound} aria-labelledby="nav-sound-heading" />
}

/** This device's Floating UI switch (kept on the device, not the account). */
function FloatingSwitch() {
  const on = floatingUi.use()
  return <Switch checked={on} onCheckedChange={setFloatingUi} aria-labelledby="floating-heading" />
}

/** The desktop app: the media keys go to Lithium while it's open, even when another app played last. */
function MediaKeysAlwaysSwitch() {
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
function MediaKeysSwitch() {
  const on = mediaKeys.use()
  return <Switch checked={on} onCheckedChange={setMediaKeys} aria-labelledby="media-keys-heading" />
}

/** This device's choice: voice commands answer aloud. */
function AnswerAloudSwitch() {
  const on = answerAloud.use()
  return (
    <label className="mt-6 flex cursor-pointer items-start justify-between gap-6 border-t pt-6">
      <span>
        <span className="block font-medium">Answer aloud on this device</span>
        <span className="mt-1 block text-sm text-muted-foreground">Voice commands say what they did, in the language you speak (English or French; other languages hear English).</span>
      </span>
      <Switch checked={on} onCheckedChange={setAnswerAloud} aria-label="Answer aloud on this device" />
    </label>
  )
}
