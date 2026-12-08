import type { Schemas } from '@lithium/api-client'
import { router } from 'expo-router'
import { useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { Focusable } from '@/components/Focusable'
import { PinPad } from '@/components/PinPad'
import { Body, Button, ErrorText, Loading, Screen, Title } from '@/components/ui'
import { unwrap } from '@lithium/core'
import { useSession } from '@/lib/session'
import { colors, space, type } from '@/theme'

export default function Profiles() {
  const { api, adopt, user } = useSession()
  const [profiles, setProfiles] = useState<Schemas['Profile'][] | null>(null)
  const [chosen, setChosen] = useState<Schemas['Profile'] | null>(null)
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    unwrap(api.GET('/api/v1/me/profiles')).then((family) => setProfiles(family.filter((p) => p.id !== user?.id)), (e) => setError((e as Error).message))
  }, [api, user?.id])

  async function switchTo(profile: Schemas['Profile'], code?: string) {
    setBusy(true)
    setError('')
    try {
      await adopt(await unwrap(api.POST('/api/v1/me/profiles/{uid}/session', { params: { path: { uid: profile.uid } }, body: { pin: code } })))
      router.replace('/')
    } catch (e) {
      setPin('')
      const status = (e as { status?: number }).status
      setError(status === 401 ? 'That PIN isn’t right.' : status === 429 ? 'Too many wrong tries. Wait a few minutes and try again.' : (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (!profiles && !error) return <Loading />
  if (chosen) {
    return (
      <Screen style={{ alignItems: 'center', justifyContent: 'center' }}>
        <Title>Enter {chosen.display_name}’s PIN</Title>
        <ErrorText>{error}</ErrorText>
        <PinPad pin={pin} onChange={setPin} onSubmit={() => switchTo(chosen, pin)} busy={busy} />
        <Button label="Choose someone else" onPress={() => { setChosen(null); setPin(''); setError('') }} />
      </Screen>
    )
  }
  return (
    <Screen style={{ alignItems: 'center', justifyContent: 'center' }}>
      <Title>Who’s watching?</Title>
      <ErrorText>{error}</ErrorText>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[6], justifyContent: 'center' }}>
        {(profiles ?? []).map((p, n) => (
          <Focusable key={p.id} hasTVPreferredFocus={n === 0} accessibilityRole="button" accessibilityLabel={p.display_name} onPress={() => (p.has_pin ? setChosen(p) : switchTo(p))} style={{ alignItems: 'center', gap: space[2], padding: space[4] }}>
            <View style={{ width: 120, height: 120, borderRadius: 60, backgroundColor: colors.surfaceRaisedFlat, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: colors.foreground, fontSize: type.display.fontSize, fontWeight: '700' }}>{p.display_name.slice(0, 1).toUpperCase()}</Text>
            </View>
            <Text style={{ color: colors.foreground, fontSize: type.titleSm.fontSize }}>{p.display_name}</Text>
          </Focusable>
        ))}
      </View>
      {profiles && !profiles.length && <Body muted>No profiles yet. Add your family’s profiles in Settings → Profiles in the Lithium app.</Body>}
      <Button label={`Back to ${user?.display_name ?? 'Lithium'}`} onPress={() => router.replace('/')} />
    </Screen>
  )
}
