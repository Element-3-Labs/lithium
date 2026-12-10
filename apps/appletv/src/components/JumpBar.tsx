import type { Mark } from '@lithium/core'
import { ScrollView, Text, useWindowDimensions, View } from 'react-native'
import { useTheme } from '@/lib/artwork'
import { colors, px, radius, space, type, withAlpha } from '@/theme'
import { Focusable } from './Focusable'

/**
 * The column of group markers beside a library grid (web components/JumpBar.tsx): letters, decades,
 * scores…; empty letters stay, dimmed and out of the remote's way; `current` is the group in view.
 */
export function JumpBar({ marks, current, onJump }: { marks: Mark[]; current: string | null; onJump: (offset: number) => void }) {
  const theme = useTheme()
  const { height } = useWindowDimensions()
  if (marks.filter((m) => m.offset !== null).length < 2) return null
  return (
    <View
      accessibilityLabel="Jump to"
      style={{ position: 'absolute', right: space[2], top: 0, bottom: 0, justifyContent: 'center' }}
      pointerEvents="box-none"
    >
      {/* Scrolls when the marks outgrow the screen (years, many scores), as the web's column does. */}
      <ScrollView
        style={{ maxHeight: height - px(96), flexGrow: 0, borderRadius: radius.xl, backgroundColor: withAlpha(theme.background, 0.7) }}
        contentContainerStyle={{ alignItems: 'flex-end', paddingHorizontal: space[1], paddingVertical: space[2] }}
        showsVerticalScrollIndicator={false}
      >
        {marks.map((mark) => {
          const here = mark.label === current
          return (
            <Focusable
              key={mark.label}
              focusable={mark.offset !== null}
              disabled={mark.offset === null}
              accessibilityRole="button"
              accessibilityLabel={mark.offset === null ? `${mark.label}: no titles` : `Jump to ${mark.label}, ${mark.count} ${mark.count === 1 ? 'title' : 'titles'}`}
              accessibilityState={{ selected: here, disabled: mark.offset === null }}
              radius={radius.md}
              onPress={() => mark.offset !== null && onJump(mark.offset)}
              style={{ minWidth: px(28), paddingHorizontal: space[1.5], paddingVertical: space[0.5], opacity: mark.offset === null ? 0.35 : 1, backgroundColor: here ? theme.surfaceRaised : undefined }}
            >
              <Text style={[type.label, { textAlign: 'center', color: here ? theme.accent : colors.muted }]}>{mark.label}</Text>
            </Focusable>
          )
        })}
      </ScrollView>
    </View>
  )
}
