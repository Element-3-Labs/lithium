import { Stack, router } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { useEffect } from 'react'
import { installKeys } from '@/lib/keys'
import { SessionProvider } from '@/lib/session'
import { colors } from '@/theme'

export default function Layout() {
  useEffect(() => installKeys(() => router.canGoBack() && router.back()), [])
  return (
    <SessionProvider>
      <StatusBar hidden />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background }, animation: 'fade' }} />
    </SessionProvider>
  )
}
