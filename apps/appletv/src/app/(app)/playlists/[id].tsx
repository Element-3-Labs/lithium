import type { Schemas } from '@lithium/api-client'
import { audioFormat, can, formatDuration, isCurrent, isMusic, KIND_LABELS, ruleChips, timeAgo, toEntries, unwrap } from '@lithium/core'
import { router, useLocalSearchParams } from 'expo-router'
import { ArrowDown, ArrowUp, Disc3, GripVertical, ListEnd, ListPlus, Pause, Play, Shuffle, Trash2, X } from 'lucide-react-native'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Text, View, type ViewInstance } from 'react-native'
import { AuthImage } from '@/components/AuthImage'
import { Focusable, Ring } from '@/components/Focusable'
import { ItemMenuButton, type MenuAction, openMenu, openTitle } from '@/components/ItemMenu'
import { linkActions } from '@/components/ShareLink'
import { LoadMore } from '@/components/LoadMore'
import { Page } from '@/components/Page'
import { PlaylistCover } from '@/components/PlaylistCover'
import { EditDialog, RulesDialog, ShareDialog } from '@/components/PlaylistDialogs'
import { type PlaylistDialog, usePlaylistMenu } from '@/components/PlaylistMenu'
import { Avatar } from '@/components/Sidebar'
import { Reveal, Skeleton } from '@/components/Skeleton'
import { TileBadge } from '@/components/TileBadge'
import { Button, ErrorText } from '@/components/ui'
import { artOf, Themed, ThemedView, useFocusArtwork, useTheme } from '@/lib/artwork'
import { useServerEvents } from '@/lib/events'
import { useLibraries } from '@/lib/libraries'
import { loadPlaylists, playFrom } from '@/lib/playlists'
import { addToQueue, playNext, queue } from '@/lib/queue'
import { ServerScope, useSession } from '@/lib/session'
import { colors, px, radius, space, type, withAlpha } from '@/theme'

type Playlist = Schemas['Playlist']
type PlaylistEntry = Schemas['PlaylistEntry']
type Playable = Schemas['Playable']
/** Rows drawn at first, and added each time the remote reaches the end (web useProgressive). */
const STEP = 100
const COVER = px(224)

/**
 * A playlist (web pages/playlists/[server]/[id].tsx in TV mode): play or shuffle it, see who added what,
 * and (with the role) move entries up or down or remove them, from each row's menu. Focus lands on the
 * first row. Opening it marks what others added as seen. Its "⋯" shares it, edits its details or a
 * smart one's rules; it reloads when the server says it changed.
 */
/** The playlist on the server its address names (`?server=`, else the primary one). */
export default function PlaylistScreen() {
  const { server } = useLocalSearchParams<{ server?: string }>()
  return (
    <ServerScope server={server}>
      <PlaylistPage />
    </ServerScope>
  )
}

function PlaylistPage() {
  const params = useLocalSearchParams<{ id: string; dialog?: string }>()
  const id = Number(params.id)
  const { api, key, user } = useSession()
  const libraries = useLibraries()
  const [playlist, setPlaylist] = useState<Playlist | null | undefined>(undefined)
  const [playable, setPlayable] = useState<Playable[]>([])
  const [shown, setShown] = useState(STEP)
  const [error, setError] = useState('')
  const playing = queue.use()
  // Behind the page: the focused row, else the one playing (web); a song shows its album's cover.
  const playingEntry = playlist?.entries.find((e) => isCurrent(playing, { server: key, item: e })) ?? null
  const { feature } = useFocusArtwork(playingEntry ? artOf(withCover(playingEntry)) : null)
  const path = { params: { path: { id } } }

  const load = useCallback(async () => {
    try {
      const [found, songs] = await Promise.all([unwrap(api.GET('/api/v1/playlists/{id}', { params: { path: { id } } })), unwrap(api.GET('/api/v1/playlists/{id}/playable', { params: { path: { id } } }))])
      setPlaylist(found)
      setPlayable(songs)
      return found
    } catch {
      setPlaylist(null)
      return null
    }
  }, [api, id])
  useEffect(() => {
    setPlaylist(undefined)
    void load().then((found) => {
      // Best effort: leaving the page before it's done just keeps the items new.
      if (found?.unseen) void api.PATCH('/api/v1/playlists/{id}/me', { params: { path: { id } }, body: { seen: true } }).then(() => loadPlaylists(api, key), () => {})
    })
  }, [load, api, id])
  // Changes made elsewhere (another member, another device) show here.
  useServerEvents((event) => {
    if (event.type === 'playlist.changed' && event.data.id === id) void load()
  }, key)
  const [open, setOpen] = useState<PlaylistDialog | null>(null)
  // A playlist's menu where it's listed opens Share or Edit details here, once it's loaded.
  useEffect(() => {
    if (!playlist || (params.dialog !== 'share' && params.dialog !== 'edit')) return
    setOpen(params.dialog)
    router.setParams({ dialog: undefined })
  }, [params.dialog, playlist])
  const { actions: headerActions, dialog, said } = usePlaylistMenu(playlist ?? null, { listed: false, onChanged: () => void load(), onDialog: setOpen })
  const saved = () => {
    setOpen(null)
    void load()
    void loadPlaylists(api, key)
  }

  const entries = playlist?.entries ?? []
  const editable = !!playlist && playlist.kind !== 'smart' && can(playlist.role, 'edit')

  async function run(work: Promise<unknown>) {
    setError('')
    try {
      await work
    } catch (e) {
      setError((e as Error).message)
    }
    void load()
  }
  function reorder(from: number, to: number) {
    if (!playlist || to < 0 || to >= entries.length) return
    const order = entries.map((e) => e.entry_id)
    order.splice(to, 0, ...order.splice(from, 1))
    // Moved here at once; the server's answer follows.
    setPlaylist({ ...playlist, entries: order.map((entry) => entries.find((e) => e.entry_id === entry)!) })
    void run(unwrap(api.PUT('/api/v1/playlists/{id}/order', { ...path, body: { entry_ids: order } })))
  }
  function removeEntry(entry: PlaylistEntry) {
    if (!playlist) return
    setPlaylist({ ...playlist, entries: entries.filter((e) => e.entry_id !== entry.entry_id) })
    void run(unwrap(api.DELETE('/api/v1/playlists/{id}/items', { ...path, body: { entry_ids: [entry.entry_id] } })))
  }
  async function shuffle() {
    try {
      playFrom(key, await unwrap(api.GET('/api/v1/playlists/{id}/playable', { params: { path: { id }, query: { shuffle: true } } })))
    } catch (e) {
      setError((e as Error).message)
    }
  }

  if (playlist === undefined)
    return (
      <Page>
        <View accessibilityState={{ busy: true }} style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space[8] }}>
          <Skeleton style={{ width: COVER, height: COVER, borderRadius: radius.xl }} />
          <Skeleton style={{ flex: 1, height: px(160), maxWidth: px(768), borderRadius: radius.xl }} />
        </View>
      </Page>
    )
  if (!playlist)
    return (
      <Page>
        <ThemedView style={{ gap: space[2], borderRadius: radius.xl, padding: space[10] }}>
          <Text accessibilityRole="header" style={[type.titleSm, { fontSize: px(20), color: colors.foreground }]}>
            This playlist isn’t available
          </Text>
          <Text style={[type.body, { color: colors.muted }]}>It may have been deleted, or it isn’t shared with you any more.</Text>
        </ThemedView>
      </Page>
    )

  const owner = playlist.role === 'owner'
  const smart = playlist.kind === 'smart'
  const kinds = playlist.allowed_kinds?.map((k) => KIND_LABELS[k]).join(', ')
  const rowActions = (entry: PlaylistEntry, index: number): MenuAction[] => {
    const one = playable.filter((p) => p.id === entry.id)
    const song = one[0]
    return [
      { label: 'Play from here', icon: Play, onSelect: () => playFrom(key, playable, Math.max(0, playable.findIndex((p) => p.id === entry.id))) },
      { label: 'Play next', icon: ListPlus, onSelect: () => playNext(toEntries(key, one)) },
      { label: 'Add to queue', icon: ListEnd, onSelect: () => addToQueue(toEntries(key, one)) },
      ...(song?.album_id ? [{ label: 'Go to album', icon: Disc3, onSelect: () => openTitle(`s-${key}-${song.album_id}`), group: true }] : []),
      ...(editable
        ? [
            { label: 'Move up', icon: ArrowUp, onSelect: () => reorder(index, index - 1), group: true },
            { label: 'Move down', icon: ArrowDown, onSelect: () => reorder(index, index + 1) },
            { label: 'Remove', icon: Trash2, onSelect: () => removeEntry(entry) },
          ]
        : []),
    ]
  }

  return (
    <Page>
      <Reveal style={{ gap: space[10] }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space[8] }}>
          <PlaylistCover covers={playlist.covers} kind={playlist.kind} width={COVER} style={{ boxShadow: `0 ${px(24)}px ${px(48)}px ${px(-16)}px rgba(0,0,0,0.7)` }} />
          <View style={{ flex: 1, gap: space[4] }}>
            <Text style={[type.bodySm, { fontWeight: '500', letterSpacing: 0.025 * px(14), textTransform: 'uppercase', color: colors.muted }]}>{owner ? 'Playlist' : `${playlist.owner_name}’s playlist`}</Text>
            <Text accessibilityRole="header" style={[type.display, { color: colors.foreground }]}>
              {playlist.name}
            </Text>
            {playlist.description ? <Text style={[type.body, { maxWidth: px(16 * 0.55 * 68), color: 'rgba(236,236,236,0.9)' }]}>{playlist.description}</Text> : null}
            {smart && playlist.rules && (
              <View accessibilityLabel="Its rules" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
                <Themed>
                  {(theme) =>
                    ruleChips(playlist.rules!, (l) => libraries.find((x) => x.id === l)?.name).map((chip) => (
                      <Text key={chip} style={[type.bodySm, { borderRadius: radius.full, overflow: 'hidden', backgroundColor: theme.surfaceRaised, paddingHorizontal: space[3], paddingVertical: space[1], color: colors.muted }]}>
                        {chip}
                      </Text>
                    ))
                  }
                </Themed>
              </View>
            )}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space[3], rowGap: space[1] }}>
              <Text style={[type.body, { color: colors.muted }]}>
                {playlist.item_count} {playlist.item_count === 1 ? 'item' : 'items'}
              </Text>
              {kinds ? <Text style={[type.body, { color: colors.muted }]}>· {kinds} only</Text> : null}
              {playlist.members.length > 1 && (
                <View accessibilityLabel={`Shared with ${playlist.members.length - 1}`} style={{ flexDirection: 'row', alignItems: 'center', gap: space[1] }}>
                  <Text style={[type.body, { color: colors.muted }]}>·</Text>
                  {playlist.members.map((m) => (
                    <Avatar key={m.user_id} name={m.name} seed={m.user_id} url={m.avatar_url} size={px(20)} />
                  ))}
                </View>
              )}
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[3], paddingTop: space[1] }}>
              <Button large primary autoFocus={!entries.length} label="Play" disabled={!playable.length} icon={<Themed>{(theme) => <Play size={px(16)} color={theme.accentForeground} fill={theme.accentForeground} />}</Themed>} onPress={() => playFrom(key, playable)} />
              <Button large label="Shuffle" disabled={!playable.length} icon={<Shuffle size={px(16)} color={colors.foreground} />} onPress={() => void shuffle()} />
              <ItemMenuButton actions={[...headerActions, ...(playlist.kind === 'favorites' || playlist.kind === 'later' ? [] : linkActions(key, `/playlists/${key}/${playlist.id}`, playlist.name))]} />
            </View>
            <ErrorText>{error || said}</ErrorText>
          </View>
        </View>

        {entries.length ? (
          <View accessibilityLabel="Playlist" style={{ gap: space[1] }}>
            {entries.slice(0, shown).map((entry, index) => (
              <EntryRow
                key={entry.entry_id}
                entry={entry}
                song={playable.find((p) => p.id === entry.id)}
                me={user?.id}
                stream={libraries.find((l) => l.id === entry.library_id)?.source === 'indexers'}
                editable={editable}
                first={index === 0}
                index={index}
                isNow={isCurrent(playing, { server: key, item: entry })}
                sounding={!!playing && !playing.paused && !playing.closed}
                onPlay={() => playFrom(key, playable, Math.max(0, playable.findIndex((p) => p.id === entry.id)))}
                onMenu={(at) => openMenu(rowActions(entry, index), at)}
                onRemove={() => removeEntry(entry)}
                onFeature={feature}
              />
            ))}
            <LoadMore more={shown < entries.length} loading={false} onMore={() => setShown((n) => n + STEP)} />
          </View>
        ) : (
          <Text style={[type.body, { color: colors.muted }]}>{smart ? 'Nothing matches its rules right now.' : can(playlist.role, 'add') ? 'Nothing here yet. Use “Add to playlist…” in any title’s menu.' : 'Nothing here yet.'}</Text>
        )}
      </Reveal>
      {dialog}
      <ShareDialog playlist={playlist} open={open === 'share'} onClose={() => setOpen(null)} onChanged={() => void load()} />
      <EditDialog playlist={playlist} open={open === 'edit'} onClose={() => setOpen(null)} onSaved={saved} />
      {smart && <RulesDialog playlist={playlist} open={open === 'rules'} onClose={() => setOpen(null)} onSaved={saved} />}
    </Page>
  )
}

/** A song shows its album's cover (web playlist page). */
const withCover = (entry: PlaylistEntry): PlaylistEntry => ({ ...entry, poster_url: entry.poster_url ?? (entry.parent_id != null ? `/api/v1/items/${entry.parent_id}/images/poster?v=0` : null) })

/**
 * One entry, as the web's row: a tinted strip (lighter for what plays), its position (a play or pause icon
 * when focused or playing), picture, line, who added it, format and length; the ring goes round the whole
 * row. Holding select opens its menu; X removes it.
 */
function EntryRow({ entry, song, me, stream, editable, first, index, isNow, sounding, onPlay, onMenu, onRemove, onFeature }: { entry: PlaylistEntry; song?: Playable; me?: number; stream: boolean; editable: boolean; first: boolean; index: number; isNow: boolean; sounding: boolean; onPlay: () => void; onMenu: (at: ViewInstance | null) => void; onRemove: () => void; onFeature: (item: PlaylistEntry, on: boolean) => void }) {
  const theme = useTheme()
  const self = useRef<ViewInstance>(null)
  const [focused, setFocused] = useState(false)
  const line = [song?.artist, song?.album].filter(Boolean).join(' · ') || entry.year || null
  const by = entry.added_by !== me && entry.added_by_name ? `Added by ${entry.added_by_name} · ${timeAgo(entry.entry_added_at)}` : null
  const length = entry.length ?? 0
  const quality = entry.kind === 'track' ? audioFormat(entry.audio_codec) : null
  const picture = withCover(entry).poster_url
  const playingNow = isNow && sounding
  const RowIcon = playingNow ? Pause : Play
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[1], borderRadius: radius.lg, paddingLeft: space[1], backgroundColor: isNow || focused ? theme.surfaceRaised : withAlpha(theme.surface, 0.8) }}>
      {editable && (
        <View style={{ width: space[6], height: px(48), alignItems: 'center', justifyContent: 'center' }}>
          <GripVertical size={px(16)} color={colors.muted} />
        </View>
      )}
      <Focusable
        ref={self}
        ring={false}
        hasTVPreferredFocus={first}
        accessibilityRole="button"
        accessibilityState={{ selected: isNow }}
        accessibilityLabel={`${playingNow ? 'Pause' : 'Play from here'}: ${entry.title}`}
        onPress={onPlay}
        onLongPress={() => onMenu(self.current)}
        onFocus={() => (setFocused(true), onFeature(withCover(entry), true))}
        onBlur={() => (setFocused(false), onFeature(withCover(entry), false))}
        radius={radius.lg}
        style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: space[4], paddingVertical: space[2], paddingRight: space[4], paddingLeft: editable ? 0 : space[4] }}
      >
        <View style={{ width: space[8], alignItems: 'center' }}>
          {focused || isNow ? <RowIcon size={px(16)} color={theme.accent} fill={theme.accent} /> : <Text style={[type.body, { fontVariant: ['tabular-nums'], color: colors.muted }]}>{index + 1}</Text>}
        </View>
        <View style={{ width: entry.kind === 'track' ? px(48) : px(32), height: px(48), overflow: 'hidden', borderRadius: radius.md, backgroundColor: theme.surfaceRaised }}>
          {picture ? <AuthImage path={picture} width={px(48)} style={{ width: '100%', height: '100%' }} /> : null}
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={[type.body, { fontWeight: '500', color: colors.foreground }]}>
            {entry.title}
          </Text>
          {line || by ? (
            <Text numberOfLines={1} style={[type.bodySm, { color: colors.muted }]}>
              {[line, by].filter(Boolean).join(' — ')}
            </Text>
          ) : null}
        </View>
        {entry.watched && !isMusic(entry.kind) && <TileBadge state="watched" />}
        {stream && <TileBadge state="stream" />}
        {quality ? <Text style={[type.bodySm, { fontVariant: ['tabular-nums'], color: colors.muted }]}>{quality}</Text> : null}
        {length >= 1 && <Text style={[type.bodySm, { fontVariant: ['tabular-nums'], color: colors.muted }]}>{formatDuration(length)}</Text>}
      </Focusable>
      {editable && (
        <View style={{ marginRight: space[1] }}>
          <Button ghost height={px(32)} accessibilityLabel={`Remove ${entry.title}`} icon={<X size={px(16)} color={colors.foreground} />} onPress={onRemove} />
        </View>
      )}
      {focused && <Ring radius={radius.lg} />}
    </View>
  )
}
