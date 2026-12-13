import type { CoverShape } from '@lithium/core'
import type { ReactNode } from 'react'
import { Text, TVFocusGuideView, View } from 'react-native'
import { useTheme } from '@/lib/artwork'
import { colors, px, radius, space, type } from '@/theme'

/** The cover's column: the web's minmax(12rem, 18rem) at its widest, whatever the shape. */
export const COVER = px(288)
const ASPECT: Record<CoverShape, number> = { poster: 2 / 3, square: 1, round: 1, video: 16 / 9 }

/**
 * A title's header (web components/title/TitleHeader.tsx, from `md`): the cover to the left of
 * everything, its bottom on the header's; beside it the kicker, the title and `meta` (the facts),
 * then `children` (scores, overview), the `actions` row and `after`. The header is one focus guide: Up from
 * anything under it (an album under the cover too) lands on its actions, as the web's spatial navigation does.
 */
export function TitleHeader({ cover, shape, kicker, title, meta, children, actions, after }: { cover: ReactNode; shape: CoverShape; kicker?: string; title: string; meta?: ReactNode; children?: ReactNode; actions: ReactNode; after?: ReactNode }) {
  const theme = useTheme()
  const round = shape === 'round' ? COVER / 2 : radius.xl
  return (
    <TVFocusGuideView autoFocus style={{ flexDirection: 'row', alignItems: 'flex-start', columnGap: space[10] }}>
      <View style={{ width: COVER, aspectRatio: ASPECT[shape], borderRadius: round, boxShadow: `0 ${px(24)}px ${px(48)}px ${px(-16)}px rgba(0,0,0,0.7)` }}>
        <View style={{ flex: 1, borderRadius: round, overflow: 'hidden', backgroundColor: theme.surfaceRaised }}>{cover}</View>
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: space[5] }}>
        <View style={{ gap: space[5] }}>
          {kicker ? <Text style={[type.bodySm, { fontWeight: '500', letterSpacing: 0.025 * px(14), textTransform: 'uppercase', color: colors.muted }]}>{kicker}</Text> : null}
          <Text accessibilityRole="header" style={[type.display, { color: colors.foreground }]}>
            {title}
          </Text>
          {meta}
        </View>
        {children}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[3], paddingTop: space[2] }}>{actions}</View>
        {after}
      </View>
    </TVFocusGuideView>
  )
}

/** The facts line under a title (web `Facts`): an optional rating badge, then the facts. */
export function Facts({ facts, rating }: { facts: (string | number | null | undefined | false)[]; rating?: string | null }) {
  const shown = facts.filter(Boolean)
  if (!shown.length && !rating) return null
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space[3], rowGap: space[1] }}>
      {rating ? (
        <Text accessibilityLabel={`Rated ${rating}`} style={[type.bodySm, { lineHeight: px(24), paddingHorizontal: space[1.5], borderWidth: 1, borderColor: colors.muted, borderRadius: radius.sm, color: colors.muted }]}>
          {rating}
        </Text>
      ) : null}
      {shown.length > 0 && <Text style={[type.body, { color: colors.muted }]}>{shown.join(' · ')}</Text>}
    </View>
  )
}
