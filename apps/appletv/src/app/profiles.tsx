import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { router } from 'expo-router'
import { Delete } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { Focusable } from '@/components/Focusable'
import { Avatar } from '@/components/Sidebar'
import { Skeleton } from '@/components/Skeleton'
import { Button, Screen } from '@/components/ui'
import { useTheme } from '@/lib/artwork'
import { useMenuKey } from '@/lib/menuKey'
import { useSession } from '@/lib/session'
import { colors, px, radius, space, type } from '@/theme'

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9']
const heading = { fontSize: px(36), lineHeight: px(40), fontWeight: '600', letterSpacing: -0.025 * px(36), color: colors.foreground, textAlign: 'center' } as const

/** web pages/profiles.tsx, "Who's watching?": the account holder and their profiles; this TV opens the one chosen. */
export default function Profiles() {
  const { api, adopt, user } = useSession()
  const [profiles, setProfiles] = useState<Schemas['Profile'][] | null>(null)
  const [chosen, setChosen] = useState<Schemas['Profile'] | null>(null)
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    // Everyone but whoever is in now, the holder first.
    unwrap(api.GET('/api/v1/me/profiles')).then(
      (family) => setProfiles(family.filter((p) => p.id !== user?.id).sort((a, b) => Number(b.holder) - Number(a.holder))),
      (e) => (setProfiles([]), setError((e as Error).message)),
    )
  }, [api, user?.id])

  async function switchTo(profile: Schemas['Profile'], code: string) {
    setBusy(true)
    try {
      await adopt(await unwrap(api.POST('/api/v1/me/profiles/{uid}/session', { params: { path: { uid: profile.uid } }, body: { pin: code || null } })))
      // A fresh start as them, at Home.
      router.replace('/')
    } catch (e) {
      setBusy(false)
      setPin('')
      const status = (e as { status?: number }).status
      setError(status === 401 ? 'That PIN isn’t right.' : status === 429 ? 'Too many tries: wait a few minutes.' : (e as Error).message)
    }
  }

  function choose(profile: Schemas['Profile']) {
    setError('')
    setPin('')
    if (profile.has_pin) setChosen(profile)
    else void switchTo(profile, '')
  }

  // Menu on the keypad returns to the list, as Escape does on the web.
  useMenuKey(() => {
    if (!chosen) return false
    setChosen(null)
    return true
  })

  const press = (key: string) => {
    setError('')
    setPin((p) => (p.length < 8 ? p + key : p))
  }

  if (chosen)
    return (
      <Screen style={{ alignItems: 'center', justifyContent: 'center', gap: space[8] }}>
        <Avatar name={chosen.display_name} seed={chosen.uid} url={chosen.avatar_url} size={px(80)} />
        <View style={{ alignItems: 'center' }}>
          <Text accessibilityRole="header" style={[type.title, { color: colors.foreground }]}>
            Enter {chosen.display_name}’s PIN
          </Text>
          <Text accessibilityRole="alert" style={[type.body, { marginTop: space[2], height: px(24), color: colors.danger }]}>
            {error}
          </Text>
        </View>
        <View accessible accessibilityLabel={`${pin.length} digits entered`} style={{ flexDirection: 'row', gap: space[3], height: px(16) }}>
          {Array.from({ length: Math.max(4, pin.length) }, (_, i) => (
            <View key={i} style={{ width: px(16), height: px(16), borderRadius: 9999, borderWidth: 2, borderColor: i < pin.length ? colors.accent : colors.muted, backgroundColor: i < pin.length ? colors.accent : 'transparent' }} />
          ))}
        </View>
        <View style={{ width: 3 * px(64) + 2 * space[3], flexDirection: 'row', flexWrap: 'wrap', gap: space[3] }}>
          {KEYS.map((key) => (
            <Key key={key} label={key} disabled={busy} autoFocus={key === '1'} onPress={() => press(key)} />
          ))}
          <Key label="Delete last digit" icon ghost disabled={busy || !pin} onPress={() => setPin(pin.slice(0, -1))} />
          <Key label="0" disabled={busy} onPress={() => press('0')} />
          <Key label="OK" primary disabled={busy || pin.length < 4} onPress={() => void switchTo(chosen, pin)} />
        </View>
        <Button ghost label="Choose someone else" onPress={() => setChosen(null)} />
      </Screen>
    )

  return (
    <Screen style={{ alignItems: 'center', justifyContent: 'center', gap: space[12] }}>
      <Text accessibilityRole="header" style={heading}>
        Who’s watching?
      </Text>
      {!profiles ? (
        <View accessibilityState={{ busy: true }} style={{ flexDirection: 'row', gap: space[8] }}>
          {[1, 2, 3].map((n) => (
            <Skeleton key={n} style={{ width: px(128), height: px(128), borderRadius: 9999 }} />
          ))}
        </View>
      ) : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space[8] }}>
          {profiles.map((p, n) => (
            <Focusable key={p.uid} hasTVPreferredFocus={n === 0} disabled={busy} accessibilityRole="button" accessibilityLabel={p.display_name} radius={radius.xl} onPress={() => choose(p)} style={{ width: px(160), alignItems: 'center', gap: space[4], padding: space[3] }}>
              <Avatar name={p.display_name} seed={p.uid} url={p.avatar_url} size={px(128)} />
              <Text numberOfLines={1} style={[type.titleSm, { fontWeight: '500', color: colors.foreground }]}>
                {p.display_name}
              </Text>
            </Focusable>
          ))}
        </View>
      )}
      <Text accessibilityRole="alert" style={[type.body, { height: px(24), color: colors.danger }]}>
        {error}
      </Text>
      {profiles && !profiles.length && <Text style={[type.body, { maxWidth: px(448), textAlign: 'center', color: colors.muted }]}>No profiles yet. Add your family in Settings → Profiles: each one gets their own history, libraries and age limit.</Text>}
      <Button ghost large autoFocus={!!profiles && !profiles.length} label={`Back to ${user?.display_name ?? 'Lithium'}`} onPress={() => router.replace('/')} />
    </Screen>
  )
}

/** A keypad key (web: a size-16 Button, secondary with text-2xl; Delete ghost with its icon; OK primary, text-lg). */
function Key({ label, onPress, disabled, autoFocus, primary, ghost, icon }: { label: string; onPress: () => void; disabled?: boolean; autoFocus?: boolean; primary?: boolean; ghost?: boolean; icon?: boolean }) {
  const theme = useTheme()
  return (
    <Focusable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      hasTVPreferredFocus={autoFocus}
      radius={radius.md}
      onPress={onPress}
      style={{ width: px(64), height: px(64), alignItems: 'center', justifyContent: 'center', borderRadius: radius.md, backgroundColor: primary ? theme.accent : ghost ? undefined : theme.surfaceRaised, opacity: disabled ? 0.5 : 1 }}
    >
      {icon ? <Delete size={px(24)} color={colors.foreground} /> : <Text style={{ fontSize: primary ? px(18) : px(24), fontWeight: '500', color: primary ? theme.accentForeground : colors.foreground }}>{label}</Text>}
    </Focusable>
  )
}
