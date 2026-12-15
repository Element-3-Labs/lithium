import type { Schemas } from '@lithium/api-client'
import { isCurrent, toEntries, unwrap } from '@lithium/core'
import { Disc3, ListEnd, ListPlus, MicVocal, Play } from 'lucide-react-native'
import { useEffect, useMemo, useState } from 'react'
import { Text, View } from 'react-native'
import { Grid } from '@/components/Grid'
import { type MenuAction, openMenu, openTitle } from '@/components/ItemMenu'
import { PosterTile } from '@/components/PosterTile'
import { TrackList } from '@/components/title/TrackList'
import { addToQueue, copies, playNext, playNow, queue } from '@/lib/queue'
import { useServers } from '@/lib/session'
import { soundActions } from '@/lib/sonic'
import { colors, space, type } from '@/theme'

/**
 * An artist's or album's "Sounds like this" (web components/title/SoundsLike.tsx): the songs and
 * artists nearest its sound, once the server has listened to it.
 */
export function SoundsLike({ server, id }: { server: string; id: number }) {
  const { apiFor } = useServers()
  const api = apiFor(server)
  const [found, setFound] = useState<Schemas['SoundsLike'] | null>(null)
  const playing = queue.use()
  useEffect(() => {
    setFound(null)
    unwrap(api.GET('/api/v1/items/{id}/sounds-like', { params: { path: { id }, query: { limit: 10 } } }))
      .then(setFound)
      .catch(() => setFound(null))
  }, [api, id])
  const songs = useMemo(() => toEntries(server, found?.tracks ?? []), [found, server])
  if (!found?.analyzed || (!found.tracks.length && !found.artists.length)) return null

  const go = (to: number | null | undefined, label: string, icon: MenuAction['icon'], group = false): MenuAction[] => (to == null ? [] : [{ label, icon, onSelect: () => openTitle(`s-${server}-${to}`), group }])
  const actions = (index: number): MenuAction[] => {
    const song = found.tracks[index]!
    return [
      { label: 'Play from here', icon: Play, onSelect: () => playNow(songs, index) },
      { label: 'Play next', icon: ListPlus, onSelect: () => playNext(copies(songs.slice(index, index + 1))) },
      { label: 'Add to queue', icon: ListEnd, onSelect: () => addToQueue(copies(songs.slice(index, index + 1))) },
      ...soundActions(api, server, song),
      ...go(song.album_id, 'Go to album', Disc3, true),
      ...go(song.artist_id, 'Go to artist', MicVocal),
    ]
  }
  const at = songs.findIndex((s) => isCurrent(playing, s))
  return (
    <View accessibilityLabel="Sounds like this" style={{ gap: space[6] }}>
      <Text accessibilityRole="header" style={[type.title, { color: colors.foreground }]}>
        Sounds like this
      </Text>
      {songs.length > 0 && (
        <TrackList
          rows={songs.map((s, i) => ({ key: s.key, number: i + 1, title: s.item.title, length: s.item.length, line: [s.artist, s.album].filter(Boolean).join(' · ') }))}
          current={at < 0 ? null : at}
          sounding={!playing?.paused}
          onActivate={(index) => playNow(songs, index)}
          onMenu={(index, view) => openMenu(actions(index), view)}
        />
      )}
      {found.artists.length > 0 && (
        <>
          <Text accessibilityRole="header" style={[type.titleSm, { color: colors.foreground }]}>
            Artists that sound alike
          </Text>
          <Grid rowGap={space[10]}>
            {found.artists.map((artist) => (
              <PosterTile key={artist.id} item={artist} server={server} reference={`s-${server}-${artist.id}`} />
            ))}
          </Grid>
        </>
      )}
    </View>
  )
}
