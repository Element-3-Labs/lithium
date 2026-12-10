import { effects, motion } from '@lithium/tokens'
import { type ReactNode, useState } from 'react'
import { ScrollView, Text, TVFocusGuideView, View } from 'react-native'
import Animated, { useAnimatedStyle, withTiming } from 'react-native-reanimated'
import { Grid, TileHeight, TileWidth } from './Grid'
import { useMain } from './Page'
import { colors, layout, space, type } from '@/theme'

/**
 * A titled row of tiles (web components/Row.tsx): poster-high tiles (10rem posters, square and wide ones as
 * high) 1.5rem apart, running side to side past the
 * page's padding to the screen edges (`.bleed`); tiles less than 98% inside the page are dimmed to 35%
 * (lib/bleedDim.ts). Focus entering it goes to the tile last focused there, else the first. Expanded
 * ("Show all"), it's a grid instead, followed by `end` (its next page).
 */
export function Row({ title, tiles, more, width = layout.rowTile, expanded = false, end }: { title: string; tiles: ReactNode[]; more?: ReactNode; width?: number; expanded?: boolean; end?: ReactNode }) {
  const { pad, width: page } = useMain()
  const [scrolled, setScrolled] = useState(0)
  // The page's edges inside the row: its own padding, `pad` on each side. `x` is in the scrolled content.
  const visible = (x: number, w: number) => {
    const left = x - scrolled
    const shown = Math.min(left + w, page - pad) - Math.max(left, pad)
    return w > 0 && shown / w >= effects.visible
  }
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
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              scrollEventThrottle={32}
              onScroll={(e) => setScrolled(e.nativeEvent.contentOffset.x)}
              contentContainerStyle={{ gap: space[6], paddingTop: space[3], paddingBottom: space[4], paddingHorizontal: pad }}
            >
              {tiles.map((tile, i) => (
                <Dimmed key={i} visible={visible}>
                  {tile}
                </Dimmed>
              ))}
            </ScrollView>
          </TVFocusGuideView>
          </TileHeight.Provider>
        </TileWidth.Provider>
      )}
    </View>
  )
}

/** A tile, dimmed while less than 98% of it is inside the page; tiles have their own widths (their shape). */
function Dimmed({ visible, children }: { visible: (x: number, width: number) => boolean; children: ReactNode }) {
  const [at, setAt] = useState({ x: 0, width: 0 })
  const dim = at.width > 0 && !visible(at.x, at.width)
  const fade = useAnimatedStyle(() => ({ opacity: withTiming(dim ? effects.dimmed : 1, { duration: motion.base }) }), [dim])
  return (
    <Animated.View onLayout={(e) => setAt({ x: e.nativeEvent.layout.x, width: e.nativeEvent.layout.width })} style={fade}>
      {children}
    </Animated.View>
  )
}
