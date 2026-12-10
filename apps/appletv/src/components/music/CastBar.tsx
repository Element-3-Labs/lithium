import { entryPoster, formatDuration } from '@lithium/core'
import { flatten } from '@lithium/tokens'
import { Cast, ListMusic, SkipBack, SkipForward, X } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { Focusable } from '@/components/Focusable'
import { openTitle } from '@/components/ItemMenu'
import { IconButton } from '@/components/player/Controls'
import { Scrubber } from '@/components/player/Scrubber'
import { Button, Dialog } from '@/components/ui'
import { useTheme } from '@/lib/artwork'
import { floatingPanel, floatingUi } from '@/lib/floatingUi'
import { type CastControl, casting, control, livePosition, SILENT_AFTER, stopCasting } from '@/lib/cast'
import { failed } from '@/lib/queue'
import { colors, px, radius, space, type, withAlpha } from '@/theme'
import { Cover, PlayButton } from './MusicBar'

const send = (command: CastControl) => void control(command).catch((e: Error) => failed(e))

/**
 * The remote for the music this TV cast to a speaker (web components/CastBar.tsx in TV mode): the song,
 * where it plays (or that the speaker isn't answering), Previous, Play and Next, the timeline, the
 * speaker's queue (pick a track to play it there), and Stop.
 * shortcut: no volume: the web's slider would need a focusable stepper on the TV.
 */
export function CastBar() {
  const now = casting.use()
  const theme = useTheme()
  const [clock, setClock] = useState(() => Date.now())
  const [showQueue, setShowQueue] = useState(false)
  useEffect(() => {
    if (!now) return
    const timer = setInterval(() => setClock(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [!!now])
  if (!now) return null

  const { state, receiver, item, queue: tracks } = now
  const entry = tracks.entries[tracks.index]
  const silent = clock - now.heard > SILENT_AFTER
  const position = state ? livePosition(state, now.heard, clock) : 0
  const duration = state?.duration ?? 0
  const paused = state?.paused ?? true
  const status = silent ? `${receiver.name} isn’t answering.` : state ? `On ${receiver.name}` : `Starting on ${receiver.name}…`
  const open = (id: number | null | undefined) => (entry && id != null ? () => openTitle(`s-${entry.server}-${id}`) : undefined)

  return (
    <View accessibilityLabel={`Playing on ${receiver.name}: ${item.title}`} style={[{ borderTopWidth: 1, borderColor: theme.border, backgroundColor: withAlpha(flatten(theme.surface, theme.background), 0.95) }, floatingUi.use() && floatingPanel]}>
      <View style={{ width: '100%', maxWidth: 1600, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: space[5], paddingHorizontal: space[8], paddingVertical: space[3] }}>
        <View style={{ width: px(256), flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
          <Cover poster={entry ? entryPoster(entry) : item.poster_url} size={px(48)} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Name label={item.title} onOpen={open(entry?.albumId)} style={[type.body, { flexShrink: 1, fontWeight: '500', color: colors.foreground }]} />
              {entry?.artist ? (
                <>
                  <Text style={[type.bodySm, { color: colors.muted }]}> · </Text>
                  <Name label={entry.artist} onOpen={open(entry.artistId)} style={[type.bodySm, { flexShrink: 1, color: colors.muted }]} />
                </>
              ) : null}
            </View>
            <View accessibilityRole="text" accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: space[1.5] }}>
              <Cast size={px(14)} color={silent ? colors.danger : colors.muted} />
              <Text numberOfLines={1} style={[type.bodySm, { flexShrink: 1, color: silent ? colors.danger : colors.muted }]}>
                {status}
              </Text>
            </View>
          </View>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[1] }}>
          <IconButton label="Previous track" icon={SkipBack} disabled={silent} onPress={() => send({ action: 'previous' })} />
          <PlayButton title={item.title} paused={paused} disabled={!state || silent} size={px(44)} iconSize={px(20)} onPress={() => send({ action: paused ? 'play' : 'pause' })} />
          <IconButton label="Next track" icon={SkipForward} disabled={silent || tracks.index >= tracks.entries.length - 1} onPress={() => send({ action: 'next' })} />
        </View>
        <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
          <Text style={[type.bodySm, { color: colors.muted }]}>{formatDuration(position)}</Text>
          <View style={{ flex: 1 }}>
            <Scrubber position={position} duration={duration} buffered={[]} pending={null} onSeek={(seconds) => send({ action: 'seek', value: Math.max(0, seconds) })} />
          </View>
          <Text style={[type.bodySm, { color: colors.muted }]}>{formatDuration(duration)}</Text>
        </View>
        <View style={{ marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: space[1] }}>
          <IconButton label="Queue" icon={ListMusic} onPress={() => setShowQueue(true)} />
          {silent ? (
            <Button label="Stop" accessibilityLabel={`Stop playing on ${receiver.name}`} icon={<X size={px(16)} color={colors.foreground} />} onPress={() => void stopCasting()} />
          ) : (
            <IconButton label={`Stop playing on ${receiver.name}`} icon={X} onPress={() => void stopCasting()} />
          )}
        </View>
      </View>
      <Dialog open={showQueue} onClose={() => setShowQueue(false)} title={`Queue on ${receiver.name}`} description="Pick a track to play it there.">
        <View style={{ gap: space[0.5] }}>
          {tracks.entries.map((e, n) => (
            <Focusable
              key={`${e.key}-${n}`}
              hasTVPreferredFocus={n === tracks.index}
              accessibilityRole="button"
              accessibilityLabel={e.item.title}
              accessibilityState={{ selected: n === tracks.index }}
              onPress={() => {
                setShowQueue(false)
                if (n !== tracks.index) send({ action: 'jump', value: n })
              }}
              radius={radius.md}
              style={{ flexDirection: 'row', alignItems: 'center', gap: space[3], paddingHorizontal: space[3], paddingVertical: space[2] }}
            >
              <Text style={[type.bodySm, { width: space[6], textAlign: 'right', color: colors.muted }]}>{n + 1}</Text>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} style={[type.body, { fontWeight: '500', color: n === tracks.index ? theme.accent : colors.foreground }]}>
                  {e.item.title}
                </Text>
                {e.artist ? <Text numberOfLines={1} style={[type.bodySm, { color: colors.muted }]}>{e.artist}</Text> : null}
              </View>
            </Focusable>
          ))}
        </View>
      </Dialog>
    </View>
  )
}

/** A name that opens its page when its id is known. */
function Name({ label, onOpen, style }: { label: string; onOpen?: () => void; style: object }) {
  if (!onOpen)
    return (
      <Text numberOfLines={1} style={style}>
        {label}
      </Text>
    )
  return (
    <Focusable accessibilityRole="link" accessibilityLabel={label} onPress={onOpen} style={{ flexShrink: 1 }}>
      {({ focused }) => (
        <Text numberOfLines={1} style={[style, focused && { textDecorationLine: 'underline' }]}>
          {label}
        </Text>
      )}
    </Focusable>
  )
}
