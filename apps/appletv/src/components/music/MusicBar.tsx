import { currentEntry, formatDuration, type Repeat as RepeatMode } from '@lithium/core'
import { flatten } from '@lithium/tokens'
import { ChevronUp, ListMusic, Music, Pause, Play, Radio, Repeat, Repeat1, Shuffle, SkipBack, SkipForward, X } from 'lucide-react-native'
import { createRef, Fragment, type ReactNode, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Text, TVFocusGuideView, View, type ViewInstance } from 'react-native'
import { requestTVFocus } from '@/lib/tvFocus'
import { AuthImage } from '@/components/AuthImage'
import { Focusable } from '@/components/Focusable'
import { IconButton } from '@/components/player/Controls'
import { Scrubber } from '@/components/player/Scrubber'
import { useTheme } from '@/lib/artwork'
import { floatingPanel, floatingUi } from '@/lib/floatingUi'
import { queue, queuePanel, setRepeat, shuffleQueue, unshuffleQueue } from '@/lib/queue'
import { colors, px, radius, space, type, withAlpha } from '@/theme'

/** A name under the title that opens its page (the artist, the album). */
export type NameLink = { name: string; onOpen: () => void }

/** What the bar and the full-screen player show and do (web MusicBarProps, without the volume: the TV's remote sets it). */
export type MusicBarProps = {
  /** What tells one play from the next: at another, the seekbar goes to its place rather than jump there. */
  songKey?: string
  title: string
  poster?: string | null
  links?: NameLink[]
  subtitle?: string
  /** Before the names: what the queue plays ("Radio · Jazz"). */
  source?: string
  /** A live station (web StationBar): the LIVE tag, Previous and Next station, no timeline. */
  live?: boolean
  /** A 30-second store preview: the PREVIEW tag. */
  preview?: boolean
  paused: boolean
  loading?: boolean
  /** In place of the timeline: what went wrong, and a way to try again. */
  error?: ReactNode
  /** No timeline (the queue put away). */
  timeline?: boolean
  position: number
  duration: number
  buffered: { start: number; end: number }[]
  onPrevious?: () => void
  onToggle: () => void
  onNext?: () => void
  onSeek: (seconds: number) => void
  onClose: () => void
  closeLabel: string
  /** Opens the full-screen player (the title does). */
  onExpand?: () => void
  /** Beside the queue's buttons: Play on… (speakers). */
  actions?: ReactNode
}

const REPEAT_NEXT: Record<RepeatMode, RepeatMode> = { off: 'all', all: 'one', one: 'off' }
const REPEAT_LABEL: Record<RepeatMode, string> = { off: 'Repeat: off', all: 'Repeat: the whole queue', one: 'Repeat: this one' }

/** Repeat, shuffle and the queue sheet (web QueueButtons): in the bar, the full player and the sheet. */
export function QueueButtons() {
  const state = queue.use()
  // A live station never ends: repeat, shuffle and the queue mean nothing for it (Previous and Next station stay).
  if (!state || currentEntry(state)?.item.kind === 'station') return null
  const shuffled = !!state.original
  // A radio is endless and picks its own order: no shuffle or repeat, the queue stays.
  if (state.radio) return <IconButton label="Queue" icon={ListMusic} onPress={() => queuePanel.set(true)} />
  return (
    <>
      <IconButton label={shuffled ? 'Unshuffle the queue' : 'Shuffle the queue'} icon={Shuffle} active={shuffled} onPress={() => (shuffled ? unshuffleQueue() : shuffleQueue())} />
      <IconButton label={REPEAT_LABEL[state.repeat]} icon={state.repeat === 'one' ? Repeat1 : Repeat} active={state.repeat !== 'off'} onPress={() => setRepeat(REPEAT_NEXT[state.repeat])} />
      <IconButton label="Queue" icon={ListMusic} onPress={() => queuePanel.set(true)} />
    </>
  )
}

/**
 * The album's cover, a note under it where there is none (web: size-12, rounded-md, raised); with
 * `expand`, the chevron over it that says the full-screen player comes up from here.
 */
export function Cover({ poster, size, rounded = radius.md, live, expand, onFail }: { poster?: string | null; size: number; rounded?: number; live?: boolean; expand?: boolean; onFail?: () => void }) {
  const theme = useTheme()
  const Icon = live ? Radio : Music
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', borderRadius: rounded, backgroundColor: theme.surfaceRaised }}>
      <Icon size={size / 2.4} color={colors.muted} />
      {poster ? <AuthImage path={poster} width={size} onFail={onFail} style={{ position: 'absolute', width: size, height: size }} /> : null}
      {expand && (
        <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.55)' }}>
          <ChevronUp size={px(24)} strokeWidth={2.5} color="#fff" />
        </View>
      )}
    </View>
  )
}

/** "Artist · Album", each opening its page, after what plays (`source`); else the plain line. */
export function Names({ links, subtitle, source, style }: { links?: NameLink[]; subtitle?: string; source?: string; style: object }) {
  if (!links?.length) {
    const line = [source, subtitle].filter(Boolean).join(' · ')
    return line ? <Text numberOfLines={1} style={style}>{line}</Text> : null
  }
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', overflow: 'hidden' }}>
      {source ? <Text numberOfLines={1} style={[style, { flexShrink: 1, color: withAlpha(colors.foreground, 0.8) }]}>{source}</Text> : null}
      {links.map((part, index) => (
        <Fragment key={part.name + index}>
          {(index > 0 || !!source) && <Text style={style}> · </Text>}
          <Focusable accessibilityRole="link" accessibilityLabel={part.name} onPress={part.onOpen}>
            {({ focused }) => <Text numberOfLines={1} style={[style, focused && { color: colors.foreground, textDecorationLine: 'underline' }]}>{part.name}</Text>}
          </Focusable>
        </Fragment>
      ))}
    </View>
  )
}

/** The music bar's Play/Pause: holding Down anywhere brings the focus here (MusicPlayer). */
export const barPlay = createRef<ViewInstance>()
/** The bar's Play/Pause had the focus as its song's bar went (the next song's bar takes it back). */
let barPlayHadFocus = false

/**
 * The round Play/Pause, a spinner in it while loading (web: size-11 in the bar, size-16 full screen):
 * one button throughout, so the focus stays on it. `bar`: the music bar's, which keeps the focus
 * from one song's bar to the next.
 */
export function PlayButton({ title, paused, loading, disabled, size, iconSize, autoFocus, bar, onPress }: { title: string; paused: boolean; loading?: boolean; disabled?: boolean; size: number; iconSize: number; autoFocus?: boolean; bar?: boolean; onPress: () => void }) {
  const theme = useTheme()
  const focused = useRef(false)
  useEffect(() => {
    if (!bar) return
    if (barPlayHadFocus) requestTVFocus(barPlay.current)
    barPlayHadFocus = false
    return () => void (barPlayHadFocus = focused.current)
  }, [bar])
  const spinning = loading && !disabled
  const Icon = paused ? Play : Pause
  return (
    <Focusable
      ref={bar ? barPlay : undefined}
      accessibilityRole="button"
      accessibilityLabel={spinning ? `Loading ${title}` : paused ? `Play ${title}` : `Pause ${title}`}
      accessibilityState={disabled ? { disabled } : undefined}
      hasTVPreferredFocus={autoFocus}
      focusable={!disabled}
      disabled={disabled}
      onFocus={() => void (focused.current = true)}
      onBlur={() => void (focused.current = false)}
      onPress={onPress}
      radius={size / 2}
      style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.accent, opacity: disabled ? 0.5 : 1 }}
    >
      {spinning ? <ActivityIndicator color={theme.accentForeground} /> : <Icon size={iconSize} color={theme.accentForeground} fill={theme.accentForeground} />}
    </Focusable>
  )
}

/**
 * The music player along the bottom of the main column (web components/player/MusicBar.tsx in TV
 * mode): the song (its title opens the full-screen player, the names their pages), Previous, Play and
 * Next, the timeline, the queue's buttons, and Stop. Pages stay usable above it; Down reaches it.
 * shortcut: no song card on focus (its facts are in the full player's "About this song"), and no
 * volume: the TV's remote sets it.
 */
export function MusicBar(props: MusicBarProps) {
  const theme = useTheme()
  const { title, paused, position, duration, live } = props
  const timeline = (props.timeline ?? true) && !live
  const [expandFocused, setExpandFocused] = useState(false)
  return (
    <View accessibilityLabel={`Now playing: ${title}`} style={[{ borderTopWidth: 1, borderColor: theme.border, backgroundColor: withAlpha(flatten(theme.surface, theme.background), 0.95) }, floatingUi.use() && floatingPanel]}>
      {/* Left and Right stay in the bar (the sidebar is beside it). */}
      <TVFocusGuideView trapFocusLeft trapFocusRight style={{ width: '100%', maxWidth: 1600, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: space[5], paddingHorizontal: space[8], paddingVertical: space[3] }}>
        <View style={{ width: px(256), flexDirection: 'row', alignItems: 'center', gap: space[3], flex: timeline ? undefined : 1 }}>
          <Cover poster={props.poster} size={px(48)} live={live} expand={!!props.onExpand && expandFocused} />
          <View style={{ flex: 1, minWidth: 0 }}>
            {props.onExpand ? (
              <Focusable accessibilityRole="button" accessibilityLabel={title} accessibilityHint="Shows the player full screen" onFocus={() => setExpandFocused(true)} onBlur={() => setExpandFocused(false)} onPress={props.onExpand} style={{ alignSelf: 'flex-start', maxWidth: '100%' }}>
                {({ focused }) => <Text numberOfLines={1} style={[type.body, { fontWeight: '500', color: colors.foreground }, focused && { textDecorationLine: 'underline' }]}>{title}</Text>}
              </Focusable>
            ) : (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
                <Text numberOfLines={1} style={[type.body, { flexShrink: 1, fontWeight: '500', color: colors.foreground }]}>
                  {title}
                </Text>
                {live && <LiveTag />}
                {props.preview && <PreviewTag />}
              </View>
            )}
            <Names links={props.links} subtitle={props.subtitle} source={props.source} style={[type.bodySm, { color: colors.muted }]} />
          </View>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[1] }}>
          {(timeline || live) && <IconButton label={live ? 'Previous station' : 'Previous track'} icon={SkipBack} fill disabled={!props.onPrevious} onPress={() => props.onPrevious?.()} />}
          <PlayButton bar title={title} paused={paused} loading={props.loading} disabled={!!props.error} size={px(44)} iconSize={px(20)} onPress={props.onToggle} />
          <IconButton label={live ? 'Next station' : timeline ? 'Next track' : 'Next'} icon={SkipForward} fill disabled={!props.onNext} onPress={() => props.onNext?.()} />
        </View>
        {live ? (
          <View accessibilityRole={props.error ? 'alert' : undefined} style={{ flex: 1, minWidth: 0 }}>
            {props.error}
          </View>
        ) : !timeline ? null : props.error ? (
          <View accessibilityRole="alert" style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
            {props.error}
          </View>
        ) : (
          <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
            <Text style={[type.bodySm, { color: colors.muted }]}>{formatDuration(position)}</Text>
            <View style={{ flex: 1 }}>
              <Scrubber position={position} duration={duration} buffered={props.buffered} pending={null} onSeek={props.onSeek} glide={props.songKey == null ? undefined : { place: 'bar', song: props.songKey }} />
            </View>
            <Text style={[type.bodySm, { color: colors.muted }]}>{formatDuration(duration)}</Text>
          </View>
        )}
        <View style={{ marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: space[1] }}>
          <QueueButtons />
          {props.actions}
          <IconButton label={props.closeLabel} icon={X} onPress={props.onClose} />
        </View>
      </TVFocusGuideView>
    </View>
  )
}

/** Marks a live radio station in the bar (web LiveTag). */
export function LiveTag() {
  const theme = useTheme()
  return (
    <Text style={[type.label, { borderRadius: radius.sm - 2, paddingHorizontal: space[1], fontSize: px(11.2), lineHeight: px(16), fontWeight: '500', overflow: 'hidden', color: theme.accentForeground, backgroundColor: theme.accent, textTransform: 'uppercase' }]}>Live</Text>
  )
}

/** Marks a 30-second store preview (web PreviewTag): in the bar and the queue. */
export function PreviewTag() {
  return (
    <Text style={[type.label, { borderWidth: 1, borderColor: colors.muted, borderRadius: radius.sm - 2, paddingHorizontal: space[1], fontSize: px(11.2), lineHeight: px(16), color: colors.muted, textTransform: 'uppercase' }]}>Preview</Text>
  )
}
