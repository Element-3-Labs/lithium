import { type ApiError, unwrap } from '@lithium/core'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { toast } from 'sonner'
import AvatarPicker from '@/components/AvatarPicker'
import SaveButton from '@/components/SaveButton'
import DeleteAccount from '@/components/settings/DeleteAccount'
import SignOutButton from '@/components/SignOutButton'
import SettingsLayout, { usePersonalServer } from '@/components/SettingsLayout'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { useSaving } from '@/hooks/useSaving'
import { api } from '@/lib/connection'
import { useTitle } from '@/lib/head'
import { session, useSession } from '@/lib/session'
import SettingsCard, { CardIcon } from '@/components/SettingsCard'
import { Eye, KeyRound, LogOut, Trash2, UserRound } from 'lucide-react'

const blankPin = { pin: '', password: '', open: false }

/** Each server's settings are their own: choosing another server reloads the page. */
export const keyByFullPath = true

export default function Page() {
  usePersonalServer()
  useTitle('Settings · Lithium')
  const { user } = useSession()
  const isLocal = user?.kind !== 'remote'
  const [profile, setProfile] = useState({ display_name: '', email: '' })
  const [passwords, setPasswords] = useState({ current_password: '', new_password: '' })
  // `?pin` (from Profiles' "Add a PIN"): the PIN form opens, ready to type.
  const askPin = useSearchParams()[0].has('pin')
  const [pin, setPin] = useState(askPin ? { ...blankPin, open: true } : blankPin)
  const [errors, setErrors] = useState({ profile: '', password: '', pin: '' })
  const profileSaving = useSaving()
  const passwordSaving = useSaving()
  const pinSaving = useSaving()

  useEffect(() => {
    if (!user) return
    setProfile({ display_name: user.display_name, email: user.email ?? '' })
  }, [user])

  async function reload() {
    session.user.set(await unwrap(api().GET('/api/v1/me')))
  }

  async function saveProfile() {
    setErrors((e) => ({ ...e, profile: '' }))
    try {
      session.user.set(await profileSaving.track(unwrap(api().PATCH('/api/v1/me', { body: { display_name: profile.display_name, email: isLocal ? profile.email : undefined } }))))
    } catch (e) {
      setErrors((x) => ({ ...x, profile: (e as Error).message }))
    }
  }

  async function changePassword() {
    setErrors((e) => ({ ...e, password: '' }))
    try {
      await passwordSaving.track(unwrap(api().PUT('/api/v1/me/password', { body: passwords })))
      setPasswords({ current_password: '', new_password: '' })
    } catch (e) {
      setErrors((x) => ({ ...x, password: (e as ApiError).status === 403 ? 'Your current password isn’t right.' : (e as Error).message }))
    }
  }

  async function savePin(remove = false) {
    setErrors((e) => ({ ...e, pin: '' }))
    try {
      if (remove) await unwrap(api().DELETE('/api/v1/me/pin', { body: { password: pin.password } }))
      else await pinSaving.track(unwrap(api().PUT('/api/v1/me/pin', { body: { pin: pin.pin, password: pin.password } })))
      setPin(blankPin)
      await reload()
    } catch (e) {
      setErrors((x) => ({ ...x, pin: (e as ApiError).status === 403 ? 'Your password isn’t right.' : (e as Error).message }))
    }
  }

  return (
    <SettingsLayout title="Your account" description="How you appear to others, what they see of you, and how you sign in." cards>
      <div className="grid grid-cols-1 items-start gap-4 @2xl:grid-cols-2">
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
            <SaveButton state={profileSaving.state} variant="secondary" className="self-start" />
          </form>
        </SettingsCard>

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
          <section aria-labelledby="later-heading" className="flex flex-col gap-4 border-t pt-5">
            <label className="flex cursor-pointer items-start justify-between gap-6">
              <span>
                <span id="later-heading" className="block font-semibold">
                  Keep finished titles in Later
                </span>
                <span className="mt-1 block text-sm text-muted-foreground">When off, what you watch or listen to the end leaves your Later playlist.</span>
              </span>
              <Switch
                checked={user?.keep_finished_in_later ?? false}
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
        </SettingsCard>

        {/* A profile signs in through its account holder: no password or PIN of its own. */}
        {isLocal && user?.profile_of == null && (
          <SettingsCard icon={<CardIcon><KeyRound /></CardIcon>} title="Sign-in" defaultOpen={askPin} status={user?.has_pin ? 'Password · PIN on' : 'Password · No PIN'}>
            <section aria-labelledby="pin-heading" className="flex flex-col gap-4">
              <h3 id="pin-heading" className="font-semibold">
                Your PIN
              </h3>
              <p className="text-muted-foreground">
                {user?.has_pin
                  ? 'Your PIN is on: Who’s watching? asks for it before opening your account from one of your profiles, on every server.'
                  : 'Set a PIN so your family’s profiles can’t open your account on Who’s watching? without it.'}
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
                      autoFocus={askPin}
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
                    <SaveButton state={pinSaving.state}>Save PIN</SaveButton>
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
              <SaveButton state={passwordSaving.state} className="self-start">Change password</SaveButton>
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

        {/* A profile is deleted by its account holder, in Profiles; a friend's account on their own server. */}
        {user && isLocal && user.profile_of == null && (
          <SettingsCard icon={<CardIcon><Trash2 /></CardIcon>} title="Delete account" status="Your account and everything in it">
            <DeleteAccount owner={user.role === 'owner'} />
          </SettingsCard>
        )}
      </div>
    </SettingsLayout>
  )
}

