import { formatDuration, type SkipTally, skipLabel } from '@lithium/core'
import { RotateCcw, RotateCw } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { Text, useWindowDimensions, View } from 'react-native'
import { AuthImage } from '@/components/AuthImage'
import { ServerScope } from '@/lib/session'
import { Button } from '@/components/ui'
import { useTheme } from '@/lib/artwork'
import type { PlayerEpisode } from '@/lib/series'
import { colors, px, radius, space, type, withAlpha } from '@/theme'

/** Where Skip and Up next sit: above the controls (`right-8 bottom-44`). */
const corner = { position: 'absolute', right: space[8], bottom: px(176) } as const

/** "Skip intro" or "Skip credits" (web SkipButton). With the controls hidden it takes the focus, so OK skips. */
export function SkipButton({ label, onSkip, focus }: { label: string; onSkip: () => void; focus: boolean }) {
  return (
    <View style={corner}>
      <Button large label={label} autoFocus={focus} onPress={onSkip} />
    </View>
  )
}

const SECONDS = 10

/**
 * "Up next" near the end of an episode (web UpNext): plays the next one when the countdown ends,
 * unless cancelled. Without a countdown (cancelled, then the episode ended) it just waits.
 */
export function UpNext({ next, counting, onPlay, onCancel }: { next: PlayerEpisode; counting: boolean; onPlay: () => void; onCancel?: () => void }) {
  const theme = useTheme()
  const [left, setLeft] = useState(SECONDS)
  useEffect(() => {
    if (!counting) return
    if (left <= 0) return onPlay()
    const timer = setTimeout(() => setLeft(left - 1), 1000)
    return () => clearTimeout(timer)
  }, [counting, left])
  return (
    <View accessibilityLabel="Up next" style={[corner, { width: px(416), flexDirection: 'row', gap: space[4], padding: space[4], borderRadius: radius.xl, backgroundColor: withAlpha(colors.surfaceRaisedFlat, 0.95), boxShadow: '0 25px 50px -12px rgba(0,0,0,0.25)' }]}>
      <View style={{ width: px(144), aspectRatio: 16 / 9, overflow: 'hidden', borderRadius: radius.md, backgroundColor: theme.surfaceRaised }}>
        {next.poster ? (
          <ServerScope server={next.server}>
            <AuthImage path={next.poster} width={px(144)} style={{ width: '100%', height: '100%' }} />
          </ServerScope>
        ) : null}
        {counting && (
          <View accessibilityLiveRegion="polite" accessibilityLabel={`Plays in ${left} seconds`} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.5)' }}>
            <Text style={[type.headline, { color: colors.foreground }]}>{left}</Text>
          </View>
        )}
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: space[3] }}>
        <View>
          <Text numberOfLines={1} style={[type.label, { color: colors.muted }]}>{`Up next · ${next.label}`}</Text>
          <Text numberOfLines={1} style={[type.body, { fontWeight: '500', color: colors.foreground }]}>
            {next.title}
          </Text>
        </View>
        <View style={{ flexDirection: 'row', gap: space[2] }}>
          <Button small primary label="Play now" autoFocus onPress={onPlay} />
          {onCancel && <Button small label="Cancel" onPress={onCancel} />}
        </View>
      </View>
    </View>
  )
}

/** Paused with the controls hidden: the picture dims behind the title and its overview (web PauseOverlay). */
export function PauseOverlay({ title, subtitle, overview }: { title: string; subtitle?: string; overview?: string | null }) {
  return (
    <View pointerEvents="none" accessibilityLiveRegion="polite" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.6)', paddingHorizontal: px(64), paddingBottom: px(80) }}>
      <View style={{ maxWidth: px(768), gap: space[3] }}>
        <Text style={[type.bodySm, { fontWeight: '500', letterSpacing: 0.025 * px(14), textTransform: 'uppercase', color: 'rgba(255,255,255,0.6)' }]}>Paused</Text>
        <Text accessibilityRole="header" style={{ fontSize: px(36), lineHeight: px(40), fontWeight: '600', letterSpacing: -0.025 * px(36), color: colors.foreground }}>
          {title}
        </Text>
        {subtitle ? <Text style={[type.bodyLg, { lineHeight: px(28), color: 'rgba(255,255,255,0.8)' }]}>{subtitle}</Text> : null}
        {overview ? (
          <Text numberOfLines={4} style={[type.bodyLg, { color: 'rgba(255,255,255,0.75)' }]}>
            {overview}
          </Text>
        ) : null}
      </View>
    </View>
  )
}

/**
 * Text subtitles, drawn by the app (AVPlayer can't size them): the web's `::cue` look, white on
 * black/65 at 1.35 line height, `scale` × the browser's base cue size (5% of the picture's height).
 */
export function Subtitles({ text, scale }: { text: string; scale: number }) {
  const { height } = useWindowDimensions()
  if (!text) return null
  const size = height * 0.05 * scale
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: height * 0.06, alignItems: 'center', paddingHorizontal: '10%' }}>
      <Text style={{ fontSize: size, lineHeight: size * 1.35, color: '#fff', textAlign: 'center', backgroundColor: 'rgba(0,0,0,0.65)' }}>{text}</Text>
    </View>
  )
}

/**
 * ⟲ / ⟳ in a row (web SkipBubble): "−10 s" or "+30 s" in the middle of the skip's third of the
 * screen, adding up, and the time it lands on under it.
 */
export function SkipBubble({ tally }: { tally: SkipTally }) {
  const { width } = useWindowDimensions()
  const back = tally.total < 0
  const Icon = back ? RotateCcw : RotateCw
  // Centred on 1/6 or 5/6 of the width.
  const box = px(240)
  return (
    <View pointerEvents="none" accessibilityLiveRegion="polite" style={{ position: 'absolute', top: 0, bottom: 0, width: box, left: width * (back ? 1 / 6 : 5 / 6) - box / 2, alignItems: 'center', justifyContent: 'center', gap: space[2] }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2], borderRadius: 9999, backgroundColor: 'rgba(0,0,0,0.7)', paddingHorizontal: space[5], paddingVertical: space[3] }}>
        <Icon size={px(28)} color={colors.foreground} />
        <Text style={{ fontSize: px(24), lineHeight: px(32), fontWeight: '600', fontVariant: ['tabular-nums'], color: colors.foreground }}>{skipLabel(tally.total)}</Text>
      </View>
      <Text style={[type.bodySm, { fontVariant: ['tabular-nums'], color: 'rgba(255,255,255,0.7)', textShadowColor: 'rgba(0,0,0,0.8)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 2 }]}>{formatDuration(tally.target)}</Text>
    </View>
  )
}
