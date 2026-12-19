import { type ApiError, unwrap } from '@lithium/core'
import { router, useLocalSearchParams } from 'expo-router'
import { Eye, KeyRound, LogOut, Trash2, UserRound } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { QrLink } from '@/components/QrLink'
import { Alert, CardGrid, Muted, perServer, SettingsCard, SettingsLayout, SwitchRow, ToneButton } from '@/components/settings/Settings'
import { Avatar } from '@/components/Sidebar'
import { SaveButton } from '@/components/SaveButton'
import { Button, Dialog, Field } from '@/components/ui'
import { useSaving } from '@/lib/useSaving'
import { notice } from '@/lib/queue'
import { useServers, useSession } from '@/lib/session'
import { colors, px, space, type } from '@/theme'

const blankPin = { pin: '', password: '', open: false }

/** web pages/settings/index.tsx ("Your account"), of the server chosen in "Settings for". */
export default perServer(Screen)

function Screen() {
  const { api, key, user, setUser, server } = useSession()
  const { inUse, signOutOf } = useServers()
  const isLocal = user?.kind !== 'remote'
  const [profile, setProfile] = useState({ display_name: '', email: '' })
  const [passwords, setPasswords] = useState({ current_password: '', new_password: '' })
  // `?pin` (from Profiles' "Add a PIN"): the PIN form opens, ready to type.
  const askPin = useLocalSearchParams<{ pin?: string }>().pin !== undefined
  const [pin, setPin] = useState(askPin ? { ...blankPin, open: true } : blankPin)
  const [errors, setErrors] = useState({ profile: '', password: '', pin: '' })
  const profileSaving = useSaving()
  const passwordSaving = useSaving()
  const pinSaving = useSaving()

  useEffect(() => {
    if (user) setProfile({ display_name: user.display_name, email: user.email ?? '' })
  }, [user])

  const reload = async () => setUser(await unwrap(api.GET('/api/v1/me')))

  async function saveProfile() {
    setErrors((e) => ({ ...e, profile: '' }))
    try {
      setUser(await profileSaving.track(unwrap(api.PATCH('/api/v1/me', { body: { display_name: profile.display_name, email: isLocal ? profile.email : undefined } }))))
    } catch (e) {
      setErrors((x) => ({ ...x, profile: (e as Error).message }))
    }
  }

  async function changePassword() {
    setErrors((e) => ({ ...e, password: '' }))
    if (passwords.new_password.length < 8) return setErrors((x) => ({ ...x, password: 'Use at least 8 characters.' }))
    try {
      await passwordSaving.track(unwrap(api.PUT('/api/v1/me/password', { body: passwords })))
      setPasswords({ current_password: '', new_password: '' })
    } catch (e) {
      setErrors((x) => ({ ...x, password: (e as ApiError).status === 403 ? 'Your current password isn’t right.' : (e as Error).message }))
    }
  }

  async function savePin(remove = false) {
    setErrors((e) => ({ ...e, pin: '' }))
    if (!remove && !/^\d{4,8}$/.test(pin.pin)) return setErrors((x) => ({ ...x, pin: '4 to 8 digits.' }))
    try {
      if (remove) await unwrap(api.DELETE('/api/v1/me/pin', { body: { password: pin.password } }))
      else await pinSaving.track(unwrap(api.PUT('/api/v1/me/pin', { body: { pin: pin.pin, password: pin.password } })))
      setPin(blankPin)
      await reload()
    } catch (e) {
      setErrors((x) => ({ ...x, pin: (e as ApiError).status === 403 ? 'Your password isn’t right.' : (e as Error).message }))
    }
  }

  const [deletion, setDeletion] = useState({ open: false, password: '', error: '', busy: false })
  async function deleteAccount() {
    setDeletion((d) => ({ ...d, busy: true, error: '' }))
    try {
      await unwrap(api.DELETE('/api/v1/me', { body: { password: deletion.password } }))
      setDeletion({ open: false, password: '', error: '', busy: false })
      await signOutOf(key)
      notice.set({ text: 'Your account is deleted.', tone: 'success' })
      router.replace(inUse.some((s) => s.key !== key && s.user) ? '/' : '/sign-in')
    } catch (e) {
      setDeletion((d) => ({ ...d, busy: false, error: (e as ApiError).status === 403 ? 'Your password isn’t right.' : (e as Error).message }))
    }
  }

  // Without an upload the server falls back to the email's Gravatar: nothing to remove (web AvatarPicker).
  const uploaded = !!user?.avatar_url && !user.avatar_url.endsWith('v=gravatar')
  const [busy, setBusy] = useState(false)
  async function removePhoto() {
    setBusy(true)
    try {
      await unwrap(api.DELETE('/api/v1/me/avatar'))
      await reload()
    } catch (e) {
      notice.set((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const share = user?.share_activity ?? true
  const patch = (body: { share_activity?: boolean; keep_finished_in_later?: boolean }) => void unwrap(api.PATCH('/api/v1/me', { body })).then(setUser, (e: Error) => notice.set(e.message))

  return (
    <SettingsLayout title="Your account" description="How you appear to others, what they see of you, and how you sign in." cards>
      <CardGrid>
        <SettingsCard icon={UserRound} title="Profile" status={[user?.display_name, isLocal ? user?.email : null].filter(Boolean).join(' · ') || 'Your name and photo'} autoFocus={!askPin}>
          <View style={{ gap: space[4] }}>
            <Text accessibilityRole="header" style={[type.body, { fontWeight: '600', color: colors.foreground }]}>
              Photo
            </Text>
            {/* tvOS has no photo library to choose from: the photo is added or changed on a phone, from this QR code. */}
            {user && (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[5] }}>
                <Avatar name={user.display_name} seed={user.uid} url={user.avatar_url} size={px(80)} />
                {uploaded && <Button ghost label="Remove" icon={<Trash2 size={px(16)} color={colors.foreground} />} disabled={busy} onPress={() => void removePhoto()} />}
                {server && <QrLink url={`${server}/settings`} label={uploaded ? 'Change photo on your phone' : 'Add a photo on your phone'} size={px(128)} />}
              </View>
            )}
          </View>
          <View style={{ gap: space[5], borderTopWidth: 1, borderTopColor: colors.border, paddingTop: space[5] }}>
            <Field label="Name" value={profile.display_name} onChangeText={(display_name) => setProfile({ ...profile, display_name })} maxLength={100} autoCapitalize="words" />
            {isLocal && (
              <View style={{ gap: space[2] }}>
                <Field label="Email (optional)" value={profile.email} onChangeText={(email) => setProfile({ ...profile, email })} maxLength={254} keyboardType="email-address" textContentType="emailAddress" />
                <Muted>Only you and the people who manage this server can see it.</Muted>
              </View>
            )}
            <Alert>{errors.profile}</Alert>
            <SaveButton state={profileSaving.state} disabled={!profile.display_name.trim()} onPress={() => void saveProfile()} />
          </View>
        </SettingsCard>

        <SettingsCard icon={Eye} title="Privacy" status={share ? 'Others see what you watch on Home' : 'What you watch stays unnamed'}>
          <SwitchRow title="Show what I watch to others" hint="Your photo appears on titles in Top watched on Home. When off, what you watch still counts, without your name." on={share} onChange={(share_activity) => patch({ share_activity })} />
          <View style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: space[5] }}>
            <SwitchRow title="Keep finished titles in Later" hint="When off, what you watch or listen to the end leaves your Later playlist." on={user?.keep_finished_in_later ?? false} onChange={(keep_finished_in_later) => patch({ keep_finished_in_later })} />
          </View>
        </SettingsCard>

        {/* A profile signs in through its account holder: no password or PIN of its own. */}
        {isLocal && user?.profile_of == null && (
          <SettingsCard icon={KeyRound} title="Sign-in" defaultOpen={askPin} status={user?.has_pin ? 'Password · PIN on' : 'Password · No PIN'}>
            <View style={{ gap: space[4] }}>
              <Text accessibilityRole="header" style={[type.body, { fontWeight: '600', color: colors.foreground }]}>
                Your PIN
              </Text>
              <Text style={[type.body, { color: colors.muted }]}>
                {user?.has_pin
                  ? 'Your PIN is on: Who’s watching? asks for it before opening your account from one of your profiles, on every server.'
                  : 'Set a PIN so your family’s profiles can’t open your account on Who’s watching? without it.'}
              </Text>
              {pin.open ? (
                <View style={{ gap: space[5] }}>
                  <View style={{ gap: space[2] }}>
                    <Field label={user?.has_pin ? 'New PIN' : 'PIN'} hasTVPreferredFocus={askPin} value={pin.pin} onChangeText={(text) => setPin({ ...pin, pin: text.replace(/\D/g, '').slice(0, 8) })} secureTextEntry keyboardType="number-pad" />
                    <Muted>4 to 8 digits.</Muted>
                  </View>
                  <Field label="Your password" value={pin.password} onChangeText={(password) => setPin({ ...pin, password })} secureTextEntry textContentType="password" />
                  <Alert>{errors.pin}</Alert>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
                    <SaveButton state={pinSaving.state} primary label="Save PIN" disabled={!pin.password} onPress={() => void savePin()} />
                    {user?.has_pin && <ToneButton tone="danger" label="Remove PIN" disabled={!pin.password} onPress={() => void savePin(true)} />}
                    <Button ghost label="Cancel" onPress={() => setPin(blankPin)} />
                  </View>
                </View>
              ) : (
                <Button label={user?.has_pin ? 'Change or remove PIN' : 'Set a PIN'} onPress={() => setPin({ ...pin, open: true })} />
              )}
            </View>
            <View style={{ gap: space[5], borderTopWidth: 1, borderTopColor: colors.border, paddingTop: space[5] }}>
              <Text accessibilityRole="header" style={[type.body, { fontWeight: '600', color: colors.foreground }]}>
                Password
              </Text>
              <Field label="Current password" value={passwords.current_password} onChangeText={(current_password) => setPasswords({ ...passwords, current_password })} secureTextEntry textContentType="password" />
              <Field label="New password" value={passwords.new_password} onChangeText={(new_password) => setPasswords({ ...passwords, new_password })} secureTextEntry textContentType="newPassword" />
              <Alert>{errors.password}</Alert>
              <SaveButton state={passwordSaving.state} primary label="Change password" disabled={!passwords.current_password || !passwords.new_password} onPress={() => void changePassword()} />
            </View>
          </SettingsCard>
        )}

        <SettingsCard icon={LogOut} title="Sign out" status="Signs this device out of all your servers">
          <View style={{ gap: space[4] }}>
            <Text accessibilityRole="header" style={[type.body, { fontWeight: '600', color: colors.foreground }]}>
              Sign out
            </Text>
            <Muted>Signs this device out of all your servers. They stay listed, so you can sign in again.</Muted>
            <ToneButton
              tone="outline"
              label="Sign out"
              icon={LogOut}
              onPress={async () => {
                await Promise.all(inUse.map((s) => signOutOf(s.key)))
                router.replace('/sign-in')
              }}
            />
          </View>
        </SettingsCard>

        {/* A profile is deleted by its account holder, in Profiles; a friend's account on their own server. */}
        {user && isLocal && user.profile_of == null && (
          <SettingsCard icon={Trash2} title="Delete account" status="Your account and everything in it">
            {user.role === 'owner' ? (
              <Muted>You own this server: your account is part of it. To delete both, uninstall Lithium Server on the computer it runs on and delete its data folder. Nothing about you is kept anywhere else.</Muted>
            ) : (
              <View style={{ gap: space[4] }}>
                <Muted>Deletes your account on this server, with your profiles, history, playlists and requests. Your other servers and the media itself aren’t touched.</Muted>
                <ToneButton tone="danger" label="Delete my account" icon={Trash2} onPress={() => setDeletion({ open: true, password: '', error: '', busy: false })} />
              </View>
            )}
          </SettingsCard>
        )}
      </CardGrid>
      <Dialog open={deletion.open} onClose={() => setDeletion((d) => ({ ...d, open: false }))} title="Delete your account?" description="It’s deleted now, on every device, and can’t be brought back.">
        <Field label="Your password" hasTVPreferredFocus value={deletion.password} onChangeText={(password) => setDeletion((d) => ({ ...d, password }))} secureTextEntry textContentType="password" />
        <Alert>{deletion.error}</Alert>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
          <Button label="Keep my account" onPress={() => setDeletion((d) => ({ ...d, open: false }))} />
          <ToneButton tone="danger" label="Delete my account" disabled={deletion.busy || !deletion.password} onPress={() => void deleteAccount()} />
        </View>
      </Dialog>
    </SettingsLayout>
  )
}
