import { BACK_STEP, endsAt, formatDuration, FORWARD_STEP, remaining, tooOld, unwrap } from '@lithium/core'
import { motion } from '@lithium/tokens'
import { LinearGradient } from 'expo-linear-gradient'
import { type Href, router } from 'expo-router'
import { ArrowLeft, Info, ListVideo, type LucideIcon, MonitorSmartphone, Pause, Play, RotateCcw, RotateCw, Settings, SkipForward } from 'lucide-react-native'
import { type ReactNode, type Ref, useEffect, useState } from 'react'
import { StyleSheet, Text, View, type ViewInstance } from 'react-native'
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated'
import { AuthImage } from '@/components/AuthImage'
import { Focusable } from '@/components/Focusable'
import { useTheme } from '@/lib/artwork'
import { floatingPanel, floatingUi } from '@/lib/floatingUi'
import { controlling } from '@/lib/remote'
import { useServers } from '@/lib/session'
import { colors, px, radius, space, type, withAlpha } from '@/theme'
import { Scrubber } from './Scrubber'

type Props = {
  title: string
  subtitle?: string
  poster?: string | null
  /** An episode's still (16:9); a poster (2:3) otherwise. */
  posterWide?: boolean
  /** The pages the title and the line under it open (leaving the player). */
  to?: Href
  subtitleTo?: Href
  paused: boolean
  /** The file playing, for the seek preview frames. */
  fileId?: number
  position: number
  duration: number
  buffered: { start: number; end: number }[]
  pending: number | null
  onClose: () => void
  onSeek: (seconds: number) => void
  /** ⟲ / ⟳ by `seconds` (negative: back), shown in the skip bubble. */
  onSkip: (seconds: number) => void
  onAdjusting: (on: boolean) => void
  onToggle: () => void
  onNext?: () => void
  onEpisodes?: () => void
  onSettings: () => void
  onInfo: () => void
  /** Play on another screen (shown when there is one). */
  cast?: ReactNode
  /** Watching together: the group's button. */
  together?: ReactNode
}

/** An icon button of the player (the web's ghost `icon-lg`, or the round Play). */
export function IconButton({ ref, label, icon: Icon, size = px(40), iconSize = px(20), primary, fill, autoFocus, disabled, active, text, onPress, onFocus }: { ref?: Ref<ViewInstance>; label: string; icon: LucideIcon; size?: number; iconSize?: number; primary?: boolean; fill?: boolean; autoFocus?: boolean; disabled?: boolean; /** On (the web's `text-primary`): a toggle that's set. */ active?: boolean; /** Words beside the icon (the sleep timer's time left). */ text?: string; onPress: () => void; onFocus?: () => void }) {
  const theme = useTheme()
  const color = primary ? theme.accentForeground : active ? theme.accent : colors.foreground
  return (
    <Focusable
      ref={ref}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={disabled ? { disabled } : active === undefined ? undefined : { selected: active }}
      hasTVPreferredFocus={autoFocus}
      focusable={!disabled}
      disabled={disabled}
      onPress={onPress}
      onFocus={onFocus}
      radius={primary ? size / 2 : radius.md}
      style={{ minWidth: size, height: size, flexDirection: 'row', gap: space[2], paddingHorizontal: text ? space[3] : 0, alignItems: 'center', justifyContent: 'center', backgroundColor: primary ? theme.accent : undefined, opacity: disabled ? 0.5 : 1 }}
    >
      <Icon size={iconSize} color={color} fill={fill ? color : 'none'} />
      {text ? <Text style={[type.bodySm, { fontWeight: '500', color }]}>{text}</Text> : null}
    </Focusable>
  )
}

/**
 * "Your other apps" in a player (web AppPicker): shown while another of the person's apps is open
 * on the primary server, or one is controlled; it opens that page, where one is chosen.
 */
export function OtherAppsButton({ onPress }: { onPress: () => void }) {
  const { inUse, apiFor } = useServers()
  const primary = inUse[0]?.key
  const held = controlling.use()
  const [others, setOthers] = useState(0)
  useEffect(() => {
    if (!primary) return
    void unwrap(apiFor(primary).GET('/api/v1/apps')).then((apps) => setOthers(apps.filter((a) => a.mine && !a.this_app && !tooOld(a)).length), () => {})
  }, [primary])
  if (!others && !held) return null
  return <IconButton label={held ? `Your other apps: controlling ${held.device}` : 'Your other apps'} icon={MonitorSmartphone} active={!!held} text={held?.device} onPress={onPress} />
}

/** A line that opens a page, leaving the player for it (the web's `Link` with `onClick={onClose}`). */
function PageLink({ to, children, style }: { to?: Href; children: string; style: object }) {
  const text = (focused: boolean) => (
    <Text numberOfLines={1} style={[style, focused && { color: colors.foreground, textDecorationLine: 'underline' }]}>
      {children}
    </Text>
  )
  if (!to) return text(false)
  return (
    <Focusable accessibilityRole="link" accessibilityLabel={children} onPress={() => router.dismissTo(to)} style={{ alignSelf: 'flex-start', maxWidth: '100%' }}>
      {({ focused }) => text(focused)}
    </Focusable>
  )
}

/**
 * The player's controls (web components/player/Controls.tsx in TV mode): Close, Your other apps,
 * Play on… and Stream info on top; the scrubber, times, title, transport and options at the bottom. Volume and full
 * screen are the TV's own, so they aren't here.
 */
export function Controls(props: Props) {
  const theme = useTheme()
  const { title, subtitle, poster, paused, position, duration } = props
  const floating = floatingUi.use()
  const fade = { entering: FadeIn.duration(motion.base), exiting: FadeOut.duration(motion.base) }
  return (
    <>
      <Animated.View {...fade} style={styles.top}>
        <LinearGradient pointerEvents="none" colors={['rgba(0,0,0,0.9)', 'rgba(0,0,0,0)']} style={StyleSheet.absoluteFill} />
        <IconButton label="Close player" icon={ArrowLeft} iconSize={px(24)} onPress={props.onClose} />
        <View style={{ flex: 1 }} />
        <OtherAppsButton onPress={() => router.dismissTo('/apps')} />
        {props.together}
        {props.cast}
        <IconButton label="Stream info" icon={Info} onPress={props.onInfo} />
      </Animated.View>

      {/* Floating UI (web `floating:inset-x-4 floating:bottom-4 floating:rounded-xl floating:border floating:shadow-lg`). */}
      <Animated.View {...fade} style={[styles.bottom, { borderColor: theme.border, backgroundColor: withAlpha(colors.surfaceRaisedFlat, 0.95) }, floating && { ...floatingPanel, left: space[4], right: space[4], bottom: space[4] }]}>
        <Scrubber position={position} duration={duration} buffered={props.buffered} pending={props.pending} onSeek={props.onSeek} onAdjusting={props.onAdjusting} onStep={props.onSkip} fileId={props.fileId} />
        <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}>
          <Text style={[type.bodySm, styles.time]}>{formatDuration(position)}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space[3] }}>
            {duration > 0 && <Text style={[type.label, { fontWeight: '400', color: 'rgba(255,255,255,0.6)' }]}>{`Ends at ${endsAt(new Date(), position, duration)}`}</Text>}
            <Text accessibilityLabel="Time left" style={[type.bodySm, styles.time]}>
              −{formatDuration(remaining(position, duration))}
            </Text>
          </View>
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[6] }}>
          {/* The title; the poster and the title open its page. */}
          <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: space[4] }}>
            {poster ? <AuthImage path={poster} width={px(112)} style={{ height: px(64), width: props.posterWide ? px(112) : (px(64) * 2) / 3, borderRadius: radius.md }} /> : null}
            <View style={{ flex: 1, minWidth: 0 }}>
              <PageLink to={props.to} style={[type.titleSm, { color: colors.foreground }]}>
                {title}
              </PageLink>
              {subtitle ? (
                <PageLink to={props.subtitleTo} style={[type.bodySm, { color: 'rgba(255,255,255,0.7)' }]}>
                  {subtitle}
                </PageLink>
              ) : null}
            </View>
          </View>

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
            <IconButton label="Back 10 seconds" icon={RotateCcw} size={px(48)} iconSize={px(24)} onPress={() => props.onSkip(-BACK_STEP)} />
            <IconButton label={paused ? 'Play' : 'Pause'} icon={paused ? Play : Pause} primary fill size={px(64)} iconSize={px(28)} autoFocus onPress={props.onToggle} />
            <IconButton label="Forward 30 seconds" icon={RotateCw} size={px(48)} iconSize={px(24)} onPress={() => props.onSkip(FORWARD_STEP)} />
            {props.onNext && <IconButton label="Next episode" icon={SkipForward} size={px(48)} iconSize={px(24)} onPress={props.onNext} />}
          </View>

          <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: space[1] }}>
            {props.onEpisodes && <IconButton label="Episodes" icon={ListVideo} onPress={props.onEpisodes} />}
            <IconButton label="Settings" icon={Settings} onPress={props.onSettings} />
          </View>
        </View>
      </Animated.View>
    </>
  )
}

const styles = StyleSheet.create({
  top: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', gap: space[2], paddingHorizontal: space[6], paddingTop: space[5], paddingBottom: px(64) },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, gap: space[3], borderTopWidth: 1, paddingHorizontal: space[8], paddingTop: space[5], paddingBottom: space[6] },
  time: { color: 'rgba(255,255,255,0.8)' },
})
