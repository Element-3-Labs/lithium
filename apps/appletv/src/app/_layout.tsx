import { router, Stack, usePathname } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { useEffect } from 'react'
import { BackHandler, TVEventControl, useTVEventHandler } from 'react-native'
import { ArtworkProvider } from '@/lib/artwork'
import { loadReceiverSettings, useCastReceiver } from '@/lib/cast'
import { listensOnHold } from '@/lib/control'
import { listen } from '@/lib/voice'
import { useEventConnections } from '@/lib/events'
import { loadHomeSections } from '@/lib/homeSections'
import { menuTaken } from '@/lib/menuKey'
import { nowPlaying, queuePanel } from '@/lib/queue'
import { loadFloatingUi } from '@/lib/floatingUi'
import { loadNavSound } from '@/lib/navSound'
import { loadRatings } from '@/lib/ratings'
import { useAppControl } from '@/lib/remote'
import { SessionProvider, useServers, useSession } from '@/lib/session'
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
    void loadFloatingUi()
    void loadHomeSections()
    void loadRatings()
    void loadReceiverSettings()
  }, [])
  const still = useReducedMotion()
  return (
    <SessionProvider>
      <ArtworkProvider>
        <StatusBar hidden />
        <Connection />
        <SearchKey />
        <MenuKey />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background }, animation: still ? 'none' : 'fade', animationDuration: motion.page }} />
      </ArtworkProvider>
    </SessionProvider>
  )
}

/**
 * Signed in, this TV holds an event connection to each server in use: it accepts casting from the
 * person's other devices (Settings → Devices), and reports to and obeys their other apps and agents.
 */
function Connection() {
  const { inUse, apiFor } = useServers()
  useEventConnections(inUse)
  useCastReceiver(inUse.length > 0)
  useAppControl(
    inUse.map((s) => s.key),
    apiFor,
  )
  return null
}

/** Holding Play/Pause speaks a command (the web's hold-to-talk key): signed in, not in the video player nor on Search. */
function SearchKey() {
  const { token } = useSession()
  const pathname = usePathname()
  useTVEventHandler((event) => {
    if (event.eventType === 'longPlayPause' && event.eventKeyAction !== 1 && listensOnHold(!!token, pathname)) listen.current?.()
  })
  return null
}

/**
 * Menu goes back wherever the focus is (the sidebar too, outside the page), and leaves the app only
 * when there's nothing to go back to (Home), as on tvOS and the web's TV mode (Escape).
 */
function MenuKey() {
  const pathname = usePathname()
  // The full-screen player and the queue sheet close with Menu, even over Home.
  const full = nowPlaying.use()
  const sheet = queuePanel.use()
  const over = full || sheet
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
