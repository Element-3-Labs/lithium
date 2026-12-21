import { motion } from '@lithium/tokens'
import { useAllLibraries } from '@/lib/libraries'
import { DarkTheme, Redirect, Stack, ThemeProvider } from 'expo-router'
import { useEffect, useMemo } from 'react'
import { CopyToServer } from '@/components/CopyToServer'
import { AddToPlaylist } from '@/components/AddToPlaylist'
import { FeedbackDialog } from '@/components/FeedbackDialog'
import { ItemMenuHost } from '@/components/ItemMenu'
import { MediaInfo } from '@/components/MediaInfo'
import { ShareLink } from '@/components/ShareLink'
import { MusicPlayer } from '@/components/music/MusicPlayer'
import { NoticeHost } from '@/components/Notice'
import { VoiceHost } from '@/components/VoiceHost'
import { AiConsentDialog } from '@/components/assistant/AiConsentDialog'
import { AssistantButton, AssistantPanel } from '@/components/assistant/Assistant'
import { RemoteButtonsDialog } from '@/components/RemoteButtonsDialog'
import { ShareDialog } from '@/components/ShareDialog'
import { loadBuiltins } from '@/lib/builtins'
import { StyleSheet, View } from 'react-native'
import Animated, { useAnimatedReaction, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated'
import { FocusBackdrop } from '@/components/FocusBackdrop'
import { SidebarDialog } from '@/components/settings/SidebarSettings'
import { Sidebar } from '@/components/Sidebar'
import { Loading } from '@/components/ui'
import { useLiveTheme } from '@/lib/artwork'
import { Scene } from '@/lib/scene'
import { useServers, useSession } from '@/lib/session'
import { useTopShelf } from '@/lib/useTopShelf'

const layoutScene = ({ navigation, route, children }: { navigation: Parameters<typeof Scene>[0]['navigation']; route: { key: string }; children: React.ReactElement }) => (
  <Scene navigation={navigation} routeKey={route.key}>
    {children}
  </Scene>
)

/** The navigation theme's ground is see-through: the shell's ground and backdrop show behind pages. */
const see = { ...DarkTheme, colors: { ...DarkTheme.colors, background: 'transparent', card: 'transparent' } }

/**
 * The web's Default layout in TV mode: the backdrop behind everything, the sidebar (which stays put),
 * and the pages beside it, cross-fading (220 ms: the native fade of the page on top, `Scene` the one under
 * it). The ground eases to an artwork's colour over 200 ms.
 */
export default function Shell() {
  const { ready, server, token } = useSession()
  const { inUse, apiFor } = useServers()
  // Read once here so menus can name a title's library ("Go to Movies").
  useAllLibraries()
  // The newest movies and shows above Lithium's icon on the Home Screen.
  useTopShelf()
  const signedIn = inUse.map((s) => s.key).join(' ')
  // Reduced motion: no fades or easing, as the web's `prefers-reduced-motion` rule (reanimated's timings follow it already).
  const still = useReducedMotion()
  // The ground eases to the artwork's on the UI thread: new colours never render the shell (and the
  // pages in its stack).
  const live = useLiveTheme()
  const ground = useSharedValue(live.value.background)
  useAnimatedReaction(
    () => live.value.background,
    (now, was) => {
      if (now !== was) ground.value = withTiming(now, { duration: motion.base })
    },
  )
  const eased = useAnimatedStyle(() => ({ backgroundColor: ground.value }))
  const screens = useMemo(() => ({ headerShown: false, contentStyle: { backgroundColor: 'transparent' }, animation: still ? 'none' : 'fade', animationDuration: motion.page }) as const, [still])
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
            <Stack screenOptions={screens} screenLayout={layoutScene} />
          </ThemeProvider>
        </View>
      </View>
      <MusicPlayer />
      <NoticeHost />
      <AssistantButton />
      <AssistantPanel />
      <AiConsentDialog />
      <VoiceHost />
      <ItemMenuHost />
      <AddToPlaylist />
      <CopyToServer />
      <MediaInfo />
      <ShareLink />
      <FeedbackDialog />
      <RemoteButtonsDialog />
      <ShareDialog />
    </Animated.View>
  )
}
