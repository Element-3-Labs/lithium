import { effects, motion } from '@lithium/tokens'
import { type ReactNode, startTransition, useEffect, useState } from 'react'
import { Text, TVFocusGuideView, View } from 'react-native'
import Animated, { type SharedValue, useAnimatedReaction, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { Grid, TileHeight, TileWidth } from './Grid'
import { useMain } from './Page'
import { shownEnough } from '@/lib/bleedDim'
import { useSettled } from '@/lib/scene'
import { colors, layout, space, type } from '@/theme'
import { lastScroll } from '@/lib/scrolling'

/**
 * A titled row of tiles (web components/Row.tsx): poster-high tiles (10rem posters, square and wide ones as
 * high) 1.5rem apart, running side to side past the
 * page's padding to the screen edges (`.bleed`); tiles less than 98% inside the page are dimmed to 35%
 * (lib/bleedDim.ts). Focus entering it goes to the tile last focused there, else the first. Expanded
 * ("Show all"), it's a grid instead, followed by `end` (its next page).
 */
export function Row({ title, tiles, more, width = layout.rowTile, expanded = false, end }: { title: string; tiles: ReactNode[]; more?: ReactNode; width?: number; expanded?: boolean; end?: ReactNode }) {
  const { pad, width: page } = useMain()
  // Where the row is scrolled, on the UI thread: the tiles' dimming follows it there, with no render.
  const scrolled = useSharedValue(0)
  const onScroll = useAnimatedScrollHandler((e) => {
    scrolled.value = e.contentOffset.x
    lastScroll.value = Date.now()
  })
  // A screenful of tiles (and two) first; the rest once the page's cross-fade is over and the app is idle,
  // in a transition the remote's presses interrupt: a page of rows opens without mounting hundreds of tiles at once.
  const first = Math.ceil(page / (width + space[6])) + 2
  const [all, setAll] = useState(false)
  const settled = useSettled()
  useEffect(() => {
    if (all || !settled || tiles.length <= first) return
    const id = requestIdleCallback(() => startTransition(() => setAll(true)))
    return () => cancelIdleCallback(id)
  }, [all, settled, tiles.length, first])
  const shown = all ? tiles : tiles.slice(0, first)
  return (
    <View>
      <View style={{ marginBottom: space[4], flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', columnGap: space[4], rowGap: space[2] }}>
        <Text accessibilityRole="header" style={[type.title, { color: colors.foreground }]}>
          {title}
        </Text>
        {more}
      </View>
      {expanded ? (
        <View style={{ gap: space[8] }}>
          <Grid>{tiles}</Grid>
          {end}
        </View>
      ) : (
        <TileWidth.Provider value={width}>
          <TileHeight.Provider value={width * 1.5}>
          <TVFocusGuideView autoFocus style={{ marginHorizontal: -pad }}>
            <Animated.ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              scrollEventThrottle={16}
              onScroll={onScroll}
              contentContainerStyle={{ gap: space[6], paddingTop: space[3], paddingBottom: space[4], paddingHorizontal: pad }}
            >
              {shown.map((tile, i) => (
                <Dimmed key={i} scrolled={scrolled} pad={pad} page={page}>
                  {tile}
                </Dimmed>
              ))}
            </Animated.ScrollView>
          </TVFocusGuideView>
          </TileHeight.Provider>
        </TileWidth.Provider>
      )}
    </View>
  )
}

/**
 * A tile, dimmed while less than 98% of it is inside the page (its own padding, `pad` on each side);
 * tiles have their own widths (their shape). `scrolled` is the row's offset.
 */
function Dimmed({ scrolled, pad, page, children }: { scrolled: SharedValue<number>; pad: number; page: number; children: ReactNode }) {
  const x = useSharedValue(0)
  const width = useSharedValue(0)
  const opacity = useSharedValue(1)
  useAnimatedReaction(
    () => width.value > 0 && !shownEnough(x.value - scrolled.value, width.value, pad, page),
    (dim, was) => {
      if (dim !== was) opacity.value = withTiming(dim ? effects.dimmed : 1, { duration: motion.base })
    },
    [pad, page],
  )
  const fade = useAnimatedStyle(() => ({ opacity: opacity.value }))
  return (
    <Animated.View
      onLayout={(e) => {
        x.value = e.nativeEvent.layout.x
        width.value = e.nativeEvent.layout.width
      }}
      style={fade}
    >
      {children}
    </Animated.View>
  )
}
