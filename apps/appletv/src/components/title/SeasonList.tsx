import { type ReactNode, useState } from 'react'
import { Text, View, type ViewInstance } from 'react-native'
import { useTheme } from '@/lib/artwork'
import { colors, px, radius, space, type, withAlpha } from '@/theme'
import { Focusable } from '../Focusable'

/** One episode row: number, an optional picture, title and a line under it, what opens it, then what's on its right. */
export type EpisodeRow = { key: string; number: number | null; title: string; line?: string | null; lineColor?: string; picture?: ReactNode; onOpen?: () => void; onLongPress?: (at: ViewInstance | null) => void; trailing?: ReactNode; first?: boolean }

/**
 * Episodes (web components/title/SeasonList.tsx), the same in a library and for a title not here: with
 * several seasons, pills pick one; rows on the surface at 80%, the number right-aligned in its column,
 * the picture, the title (a link to the episode) and its line, then the row's own buttons. A season
 * without episodes says why (`empty`).
 */
export function SeasonList({ seasons }: { seasons: { label: string; rows: EpisodeRow[]; empty?: string }[] }) {
  const theme = useTheme()
  const [chosen, setChosen] = useState(0)
  const season = seasons[chosen] ?? seasons[0]
  if (!season) return null
  return (
    <View style={{ gap: space[6] }}>
      {seasons.length > 1 && (
        <View accessibilityLabel="Season" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
          {seasons.map((s, i) => (
            <Focusable key={s.label} accessibilityRole="button" accessibilityLabel={s.label} accessibilityState={{ selected: s === season }} onPress={() => setChosen(i)} radius={radius.full} style={{ borderRadius: radius.full, paddingHorizontal: space[4], paddingVertical: space[2], backgroundColor: s === season ? theme.surfaceRaised : undefined }}>
              {({ focused }) => <Text style={[type.bodySm, { fontWeight: s === season ? '500' : '400', color: s === season || focused ? colors.foreground : colors.muted }]}>{s.label}</Text>}
            </Focusable>
          ))}
        </View>
      )}
      {season.rows.length ? (
        <View accessibilityRole="list" style={{ gap: space[2] }}>
          {season.rows.map((row) => {
            const title = (
              <>
                <Text numberOfLines={1} style={[type.body, { fontWeight: '500', color: colors.foreground }]}>
                  {row.title}
                </Text>
                {row.line ? (
                  <Text numberOfLines={1} style={[type.bodySm, { color: row.lineColor ?? colors.muted }]}>
                    {row.line}
                  </Text>
                ) : null}
              </>
            )
            let self: ViewInstance | null = null
            return (
              <View key={row.key} accessible={!row.onOpen} accessibilityLabel={row.onOpen ? undefined : row.title} style={{ flexDirection: 'row', alignItems: 'center', gap: space[5], borderRadius: radius.lg, backgroundColor: withAlpha(theme.surface, 0.8), paddingHorizontal: space[5], paddingVertical: space[4] }}>
                <Text style={[type.body, { width: space[8], textAlign: 'right', color: colors.muted }]}>{row.number}</Text>
                {row.picture}
                {row.onOpen ? (
                  <Focusable ref={(view: ViewInstance | null) => void (self = view)} accessibilityRole="link" accessibilityLabel={row.title} hasTVPreferredFocus={row.first} onPress={row.onOpen} onLongPress={() => row.onLongPress?.(self)} style={{ flex: 1, minWidth: 0 }}>
                    {title}
                  </Focusable>
                ) : (
                  <View style={{ flex: 1, minWidth: 0 }}>{title}</View>
                )}
                {row.trailing}
              </View>
            )
          })}
        </View>
      ) : (
        <Text style={[type.body, { color: colors.muted }]}>{season.empty}</Text>
      )}
    </View>
  )
}

/** An episode's picture beside its title (web HeroThumb: w-40, 16:9, rounded-md). */
export const THUMB = px(160)
