import { motion } from '@lithium/tokens'
import { DarkTheme, Redirect, Stack, ThemeProvider } from 'expo-router'
import { useEffect } from 'react'
import { AddToPlaylist } from '@/components/AddToPlaylist'
import { FeedbackDialog } from '@/components/FeedbackDialog'
import { ItemMenuHost } from '@/components/ItemMenu'
import { MusicPlayer } from '@/components/music/MusicPlayer'
import { NoticeHost } from '@/components/Notice'
import { VoiceHost } from '@/components/VoiceHost'
import { ShareDialog, SponsorDialog } from '@/components/SponsorDialog'
import { loadBuiltins } from '@/lib/builtins'
import { StyleSheet, View } from 'react-native'
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated'
import { FocusBackdrop } from '@/components/FocusBackdrop'
import { SidebarDialog } from '@/components/settings/SidebarSettings'
import { Sidebar } from '@/components/Sidebar'
import { Loading } from '@/components/ui'
import { useTheme } from '@/lib/artwork'
import { useServers, useSession } from '@/lib/session'

/** The navigation theme's ground is see-through: the shell's ground and backdrop show behind pages. */
const see = { ...DarkTheme, colors: { ...DarkTheme.colors, background: 'transparent', card: 'transparent' } }

/**
 * The web's Default layout in TV mode: the backdrop behind everything, the sidebar (which stays put),
 * and the pages beside it, cross-fading (220 ms). The ground eases to an artwork's colour over 200 ms.
 */
export default function Shell() {
  const { ready, server, token } = useSession()
  const { inUse, apiFor } = useServers()
  const signedIn = inUse.map((s) => s.key).join(' ')
  const { background } = useTheme()
  // Reduced motion: no fades or easing, as the web's `prefers-reduced-motion` rule (reanimated's timings follow it already).
  const still = useReducedMotion()
  const ground = useSharedValue(background)
  useEffect(() => {
    ground.value = withTiming(background, { duration: motion.base })
  }, [background, ground])
  const eased = useAnimatedStyle(() => ({ backgroundColor: ground.value }))
  // Favorites and Later on each server: the title pages' toggles and the menus' labels follow them.
  useEffect(() => {
    for (const s of inUse) loadBuiltins(apiFor(s.key), s.key)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `signedIn` stands for the servers in use
  }, [signedIn])

  if (!ready) return <Loading />
  if (!server) return <Redirect href="/connect" />
  if (!token) return <Redirect href="/sign-in" />
  return (
    <Animated.View style={[StyleSheet.absoluteFill, eased]}>
      <FocusBackdrop />
      <SidebarDialog />
      <View style={{ flex: 1, flexDirection: 'row' }}>
        <Sidebar />
        <View style={{ flex: 1 }}>
          <ThemeProvider value={see}>
            <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: 'transparent' }, animation: still ? 'none' : 'fade', animationDuration: motion.page }} />
          </ThemeProvider>
        </View>
      </View>
      <MusicPlayer />
      <NoticeHost />
      <VoiceHost />
      <ItemMenuHost />
      <AddToPlaylist />
      <FeedbackDialog />
      <SponsorDialog />
      <ShareDialog />
    </Animated.View>
  )
}
