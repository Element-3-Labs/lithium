import type { Schemas } from '@lithium/api-client'
import { accepts, unwrap } from '@lithium/core'
import { ListMusic, Plus } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { useTheme } from '@/lib/artwork'
import { ServerScope, useSession } from '@/lib/session'
import { colors, px, radius, space, type } from '@/theme'
import { AuthImage } from './AuthImage'
import { Focusable } from './Focusable'
import { addingToPlaylist } from './ItemMenu'
import { Button, Dialog, ErrorText, Field } from './ui'

/** "Add to playlist…" (web components/playlists/AddToPlaylistDialog.tsx): the playlists that take these items, or a new one. */
export function AddToPlaylist() {
  const request = addingToPlaylist.use()
  // The playlists of the items' server.
  return request ? (
    <ServerScope server={request.server}>
      <Picker key={request.items.map((i) => i.id).join()} items={request.items} />
    </ServerScope>
  ) : null
}

function Picker({ items }: { items: { id: number; kind: string; title: string }[] }) {
  const { api } = useSession()
  const theme = useTheme()
  const [all, setAll] = useState<Schemas['PlaylistSummary'][]>([])
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    void unwrap(api.GET('/api/v1/playlists')).then(setAll, () => {})
  }, [api])
  const fitting = all.filter((p) => items.every((item) => accepts(p, item.kind)))
  const close = () => addingToPlaylist.set(null)

  async function addTo(id: number) {
    setBusy(true)
    setError('')
    try {
      await unwrap(api.POST('/api/v1/playlists/{id}/items', { params: { path: { id } }, body: { item_ids: items.map((i) => i.id) } }))
      close()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  async function create() {
    setBusy(true)
    setError('')
    try {
      const created = await unwrap(api.POST('/api/v1/playlists', { body: { name: name.trim() } }))
      await addTo(created.id)
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }

  return (
    <Dialog open onClose={close} title="Add to playlist" description={items.length === 1 ? items[0]!.title : `${items.length} items`} width={px(512)}>
      {fitting.length > 0 && (
        <View accessibilityLabel="Playlists" style={{ gap: space[1] }}>
          {fitting.map((p, i) => (
            <Focusable key={p.id} hasTVPreferredFocus={i === 0} disabled={busy} accessibilityRole="button" accessibilityLabel={p.name} onPress={() => void addTo(p.id)} radius={radius.lg} style={{ flexDirection: 'row', alignItems: 'center', gap: space[3], padding: space[2] }}>
              <View style={{ width: px(48), height: px(48), borderRadius: radius.md, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: theme.surfaceRaised }}>
                {p.covers[0] ? <AuthImage path={p.covers[0]} width={px(48)} style={{ width: '100%', height: '100%' }} /> : <ListMusic size={px(20)} color={colors.muted} />}
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} style={[type.body, { fontWeight: '500', color: colors.foreground }]}>
                  {p.name}
                </Text>
                <Text numberOfLines={1} style={[type.bodySm, { color: colors.muted }]}>
                  {`${p.item_count} ${p.item_count === 1 ? 'item' : 'items'}${p.role !== 'owner' ? ` · ${p.owner_name}’s` : ''}`}
                </Text>
              </View>
            </Focusable>
          ))}
        </View>
      )}
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space[2] }}>
        <View style={{ flex: 1 }}>
          <Field label="New playlist name" placeholder="New playlist" value={name} onChangeText={setName} maxLength={100} onSubmitEditing={() => name.trim() && void create()} />
        </View>
        <Button large label="Create" icon={<Plus size={px(16)} color={colors.foreground} />} disabled={busy || !name.trim()} onPress={() => void create()} />
      </View>
      <ErrorText>{error}</ErrorText>
    </Dialog>
  )
}
