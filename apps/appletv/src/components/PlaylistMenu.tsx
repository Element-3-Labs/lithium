import type { Schemas } from '@lithium/api-client'
import { can, unwrap } from '@lithium/core'
import { router } from 'expo-router'
import { ExternalLink, House, ListEnd, LogOut, Pencil, Pin, PinOff, Play, Share2, Shuffle, SlidersHorizontal, Trash2 } from 'lucide-react-native'
import { useState } from 'react'
import { View } from 'react-native'
import { loadPlaylists, playPlaylist } from '@/lib/playlists'
import { useSession } from '@/lib/session'
import { space } from '@/theme'
import type { MenuAction } from './ItemMenu'
import { Button, Dialog } from './ui'

/** The dialogs a playlist's page opens: Share…, Edit details… and Edit rules…. */
export type PlaylistDialog = 'share' | 'edit' | 'rules'

/**
 * A playlist's actions (web components/playlists/PlaylistMenu.tsx where it's listed, and the "⋯" of its
 * page): play it, show it on Home or in the sidebar, share it, edit its details (or a smart one's rules),
 * leave it or, as its owner, delete it (confirmed). Where it's listed, Share and Edit details open its
 * page with that dialog, as on the web; on its page, `onDialog` opens them.
 * `said` is what the person should know (nothing to play, an error).
 */
export function usePlaylistMenu(playlist: Schemas['PlaylistSummary'] | null, { listed = true, onChanged, onDialog }: { listed?: boolean; onChanged?: () => void; onDialog?: (dialog: PlaylistDialog) => void } = {}) {
  const { api, key, user } = useSession()
  const [confirm, setConfirm] = useState<'delete' | 'leave' | null>(null)
  const [said, setSaid] = useState('')
  if (!playlist) return { actions: [], dialog: null, said }
  const path = { params: { path: { id: playlist.id } } }
  const builtin = playlist.kind === 'favorites' || playlist.kind === 'later'
  const owner = playlist.role === 'owner'
  const run = async (work: Promise<unknown>) => {
    setSaid('')
    try {
      await work
    } catch (e) {
      setSaid((e as Error).message)
    }
    void loadPlaylists(api)
    onChanged?.()
  }
  const play = (shuffle: boolean, add = false) =>
    void playPlaylist(api, key, playlist.id, shuffle, add).then(
      (any) => setSaid(any ? '' : `${playlist.name} has nothing to play yet.`),
      (e: Error) => setSaid(e.message),
    )
  const setMine = (body: { pinned?: boolean; on_home?: boolean }) => void run(unwrap(api.PATCH('/api/v1/playlists/{id}/me', { ...path, body })))
  const openDialog = (dialog: PlaylistDialog) => () => (listed ? router.push({ pathname: '/playlists/[id]', params: { id: String(playlist.id), dialog } }) : onDialog?.(dialog))
  const manage: MenuAction[] =
    can(playlist.role, 'manage') && !builtin
      ? [
          { label: 'Share…', icon: Share2, onSelect: openDialog('share'), group: true },
          { label: 'Edit details…', icon: Pencil, onSelect: openDialog('edit') },
        ]
      : []
  const rules: MenuAction[] = !listed && playlist.kind === 'smart' && can(playlist.role, 'edit') ? [{ label: 'Edit rules…', icon: SlidersHorizontal, onSelect: openDialog('rules'), group: true }] : []
  const actions: MenuAction[] = [
    ...(listed
      ? [
          { label: 'Open', icon: ExternalLink, onSelect: () => router.push({ pathname: '/playlists/[id]', params: { id: String(playlist.id) } }) },
          { label: 'Play', icon: Play, onSelect: () => play(false), group: true },
          { label: 'Shuffle', icon: Shuffle, onSelect: () => play(true) },
        ]
      : []),
    { label: 'Add to queue', icon: ListEnd, onSelect: () => play(false, true) },
    // The web's order: on its page these follow Add to queue; where it's listed, the sidebar pin.
    ...(listed ? [] : [...rules, ...manage]),
    { label: playlist.on_home ? 'Remove from Home' : 'Show on Home', icon: House, onSelect: () => setMine({ on_home: !playlist.on_home }), group: true },
    playlist.pinned ? { label: 'Remove from sidebar', icon: PinOff, onSelect: () => setMine({ pinned: false }) } : { label: 'Pin to sidebar', icon: Pin, onSelect: () => setMine({ pinned: true }) },
    ...(listed ? manage : []),
    ...(!owner ? [{ label: listed ? 'Leave…' : 'Leave', icon: LogOut, onSelect: () => setConfirm('leave'), group: true }] : []),
    ...(owner && !builtin ? [{ label: 'Delete…', icon: Trash2, onSelect: () => setConfirm('delete'), group: true }] : []),
  ]
  async function remove() {
    const gone = confirm
    setConfirm(null)
    try {
      if (gone === 'delete') await unwrap(api.DELETE('/api/v1/playlists/{id}', path))
      else await unwrap(api.DELETE('/api/v1/playlists/{id}/members/{user_id}', { params: { path: { id: playlist!.id, user_id: user!.id } } }))
      void loadPlaylists(api)
      // Gone from under the person: back to the list.
      if (!listed) router.replace('/playlists')
    } catch (e) {
      setSaid((e as Error).message)
    }
  }
  const dialog = (
    <Dialog
      open={!!confirm}
      onClose={() => setConfirm(null)}
      title={confirm === 'delete' ? `Delete ${playlist.name}?` : `Leave ${playlist.name}?`}
      description={confirm === 'delete' ? 'It goes for everyone it’s shared with. The media stays in the libraries.' : `You won’t see it any more unless ${playlist.owner_name} shares it again.`}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: space[2] }}>
        <Button autoFocus label="Cancel" onPress={() => setConfirm(null)} />
        <Button primary label={confirm === 'delete' ? 'Delete' : 'Leave'} onPress={() => void remove()} />
      </View>
    </Dialog>
  )
  return { actions, dialog, said }
}
