import { type Entry, entryLine, entryPoster, formatDuration } from '@lithium/core'
import { Disc3, MicVocal, Play } from 'lucide-react-native'
import { useEffect, useRef } from 'react'
import { FlatList, Text, View, type ViewInstance } from 'react-native'
import { useReducedMotion } from 'react-native-reanimated'
import { Focusable } from '@/components/Focusable'
import { type MenuAction, openMenu, openTitle } from '@/components/ItemMenu'
import { useTheme } from '@/lib/artwork'
import { jump, nowPlaying } from '@/lib/queue'
import { colors, layout, px, radius, space, type } from '@/theme'
import { Cover, PreviewTag } from './MusicBar'

/** A row's height, and the playing one's. */
const ROW = px(64)
const NOW = px(96)
/** Room for a row's focus ring. */
const RING = layout.ring + layout.ringOffset

/**
 * The queue in the cover's square (web player/QueueCover.tsx): the playing song large, the one before
 * it above, the next ones under it. OK plays a song, those before it kept; on the playing one, it
 * pauses. The list slides to each new song.
 */
export function QueueCover({ items, index, height, paused, onToggle }: { items: Entry[]; index: number; height: number; paused: boolean; onToggle: () => void }) {
  const list = useRef<FlatList<Entry>>(null)
  const still = useReducedMotion()
  const top = Math.max(0, index - 1)
  const playing = items[index]?.key
  const opened = useRef(false)
  useEffect(() => {
    // Opened there already (initialScrollIndex).
    if (opened.current) list.current?.scrollToOffset({ offset: ROW * top, animated: !still })
    opened.current = true
  }, [playing, top, still])
  return (
    <FlatList
      ref={list}
      data={items}
      style={{ height, flexGrow: 0 }}
      keyExtractor={(entry) => entry.key}
      accessibilityLabel="Queue"
      showsVerticalScrollIndicator={false}
      initialScrollIndex={top}
      getItemLayout={(_, at) => ({ length: at === index ? NOW : ROW, offset: ROW * at + (at > index ? NOW - ROW : 0), index: at })}
      extraData={`${index} ${paused}`}
      renderItem={({ item: entry, index: at }) => <Row entry={entry} now={at === index} played={at < index} paused={paused} onPress={() => (at === index ? onToggle() : jump(at))} />}
      ListFooterComponent={index === items.length - 1 ? <Text style={[type.bodySm, { color: colors.muted, padding: space[4] }]}>Nothing after this one.</Text> : undefined}
    />
  )
}

function Row({ entry, now, played, paused, onPress }: { entry: Entry; now: boolean; played: boolean; paused: boolean; onPress: () => void }) {
  const theme = useTheme()
  const self = useRef<ViewInstance | null>(null)
  const line = entryLine(entry)
  const length = entry.item.length ?? 0
  const go = (ref: string) => () => (nowPlaying.set(false), openTitle(ref))
  const album = entry.preview ? entry.preview.ref : entry.albumId ? `s-${entry.server}-${entry.albumId}` : null
  const actions: MenuAction[] = [
    ...(album ? [{ label: 'Go to album', icon: Disc3, onSelect: go(album) }] : []),
    ...(entry.artistId ? [{ label: 'Go to artist', icon: MicVocal, onSelect: go(`s-${entry.server}-${entry.artistId}`) }] : []),
  ]
  return (
    <View style={{ height: now ? NOW : ROW, paddingHorizontal: RING, paddingVertical: RING / 2, opacity: played ? 0.6 : 1 }}>
      <Focusable
        ref={self}
        accessibilityRole="button"
        accessibilityLabel={`${now && !paused ? 'Pause' : 'Play'} ${entry.item.title}${line ? `, ${line}` : ''}`}
        accessibilityState={{ selected: now }}
        onPress={onPress}
        onLongPress={actions.length ? () => openMenu(actions, self.current) : undefined}
        radius={radius.md}
        style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space[3], paddingHorizontal: space[2], backgroundColor: now ? theme.surfaceRaised : undefined }}
      >
        <View>
          <Cover poster={entryPoster(entry)} size={px(now ? 80 : 48)} />
          {now && paused && (
            <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md, backgroundColor: 'rgba(0,0,0,0.55)' }}>
              <Play size={px(24)} color="#fff" fill="#fff" />
            </View>
          )}
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
            <Text numberOfLines={1} style={[now ? type.bodyLg : type.body, { flexShrink: 1, fontWeight: now ? '600' : '500', color: colors.foreground }]}>
              {entry.item.title}
            </Text>
            {entry.preview && <PreviewTag />}
          </View>
          {line ? <Text numberOfLines={1} style={[type.bodySm, { color: colors.muted }]}>{line}</Text> : null}
        </View>
        {length >= 1 && <Text style={[type.bodySm, { color: colors.muted }]}>{formatDuration(length)}</Text>}
      </Focusable>
    </View>
  )
}
