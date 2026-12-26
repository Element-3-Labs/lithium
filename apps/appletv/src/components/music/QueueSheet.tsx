import type { Entry } from '@lithium/core'
import { entryLine, entryPoster, formatDuration, queueHeadings } from '@lithium/core'
import { ArrowDown, ArrowUp, Disc3, ListMusic, MicVocal, Play, Trash2, X } from 'lucide-react-native'
import { useRef, useState } from 'react'
import { FlatList, StyleSheet, Text, TVFocusGuideView, useWindowDimensions, View, type ViewInstance } from 'react-native'
import { requestTVFocus } from '@/lib/tvFocus'
import { motion } from '@lithium/tokens'
import Animated, { Easing, FadeIn, FadeOut, SlideInRight, SlideOutRight } from 'react-native-reanimated'
import { Focusable } from '@/components/Focusable'
import { addingToPlaylist, type MenuAction, openMenu, openTitle } from '@/components/ItemMenu'
import { IconButton } from '@/components/player/Controls'
import { Button, Select } from '@/components/ui'
import { useTheme } from '@/lib/artwork'
import { CROSSFADE_LENGTHS, crossfade, setCrossfade } from '@/lib/crossfade'
import { floatingPanel, floatingUi } from '@/lib/floatingUi'
import { useMenuKey } from '@/lib/menuKey'
import { clearUpcoming, jump, move, nowPlaying, playFrom, queue, queuePanel, remove } from '@/lib/queue'
import { colors, px, radius, space, type } from '@/theme'
import { Cover, PreviewTag, QueueButtons } from './MusicBar'

/**
 * The queue in a panel along the right edge (web components/QueuePanel.tsx on wide screens): play any of it, Move up and Move
 * down, remove, Save into a playlist, Clear up next. Holding select on a row opens its menu.
 * shortcut: no "Select" to remove several at once: each row has its Remove.
 */
export function QueueSheet() {
  const state = queue.use()
  const theme = useTheme()
  const { height } = useWindowDimensions()
  const floating = floatingUi.use()
  const [said, setSaid] = useState('')
  const close = () => queuePanel.set(false)
  useMenuKey(() => (close(), true))
  const items = state?.items ?? []
  const upcoming = state ? items.length - state.index - 1 : 0
  // Headings above the person's additions and above what the queue goes on with (web QueuePanel).
  const headings = queueHeadings(state)
  // A row with a heading is that much taller (FlatList's fixed layout).
  const headed = [...headings.keys()]
  const before = (index: number) => headed.filter((i) => i < index).length

  /** Each row's buttons by entry, so the focus can follow a row (web QueuePanel `focusControl`). */
  const controls = useRef(new Map<string, Partial<Record<Act, ViewInstance | null>>>())
  /** Focuses a row's button once drawn; a disabled one (or one not drawn) gives way to its Play. */
  const focusControl = (key: string, act: Act, enabled: boolean) =>
    requestAnimationFrame(() => {
      const row = controls.current.get(key)
      requestTVFocus((enabled && row?.[act]) || row?.play)
    })
  const shift = (entry: Entry, index: number, by: number, act: Act = 'play') => {
    const to = index + by
    if (to < 0 || to >= items.length) return
    move(entry.key, to)
    setSaid(`${entry.item.title} moved to ${to + 1} of ${items.length}.`)
    // The focus follows the row, on the same button (its Play once at an end, or from the menu).
    focusControl(entry.key, act, act === 'up' ? to > 0 : act === 'down' ? to < items.length - 1 : true)
  }
  /** Removes one entry and puts focus on the next one's Remove (or the one before, at the end). */
  const dropOne = (entry: Entry, index: number) => {
    const neighbour = items[index + 1] ?? items[index - 1]
    remove([entry.key])
    setSaid(`${entry.item.title} removed.`)
    if (neighbour) focusControl(neighbour.key, 'remove', true)
  }
  const playHere = (entry: Entry, index: number) => {
    playFrom(index)
    setSaid(index ? `Playing ${entry.item.title}; the ones before it were removed.` : `Playing ${entry.item.title}.`)
  }
  const go = (ref: string) => () => {
    close()
    nowPlaying.set(false)
    openTitle(ref)
  }
  const actionsOf = (entry: Entry, index: number): MenuAction[] => [
    { label: 'Play from here', icon: Play, onSelect: () => playHere(entry, index) },
    { label: 'Play, keeping the ones before', icon: Play, onSelect: () => jump(index) },
    { label: 'Move up', icon: ArrowUp, onSelect: () => shift(entry, index, -1), group: true },
    { label: 'Move down', icon: ArrowDown, onSelect: () => shift(entry, index, 1) },
    { label: 'Remove', icon: Trash2, onSelect: () => dropOne(entry, index) },
    ...(entry.preview
      ? [{ label: 'Go to album', icon: Disc3, onSelect: go(entry.preview.ref), group: true }]
      : entry.albumId
        ? [{ label: 'Go to album', icon: Disc3, onSelect: go(`s-${entry.server}-${entry.albumId}`), group: true }]
        : []),
    ...(entry.artistId ? [{ label: 'Go to artist', icon: MicVocal, onSelect: go(`s-${entry.server}-${entry.artistId}`) }] : []),
  ]
  /** The queue into a playlist (previews can't go in): the songs of the first song's server, where the playlist is. */
  function save() {
    const server = items.find((e) => !e.preview)?.server
    const kept = items.filter((e) => !e.preview && e.server === server)
    if (!server || !kept.length) return
    close()
    addingToPlaylist.set({ server, items: kept.map((e) => ({ id: e.item.id, kind: e.item.kind, title: e.item.title })) })
  }

  if (!state) return null
  return (
    // Along the right edge, full height, as the video player's Settings (Panels `Sheet`) but wider (web QueuePanel: 36rem).
    <Animated.View entering={FadeIn.duration(motion.sheetIn)} exiting={FadeOut.duration(150)} style={[StyleSheet.absoluteFill, { flexDirection: 'row', justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.8)' }]}>
      <Animated.View entering={SlideInRight.duration(motion.sheetIn).easing(Easing.bezier(0.2, 0.8, 0.2, 1))} exiting={SlideOutRight.duration(150)} style={[{ width: px(560), height, overflow: 'hidden', borderLeftWidth: 1, borderColor: theme.border, backgroundColor: colors.surfaceRaisedFlat }, floating && { ...floatingPanel, height: height - 2 * space[3], margin: space[3], borderColor: theme.border }]}>
      <TVFocusGuideView autoFocus trapFocusUp trapFocusDown trapFocusLeft trapFocusRight accessibilityLabel="Queue" style={{ flex: 1 }}>
        <View style={{ gap: space[3], borderBottomWidth: 1, borderColor: theme.border, paddingHorizontal: space[5], paddingTop: space[5], paddingBottom: space[4] }}>
          <Text accessibilityRole="header" style={[type.title, { fontSize: px(20), lineHeight: px(28), color: colors.foreground }]}>
            Queue
          </Text>
          <Text style={[type.bodySm, { color: colors.muted }]}>{upcoming ? `${upcoming} up next` : 'Nothing after this one.'}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[1] }}>
            <QueueButtons />
            <VideoCrossfade />
            <View style={{ flex: 1 }} />
            <Button small ghost label="Save" icon={<ListMusic size={px(16)} color={colors.foreground} />} onPress={save} />
            <Button small ghost label="Clear up next" disabled={!upcoming} icon={<X size={px(16)} color={colors.foreground} />} onPress={() => (clearUpcoming(), setSaid('Up next cleared.'))} />
          </View>
        </View>
        <Text accessibilityLiveRegion="polite" style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }}>
          {said}
        </Text>
        <FlatList
          data={items}
          keyExtractor={(e) => e.key}
          accessibilityLabel="Queue"
          initialScrollIndex={Math.max(0, state.index - 2)}
          getItemLayout={(_, index) => ({ length: ROW + (headings.has(index) ? HEADING : 0), offset: ROW * index + HEADING * before(index), index })}
          contentContainerStyle={{ padding: space[3] }}
          renderItem={({ item: entry, index }) => (
            <View>
            {headings.has(index) && (
              <Text accessibilityRole="header" numberOfLines={1} style={[type.bodySm, { height: HEADING, paddingTop: space[2], paddingHorizontal: space[2], color: colors.muted }]}>
                {headings.get(index)}
              </Text>
            )}
            <QueueRow
              entry={entry}
              index={index}
              now={index === state.index}
              played={index < state.index}
              last={index === items.length - 1}
              register={(act, view) => {
                const row = controls.current.get(entry.key) ?? {}
                row[act] = view
                if (Object.values(row).some(Boolean)) controls.current.set(entry.key, row)
                else controls.current.delete(entry.key)
              }}
              onPlay={() => playHere(entry, index)}
              onShift={(by) => shift(entry, index, by, by < 0 ? 'up' : 'down')}
              onRemove={() => dropOne(entry, index)}
              onMenu={(at) => openMenu(actionsOf(entry, index), at)}
            />
            </View>
          )}
        />
      </TVFocusGuideView>
      </Animated.View>
    </Animated.View>
  )
}

/** A row's buttons. */
type Act = 'play' | 'up' | 'down' | 'remove'

/** A row's height: the 48 px cover, its padding and the gap. */
/** A section's heading above a row. */
const HEADING = px(36)
const ROW = px(48) + 2 * space[1.5] + 2 * space[1.5] + space[1]

function QueueRow({ entry, index, now, played, last, register, onPlay, onShift, onRemove, onMenu }: { entry: Entry; index: number; now: boolean; played: boolean; last: boolean; register: (act: Act, view: ViewInstance | null) => void; onPlay: () => void; onShift: (by: number) => void; onRemove: () => void; onMenu: (at: ViewInstance | null) => void }) {
  const theme = useTheme()
  const self = useRef<ViewInstance | null>(null)
  const line = entryLine(entry)
  const length = entry.item.length ?? 0
  return (
    <View style={{ height: ROW - space[1], marginBottom: space[1], flexDirection: 'row', alignItems: 'center', gap: space[2], borderRadius: radius.lg, paddingVertical: space[1.5], paddingLeft: space[1], paddingRight: space[2], backgroundColor: now ? theme.surfaceRaised : undefined, opacity: played ? 0.6 : 1 }}>
      <Focusable
        ref={(view: ViewInstance | null) => {
          self.current = view
          register('play', view)
        }}
        hasTVPreferredFocus={now}
        accessibilityRole="button"
        accessibilityLabel={`${now ? 'Playing: ' : 'Play from here: '}${entry.item.title}${line ? `, ${line}` : ''}`}
        onPress={onPlay}
        onLongPress={() => onMenu(self.current)}
        radius={radius.md}
        style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: space[3], padding: space[1.5], paddingRight: space[3] }}
      >
        <Cover poster={entryPoster(entry)} size={px(48)} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
            <Text numberOfLines={1} style={[type.body, { flexShrink: 1, fontWeight: '500', color: now ? theme.accent : colors.foreground }]}>
              {entry.item.title}
            </Text>
            {entry.preview && <PreviewTag />}
          </View>
          {line ? <Text numberOfLines={1} style={[type.bodySm, { color: colors.muted }]}>{line}</Text> : null}
        </View>
        {length >= 1 && <Text style={[type.bodySm, { color: colors.muted }]}>{formatDuration(length)}</Text>}
      </Focusable>
      <IconButton ref={(view) => register('up', view)} label={`Move ${entry.item.title} up`} icon={ArrowUp} size={px(32)} iconSize={px(16)} disabled={index === 0} onPress={() => onShift(-1)} />
      <IconButton ref={(view) => register('down', view)} label={`Move ${entry.item.title} down`} icon={ArrowDown} size={px(32)} iconSize={px(16)} disabled={last} onPress={() => onShift(1)} />
      <IconButton ref={(view) => register('remove', view)} label={`Remove ${entry.item.title}`} icon={X} size={px(32)} iconSize={px(16)} onPress={onRemove} />
    </View>
  )
}

/**
 * The videos' crossfade, changed while watching (as in Settings → Playback; web QueuePanel's
 * Crossfade). Only videos: on the Apple TV, songs play one after another.
 */
function VideoCrossfade() {
  const { videos } = crossfade.use()
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2], marginLeft: space[2] }}>
      <Text style={[type.bodySm, { color: colors.muted }]}>Crossfade</Text>
      <Select label="Crossfade between videos" value={String(videos)} options={CROSSFADE_LENGTHS} onChange={(v) => setCrossfade({ videos: Number(v) })} minWidth={px(140)} height={px(36)} />
    </View>
  )
}
