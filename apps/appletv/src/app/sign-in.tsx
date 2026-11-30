import { Redirect, router } from 'expo-router'
import { useState } from 'react'
import { View } from 'react-native'
import { Body, Button, ErrorText, Field, Screen, Title } from '@/components/ui'
import { useSession } from '@/lib/session'
import { space } from '@/theme'

export default function SignIn() {
  const { server, signIn, forgetServer } = useSession()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  if (!server) return <Redirect href="/connect" />

  async function submit() {
    setBusy(true)
    setError('')
    try {
      await signIn(username.trim(), password)
      router.replace('/')
    } catch (e) {
      setError((e as { status?: number }).status === 401 ? 'That username and password don’t match.' : (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Screen style={{ justifyContent: 'center', maxWidth: 720 }}>
      <Title>Sign in to Lithium</Title>
      <Body muted>Use the account the owner made for you.</Body>
      <View style={{ gap: space.md }}>
        <Field label="Username" value={username} onChangeText={setUsername} autoFocus textContentType="username" />
        <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry textContentType="password" onSubmitEditing={submit} />
        <ErrorText>{error}</ErrorText>
        <View style={{ flexDirection: 'row', gap: space.md }}>
          <Button label={busy ? 'Signing in…' : 'Sign in'} primary onPress={submit} disabled={busy || !username.trim() || !password} />
          <Button label="Another server" onPress={async () => { await forgetServer(); router.replace('/connect') }} />
        </View>
        <Body muted>Don’t have an account? Ask the person who runs this server for an invite.</Body>
      </View>
    </Screen>
  )
}
