import type { Schemas } from '@lithium/api-client'
import { can, unwrap } from '@lithium/core'
import { router } from 'expo-router'
import { ExternalLink, House, ListEnd, LogOut, Pin, PinOff, Play, Shuffle, Trash2 } from 'lucide-react-native'
import { useState } from 'react'
import { View } from 'react-native'
import { loadPlaylists, playPlaylist } from '@/lib/playlists'
import { useSession } from '@/lib/session'
import { space } from '@/theme'
import type { MenuAction } from './ItemMenu'
import { Button, Dialog } from './ui'

/**
 * A playlist's actions (web components/playlists/PlaylistMenu.tsx where it's listed, and the "⋯" of its
 * page): play it, show it on Home or in the sidebar, leave it or, as its owner, delete it (confirmed).
 * `said` is what the person should know (nothing to play, an error).
 * shortcut: Share, Edit details and Edit rules need forms with many fields: they stay in Lithium on other devices.
 */
export function usePlaylistMenu(playlist: Schemas['PlaylistSummary'] | null, { listed = true, onChanged }: { listed?: boolean; onChanged?: () => void } = {}) {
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
  const play = (shuffle: boolean) =>
    void playPlaylist(api, key, playlist.id, shuffle).then(
      (any) => setSaid(any ? '' : `${playlist.name} has nothing to play yet.`),
      (e: Error) => setSaid(e.message),
    )
  // shortcut: the play queue comes with music playback (appletv-music); its stub page meanwhile.
  const queue = () => router.push('/queue')
  const setMine = (body: { pinned?: boolean; on_home?: boolean }) => void run(unwrap(api.PATCH('/api/v1/playlists/{id}/me', { ...path, body })))
  const actions: MenuAction[] = [
    ...(listed
      ? [
          { label: 'Open', icon: ExternalLink, onSelect: () => router.push({ pathname: '/playlists/[id]', params: { id: String(playlist.id) } }) },
          { label: 'Play', icon: Play, onSelect: () => play(false), group: true },
          { label: 'Shuffle', icon: Shuffle, onSelect: () => play(true) },
        ]
      : []),
    { label: 'Add to queue', icon: ListEnd, onSelect: queue },
    { label: playlist.on_home ? 'Remove from Home' : 'Show on Home', icon: House, onSelect: () => setMine({ on_home: !playlist.on_home }), group: true },
    playlist.pinned ? { label: 'Remove from sidebar', icon: PinOff, onSelect: () => setMine({ pinned: false }) } : { label: 'Pin to sidebar', icon: Pin, onSelect: () => setMine({ pinned: true }) },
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
