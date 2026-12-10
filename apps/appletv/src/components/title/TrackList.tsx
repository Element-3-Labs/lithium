import { formatDuration } from '@lithium/core'
import { Pause, Play } from 'lucide-react-native'
import { Text, View } from 'react-native'
import { useTheme } from '@/lib/artwork'
import { colors, px, radius, space, type, withAlpha } from '@/theme'
import { Focusable } from '../Focusable'
import { PreviewTag } from '../music/QueueSheet'

/** One track as a list shows it; `playable: false` is a Discover track without a preview (out of the remote's way). */
export type TrackRow = { key: string; number: number | null; title: string; length: number | null | undefined; quality?: string; preview?: boolean; playable?: boolean }

/**
 * An album's tracks (web components/title/TrackList.tsx): each row one control that plays the album
 * from it, or pauses and resumes it when it's `current`; its number turns into a play icon when focused
 * (the current one keeps its icon, Pause while it sounds); the format and length on the right; holding
 * select opens its menu.
 */
export function TrackList({ rows, current = null, sounding = false, onActivate, onMenu }: { rows: TrackRow[]; current?: number | null; sounding?: boolean; onActivate: (index: number) => void; onMenu: (index: number, at: View | null) => void }) {
  const theme = useTheme()
  return (
    <View accessibilityRole="list" style={{ gap: space[1] }}>
      {rows.map((row, index) => {
        let self: View | null = null
        const isCurrent = current === index
        const playing = isCurrent && sounding
        const Icon = playing ? Pause : Play
        const disabled = row.playable === false
        return (
          <Focusable
            key={row.key}
            ref={(view: View | null) => void (self = view)}
            accessibilityRole="button"
            accessibilityLabel={`${playing ? 'Pause' : 'Play'} ${row.title}${row.preview ? ' (preview)' : ''}`}
            accessibilityState={{ selected: isCurrent, disabled }}
            focusable={!disabled}
            disabled={disabled}
            onPress={() => onActivate(index)}
            onLongPress={() => onMenu(index, self)}
            radius={radius.lg}
          >
            {({ focused }) => (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[5], borderRadius: radius.lg, paddingHorizontal: space[5], paddingVertical: space[3], backgroundColor: focused || isCurrent ? theme.surfaceRaised : withAlpha(theme.surface, 0.8) }}>
                <View style={{ width: space[8], alignItems: 'center' }}>
                  {focused || isCurrent ? <Icon size={px(16)} color={theme.accent} fill={theme.accent} /> : <Text style={[type.body, { color: colors.muted }]}>{row.number}</Text>}
                </View>
                <Text numberOfLines={1} style={[type.body, { flex: 1, fontWeight: '500', color: colors.foreground }]}>
                  {row.title}
                </Text>
                {row.preview && <PreviewTag />}
                {disabled && <Text style={[type.bodySm, { color: colors.muted }]}>No preview</Text>}
                {row.quality ? <Text style={[type.bodySm, { color: colors.muted }]}>{row.quality}</Text> : null}
                {(row.length ?? 0) >= 1 ? <Text style={[type.bodySm, { color: colors.muted }]}>{formatDuration(row.length!)}</Text> : null}
              </View>
            )}
          </Focusable>
        )
      })}
    </View>
  )
}
