import { router } from 'expo-router'
import { useState } from 'react'
import { View } from 'react-native'
import { Body, Button, ErrorText, Field, Screen, Title } from '@/components/ui'
import { normalizeAddress } from '@/lib/address'
import { client, unwrap } from '@/lib/api'
import { useSession } from '@/lib/session'
import { space } from '@/theme'

export default function Connect() {
  const { connect, server } = useSession()
  const [address, setAddress] = useState(server ?? '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit() {
    const url = normalizeAddress(address)
    if (!url) return setError('Type the server’s address, like 192.168.1.20 or den.local.')
    setBusy(true)
    setError('')
    try {
      const health = await unwrap(client(url).GET('/api/v1/health'))
      await connect(url, health.server_name)
      router.replace('/sign-in')
    } catch {
      setError(`No Lithium server answers at ${url}. Check the address, and that this device is on the same network.`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Screen style={{ justifyContent: 'center', maxWidth: 720 }}>
      <Title>Where is your Lithium server?</Title>
      <Body muted>Its address is shown in the server’s web page, under Settings → Server.</Body>
      <View style={{ gap: space.md }}>
        <Field label="Server address" value={address} onChangeText={setAddress} placeholder="192.168.1.20" keyboardType="url" autoFocus onSubmitEditing={submit} />
        <ErrorText>{error}</ErrorText>
        <Button label={busy ? 'Connecting…' : 'Connect'} primary onPress={submit} disabled={busy} />
      </View>
    </Screen>
  )
}
