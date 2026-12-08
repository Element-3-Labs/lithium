import { router, Stack, usePathname } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { useEffect } from 'react'
import { BackHandler, TVEventControl } from 'react-native'
import { ArtworkProvider } from '@/lib/artwork'
import { loadReceiverSettings, useCastReceiver } from '@/lib/cast'
import { loadHomeSections } from '@/lib/homeSections'
import { menuTaken } from '@/lib/menuKey'
import { nowPlaying, queuePanel } from '@/lib/queue'
import { loadNavSound } from '@/lib/navSound'
import { loadRatings } from '@/lib/ratings'
import { SessionProvider, useSession } from '@/lib/session'
import { motion } from '@lithium/tokens'
import { useReducedMotion } from 'react-native-reanimated'
import { colors } from '@/theme'

/**
 * Bare pages (connect, sign-in, profiles) and the player stand alone, as on the web (layout 'bare');
 * the signed-in pages are in (app), with the sidebar.
 */
export default function Layout() {
  useEffect(() => {
    void loadNavSound()
    void loadHomeSections()
    void loadRatings()
    void loadReceiverSettings()
  }, [])
  const still = useReducedMotion()
  return (
    <SessionProvider>
      <ArtworkProvider>
        <StatusBar hidden />
        <CastReceiver />
        <MenuKey />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background }, animation: still ? 'none' : 'fade', animationDuration: motion.page }} />
      </ArtworkProvider>
    </SessionProvider>
  )
}

/** Signed in, this TV accepts casting from the person's other devices (Settings → Devices). */
function CastReceiver() {
  const { server, token } = useSession()
  useCastReceiver(server, token)
  return null
}

/**
 * Menu goes back wherever the focus is (the sidebar too, outside the page), and leaves the app only
 * when there's nothing to go back to (Home), as on tvOS and the web's TV mode (Escape).
 */
function MenuKey() {
  const pathname = usePathname()
  // The full-screen player and the queue sheet close with Menu, even over Home.
  const over = nowPlaying.use() || queuePanel.use()
  useEffect(() => {
    if (!router.canGoBack() && !over) return TVEventControl.disableTVMenuKey()
    TVEventControl.enableTVMenuKey()
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!menuTaken()) router.back()
      return true
    })
    return () => listener.remove()
  }, [pathname, over])
  return null
}
