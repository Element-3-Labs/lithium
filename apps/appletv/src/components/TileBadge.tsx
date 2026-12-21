import { Check, Radio, Star } from 'lucide-react-native'
import { Text, View } from 'react-native'
import { useTheme } from '@/lib/artwork'
import { colors, px, radius, space } from '@/theme'

export type TileState = 'available' | 'requested' | 'stream' | 'checking' | 'watched'
const LABEL: Record<TileState, string> = { available: 'Available', requested: 'Requested', stream: 'Stream', checking: 'Checking…', watched: 'Watched' }

/**
 * A pill (web TileBadge): what the person has (their copy, a stream), asked for or watched. In a line of
 * text, or (`corner`) over a tile's bottom-left corner.
 */
export function TileBadge({ state, corner }: { state: TileState; corner?: boolean }) {
  const streams = state === 'stream' || state === 'checking'
  return (
    <View
      accessibilityLabel={LABEL[state]}
      style={[
        { flexDirection: 'row', alignItems: 'center', gap: space[1.5], borderRadius: radius.full, backgroundColor: 'rgba(0,0,0,0.55)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', paddingHorizontal: space[2], paddingVertical: space[0.5] },
        corner && { position: 'absolute', left: space[2], bottom: space[2] },
      ]}
    >
      {state === 'watched' ? (
        <Check size={px(12)} color={colors.success} />
      ) : streams ? (
        state === 'stream' ? <StreamMark /> : <Radio size={px(12)} color="rgba(255,255,255,0.6)" />
      ) : (
        <View style={{ width: px(6), height: px(6), borderRadius: radius.full, backgroundColor: state === 'available' ? colors.success : colors.info }} />
      )}
      <Text style={{ fontSize: px(11.2), lineHeight: px(16), fontWeight: '500', letterSpacing: 0.025 * px(11.2), color: 'rgba(255,255,255,0.9)' }}>{LABEL[state]}</Text>
    </View>
  )
}

/** Its own component: only stream badges render again when the artwork's accent changes, not every badge. */
function StreamMark() {
  return <Radio size={px(12)} color={useTheme().accent} />
}

/** A tile's top-right mark: the person watched it (web WatchedMark). */
export function WatchedMark() {
  return (
    <View accessibilityLabel="Watched" style={{ position: 'absolute', top: space[2], right: space[2], width: px(24), height: px(24), alignItems: 'center', justifyContent: 'center', borderRadius: radius.full, backgroundColor: 'rgba(0,0,0,0.7)' }}>
      <Check size={px(16)} color="#fff" />
    </View>
  )
}

/** A tile's bottom-right pill: the provider's rating out of 10; none when it has no votes (web RatingMark). */
export function RatingMark({ rating }: { rating: number | null | undefined }) {
  if (!rating) return null
  const score = rating.toFixed(1)
  return (
    <View
      accessibilityLabel={`Rated ${score} out of 10`}
      style={{ position: 'absolute', right: space[2], bottom: space[2], flexDirection: 'row', alignItems: 'center', gap: space[1], borderRadius: radius.full, backgroundColor: 'rgba(0,0,0,0.55)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', paddingHorizontal: space[2], paddingVertical: space[0.5] }}
    >
      <Star size={px(12)} color={colors.warning} fill={colors.warning} />
      <Text style={{ fontSize: px(11.2), lineHeight: px(16), fontWeight: '500', letterSpacing: 0.025 * px(11.2), color: 'rgba(255,255,255,0.9)', fontVariant: ['tabular-nums'] }}>{score}</Text>
    </View>
  )
}

/** A library item's pill: streaming titles say whether they stream or are being checked (web `streamState`). */
export function streamState(item: { stream_state?: string | null }): TileState | null {
  return item.stream_state === 'available' ? 'stream' : item.stream_state === 'pending' ? 'checking' : null
}
