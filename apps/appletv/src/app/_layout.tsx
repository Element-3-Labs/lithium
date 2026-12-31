import { router, Stack, usePathname } from 'expo-router'
import { assistantOpen, loadAssistantButton } from '@/lib/assistant'
import { StatusBar } from 'expo-status-bar'
import { useEffect, useRef, useState } from 'react'
import { Animated, BackHandler, Image, StyleSheet, TVEventControl, useTVEventHandler } from 'react-native'
import Video from 'react-native-video'
import { ArtworkProvider } from '@/lib/artwork'
import { loadReceiverSettings, useCastReceiver } from '@/lib/cast'
import { listensOnHold } from '@/lib/control'
import { listen } from '@/lib/voice'
import { useEventConnections, useServerEvents } from '@/lib/events'
import { loadAgentControl } from '@/lib/agentControl'
import { menuTaken } from '@/lib/menuKey'
import { loadFloatingUi } from '@/lib/floatingUi'
import { loadCoverAnimation } from '@/lib/coverAnimation'
import { loadCoverGlow } from '@/lib/coverGlow'
import { loadTonearm } from '@/lib/tonearm'
import { loadMembrane } from '@/lib/membrane'
import { startReadAhead } from '@/lib/readAhead'
import { loadMinRating } from '@/lib/minRating'
import { loadGroupChoices } from '@/lib/settingsGroups'
import { loadFrameRates } from '@/lib/frameRates'
import { loadArtworkColors } from '@/lib/artworkColors'
import { FrameRates } from '@/components/FrameRates'
import { TogetherHost } from '@/components/Together'
import { toTop } from '@/components/Page'
import { loadNavSound } from '@/lib/navSound'
import { useAppControl } from '@/lib/remote'
import { SessionProvider, useServers, useSession } from '@/lib/session'
import { later, loadLocalSettings, setSyncAccounts } from '@/lib/settingSync'
import { goBack } from '@/lib/back'
import { motion } from '@lithium/tokens'
import { useReducedMotion } from 'react-native-reanimated'
import { colors } from '@/theme'
import { VideoFadeLayer } from '@/lib/videoFade'

/**
 * Bare pages (connect, sign-in, profiles) and the player stand alone, as on the web (layout 'bare');
 * the signed-in pages are in (app), with the sidebar.
 */
export default function Layout() {
  useEffect(() => {
    void loadNavSound()
    void loadFloatingUi()
    void loadMinRating()
    void loadMembrane()
    void loadCoverAnimation()
    void loadCoverGlow()
    void loadTonearm()
    void startReadAhead()
    void loadGroupChoices()
    void loadAssistantButton()
    void loadFrameRates()
    void loadArtworkColors()
    void loadLocalSettings()
    void loadAgentControl()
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
        <VideoFadeLayer />
        <FrameRates />
        <TogetherHost />
        <Splash />
      </ArtworkProvider>
    </SessionProvider>
  )
}

/**
 * The animated logo over the app at launch (web index.html's #splash), taking over from the native
 * splash's still of its first frame: after 1 s it plays, and goes at its end (or once the saved servers
 * are read, if later), 8 s at most. Under reduced motion it stays still and goes once they are read.
 */
function Splash() {
  const { ready } = useServers()
  const still = useReducedMotion()
  const [playing, setPlaying] = useState(false)
  const [played, setPlayed] = useState(false)
  const [timeUp, setTimeUp] = useState(false)
  const [shown, setShown] = useState(true)
  const opacity = useRef(new Animated.Value(1)).current
  useEffect(() => {
    const start = setTimeout(() => setPlaying(true), 1000)
    const cap = setTimeout(() => setTimeUp(true), 8000)
    return () => {
      clearTimeout(start)
      clearTimeout(cap)
    }
  }, [])
  const done = timeUp || (ready && (played || still))
  useEffect(() => {
    if (done) Animated.timing(opacity, { toValue: 0, duration: still ? 0 : 150, useNativeDriver: true }).start(() => setShown(false))
  }, [done, opacity, still])
  if (!shown) return null
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: '#000', alignItems: 'center', justifyContent: 'center', opacity }]}>
      {/* On black, as the video's own ground (web index.html's #splash). CSS px on the web: 250 points, not scaled for TV. */}
      {/* Its first frame, under the video: until the player has drawn one, it would show as a black flash. */}
      <Image source={require('../../assets/images/splash-logo.png')} style={{ position: 'absolute', width: 250, height: 250 }} />
      <Video source={require('../../assets/splash.mp4')} muted paused={still || !playing} onEnd={() => setPlayed(true)} onError={() => setPlayed(true)} resizeMode="contain" style={{ width: 250, height: 250 }} />
    </Animated.View>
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
  useSettingSync()
  return null
}

/** This TV's settings follow the person's on their servers: a round when who or which servers change, and on `me.synced`. */
function useSettingSync() {
  const { inUse, apiFor } = useServers()
  const { user } = useSession()
  const signedIn = inUse.filter((s) => s.user)
  const ids = signedIn.map((s) => `${s.key}#${s.user!.id}`).join(' ')
  const person = user?.profile_of != null ? user.uid : ''
  useEffect(() => {
    setSyncAccounts(
      signedIn.map((s) => ({ id: `${s.key}#${s.user!.id}`, api: apiFor(s.key) })),
      person,
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `ids` stands for the accounts in use
  }, [ids, person, apiFor])
  useServerEvents((event) => event.type === 'me.synced' && later(), null)
}

/** Holding Play/Pause speaks a command (the web's hold-to-talk key): signed in, not in the video player nor on Search. */
function SearchKey() {
  const { token } = useSession()
  const pathname = usePathname()
  useTVEventHandler((event) => {
    if (event.eventType === 'longPlayPause' && event.eventKeyAction !== 1 && listensOnHold(!!token, pathname)) listen.current?.(assistantOpen.get())
  })
  return null
}

/**
 * Menu goes back to the page visited before wherever the focus is (the sidebar too, outside the page).
 * It never leaves the app: on Home it goes back to its top. Only a held Menu leaves (tvOS's own).
 */
function MenuKey() {
  const { token } = useSession()
  const pathname = usePathname()
  // Signed out there's no Home: with nothing to go back to, Menu leaves the app (connect, sign in).
  const leaves = !token && !router.canGoBack()
  useEffect(() => {
    if (leaves) return TVEventControl.disableTVMenuKey()
    TVEventControl.enableTVMenuKey()
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (menuTaken()) return true
      if (!goBack(pathname)) toTop.set((n) => n + 1)
      return true
    })
    return () => listener.remove()
  }, [pathname, leaves])
  return null
}
