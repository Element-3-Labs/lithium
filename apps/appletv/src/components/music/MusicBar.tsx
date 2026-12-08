import { formatDuration, type Repeat as RepeatMode } from '@lithium/core'
import { flatten } from '@lithium/tokens'
import { ListMusic, Music, Pause, Play, Repeat, Repeat1, Shuffle, SkipBack, SkipForward, X } from 'lucide-react-native'
import { Fragment, type ReactNode } from 'react'
import { ActivityIndicator, Text, View } from 'react-native'
import { AuthImage } from '@/components/AuthImage'
import { Focusable } from '@/components/Focusable'
import { IconButton } from '@/components/player/Controls'
import { Scrubber } from '@/components/player/Scrubber'
import { useTheme } from '@/lib/artwork'
import { queue, queuePanel, setRepeat, shuffleQueue, unshuffleQueue } from '@/lib/queue'
import { colors, px, radius, space, type, withAlpha } from '@/theme'

/** A name under the title that opens its page (the artist, the album). */
export type NameLink = { name: string; onOpen: () => void }

/** What the bar and the full-screen player show and do (web MusicBarProps, without the volume: the TV's remote sets it). */
export type MusicBarProps = {
  title: string
  poster?: string | null
  links?: NameLink[]
  subtitle?: string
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
}

const REPEAT_NEXT: Record<RepeatMode, RepeatMode> = { off: 'all', all: 'one', one: 'off' }
const REPEAT_LABEL: Record<RepeatMode, string> = { off: 'Repeat: off', all: 'Repeat: the whole queue', one: 'Repeat: this one' }

/** Repeat, shuffle and the queue sheet (web QueueButtons): in the bar, the full player and the sheet. */
export function QueueButtons() {
  const state = queue.use()
  if (!state) return null
  const shuffled = !!state.original
  return (
    <>
      <IconButton label={shuffled ? 'Unshuffle the queue' : 'Shuffle the queue'} icon={Shuffle} active={shuffled} onPress={() => (shuffled ? unshuffleQueue() : shuffleQueue())} />
      <IconButton label={REPEAT_LABEL[state.repeat]} icon={state.repeat === 'one' ? Repeat1 : Repeat} active={state.repeat !== 'off'} onPress={() => setRepeat(REPEAT_NEXT[state.repeat])} />
      <IconButton label="Queue" icon={ListMusic} onPress={() => queuePanel.set(true)} />
    </>
  )
}

/** The album's cover, a note under it where there is none (web: size-12, rounded-md, raised). */
export function Cover({ poster, size, rounded = radius.md }: { poster?: string | null; size: number; rounded?: number }) {
  const theme = useTheme()
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', borderRadius: rounded, backgroundColor: theme.surfaceRaised }}>
      <Music size={size / 2.4} color={colors.muted} />
      {poster ? <AuthImage path={poster} width={size} style={{ position: 'absolute', width: size, height: size }} /> : null}
    </View>
  )
}

/** "Artist · Album", each opening its page; else the plain line. */
export function Names({ links, subtitle, style }: { links?: NameLink[]; subtitle?: string; style: object }) {
  if (!links?.length) return subtitle ? <Text numberOfLines={1} style={style}>{subtitle}</Text> : null
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' }}>
      {links.map((part, index) => (
        <Fragment key={part.name + index}>
          {index > 0 && <Text style={style}> · </Text>}
          <Focusable accessibilityRole="link" accessibilityLabel={part.name} onPress={part.onOpen}>
            {({ focused }) => <Text numberOfLines={1} style={[style, focused && { color: colors.foreground, textDecorationLine: 'underline' }]}>{part.name}</Text>}
          </Focusable>
        </Fragment>
      ))}
    </View>
  )
}

/** The round Play/Pause, a spinner while loading (web: size-11 in the bar, size-16 full screen). */
export function PlayButton({ title, paused, loading, disabled, size, iconSize, autoFocus, onPress }: { title: string; paused: boolean; loading?: boolean; disabled?: boolean; size: number; iconSize: number; autoFocus?: boolean; onPress: () => void }) {
  const theme = useTheme()
  if (loading && !disabled)
    return (
      <Focusable accessibilityRole="button" accessibilityLabel={`Loading ${title}`} hasTVPreferredFocus={autoFocus} radius={size / 2} onPress={() => {}} style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.accent }}>
        <ActivityIndicator color={theme.accentForeground} />
      </Focusable>
    )
  return <IconButton primary fill label={paused ? `Play ${title}` : `Pause ${title}`} icon={paused ? Play : Pause} size={size} iconSize={iconSize} disabled={disabled} autoFocus={autoFocus} onPress={onPress} />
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
  const { title, paused, position, duration, timeline = true } = props
  return (
    <View accessibilityLabel={`Now playing: ${title}`} style={{ borderTopWidth: 1, borderColor: theme.border, backgroundColor: withAlpha(flatten(theme.surface, theme.background), 0.95) }}>
      <View style={{ width: '100%', maxWidth: 1600, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: space[5], paddingHorizontal: space[8], paddingVertical: space[3] }}>
        <View style={{ width: px(256), flexDirection: 'row', alignItems: 'center', gap: space[3], flex: timeline ? undefined : 1 }}>
          <Cover poster={props.poster} size={px(48)} />
          <View style={{ flex: 1, minWidth: 0 }}>
            {props.onExpand ? (
              <Focusable accessibilityRole="button" accessibilityLabel={title} accessibilityHint="Shows the player full screen" onPress={props.onExpand} style={{ alignSelf: 'flex-start', maxWidth: '100%' }}>
                {({ focused }) => <Text numberOfLines={1} style={[type.body, { fontWeight: '500', color: colors.foreground }, focused && { textDecorationLine: 'underline' }]}>{title}</Text>}
              </Focusable>
            ) : (
              <Text numberOfLines={1} style={[type.body, { fontWeight: '500', color: colors.foreground }]}>
                {title}
              </Text>
            )}
            <Names links={props.links} subtitle={props.subtitle} style={[type.bodySm, { color: colors.muted }]} />
          </View>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[1] }}>
          {timeline && <IconButton label="Previous track" icon={SkipBack} fill disabled={!props.onPrevious} onPress={() => props.onPrevious?.()} />}
          <PlayButton title={title} paused={paused} loading={props.loading} disabled={!!props.error} size={px(44)} iconSize={px(20)} onPress={props.onToggle} />
          <IconButton label={timeline ? 'Next track' : 'Next'} icon={SkipForward} fill disabled={!props.onNext} onPress={() => props.onNext?.()} />
        </View>
        {!timeline ? null : props.error ? (
          <View accessibilityRole="alert" style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
            {props.error}
          </View>
        ) : (
          <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
            <Text style={[type.bodySm, { color: colors.muted }]}>{formatDuration(position)}</Text>
            <View style={{ flex: 1 }}>
              <Scrubber position={position} duration={duration} buffered={props.buffered} pending={null} onSeek={props.onSeek} />
            </View>
            <Text style={[type.bodySm, { color: colors.muted }]}>{formatDuration(duration)}</Text>
          </View>
        )}
        <View style={{ marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: space[1] }}>
          <QueueButtons />
          <IconButton label={props.closeLabel} icon={X} onPress={props.onClose} />
        </View>
      </View>
    </View>
  )
}
