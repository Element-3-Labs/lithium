import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { useCastReceiver } from '@/lib/cast'
import { SessionProvider, useSession } from '@/lib/session'
import { colors } from '@/theme'

export default function Layout() {
  return (
    <SessionProvider>
      <StatusBar hidden />
      <CastReceiver />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background }, animation: 'fade' }} />
    </SessionProvider>
  )
}

/** Signed in, this TV accepts casting from the household. */
function CastReceiver() {
  const { server, token } = useSession()
  useCastReceiver(server, token)
  return null
}
