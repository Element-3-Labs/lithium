import type { ApiClient, Schemas } from '@lithium/api-client'
import { builtinKinds, type Entry, isMusic, isQueueable, mediaKind, SOUND_KINDS, unwrap } from '@lithium/core'
import { type Href, router } from 'expo-router'
import { Check, Clock, Disc3, Ellipsis, Eye, EyeOff, Heart, LibraryBig, ListEnd, ListMusic, ListPlus, type LucideIcon, MicVocal, Play, Radio, RotateCcw, Shuffle, Tv } from 'lucide-react-native'
import { Fragment, useRef, useState } from 'react'
import { Modal, Text, TVFocusGuideView, useWindowDimensions, View, type ViewInstance } from 'react-native'
import { useReducedMotion } from 'react-native-reanimated'
import { useTheme } from '@/lib/artwork'
import { builtinEntry, toggleBuiltin } from '@/lib/builtins'
import { libraryName, shownLibrary } from '@/lib/libraries'
import { addToQueue, failed, notice, playableOf, playNext, playNow, startRadio } from '@/lib/queue'
import { createStore } from '@/lib/store'
import { soundActions } from '@/lib/sonic'
import { colors, px, radius, space, type } from '@/theme'
import { Focusable } from './Focusable'
import { copyActions } from './CopyToServer'
import { linkActions } from './ShareLink'
import { mediaInfoAction } from './MediaInfo'
import { Button } from './ui'

type Item = Schemas['Item']

/** One action of an item's menu; `group` starts a new section (web components/ItemMenu.tsx). */
export type MenuAction = { label: string; icon?: LucideIcon; onSelect: () => void; group?: boolean; disabled?: boolean }

/** Where a menu opens: under its button (from its left edge), or over a tile. */
type Anchor = { x: number; y: number; width: number; height: number }
const open = createStore<{ actions: MenuAction[]; anchor: Anchor } | null>(null)
/** Bumped when a menu marks something watched or not: Home reloads Continue watching (web `noteWatchState`). */
export const watchChanged = createStore(0)
/** A playlist for these items is being picked ("Add to playlist…", AddToPlaylist.tsx). */
export const addingToPlaylist = createStore<{ server: string; items: Pick<Item, 'id' | 'kind' | 'title'>[] } | null>(null)

/** Opens `actions` by the view `at` (a ref's measured window frame). */
export function openMenu(actions: MenuAction[], at: ViewInstance | null) {
  if (!actions.length || !at) return
  at.measureInWindow((x, y, width, height) => open.set({ actions, anchor: { x, y, width, height } }))
}

/** The menu, drawn once in the shell: the web's dropdown (w-60, raised, p-1), focus kept inside, Menu closes it. */
export function ItemMenuHost() {
  const current = open.use()
  // Kept while the menu fades out: the Modal stays mounted so its dismissal runs the action.
  const last = useRef(current)
  if (current) last.current = current
  const menu = last.current
  const theme = useTheme()
  const still = useReducedMotion()
  const { width, height } = useWindowDimensions()
  // The menu grows to fit its rows (web 8e4a170d): placed from its measured width once drawn.
  const [drawn, setDrawn] = useState(px(240))
  // The action runs once the menu is gone: a page or dialog opened under it couldn't take the focus.
  const chosen = useRef<(() => void) | null>(null)
  const run = () => {
    chosen.current?.()
    chosen.current = null
  }
  if (!menu) return null
  const w = Math.max(px(240), drawn)
  const row = type.bodySm.lineHeight! + 2 * space[1.5]
  const tall = menu.actions.length * row + menu.actions.filter((a, i) => a.group && i > 0).length * (space[2] + 1) + 2 * space[1]
  const below = menu.anchor.y + menu.anchor.height + space[1]
  const top = below + tall <= height - space[4] ? below : Math.max(space[4], menu.anchor.y - tall - space[1])
  const left = Math.min(menu.anchor.x, width - w - space[4])
  return (
    <Modal transparent visible={!!current} animationType={still ? 'none' : 'fade'} onRequestClose={() => open.set(null)} onDismiss={run}>
      <TVFocusGuideView
        autoFocus
        trapFocusUp
        trapFocusDown
        trapFocusLeft
        trapFocusRight
        accessibilityLabel="More actions"
        onLayout={(e) => setDrawn(e.nativeEvent.layout.width)}
        style={{ position: 'absolute', left, top, minWidth: px(240), maxWidth: width - 2 * space[4], borderRadius: radius.md, borderWidth: 1, borderColor: theme.border, backgroundColor: colors.surfaceRaisedFlat, padding: space[1], boxShadow: '0 4px 6px -1px rgba(0,0,0,0.1), 0 2px 4px -2px rgba(0,0,0,0.1)' }}
      >
        {menu.actions.map((action, i) => (
          <Fragment key={action.label}>
            {action.group && i > 0 && <View style={{ height: 1, marginHorizontal: -space[1], marginVertical: space[1], backgroundColor: theme.border }} />}
            <MenuItem
              icon={action.icon}
              label={action.label}
              first={i === menu.actions.findIndex((a) => !a.disabled)}
              disabled={action.disabled}
              onPress={() => {
                chosen.current = action.onSelect
                open.set(null)
              }}
            />
          </Fragment>
        ))}
      </TVFocusGuideView>
    </Modal>
  )
}

/** A menu row (web ui/dropdown-menu): no ring, a light fill when focused. */
export function MenuItem({ icon: Icon, label, count, first, color, disabled, onPress }: { icon?: LucideIcon; label: string; count?: number; first?: boolean; color?: string; disabled?: boolean; onPress: () => void }) {
  return (
    <Focusable ring={false} hasTVPreferredFocus={first} disabled={disabled} accessibilityRole="button" accessibilityLabel={label} accessibilityState={disabled ? { disabled } : undefined} onPress={disabled ? undefined : onPress} radius={radius.sm} style={disabled ? { opacity: 0.5 } : undefined}>
      {({ focused }) => (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2], paddingHorizontal: space[2], paddingVertical: space[1.5], borderRadius: radius.sm, backgroundColor: focused ? colors.foreground15 : undefined }}>
          {Icon && <Icon size={px(16)} color={color ?? colors.muted} />}
          {/* One line: the menu widens to fit it (up to the screen's width). */}
          <Text numberOfLines={1} style={[type.bodySm, { flexGrow: 1, flexShrink: 1, color: color ?? colors.foreground }]}>
            {label}
          </Text>
          {count !== undefined && <Text style={[type.bodySm, { color: colors.muted }]}>{count}</Text>}
        </View>
      )}
    </Focusable>
  )
}

/** The header's "⋯" (web ItemMenuButton size lg): a secondary button, its menu under it. */
export function ItemMenuButton({ actions, label = 'More actions' }: { actions: MenuAction[]; label?: string }) {
  const at = useRef<ViewInstance>(null)
  if (!actions.length) return null
  return (
    <View ref={at} collapsable={false}>
      <Button large width={px(56)} accessibilityLabel={label} icon={<Ellipsis size={px(16)} color={colors.foreground} />} onPress={() => openMenu(actions, at.current)} />
    </View>
  )
}

/** Play, Shuffle, Play next and Add to queue of what `load` finds (web `queueActions`): nothing found says so. */
export function queueActions(load: (shuffle: boolean) => Promise<Entry[]>, { shuffle = false } = {}): MenuAction[] {
  const run = (shuffle: boolean, then: (entries: Entry[]) => void) => () =>
    void load(shuffle)
      .then((entries) => {
        if (!entries.length) return void notice.set('Nothing to play here.')
        then(entries)
      })
      .catch((e: Error) => failed(e))
  return [
    { label: 'Play', icon: Play, onSelect: run(false, (e) => playNow(e)) },
    ...(shuffle ? [{ label: 'Shuffle', icon: Shuffle, onSelect: run(true, (e) => playNow(e)) }] : []),
    { label: 'Play next', icon: ListPlus, onSelect: run(false, playNext) },
    { label: 'Add to queue', icon: ListEnd, onSelect: run(false, addToQueue) },
  ]
}

/** Favorites, Later and "Add to playlist…" for an item that plays or holds media; none for others. */
export function playlistActions(api: ApiClient, server: string, item: Pick<Item, 'id' | 'kind' | 'title'>, { builtin = true } = {}): MenuAction[] {
  if (!mediaKind(item.kind)) return []
  const toggle = (kind: 'favorites' | 'later') => () => void toggleBuiltin(api, server, kind, item.id).catch(() => {})
  const leaf = builtin && builtinKinds.includes(item.kind)
  return [
    ...(leaf
      ? [
          { label: builtinEntry(server, 'favorites', item.id) ? 'Remove from Favorites' : 'Add to Favorites', icon: Heart, onSelect: toggle('favorites'), group: true },
          { label: builtinEntry(server, 'later', item.id) ? 'Remove from Later' : 'Save for later', icon: Clock, onSelect: toggle('later') },
        ]
      : []),
    { label: 'Add to playlist…', icon: ListMusic, onSelect: () => addingToPlaylist.set({ server, items: [item] }), group: !leaf },
  ]
}

/**
 * An item's title page (`ref`), with an action for it to run once loaded (`?do=play|start`; a provider
 * title's `request`, or `stream` into the streaming library `into`).
 */
export const openTitle = (ref: string, what?: 'play' | 'start' | 'request' | 'stream', into?: number) =>
  router.push(`/title/${encodeURIComponent(ref)}${what ? `?do=${what}${into !== undefined ? `&in=${into}` : ''}` : ''}` as Href)

/** "Go to Movies": the item's library (named once known), unless it's the library page in front. */
export const goToLibrary = (server: string, item: Pick<Item, 'library_id'>): MenuAction[] =>
  shownLibrary.get() === `${server}:${item.library_id}`
    ? []
    : [{ label: `Go to ${libraryName(server, item.library_id) ?? 'library'}`, icon: LibraryBig, onSelect: () => router.push(`/libraries/${server}/${item.library_id}` as Href) }]

/** What a radio can start from (web ItemMenu RADIO_SEEDS). */
const RADIO_SEEDS = SOUND_KINDS

/**
 * What can be done with a library item from a tile (web `itemActions`): queue music and videos, start a radio; play,
 * resume, mark watched, go up for films and shows. No downloads or match fixing on a TV.
 */
/** Monitoring changed here since items were loaded, by `server:id` (the web's `monitorChanges`). */
const monitorChanges = createStore<Record<string, boolean>>({})

/**
 * Monitor or Unmonitor a movie, show, album or artist: the server says whether it is only to its
 * admins (`monitored`), so no one else gets it.
 */
function monitorActions(api: ApiClient, item: Item, key: string): MenuAction[] {
  const monitored = monitorChanges.get()[`${key}:${item.id}`] ?? item.monitored
  if (monitored == null) return []
  const change = () =>
    void unwrap(api.PUT('/api/v1/items/{id}/monitoring', { params: { path: { id: item.id } }, body: { monitored: !monitored } })).then(
      (now) => {
        monitorChanges.set({ ...monitorChanges.get(), [`${key}:${item.id}`]: now.monitored })
        notice.set(now.monitored ? `Monitoring ${item.title}` : `${item.title} is no longer monitored`)
      },
      (e: Error) => failed(e),
    )
  return [{ label: monitored ? 'Unmonitor' : 'Monitor', icon: monitored ? EyeOff : Eye, onSelect: change, group: true }]
}

export function itemActions(api: ApiClient, item: Item, key: string, ref: string, onChanged?: () => void): MenuAction[] {
  const up = (id: number | null | undefined) => (id == null ? undefined : () => openTitle(`s-${key}-${id}`))
  /** Two levels up (a track's artist, an episode's show): its parent's parent, read when chosen. */
  const upTwice = (id: number | null | undefined) =>
    id == null
      ? undefined
      : () =>
          void unwrap(api.GET('/api/v1/items/{id}', { params: { path: { id } } })).then(
            (parent) => (parent.parent_id == null ? notice.set('Nothing to go to.') : openTitle(`s-${key}-${parent.parent_id}`)),
            (e: Error) => failed(e),
          )
  const library = goToLibrary(key, item)
  // A station or a radio only plays (its tile does); its Edit and Remove are for admins, in the web.
  if (item.kind === 'station' || item.kind === 'mix') return []
  const setWatched = (watched: boolean) => () => {
    const path = { params: { path: { id: item.id } } }
    void unwrap(watched ? api.PUT('/api/v1/items/{id}/watched', path) : api.DELETE('/api/v1/items/{id}/watched', path)).then(
      () => (watchChanged.set(watchChanged.get() + 1), onChanged?.()),
      (e: Error) => failed(e),
    )
  }
  const all = item.kind === 'show' || item.kind === 'season' ? ' all' : ''
  /** Mark watched until watched; Mark unwatched once watched or started (the resume position goes too). Never on music. */
  const watchedActions = (group = false): MenuAction[] => [
    ...(!item.watched ? [{ label: `Mark${all} watched`, icon: Check, onSelect: setWatched(true), group }] : []),
    ...(item.watched || item.position > 0 ? [{ label: 'Mark unwatched', icon: RotateCcw, onSelect: setWatched(false), group: group && !!item.watched }] : []),
  ]
  if (isQueueable(item.kind)) {
    const goTo: { label: string; icon: LucideIcon; onSelect?: () => void }[] =
      item.kind === 'track'
        ? [
            { label: 'Go to album', icon: Disc3, onSelect: up(item.parent_id) },
            { label: 'Go to artist', icon: MicVocal, onSelect: upTwice(item.parent_id) },
          ]
        : item.kind === 'album'
          ? [{ label: 'Go to artist', icon: MicVocal, onSelect: up(item.parent_id) }]
          : []
    const go = [...goTo.flatMap((g) => (g.onSelect ? [{ ...g, onSelect: g.onSelect }] : [])), ...library].map((g, i) => ({ ...g, group: i === 0 }))
    return [
      ...queueActions((shuffle) => playableOf(api, key, { item: item.id }, shuffle), { shuffle: item.kind === 'artist' || item.kind === 'album' }),
      ...(RADIO_SEEDS.includes(item.kind) ? [{ label: 'Start radio', icon: Radio, onSelect: () => startRadio(api, key, { seed: item.id }, item.title) }] : []),
      ...(RADIO_SEEDS.includes(item.kind) ? soundActions(api, key, item) : []),
      ...(item.kind === 'video' ? watchedActions(true) : []),
      ...go,
      ...playlistActions(api, key, item),
      ...copyActions(key, item),
      ...monitorActions(api, item, key),
      mediaInfoAction(key, item.id),
      ...linkActions(key, `/title/s-${key}-${item.id}`, item.title),
    ]
  }
  if (isMusic(item.kind)) return []
  const resumable = (item.kind === 'movie' || item.kind === 'episode') && item.position > 0 && !item.watched
  const actions: MenuAction[] = [{ label: resumable ? 'Resume' : 'Play', icon: Play, onSelect: () => openTitle(ref, 'play') }]
  if (resumable) actions.push({ label: 'Play from the beginning', icon: RotateCcw, onSelect: () => openTitle(ref, 'start') })
  actions.push(...watchedActions())
  const parent = up(item.parent_id)
  const show = upTwice(item.parent_id)
  const go: MenuAction[] = [
    ...(parent && item.kind === 'episode' ? [{ label: 'Go to season', icon: Tv, onSelect: parent }] : []),
    ...(show && item.kind === 'episode' ? [{ label: 'Go to show', icon: Tv, onSelect: show }] : []),
    ...(parent && item.kind === 'season' ? [{ label: 'Go to show', icon: Tv, onSelect: parent }] : []),
    ...library,
  ]
  actions.push(...go.map((g, i) => ({ ...g, group: i === 0 })))
  actions.push(...playlistActions(api, key, item))
  actions.push(...copyActions(key, item))
  actions.push(...monitorActions(api, item, key))
  actions.push(mediaInfoAction(key, item.id))
  actions.push(...linkActions(key, `/title/s-${key}-${item.id}`, item.title))
  return actions
}
