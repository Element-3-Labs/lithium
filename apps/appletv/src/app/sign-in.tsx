import { Redirect, router } from 'expo-router'
import { useRef, useState } from 'react'
import { View } from 'react-native'
import { Body, Button, ErrorText, Field, Screen, Title, Wordmark } from '@/components/ui'
import { useServers } from '@/lib/session'
import { space } from '@/theme'

/** Signing in to the server just added (or signed out of); with others in use, it can be left for later. */
export default function SignIn() {
  const { signingIn, signIn, stopSigningIn, remove, inUse } = useServers()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  /** Signed in: this page is leaving (its server is no longer the one to sign in to). */
  const done = useRef(false)
  if (done.current) return null
  if (!signingIn) return <Redirect href={inUse.length ? '/' : '/connect'} />
  const others = inUse.some((s) => s.key !== signingIn.key)

  async function submit() {
    setBusy(true)
    setError('')
    try {
      await signIn(username.trim(), password)
      done.current = true
      // Added from Settings → Servers: back there; the first server: Home.
      if (others) router.back()
      else router.replace('/')
    } catch (e) {
      setError((e as { status?: number }).status === 401 ? 'That username and password don’t match.' : (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Screen style={{ justifyContent: 'center', maxWidth: 720 }}>
      <Wordmark style={{ marginBottom: space[8] }} />
      <Title>{others ? `Sign in to ${signingIn.name || 'this server'}` : 'Sign in to Lithium'}</Title>
      <Body muted>Use the account the owner made for you.</Body>
      <View style={{ gap: space[4] }}>
        <Field label="Username" value={username} onChangeText={setUsername} textContentType="username" />
        <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry textContentType="password" onSubmitEditing={submit} />
        <ErrorText>{error}</ErrorText>
        <View style={{ flexDirection: 'row', gap: space[4] }}>
          <Button label={busy ? 'Signing in…' : 'Sign in'} primary onPress={submit} disabled={busy || !username.trim() || !password} />
          {others ? (
            <Button
              label="Not now"
              onPress={() => {
                stopSigningIn()
                router.back()
              }}
            />
          ) : (
            <Button
              label="Another server"
              onPress={async () => {
                await remove(signingIn.key)
                router.replace('/connect')
              }}
            />
          )}
        </View>
        <Body muted>Don’t have an account? Ask the person who runs this server for an invite.</Body>
      </View>
    </Screen>
  )
}
