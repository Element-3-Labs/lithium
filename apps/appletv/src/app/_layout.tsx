import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { SessionProvider } from '@/lib/session'
import { colors } from '@/theme'

export default function Layout() {
  return (
    <SessionProvider>
      <StatusBar hidden />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background }, animation: 'fade' }} />
    </SessionProvider>
  )
}
