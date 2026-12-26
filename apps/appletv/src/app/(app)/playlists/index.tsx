import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { effects, motion } from '@lithium/tokens'
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router'
import { Plus } from 'lucide-react-native'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Pressable, Text, View, type ViewInstance } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { Ring } from '@/components/Focusable'
import { Grid, useTileSize } from '@/components/Grid'
import { openMenu } from '@/components/ItemMenu'
import { Page, PageTitle } from '@/components/Page'
import { PlaylistCover } from '@/components/PlaylistCover'
import { KindPicker, RuleEditor } from '@/components/PlaylistDialogs'
import { usePlaylistMenu } from '@/components/PlaylistMenu'
import { NEW_RULES, type SmartRules } from '@/lib/playlistForm'
import { Button, ErrorText, Input, Pill, styles } from '@/components/ui'
import { useArtwork, useTheme } from '@/lib/artwork'
import { useLanding } from '@/lib/landing'
import { tick } from '@/lib/navSound'
import { loadPlaylists, playlistHref, playlists as store } from '@/lib/playlists'
import { ServerScope, useServers, useSession } from '@/lib/session'
import { colors, px, radius, space, type } from '@/theme'

type Playlist = Schemas['PlaylistSummary']
const TABS = { all: 'All', mine: 'Mine', shared: 'Shared with me' } as const

/**
 * Playlists (web pages/playlists/index.tsx in TV mode): every playlist the person has or shares, as
 * covers, by whose they are and by name; a new one from here. Focus lands on the first cover.
 */
export default function Playlists() {
  const { inUse } = useServers()
  useArtwork(null)
  const params = useLocalSearchParams<{ new?: string }>()
  const [creating, setCreating] = useState(!!params.new)
  useEffect(() => setCreating(!!params.new), [params.new])
  const [tab, setTab] = useState<keyof typeof TABS>('all')
  const [query, setQuery] = useState('')
  const { landing, arrive } = useLanding()

  return (
    <Page>
      <View style={{ gap: space[8] }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', gap: space[4] }}>
          <View style={{ gap: space[2] }}>
            <PageTitle>Playlists</PageTitle>
            <Text style={[type.body, { color: colors.muted }]}>Your playlists, and the ones people share with you.</Text>
          </View>
          {!creating && <Button large primary label="New playlist" icon={<Plus size={px(16)} color={colors.accentForeground} />} onPress={() => setCreating(true)} />}
        </View>
        {creating && <NewPlaylist onDone={() => (setCreating(false), router.setParams({ new: undefined }))} />}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[4] }}>
          <View accessibilityLabel="Whose" style={{ flexDirection: 'row', gap: space[2] }}>
            {(Object.keys(TABS) as (keyof typeof TABS)[]).map((t) => (
              <Pill key={t} label={TABS[t]} on={tab === t} onPress={() => setTab(t)} />
            ))}
          </View>
          <Input value={query} onChangeText={setQuery} placeholder="Find a playlist" accessibilityLabel="Find a playlist" style={[styles.input, { width: px(320), minWidth: 0, height: px(40) }]} />
        </View>
        {inUse.map((s, i) => (
          <ServerScope key={s.key} server={s.key}>
            <ServerPlaylists heading={inUse.length > 1 ? s.name || 'Unnamed server' : null} tab={tab} query={query} autoFocus={landing && !creating && i === 0} onFocus={arrive} />
          </ServerScope>
        ))}
      </View>
    </Page>
  )
}

/** One server's playlists (web: a section per server, named when there are several). */
function ServerPlaylists({ heading, tab, query, autoFocus, onFocus }: { heading: string | null; tab: keyof typeof TABS; query: string; autoFocus: boolean; onFocus: () => void }) {
  const { api, key } = useSession()
  const all = store.use()[key]
  useFocusEffect(
    useCallback(() => {
      void loadPlaylists(api, key)
    }, [api, key]),
  )
  const list = (all ?? []).filter((p) => p.name.toLowerCase().includes(query.trim().toLowerCase()) && (tab === 'all' || (tab === 'mine') === (p.role === 'owner')))
  return (
    <View style={{ gap: space[4] }}>
      {heading && (
        <Text accessibilityRole="header" style={[type.titleSm, { color: colors.foreground }]}>
          {heading}
        </Text>
      )}
      {list.length ? (
        <Grid columnWidth={px(160)}>
          {list.map((p, i) => (
            <PlaylistTile key={p.id} playlist={p} autoFocus={autoFocus && i === 0} onFocus={onFocus} />
          ))}
        </Grid>
      ) : all ? (
        <Text style={[type.body, { color: colors.muted }]}>{query ? 'No playlist by that name.' : tab === 'shared' ? 'Nobody shares a playlist with you yet.' : 'No playlists yet.'}</Text>
      ) : null}
    </View>
  )
}

/** A playlist's cover, name and count: opens it; holding select opens its menu. */
function PlaylistTile({ playlist: p, autoFocus, onFocus }: { playlist: Playlist; autoFocus?: boolean; onFocus: () => void }) {
  const width = useTileSize(1)
  const theme = useTheme()
  const { key } = useSession()
  const self = useRef<ViewInstance>(null)
  const { actions, dialog } = usePlaylistMenu(p)
  const [focused, setFocused] = useState(false)
  const grow = useSharedValue(1)
  useEffect(() => {
    grow.value = withTiming(focused ? effects.focusScale : 1, { duration: motion.base })
  }, [focused, grow])
  const lift = useAnimatedStyle(() => ({ transform: [{ scale: grow.value }] }))
  return (
    <>
      <Pressable
        focusable
        ref={self}
        hasTVPreferredFocus={autoFocus}
        accessibilityRole="link"
        accessibilityLabel={p.name}
        onPress={() => router.push(playlistHref(key, p.id))}
        onLongPress={() => openMenu(actions, self.current)}
        onFocus={() => {
          setFocused(true)
          tick()
          onFocus()
        }}
        onBlur={() => setFocused(false)}
        style={{ width, gap: space[3] }}
      >
        <Animated.View style={[{ borderRadius: radius.lg, boxShadow: `0 ${px(8)}px ${px(24)}px ${px(-12)}px rgba(0,0,0,0.6)` }, lift]}>
          <PlaylistCover covers={p.covers} kind={p.kind} width={width} />
          {p.unseen > 0 && (
            <View style={{ position: 'absolute', top: space[2], right: space[2], borderRadius: radius.full, backgroundColor: theme.accent, paddingHorizontal: space[2], paddingVertical: space[0.5] }}>
              <Text style={[type.label, { color: theme.accentForeground }]}>{p.unseen} new</Text>
            </View>
          )}
          {focused && <Ring radius={radius.lg} />}
        </Animated.View>
        <View style={{ paddingHorizontal: space[0.5] }}>
          <Text numberOfLines={1} style={[type.body, { fontWeight: '500', color: colors.foreground }]}>
            {p.name}
          </Text>
          <Text numberOfLines={1} style={[type.bodySm, { color: colors.muted }]}>
            {p.item_count} {p.item_count === 1 ? 'item' : 'items'}
            {p.role !== 'owner' && ` · ${p.owner_name}’s`}
          </Text>
        </View>
      </Pressable>
      {dialog}
    </>
  )
}

/**
 * A new playlist: its name and either what it takes (a list) or the rules that fill it (smart), then
 * its page (web NewPlaylist).
 */
function NewPlaylist({ onDone }: { onDone: () => void }) {
  const { inUse, apiFor } = useServers()
  const [server, setServer] = useState(inUse[0]?.key ?? '')
  const api = apiFor(server)
  const theme = useTheme()
  const [name, setName] = useState('')
  const [kinds, setKinds] = useState<string[] | null>(null)
  // A smart playlist fills itself from rules instead of what people add.
  const [rules, setRules] = useState<SmartRules | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function create() {
    setBusy(true)
    setError('')
    try {
      const created = await unwrap(api.POST('/api/v1/playlists', { body: rules ? { name: name.trim(), rules } : { name: name.trim(), allowed_kinds: kinds } }))
      void loadPlaylists(api, server)
      onDone()
      router.push(playlistHref(server, created.id))
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }
  return (
    <View style={{ maxWidth: px(672), gap: space[5], borderRadius: radius.xl, backgroundColor: theme.surface, padding: space[6] }}>
      <Text accessibilityRole="header" style={[type.titleSm, { color: colors.foreground }]}>
        New playlist
      </Text>
      <Input accessibilityLabel="Playlist name" value={name} onChangeText={setName} placeholder="Its name" maxLength={100} hasTVPreferredFocus style={styles.input} />
      {inUse.length > 1 && (
        <View accessibilityLabel="Server" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
          {inUse.map((s) => (
            <Pill key={s.key} label={s.name || 'Unnamed server'} on={server === s.key} onPress={() => setServer(s.key)} />
          ))}
        </View>
      )}
      <View accessibilityLabel="Kind of playlist" style={{ flexDirection: 'row', gap: space[2] }}>
        <Pill label="A list" on={!rules} onPress={() => setRules(null)} />
        <Pill label="Smart: fills itself" on={!!rules} onPress={() => setRules(rules ?? NEW_RULES)} />
      </View>
      {rules ? <RuleEditor value={rules} onChange={setRules} /> : <KindPicker value={kinds} onChange={setKinds} />}
      <ErrorText>{error}</ErrorText>
      <View style={{ flexDirection: 'row', gap: space[3] }}>
        <Button large primary label="Create" disabled={busy || !name.trim()} onPress={() => void create()} />
        <Button large ghost label="Cancel" onPress={onDone} />
      </View>
    </View>
  )
}
