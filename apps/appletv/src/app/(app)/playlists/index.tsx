import type { Schemas } from '@lithium/api-client'
import { KIND_LABELS, unwrap } from '@lithium/core'
import { effects, motion } from '@lithium/tokens'
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router'
import { Check, Plus } from 'lucide-react-native'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { Ring } from '@/components/Focusable'
import { Focusable } from '@/components/Focusable'
import { Grid, useTileWidth } from '@/components/Grid'
import { openMenu } from '@/components/ItemMenu'
import { Page, PageTitle } from '@/components/Page'
import { PlaylistCover } from '@/components/PlaylistCover'
import { usePlaylistMenu } from '@/components/PlaylistMenu'
import { Button, ErrorText, Field, Pill, SearchField } from '@/components/ui'
import { useArtwork, useTheme } from '@/lib/artwork'
import { useLanding } from '@/lib/landing'
import { tick } from '@/lib/navSound'
import { loadPlaylists, playlists as store } from '@/lib/playlists'
import { useSession } from '@/lib/session'
import { colors, px, radius, space, type } from '@/theme'

type Playlist = Schemas['PlaylistSummary']
const TABS = { all: 'All', mine: 'Mine', shared: 'Shared with me' } as const

/**
 * Playlists (web pages/playlists/index.tsx in TV mode): every playlist the person has or shares, as
 * covers, by whose they are and by name; a new one from here. Focus lands on the first cover.
 */
export default function Playlists() {
  const { api } = useSession()
  useArtwork(null)
  const all = store.use()
  const params = useLocalSearchParams<{ new?: string }>()
  const [creating, setCreating] = useState(!!params.new)
  useEffect(() => setCreating(!!params.new), [params.new])
  const [loaded, setLoaded] = useState(false)
  useFocusEffect(
    useCallback(() => {
      void loadPlaylists(api).then(() => setLoaded(true))
    }, [api]),
  )
  const [tab, setTab] = useState<keyof typeof TABS>('all')
  const [query, setQuery] = useState('')
  const { landing, arrive } = useLanding()
  const list = all.filter((p) => p.name.toLowerCase().includes(query.trim().toLowerCase()) && (tab === 'all' || (tab === 'mine') === (p.role === 'owner')))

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
          <SearchField value={query} onChangeText={setQuery} placeholder="Find a playlist" width={px(320)} />
        </View>
        {list.length ? (
          <Grid columnWidth={px(160)}>
            {list.map((p, i) => (
              <PlaylistTile key={p.id} playlist={p} autoFocus={landing && !creating && i === 0} onFocus={arrive} />
            ))}
          </Grid>
        ) : loaded ? (
          <Text style={[type.body, { color: colors.muted }]}>{query ? 'No playlist by that name.' : tab === 'shared' ? 'Nobody shares a playlist with you yet.' : 'No playlists yet.'}</Text>
        ) : null}
      </View>
    </Page>
  )
}

/** A playlist's cover, name and count: opens it; holding select opens its menu. */
function PlaylistTile({ playlist: p, autoFocus, onFocus }: { playlist: Playlist; autoFocus?: boolean; onFocus: () => void }) {
  const width = useTileWidth()
  const theme = useTheme()
  const self = useRef<View>(null)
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
        onPress={() => router.push({ pathname: '/playlists/[id]', params: { id: String(p.id) } })}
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

const KINDS = Object.keys(KIND_LABELS)

/**
 * A new list: its name and what it takes, then its page (web NewPlaylist).
 * shortcut: no smart playlists from the TV (their rules editor is a form of many fields); they're made on other devices.
 */
function NewPlaylist({ onDone }: { onDone: () => void }) {
  const { api } = useSession()
  const theme = useTheme()
  const [name, setName] = useState('')
  const [kinds, setKinds] = useState<string[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const checked = kinds ?? KINDS
  async function create() {
    setBusy(true)
    setError('')
    try {
      const created = await unwrap(api.POST('/api/v1/playlists', { body: { name: name.trim(), allowed_kinds: kinds } }))
      void loadPlaylists(api)
      onDone()
      router.push({ pathname: '/playlists/[id]', params: { id: String(created.id) } })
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
      <Field label="Playlist name" value={name} onChangeText={setName} placeholder="Its name" maxLength={100} hasTVPreferredFocus />
      <View accessibilityLabel="What it takes" style={{ gap: space[2] }}>
        <Text style={[type.bodySm, { fontWeight: '500', color: colors.foreground }]}>What it takes</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space[6], rowGap: space[2] }}>
          {KINDS.map((kind) => {
            const on = checked.includes(kind)
            return (
              <Focusable
                key={kind}
                accessibilityRole="checkbox"
                accessibilityLabel={KIND_LABELS[kind]}
                accessibilityState={{ checked: on }}
                onPress={() => {
                  const next = on ? checked.filter((k) => k !== kind) : [...checked, kind]
                  // Everything (or, while choosing, nothing) means anything.
                  setKinds(next.length === KINDS.length || next.length === 0 ? null : next)
                }}
                style={{ flexDirection: 'row', alignItems: 'center', gap: space[2], paddingVertical: space[1] }}
              >
                <View style={{ width: px(16), height: px(16), alignItems: 'center', justifyContent: 'center', borderRadius: radius.sm, borderWidth: 1, borderColor: on ? theme.accent : theme.border, backgroundColor: on ? theme.accent : undefined }}>
                  {on && <Check size={px(12)} color={theme.accentForeground} />}
                </View>
                <Text style={[type.bodySm, { color: colors.foreground }]}>{KIND_LABELS[kind]}</Text>
              </Focusable>
            )
          })}
        </View>
      </View>
      <ErrorText>{error}</ErrorText>
      <View style={{ flexDirection: 'row', gap: space[3] }}>
        <Button large primary label="Create" disabled={busy || !name.trim()} onPress={() => void create()} />
        <Button large ghost label="Cancel" onPress={onDone} />
      </View>
    </View>
  )
}
