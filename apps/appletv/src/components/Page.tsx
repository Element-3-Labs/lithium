import { usePathname } from 'expo-router'
import { ArrowLeft } from 'lucide-react-native'
import { createContext, type ReactNode, useContext, useEffect, useRef } from 'react'
import { ScrollView, type ScrollViewInstance, Text, useWindowDimensions, View, type ViewStyle } from 'react-native'
import { casting } from '@/lib/cast'
import { floatingUi } from '@/lib/floatingUi'
import { queue } from '@/lib/queue'
import { createStore } from '@/lib/store'
import { colors, layout, px, space, type } from '@/theme'
import { Focusable } from './Focusable'
import { notesScroll } from '@/lib/scrolling'
import { goBack } from '@/lib/back'

/** Bumped when the sidebar's entry for the page in front is chosen again: the page goes back to its top (web AppNav). */
export const toTop = createStore(0)
/** Runs `scroll` each time `toTop` is bumped (not on mount). */
export function useToTop(scroll: () => void) {
  const bumps = toTop.use()
  const first = useRef(bumps)
  useEffect(() => {
    if (bumps !== first.current) scroll()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- follows the bumps only
  }, [bumps])
}

export const Main = createContext({ pad: layout.mainPadX, width: 0 })
/** The main column: its width and its side padding (a row bleeds by it, web `.bleed`'s --pad). */
export const useMain = () => useContext(Main)

/** The main column's width (beside the sidebar) and side padding (px-14, plus half of what exceeds 1600). */
export function useMainSize() {
  const width = useWindowDimensions().width - layout.sidebar
  return { width, pad: layout.mainPadX + Math.max(0, (width - layout.contentMax) / 2) }
}

/**
 * A page in the main column (web layouts/Default.tsx `<main>`): beside the sidebar, at most 1600 wide
 * and centred, padded px-14 py-12; "Back" on top unless it's Home.
 */
export function Page({ children, back = true, scroll = true, style }: { children: ReactNode; back?: boolean; scroll?: boolean; style?: ViewStyle }) {
  const { pad, width } = useMainSize()
  // With music playing here or on a speaker, the page ends clear of the bar (web `lg:pb-32`).
  const queued = queue.use()
  const cast = casting.use()
  const playing = !!queued || !!cast
  const floating = floatingUi.use()
  const scroller = useRef<ScrollViewInstance>(null)
  useToTop(() => scroller.current?.scrollTo({ y: 0, animated: true }))
  const content = (
    <View style={[{ flexGrow: 1, paddingHorizontal: pad, paddingVertical: layout.mainPadY, paddingBottom: playing ? px(floating ? 144 : 128) : layout.mainPadY }, style]}>
      {back && <BackButton />}
      {children}
    </View>
  )
  return <Main.Provider value={{ pad, width }}>{scroll ? (
        <ScrollView ref={scroller} {...notesScroll} contentContainerStyle={{ flexGrow: 1 }}>
          {content}
        </ScrollView>
      ) : (
        content
      )}</Main.Provider>
}

/** "← Back" to the page visited before (lib/back) (web components/BackButton.tsx: a ghost small button, muted). */
export function BackButton() {
  const pathname = usePathname()
  if (pathname === '/') return null
  return (
    <Focusable
      accessibilityRole="button"
      accessibilityLabel="Back"
      onPress={() => goBack(pathname)}
      style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: space[1.5], height: px(36), paddingHorizontal: space[3], marginLeft: -space[3], marginBottom: space[4] }}
    >
      <ArrowLeft size={px(16)} color={colors.muted} />
      <Text style={[type.bodySm, { color: colors.muted, fontWeight: '500' }]}>Back</Text>
    </Focusable>
  )
}

/** A page's title (web: text-3xl font-semibold tracking-tight). */
export function PageTitle({ children }: { children: ReactNode }) {
  return (
    <Text accessibilityRole="header" style={[type.headline, { color: colors.foreground }]}>
      {children}
    </Text>
  )
}

/** A section's heading (web: text-xl font-semibold tracking-tight). */
export function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <Text accessibilityRole="header" style={[type.title, { fontSize: px(20), lineHeight: px(28), color: colors.foreground }]}>
      {children}
    </Text>
  )
}
