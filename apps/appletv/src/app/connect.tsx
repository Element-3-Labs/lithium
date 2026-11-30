import { router } from 'expo-router'
import { useState } from 'react'
import { View } from 'react-native'
import { Body, Button, ErrorText, Field, Screen, Title } from '@/components/ui'
import { normalizeAddress } from '@/lib/address'
import { client, unwrap } from '@/lib/api'
import { isDesktop, openServerUi, startServer } from '@/lib/desktop'
import { useSession } from '@/lib/session'
import { space } from '@/theme'

export default function Connect() {
  const { connect, server } = useSession()
  const [address, setAddress] = useState(server ?? '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  /** The local server waits for its owner account, made in the setup window. */
  const [settingUp, setSettingUp] = useState<string | null>(null)

  async function local() {
    setBusy(true)
    setError('')
    try {
      const url = await startServer()
      const [health, setup] = await Promise.all([unwrap(client(url).GET('/api/v1/health')), unwrap(client(url).GET('/api/v1/setup'))])
      await connect(url, health.server_name)
      if (setup.needs_setup) {
        setSettingUp(url)
        await openServerUi(url)
      } else router.replace('/sign-in')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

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
      {isDesktop && (
        <View style={{ gap: space.md, marginTop: space.lg }}>
          {settingUp ? (
            <>
              <Body>Finish setting up in the window that opened: create your account and add your libraries. Then sign in here.</Body>
              <View style={{ flexDirection: 'row', gap: space.md }}>
                <Button label="I’m done, sign in" primary onPress={() => router.replace('/sign-in')} />
                <Button label="Open the setup again" onPress={() => openServerUi(settingUp)} />
              </View>
            </>
          ) : (
            <>
              <Body muted>No server yet? This computer can be it, for every screen at home.</Body>
              <Button label={busy ? 'Starting…' : 'On this computer'} onPress={local} disabled={busy} />
            </>
          )}
        </View>
      )}
    </Screen>
  )
}
