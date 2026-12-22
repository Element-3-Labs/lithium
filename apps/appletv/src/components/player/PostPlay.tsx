import { Check, Play } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { Text, useTVEventHandler, View } from 'react-native'
import { AuthImage } from '@/components/AuthImage'
import { Focusable } from '@/components/Focusable'
import { Button } from '@/components/ui'
import { useTheme } from '@/lib/artwork'
import type { PlayerEpisode } from '@/lib/series'
import { ServerScope } from '@/lib/session'
import { colors, px, radius, space, type, withAlpha } from '@/theme'

const SECONDS = 10

/**
 * After an episode (web PostPlay): the one just watched, and the next one focused, one press of OK
 * away. At the natural end it counts down and plays it; any press of the remote stops the count.
 */
export function PostPlay({ finished, next, counting, onPlay, onClose }: { finished: { subtitle?: string; title: string; poster: string | null; server: string }; next: PlayerEpisode; counting: boolean; onPlay: () => void; onClose: () => void }) {
  const theme = useTheme()
  const [stopped, setStopped] = useState(false)
  const runs = counting && !stopped
  const [left, setLeft] = useState(SECONDS)
  useEffect(() => {
    if (!runs) return
    if (left <= 0) return onPlay()
    const timer = setTimeout(() => setLeft(left - 1), 1000)
    return () => clearTimeout(timer)
  }, [runs, left])
  useTVEventHandler((event) => {
    if (event.eventType !== 'focus' && event.eventType !== 'blur') setStopped(true)
  })

  const frame = { aspectRatio: 16 / 9, overflow: 'hidden', borderRadius: radius.lg, backgroundColor: theme.surfaceRaised } as const
  return (
    <View accessibilityLabel="Episode finished" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: withAlpha(colors.background, 0.95), paddingHorizontal: px(64), paddingTop: space[5], paddingBottom: px(64) }}>
      <View style={{ flexDirection: 'row' }}>
        <Button label="Back" onPress={onClose} />
      </View>
      <View style={{ flex: 1, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: px(48), alignSelf: 'center', width: '100%', maxWidth: px(1280), marginVertical: 'auto' }}>
        <View style={{ flex: 2, minWidth: 0, gap: space[3] }}>
          <View style={[frame, { opacity: 0.6 }]}>
            {finished.poster ? (
              <ServerScope server={finished.server}>
                <AuthImage path={finished.poster} width={px(480)} style={{ width: '100%', height: '100%' }} />
              </ServerScope>
            ) : null}
            <View style={{ position: 'absolute', top: space[2], right: space[2], width: px(32), height: px(32), borderRadius: px(16), alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.7)' }}>
              <Check size={px(18)} color="white" />
            </View>
          </View>
          <View>
            <Text style={[type.label, { color: colors.muted }]}>Watched</Text>
            <Text numberOfLines={1} style={[type.body, { color: colors.muted }]}>
              {finished.subtitle ?? finished.title}
            </Text>
          </View>
        </View>
        <View style={{ flex: 3, minWidth: 0, gap: space[3] }}>
          <Focusable hasTVPreferredFocus radius={radius.lg} accessibilityRole="button" accessibilityLabel={`Play ${next.label} · ${next.title}`} onPress={onPlay} style={frame}>
            {({ focused }) => (
              <>
                {next.poster ? (
                  <ServerScope server={next.server}>
                    <AuthImage path={next.poster} width={px(720)} style={{ width: '100%', height: '100%' }} />
                  </ServerScope>
                ) : null}
                <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: focused ? 'rgba(0,0,0,0.15)' : 'rgba(0,0,0,0.3)' }}>
                  <View style={{ width: px(80), height: px(80), borderRadius: px(40), alignItems: 'center', justifyContent: 'center', backgroundColor: 'white', transform: [{ scale: focused ? 1.1 : 1 }] }}>
                    <Play size={px(34)} color="black" fill="black" style={{ marginLeft: px(4) }} />
                  </View>
                </View>
                {runs && (
                  <View accessibilityLiveRegion="polite" style={{ position: 'absolute', right: space[3], bottom: space[3], borderRadius: px(999), paddingHorizontal: space[3], paddingVertical: space[1], backgroundColor: 'rgba(0,0,0,0.75)' }}>
                    <Text style={[type.bodySm, { fontWeight: '500', color: 'white' }]}>{`Plays in ${left} s`}</Text>
                  </View>
                )}
              </>
            )}
          </Focusable>
          <View>
            <Text numberOfLines={1} style={[type.label, { color: colors.muted }]}>{`Up next · ${next.label}`}</Text>
            <Text numberOfLines={1} style={[type.bodyLg, { fontWeight: '500', color: colors.foreground }]}>
              {next.title}
            </Text>
          </View>
        </View>
      </View>
    </View>
  )
}
