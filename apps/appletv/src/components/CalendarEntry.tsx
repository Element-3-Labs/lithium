import { providerImage } from '@lithium/core'
import type { Found } from '@lithium/core/src/discover/cache'
import { Disc3, Film, Radio, Tv } from 'lucide-react-native'
import { memo, useRef } from 'react'
import { Text, View, type ViewInstance } from 'react-native'
import { useTheme } from '@/lib/artwork'
import { colors, px, radius, space, type } from '@/theme'
import { AuthImage } from './AuthImage'
import { type TileStatus, useTitleActions } from './DiscoverTile'
import { Focusable } from './Focusable'
import { openMenu, openTitle } from './ItemMenu'

/** A small cover: TMDB's 92 px width, TVmaze's medium image instead of its original. */
const thumb = (poster: string) => providerImage(poster, 92)!.replace('/original_untouched/', '/medium_portrait/')

/**
 * One line of the calendar (web components/CalendarEntry.tsx): the title, what comes out, and whether
 * it's here or asked for. Opens its page; holding select requests it or adds it to a streaming library.
 */
export const CalendarEntry = memo(function CalendarEntry({ title, status, onFeature, autoFocus }: { title: Found; status: TileStatus; onFeature?: (title: Found, on: boolean) => void; autoFocus?: boolean }) {
  const theme = useTheme()
  const self = useRef<ViewInstance>(null)
  const actions = useTitleActions(title, status)
  const { here, request, stream } = status
  const badge = here ? 'Available' : stream ? (stream === 'stream' ? 'Stream' : 'Checking…') : request && request !== 'refused' ? 'Requested' : null
  const Fallback = title.kind === 'movie' ? Film : title.kind === 'album' ? Disc3 : Tv
  return (
    <Focusable
      ref={self}
      ring={false}
      hasTVPreferredFocus={autoFocus}
      accessibilityRole="link"
      accessibilityLabel={[title.title, title.subtitle, badge].filter(Boolean).join(', ')}
      onPress={() => openTitle(title.ref)}
      onLongPress={() => openMenu(actions, self.current)}
      onFocus={() => onFeature?.(title, true)}
      onBlur={() => onFeature?.(title, false)}
      radius={radius.lg}
    >
      {({ focused }) => (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3], padding: space[2] - 3, borderRadius: radius.lg, backgroundColor: focused ? colors.foreground10 : undefined, borderWidth: 3, borderColor: focused ? theme.accent : 'transparent' }}>
          <View style={{ width: px(36), aspectRatio: title.kind === 'album' ? 1 : 2 / 3, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', borderRadius: radius.sm, backgroundColor: theme.surfaceRaised }}>
            <Fallback size={px(14)} color={colors.muted} style={{ opacity: 0.6 }} />
            {title.poster ? <AuthImage path={thumb(title.poster)} width={px(36)} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} /> : null}
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text numberOfLines={1} style={[type.bodySm, { fontWeight: '500', color: colors.foreground }]}>
              {title.title}
            </Text>
            {title.subtitle ? (
              <Text numberOfLines={1} style={[type.label, { fontWeight: '400', color: colors.muted }]}>
                {title.subtitle}
              </Text>
            ) : null}
          </View>
          {badge &&
            (stream && !here ? (
              <Radio size={px(14)} color={stream === 'stream' ? theme.accent : colors.muted} />
            ) : (
              <View style={{ width: px(8), height: px(8), borderRadius: radius.full, backgroundColor: here ? colors.success : colors.info }} />
            ))}
        </View>
      )}
    </Focusable>
  )
})
