import { router } from 'expo-router'
import { useState } from 'react'
import { View } from 'react-native'
import { Body, Button, ErrorText, Field, Screen, Title, Wordmark } from '@/components/ui'
import { createClient as client, normalizeAddress, unwrap } from '@lithium/core'
import { useServers } from '@/lib/session'
import { space } from '@/theme'

/** The first server's address, or another one's (Settings → Servers → Add a server), then its sign-in. */
export default function Connect() {
  const { add, inUse } = useServers()
  const adding = inUse.length > 0
  const [address, setAddress] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit() {
    const url = normalizeAddress(address)
    if (!url) return setError('Type the server’s address, like 192.168.1.20 or den.local.')
    setBusy(true)
    setError('')
    try {
      const health = await unwrap(client(url).GET('/api/v1/health'))
      add({ url, name: health.server_name, key: health.public_key })
      router.replace('/sign-in')
    } catch {
      setError(`No Lithium server answers at ${url}. Check the address, and that this device is on the same network.`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Screen style={{ justifyContent: 'center', maxWidth: 720 }}>
      <Wordmark style={{ marginBottom: space[8] }} />
      <Title>{adding ? 'Add a server' : 'Where is your Lithium server?'}</Title>
      <Body muted>{adding ? 'Yours or a friend’s: each server has its own sign-in, and its libraries join the others here.' : 'Its address is shown in the server’s web page, under Settings → Server.'}</Body>
      <View style={{ gap: space[4] }}>
        <Field label="Server address" value={address} onChangeText={setAddress} placeholder="192.168.1.20" keyboardType="url" onSubmitEditing={submit} />
        <ErrorText>{error}</ErrorText>
        <View style={{ flexDirection: 'row', gap: space[4] }}>
          <Button label={busy ? 'Connecting…' : 'Connect'} primary onPress={submit} disabled={busy} />
          {adding && <Button label="Cancel" onPress={() => router.back()} />}
        </View>
      </View>
    </Screen>
  )
}
